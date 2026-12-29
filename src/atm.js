import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { MAX_RANGE, STEP } from './physics.js';
import { grappleCable } from './grapple.js';
import { PLATFORM } from './skyline.js';

const ROOF_Y = PLATFORM + 2.87;
const HALF = new THREE.Vector3(0.575, 0.975, 0.475);
const TRAIN_CHANCE = 0.25;
const HOLD_TIME = 0.16;

// Only the host owns the rigid body and selects the operator. Clients render
// the same attachment from their interpolated train and player positions.
export function createAtm({ scene, world, host, skytrain, players, slot, shotObjects }) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.95, 0.95), new THREE.MeshStandardMaterial({ color: 0x385063 }));
  mesh.name = 'Cash Heist ATM';
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.77, 0.39, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x8dedff, emissive: 0x397f8f }));
  screen.position.set(0, 0.43, 0.48);
  mesh.add(screen);
  const cable = grappleCable(1, 0x71e6ff);
  scene.add(mesh, cable);
  shotObjects.add(mesh);
  const body = host ? world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().lockRotations()
    .setLinearDamping(1.35).setCcdEnabled(true)) : null;
  const collider = host ? world.createCollider(RAPIER.ColliderDesc.cuboid(...HALF.toArray())
    .setMass(3).setFriction(0.25), body) : null;
  const origin = new THREE.Vector3(), target = new THREE.Vector3(), velocity = new THREE.Vector3();
  const direction = new THREE.Vector3(), box = new THREE.Box3(), sight = new THREE.Ray();
  const start = new THREE.Vector3();
  let trainId = null;
  let operator = null;
  let revealed = false;

  function mountPosition() {
    const car = skytrain.trains[trainId].cars[1];
    return target.set(car.pose.x, ROOF_Y + HALF.y + 0.015, car.pose.z);
  }

  function detach() {
    if (trainId === null) return;
    const car = skytrain.trains[trainId].cars[1];
    trainId = null;
    body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    body.setLinvel(velocity.set(Math.sin(car.pose.yaw), 0, Math.cos(car.pose.yaw)).multiplyScalar(car.train.speed), true);
  }

  function reset(position) {
    start.copy(position);
    revealed = mesh.visible = cable.visible = false;
    operator = null;
    trainId = null;
    mesh.position.copy(start);
    if (!host) return;
    body.setEnabled(false);
    if (Math.random() < TRAIN_CHANCE) trainId = Math.floor(Math.random() * skytrain.trains.length);
  }

  function reveal() {
    revealed = mesh.visible = true;
    mesh.position.copy(trainId === null ? start : mountPosition());
    body.setEnabled(true);
    body.setBodyType(trainId === null ? RAPIER.RigidBodyType.Dynamic : RAPIER.RigidBodyType.KinematicPositionBased, true);
    body.setTranslation(mesh.position, true);
    body.setLinvel(velocity.set(0, 0, 0), true);
    if (trainId !== null) body.setNextKinematicTranslation(mesh.position);
  }

  function inSight(player, aim) {
    if (!revealed) return false;
    origin.copy(player.motion.current).y += player.eye ?? 0.69;
    if (origin.distanceToSquared(mesh.position) > MAX_RANGE ** 2) return false;
    if (aim) {
      box.min.copy(mesh.position).sub(HALF);
      box.max.copy(mesh.position).add(HALF);
      if (!sight.set(origin, aim).intersectBox(box, target)) return false;
    } else target.copy(mesh.position);
    direction.subVectors(target, origin);
    const length = direction.length();
    if (length < 0.01) return true;
    direction.divideScalar(length);
    const obstacle = world.castRay(new RAPIER.Ray(origin, direction), Math.max(0, length - 0.06), true,
      RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return !obstacle || obstacle.collider.handle === collider?.handle;
  }

  function beforeStep() {
    if (trainId !== null && revealed) body.setNextKinematicTranslation(mountPosition());
    if (operator !== null && (!players[operator]?.primary || !inSight(players[operator]))) operator = null;
    for (const player of players) {
      if (!player) continue;
      if (!player.primary) {
        if (player.towDelay > 0) player.tap = true;
        player.towDelay = 0;
        player.towPress = false;
      } else if (!player.wasPrimary && operator === null && inSight(player, player.input.view)) {
        // A short click still shoots the ATM. Holding the same press selects towing.
        player.towPress = true;
        player.towDelay = HOLD_TIME;
      }
      if (player.towDelay > 0 && (player.towDelay -= STEP) <= 0) {
        if (operator === null && inSight(player, player.input.view)) {
          operator = player.id;
          player.motion.cancelActions();
          player.reload = 0;
          detach();
        } else player.towPress = false;
      }
      player.wasPrimary = player.primary;
      if (player.towPress) player.tap = player.interactTap = player.grenadeTap = false;
    }
    if (operator === null) return;
    const player = players[operator];
    const distance = direction.subVectors(player.motion.current, mesh.position).length();
    // Only pull the ATM. Its CCD-enabled collider handles walls and roof edges.
    if (distance > 0.01) {
      direction.divideScalar(distance);
      const relative = velocity.copy(body.linvel()).sub(player.motion.velocity).dot(direction);
      const wanted = THREE.MathUtils.clamp((distance - 1.65) * 5, 0, 16);
      body.applyImpulse(direction.multiplyScalar(THREE.MathUtils.clamp(wanted - relative, -65 * STEP, 75 * STEP) * body.mass()), true);
    }
  }

  return {
    mesh, reset, reveal, beforeStep, inSight,
    get operator() { return operator; },
    get trainId() { return revealed ? trainId : null; },
    release(id) { if (operator === id) operator = null; },
    update() {
      if (!revealed) return;
      mesh.position.copy(body.translation());
      if (mesh.position.y < -4) {
        operator = null;
        trainId = null;
        reveal();
      }
    },
    shoot(hit, aim) {
      if (!revealed || hit?.handle !== collider.handle) return;
      detach();
      velocity.copy(aim).multiplyScalar(3.4);
      velocity.y = Math.max(0.55, velocity.y);
      body.applyImpulse(velocity, true);
    },
    push(vector) {
      detach();
      body.applyImpulse(vector, true);
    },
    receive(state) {
      revealed = mesh.visible = state.opened === 7;
      operator = state.operator;
      trainId = state.trainId;
      mesh.position.fromArray(state.atm);
    },
    draw() {
      if (!host && trainId !== null) mesh.position.copy(mountPosition());
      const player = players[operator];
      cable.visible = Boolean(player && revealed);
      if (!cable.visible) return;
      origin.copy(player.motion.current).y += 0.37;
      if (operator === slot) {
        origin.x -= Math.cos(player.yaw) * 0.3;
        origin.z -= Math.sin(player.yaw) * 0.3;
      }
      cable.updatePoints((t) => t ? mesh.position : origin);
    },
    dispose() {
      if (body) world.removeRigidBody(body);
      shotObjects.delete(mesh);
      scene.remove(mesh, cable);
      for (const object of [mesh, screen, cable]) {
        object.geometry.dispose();
        object.material.dispose();
      }
    },
  };
}
