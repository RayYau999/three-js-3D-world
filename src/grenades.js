import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

export const GRENADE_COOLDOWN = 6;
export const GRENADE_FUSE = 1.65;
export const GRENADE_RADIUS = 8;
const FIXED = RAPIER.QueryFilterFlags.ONLY_FIXED;

export function launchGrenade(world, motion, aim, eye) {
  const origin = motion.current.clone();
  origin.y += Math.min(0.42, eye);
  if (!motion.shotHit(origin, aim, 0.85)) origin.addScaledVector(aim, 0.78);
  else origin.y += 0.25;
  const velocity = new THREE.Vector3().copy(aim).multiplyScalar(15);
  velocity.y += 5;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...origin.toArray())
    .setLinvel(...velocity.toArray()).setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.ball(0.17).setMass(0.25).setRestitution(0.55), body);
  return body;
}

export function grenadeForce(world, origin, target, direction) {
  const distance = direction.subVectors(target, origin).length();
  if (distance >= GRENADE_RADIUS) return 0;
  if (distance > 0.15 && world.castRay(new RAPIER.Ray(origin, direction.multiplyScalar(1 / distance)), distance - 0.12, false, FIXED)) return 0;
  direction.y = Math.max(0.23, direction.y);
  direction.normalize();
  return 1 - distance / GRENADE_RADIUS;
}

export function grenadeVolley(world, scene, limit) {
  const geometry = new THREE.SphereGeometry(0.17, 10, 8);
  const material = new THREE.MeshStandardMaterial({ color: 0x789653 });
  const meshes = Array.from({ length: limit }, () => new THREE.Mesh(geometry, material));
  const shots = [];
  const positions = [];
  for (const mesh of meshes) mesh.visible = false;
  scene.add(...meshes);
  function draw() {
    meshes.forEach((mesh, index) => {
      mesh.visible = Boolean(positions[index]);
      if (mesh.visible) mesh.position.fromArray(positions[index]);
    });
  }
  return {
    throw(player, direction) {
      if (player.grenadeCooldown > 0 || shots.length >= limit) return;
      player.grenadeCooldown = GRENADE_COOLDOWN;
      shots.push({ body: launchGrenade(world, player.motion, direction, player.eye), owner: player.id, fuse: GRENADE_FUSE });
    },
    update(dt, explode) {
      positions.length = 0;
      for (let index = shots.length - 1; index >= 0; index--) {
        const shot = shots[index];
        const position = new THREE.Vector3().copy(shot.body.translation());
        if ((shot.fuse -= dt) <= 0) {
          world.removeRigidBody(shot.body);
          shots.splice(index, 1);
          explode(position, shot.owner);
        } else positions.push(position.toArray());
      }
      draw();
    },
    snapshot() { return positions.slice(); },
    receive(incoming) {
      positions.splice(0, positions.length, ...incoming);
      draw();
    },
    dispose() {
      for (const { body } of shots) world.removeRigidBody(body);
      scene.remove(...meshes);
      geometry.dispose();
      material.dispose();
    },
  };
}
