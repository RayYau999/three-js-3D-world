import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';
const GROUND_LEVEL = 0.14;

export const FIRE_INTERVAL = 1 / 12;
export const SHOT_RANGE = 135;
const BOLT_SPEED = 24;
const BOLT_DAMAGE = 18;
export const MAGAZINE_SIZE = 50;
export const RELOAD_TIME = 1.45;
const PERSON_DAMAGE = { head: 55, body: 34, legs: 17 };

function box(parent, material, size, position = [0, 0, 0]) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

export function createRifle() {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe2f3ff, 0x51415b, 2.4));
  const light = new THREE.DirectionalLight(0xffdfb4, 2.1);
  light.position.set(-1, 2, -1);
  scene.add(light);
  const camera = new THREE.PerspectiveCamera(57, 1, 0.04, 4);
  const rifle = new THREE.Group();
  rifle.position.set(0.245, -0.26, -0.54);
  scene.add(rifle);
  const casing = new THREE.MeshStandardMaterial({ color: 0x778d9a, roughness: 0.55, metalness: 0.25 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x192731, roughness: 0.63 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xb96a38, roughness: 0.7 });
  const indicator = new THREE.MeshBasicMaterial({ color: 0x64ffd9 });
  box(rifle, casing, [0.13, 0.135, 0.43], [0, 0, -0.07]);
  box(rifle, frame, [0.103, 0.08, 0.26], [0, 0.045, -0.32]);
  box(rifle, orange, [0.13, 0.075, 0.18], [0, -0.032, -0.30]);
  box(rifle, frame, [0.064, 0.067, 0.14], [0, 0.048, -0.49]);
  box(rifle, frame, [0.092, 0.21, 0.10], [0, -0.13, -0.04]).rotation.x = -0.17;
  box(rifle, frame, [0.10, 0.028, 0.17], [0, 0.087, -0.09]);
  box(rifle, frame, [0.068, 0.055, 0.039], [0, 0.11, -0.13]);
  box(rifle, indicator, [0.037, 0.016, 0.012], [0, 0.115, -0.105]);
  box(rifle, indicator, [0.045, 0.016, 0.016], [0, 0.087, -0.299]);
  const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.072), new THREE.MeshBasicMaterial({ color: 0xffd18a, toneMapped: false }));
  flash.position.set(0, 0.048, -0.59);
  flash.scale.set(0.54, 0.54, 2);
  flash.visible = false;
  rifle.add(flash);

  let stride = 0;
  return {
    scene, camera,
    pose(dt, runSpeed, grounded, slide, kick, firing, reload = 0) {
      stride += dt * Math.min(17, runSpeed * 1.3);
      const bob = grounded ? Math.min(0.023, runSpeed * 0.0025) : 0;
      const dip = reload > 0 ? Math.sin(reload * Math.PI) : 0;
      const y = (slide ? -0.35 : -0.26) - dip * 0.17;
      rifle.position.x = 0.245 + Math.sin(stride * 0.5) * bob;
      rifle.position.y = THREE.MathUtils.damp(rifle.position.y, y + Math.cos(stride) * bob, 18, dt);
      rifle.position.z = -0.54 + kick;
      rifle.rotation.x = kick * 1.15 - 0.06 - dip * 0.5;
      rifle.rotation.z = dip * 0.46;
      flash.visible = firing && reload === 0;
    },
  };
}

export function createCombat(scene, world, movement, options = {}) {
  const onHurt = options.onHurt || (() => {});
  const onShot = options.onShot || (() => {});
  const onReload = options.onReload || (() => {});
  const onEmpty = options.onEmpty || (() => {});
  const getPeople = options.getPeople || (() => []);
  const onPersonHit = options.onPersonHit || (() => {});
  const findVehicleHit = options.findVehicleHit || (() => null);
  const onVehicleHit = options.onVehicleHit || (() => {});
  const drones = [];
  const crates = [];
  const bolts = [];
  const tracers = [];
  const muzzle = new THREE.Vector3();
  const ray = new THREE.Ray();
  const intersection = new THREE.Vector3();
  const impact = new THREE.Vector3();
  const player = new THREE.Sphere(new THREE.Vector3(), 0.75);
  const sphere = new THREE.Sphere(new THREE.Vector3(), 0.81);
  const aim = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const stopped = { x: 0, y: 0, z: 0 };
  const armor = new THREE.MeshStandardMaterial({ color: 0x994242, roughness: 0.68 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x303a47, roughness: 0.66 });
  const eye = new THREE.MeshBasicMaterial({ color: 0xff735c, toneMapped: false });
  const shotMaterial = new THREE.LineBasicMaterial({ color: 0xffdb9b, toneMapped: false });
  const boltGeometry = new THREE.SphereGeometry(0.16, 8, 6);
  const crateMaterial = new THREE.MeshStandardMaterial({ color: 0xb4763f, roughness: 0.72 });
  let time = 0;
  let cooldown = 0;
  let ammo = MAGAZINE_SIZE;
  let reloading = false;
  let reloadTimer = 0;
  let health = 100;
  let kick = 0;
  let muzzleFlash = 0;
  let hitFlash = 0;
  let hurtFlash = 0;

  function addDrone(x, y, z, range = 18) {
    const model = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 1), armor);
    shell.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.065, 6, 24), metal);
    ring.rotation.x = Math.PI / 2;
    const sensor = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 8), eye);
    sensor.position.z = 0.54;
    model.add(shell, ring, sensor);
    model.position.set(x, y, z);
    const bar = createHealthBar(true);
    scene.add(model, bar);
    drones.push({ model, bar, origin: model.position.clone(), hp: 6, fireIn: 0.5, range });
  }

  function addCrate(x, y, z, size) {
    const group = new THREE.Group();
    const shell = box(group, crateMaterial, [size, size, size]);
    shell.castShadow = shell.receiveShadow = true;
    box(group, metal, [size * 1.006, size * 0.15, size * 1.006], [0, size * 0.29, 0]);
    box(group, metal, [size * 1.006, size * 0.15, size * 1.006], [0, -size * 0.29, 0]);
    group.position.set(x, y, z);
    const bar = createHealthBar();
    scene.add(group, bar);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.cuboid(size / 2, size / 2, size / 2).setFriction(0.65).setMass(size * 2), body);
    crates.push({ group, body, bar, size, hp: 5, respawn: 0, origin: group.position.clone() });
  }

  // Drones patrol the avenue north of the spawn (a short walk from the garage).
  addDrone(0, 5.0, 6, 18);
  addDrone(6, 4.4, -16, 18);
  addDrone(-6, 4.6, -34, 18);
  addDrone(5, 4.6, -56, 18);
  addDrone(0, 5.2, -78, 18);
  addDrone(-5, 4.4, 96, 18);
  for (const [x, z] of [[-5, 65], [6, 124], [-6, -105], [5, -131], [-144, 48], [-96, 4],
    [72, 39], [101, -72], [144, -104], [144, 113], [23, 144], [-72, 160]]) {
    addDrone(x, 4.8, z, 22);
  }
  // Dynamic crates scattered along the avenue.
  addCrate(4.5, GROUND_LEVEL + 0.78, 32, 1.45);
  addCrate(-4.2, GROUND_LEVEL + 0.66, 24, 1.2);
  addCrate(3.5, GROUND_LEVEL + 0.72, 12, 1.3);
  addCrate(-5.5, GROUND_LEVEL + 0.78, -8, 1.4);
  addCrate(5, GROUND_LEVEL + 0.83, -24, 1.5);
  addCrate(6, GROUND_LEVEL + 0.72, 56, 1.25);
  addCrate(-4.5, GROUND_LEVEL + 0.83, 40, 1.35);
  addCrate(2.5, GROUND_LEVEL + 0.72, 66, 1.3);

  function fire(origin, direction, right) {
    // Cars have separate shot hitboxes, so their movement colliders cannot mask weapon damage.
    const hit = movement.shotHit(origin, direction, SHOT_RANGE, (collider) => !collider.parent()?.isKinematic());
    let distance = hit?.timeOfImpact ?? SHOT_RANGE;
    let target = null;
    ray.set(origin, direction);
    for (const drone of drones) {
      if (drone.hp === 0) continue;
      sphere.radius = 0.81;
      sphere.center.copy(drone.model.position);
      if (!ray.intersectSphere(sphere, intersection)) continue;
      const at = origin.distanceTo(intersection);
      if (at >= distance) continue;
      target = drone;
      distance = at;
    }
    let person = null;
    let zone;
    for (const candidate of getPeople()) {
      if (!candidate || candidate.hp <= 0) continue;
      const baseY = candidate.model?.root?.position?.y ?? 0;
      const personHit = characterHit(ray, candidate.x, baseY, candidate.z, 1.8, distance);
      if (!personHit) continue;
      person = candidate;
      zone = personHit.zone;
      distance = personHit.distance;
    }
    const vehicleHit = findVehicleHit(ray, distance);
    if (vehicleHit) distance = vehicleHit.distance;
    impact.copy(origin).addScaledVector(direction, distance);
    if (vehicleHit) {
      onVehicleHit(vehicleHit.vehicle);
      hitFlash = 0.18;
    } else if (person) {
      onPersonHit(person, PERSON_DAMAGE[zone], direction, zone);
      hitFlash = 0.18;
    } else if (target) {
      target.hp--;
      target.model.visible = target.hp > 0;
      hitFlash = 0.18;
    } else if (hit) {
      const body = hit.collider.parent();
      if (body?.isDynamic()) {
        const crate = crates.find((entry) => entry.body.handle === body.handle);
        if (crate && --crate.hp === 0) {
          crate.respawn = 8;
          body.setEnabled(false);
          crate.group.visible = false;
        } else {
          body.applyImpulseAtPoint(delta.copy(direction).multiplyScalar(4.8), impact, true);
        }
        hitFlash = 0.12;
      }
    }
    muzzle.copy(origin).addScaledVector(right, 0.21).addScaledVector(direction, Math.min(0.62, distance * 0.65));
    muzzle.y -= 0.18;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([muzzle, impact]), shotMaterial);
    scene.add(line);
    tracers.push({ line, life: 0.047 });
    kick = Math.min(0.12, kick + 0.07);
    muzzleFlash = 0.036;
    onShot();
  }

  function updateDrones(dt) {
    for (let index = 0; index < drones.length; index++) {
      const drone = drones[index];
      if (drone.hp === 0) continue;
      const { model, origin } = drone;
      model.position.set(origin.x + Math.sin(time * 1.1 + index) * 1.1,
        origin.y + Math.sin(time * 2.3 + index) * 0.28, origin.z + Math.sin(time * 0.65 + index) * 0.8);
      drone.fireIn = Math.max(0, drone.fireIn - dt);
      const distance = model.position.distanceTo(player.center);
      if (distance > drone.range || !movement.lineClear(model.position, player.center)) {
        model.rotation.y += dt;
        drone.fireIn = Math.max(drone.fireIn, 0.43);
        continue;
      }
      model.lookAt(player.center);
      if (drone.fireIn > 0) continue;
      drone.fireIn = 1.38;
      aim.subVectors(player.center, model.position).normalize();
      const mesh = new THREE.Mesh(boltGeometry, eye);
      mesh.position.copy(model.position).addScaledVector(aim, 0.74);
      scene.add(mesh);
      bolts.push({ mesh, direction: aim.clone(), life: 2 });
    }
  }

  function updateBolts(dt) {
    for (let index = bolts.length - 1; index >= 0; index--) {
      const bolt = bolts[index];
      const { mesh, direction } = bolt;
      const travel = BOLT_SPEED * dt;
      const wall = movement.shotHit(mesh.position, direction, travel);
      const hitsPlayer = player.containsPoint(mesh.position) || (
        ray.set(mesh.position, direction).intersectSphere(player, intersection) &&
        mesh.position.distanceTo(intersection) <= (wall?.timeOfImpact ?? travel)
      );
      bolt.life -= dt;
      if (hitsPlayer) {
        health = Math.max(0, health - BOLT_DAMAGE);
        hurtFlash = 0.27;
        onHurt(BOLT_DAMAGE);
      }
      if (hitsPlayer || wall || bolt.life <= 0) {
        mesh.removeFromParent();
        bolts.splice(index, 1);
      } else {
        mesh.position.addScaledVector(direction, travel);
      }
    }
  }

  function step(dt, origin, direction, right, firing) {
    time += dt;
    player.center.copy(movement.current).y += 0.1;
    kick = THREE.MathUtils.damp(kick, 0, 18, dt);
    muzzleFlash = Math.max(0, muzzleFlash - dt);
    hitFlash = Math.max(0, hitFlash - dt);
    hurtFlash = Math.max(0, hurtFlash - dt);
    cooldown = Math.max(0, cooldown - dt);
    if (reloading) {
      reloadTimer -= dt;
      if (reloadTimer <= 0) {
        reloading = false;
        reloadTimer = 0;
        ammo = MAGAZINE_SIZE;
      }
    }

    updateDrones(dt);
    for (const crate of crates) {
      if (crate.hp === 0 && (crate.respawn -= dt) <= 0) resetCrate(crate);
    }
    if (firing && cooldown <= 1e-6 && !reloading) {
      if (ammo > 0) {
        fire(origin, direction, right);
        ammo--;
        cooldown = FIRE_INTERVAL;
      } else {
        onEmpty();
        reload();
      }
    }
    updateBolts(dt);
    for (let index = tracers.length - 1; index >= 0; index--) {
      const tracer = tracers[index];
      tracer.life -= dt;
      if (tracer.life > 0) continue;
      tracer.line.removeFromParent();
      tracer.line.geometry.dispose();
      tracers.splice(index, 1);
    }
  }

  function reload() {
    if (reloading || ammo === MAGAZINE_SIZE) return;
    reloading = true;
    reloadTimer = RELOAD_TIME;
    onReload();
  }

  function resetCrate(crate) {
    const { body, origin, group } = crate;
    crate.hp = 5;
    crate.respawn = 0;
    group.visible = true;
    body.setEnabled(true);
    body.setTranslation(origin, true);
    body.setRotation(identity, true);
    body.setLinvel(stopped, true);
    body.setAngvel(stopped, true);
  }

  function reset(restart) {
    health = 100;
    cooldown = kick = muzzleFlash = hitFlash = hurtFlash = 0;
    ammo = MAGAZINE_SIZE;
    reloading = false;
    reloadTimer = 0;
    for (const { mesh } of bolts) mesh.removeFromParent();
    bolts.length = 0;
    for (const { line } of tracers) {
      line.removeFromParent();
      line.geometry.dispose();
    }
    tracers.length = 0;
    for (const drone of drones) drone.fireIn = 0.65;
    if (restart) {
      time = 0;
      for (const drone of drones) {
        drone.hp = 6;
        drone.model.visible = true;
        drone.model.position.copy(drone.origin);
      }
      for (const crate of crates) resetCrate(crate);
    }
  }

  return {
    step, reset, reload,
    get ammo() { return ammo; },
    get magazine() { return MAGAZINE_SIZE; },
    get reloading() { return reloading; },
    get reloadProgress() { return reloading ? 1 - Math.max(0, reloadTimer) / RELOAD_TIME : 0; },
    setActive(active) {
      for (const { model, bar, hp } of drones) {
        model.visible = active && hp > 0;
        bar.visible = false;
      }
      for (const { group, body, bar, hp } of crates) {
        group.visible = active && hp > 0;
        body.setEnabled(group.visible);
        bar.visible = false;
      }
    },
    draw(camera, showBars) {
      for (const { group, body, bar, size, hp } of crates) {
        group.position.copy(body.translation());
        group.quaternion.copy(body.rotation());
        const { x, y, z } = group.position;
        drawHealthBar(bar, camera, x, y + size * 0.82, z, showBars ? hp : 0, 5);
      }
      for (const { model, bar, hp } of drones) {
        const { x, y, z } = model.position;
        drawHealthBar(bar, camera, x, y + 1.17, z, showBars ? hp : 0, 6);
      }
    },
    get health() { return health; },
    get standingDrones() { return drones.filter(({ hp }) => hp > 0).length; },
    get kick() { return kick; },
    get muzzleFlash() { return muzzleFlash > 0; },
    get hitFlash() { return hitFlash > 0; },
    get hurtFlash() { return hurtFlash / 0.27; },
  };
}
