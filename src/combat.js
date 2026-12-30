import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';
import { outbreakHit } from './outbreak.js';
import { STEP as BLOCK_SIZE, STREETS } from './city.js';
const GROUND_LEVEL = 0.14;

export const FIRE_INTERVAL = 1 / 12;
export const SHOT_RANGE = 135;
const BOLT_SPEED = 24;
const BOLT_DAMAGE = 18;
const DRONE_HP = 12;
export const MAGAZINE_SIZE = 50;
export const RELOAD_TIME = 1.45;
const SUPPLY_RESPAWN = 35;
export const STARTING_ROUNDS = 300;
const AMMO_PACK = 100;
const MEDKIT_HP = 35;
export const PERSON_DAMAGE = { head: 55, body: 34, legs: 17 };
export const canReload = (ammo, reserve) => ammo < MAGAZINE_SIZE && reserve > 0;
export const reloadAmount = (ammo, reserve) => Math.min(MAGAZINE_SIZE - ammo, reserve);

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

  const primary = new THREE.Group(), scope = new THREE.Group(), grapple = new THREE.Group(), launcher = new THREE.Group();
  primary.add(...rifle.children);
  rifle.add(primary, grapple, launcher);
  primary.add(scope);
  function barrel(parent, material, radius, length, y, z) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), material);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, y, z);
    parent.add(tube);
  }
  barrel(scope, frame, 0.074, 0.34, 0.14, -0.13);
  barrel(scope, indicator, 0.052, 0.012, 0.14, 0.04);
  barrel(scope, frame, 0.028, 0.48, 0.048, -0.77);
  barrel(launcher, frame, 0.116, 0.85, 0, -0.26);
  for (const z of [0.09, -0.54]) barrel(launcher, orange, 0.12, 0.054, 0, z);
  box(launcher, casing, [0.07, 0.07, 0.1], [0, 0.13, -0.32]);
  barrel(grapple, casing, 0.091, 0.36, 0, -0.09);
  barrel(grapple, indicator, 0.096, 0.035, 0, -0.04);
  for (const side of [-1, 1]) {
    box(grapple, orange, [0.04, 0.055, 0.3], [side * 0.095, 0, -0.29]);
    box(grapple, frame, [0.05, 0.055, 0.14], [side * 0.073, 0, -0.48]).rotation.y = side * 0.48;
  }

  let stride = 0;
  return {
    scene, camera,
    pose(dt, runSpeed, grounded, slide, kick, firing, reload = 0, weapon = 1, sniper = false) {
      primary.visible = weapon === 1;
      scope.visible = sniper;
      grapple.visible = weapon === 2;
      launcher.visible = weapon === 3;
      flash.position.z = sniper ? -1.02 : -0.59;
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
  const supplies = [];
  const pickups = [];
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
  const shellGeometry = new THREE.IcosahedronGeometry(0.66, 1);
  const ringGeometry = new THREE.TorusGeometry(0.74, 0.065, 6, 24);
  const sensorGeometry = new THREE.SphereGeometry(0.23, 12, 8);
  const pickupCase = new THREE.BoxGeometry(0.72, 0.32, 0.54);
  const pickupStripe = new THREE.BoxGeometry(0.3, 0.025, 0.08);
  const pickupTrim = new THREE.MeshBasicMaterial({ color: 0xfff3db });
  const ammoCase = new THREE.MeshStandardMaterial({ color: 0x87964e, emissive: 0x413d0d });
  const medCase = new THREE.MeshStandardMaterial({ color: 0xb62242, emissive: 0x4c0a1a });
  let limitedAmmo = false;
  let reserve = Infinity;
  let dronesEnabled = true;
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
  let supplyEpoch = 0;
  let nextPickup = 0;

  function addDrone(x, y, z, range = 18) {
    const model = new THREE.Group();
    model.userData.noBulletMark = true;
    const shell = new THREE.Mesh(shellGeometry, armor);
    shell.castShadow = true;
    const ring = new THREE.Mesh(ringGeometry, metal);
    ring.rotation.x = Math.PI / 2;
    const sensor = new THREE.Mesh(sensorGeometry, eye);
    sensor.position.z = 0.54;
    model.add(shell, ring, sensor);
    model.position.set(x, y, z);
    const bar = createHealthBar(true);
    scene.add(model, bar);
    movement.surfaces.moving.add(model);
    drones.push({ model, bar, origin: model.position.clone(), hp: DRONE_HP, fireIn: 0.5, range });
  }

  function addCrate(x, y, z, size, supply = false, replica = false) {
    const group = new THREE.Group();
    if (supply) group.name = 'Supply crate';
    const shell = box(group, crateMaterial, [size, size, size]);
    shell.castShadow = shell.receiveShadow = true;
    box(group, metal, [size * 1.006, size * 0.15, size * 1.006], [0, size * 0.29, 0]);
    box(group, metal, [size * 1.006, size * 0.15, size * 1.006], [0, -size * 0.29, 0]);
    group.position.set(x, y, z);
    const bar = createHealthBar();
    scene.add(group, bar);
    movement.surfaces.moving.add(group);
    const body = replica ? null : world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(true));
    if (body) world.createCollider(RAPIER.ColliderDesc.cuboid(size / 2, size / 2, size / 2).setFriction(0.65).setMass(size * 2), body);
    const crate = { group, body, bar, size, hp: 5, respawn: 0, origin: group.position.clone(), supply };
    (supply ? supplies : crates).push(crate);
    return crate;
  }

  // One patrol per road segment in each direction, including the four outer roads.
  for (let i = 0; i < STREETS.length; i++) {
    for (let j = 0; j < STREETS.length - 1; j++) {
      const side = (i + j) % 2 ? -1 : 1;
      const mid = STREETS[j] + BLOCK_SIZE / 2;
      // Give players a safe start near the garage.
      const garage = STREETS[i] === 0 && STREETS[j] === 0;
      addDrone(STREETS[i] + side * 4, 4.8, garage ? 19 : mid, 20);
      addDrone(mid, 5.5, STREETS[i] - side * 4, 20);
    }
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
    // Cars have separate shot hitboxes; the train's rendered shell handles windows.
    const hit = movement.shotHit(origin, direction, SHOT_RANGE, (collider) => !collider.parent()?.isKinematic());
    const colliderDistance = hit?.timeOfImpact ?? SHOT_RANGE;
    const surface = options.impacts?.trace(origin, direction, Math.min(SHOT_RANGE, colliderDistance + 0.65));
    let distance = Math.min(colliderDistance, surface?.distance ?? SHOT_RANGE);
    let target = null;
    ray.set(origin, direction);
    for (const drone of drones) {
      if (!dronesEnabled || drone.hp === 0) continue;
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
      const scale = candidate.model.root.scale.y;
      const personHit = candidate.giant ? outbreakHit(ray, candidate, distance) :
        characterHit(ray, candidate.x, baseY, candidate.z, 1.8 * scale, distance, scale);
      if (!personHit) continue;
      person = candidate;
      zone = personHit.zone;
      distance = personHit.distance;
    }
    const vehicleHit = findVehicleHit(ray, distance, surface);
    if (vehicleHit) distance = vehicleHit.distance;
    impact.copy(origin).addScaledVector(direction, distance);
    if (vehicleHit) {
      if (surface?.root === vehicleHit.vehicle.model.root) options.impacts?.hit(surface);
      onVehicleHit(vehicleHit.vehicle);
      hitFlash = 0.18;
    } else if (person) {
      if (onPersonHit(person, zone === 'neck' ? 150 : PERSON_DAMAGE[zone], direction, zone) !== false) hitFlash = 0.18;
    } else if (target) {
      damageDrone(target, 1);
      hitFlash = 0.18;
    } else {
      if (surface) options.impacts?.hit(surface);
      const body = colliderDistance <= distance + 0.15 ? hit?.collider.parent() : null;
      if (body?.isDynamic()) {
        const crate = (limitedAmmo ? supplies : crates).find((entry) => entry.body.handle === body.handle);
        if (crate) damageCrate(crate);
        if (!crate || crate.hp > 0) {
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

  function damageDrone(drone, amount) {
    drone.hp = Math.max(0, drone.hp - amount);
    drone.model.visible = dronesEnabled && drone.hp > 0;
  }

  function damageCrate(crate) {
    if (--crate.hp > 0) return;
    const position = crate.body.translation();
    crate.respawn = crate.supply ? SUPPLY_RESPAWN : 8;
    crate.body.setEnabled(false);
    crate.group.visible = false;
    if (!crate.supply) return;
    const medical = (options.random ?? Math.random)() < 0.2;
    const floor = movement.shotHit(position, new THREE.Vector3(0, -1, 0), 150);
    const base = floor ? position.y - floor.timeOfImpact + 0.25 : GROUND_LEVEL + 0.25;
    makePickup(++nextPickup, medical, position, base);
  }

  function makePickup(id, medical, position, base) {
    const mesh = new THREE.Mesh(pickupCase, medical ? medCase : ammoCase);
    mesh.name = medical ? 'Medkit' : 'Ammo pickup';
    const stripe = new THREE.Mesh(pickupStripe, pickupTrim);
    stripe.position.set(0, 0.17, medical ? 0 : -0.09);
    const second = stripe.clone();
    if (medical) second.rotation.y = Math.PI / 2;
    else second.position.z = 0.09;
    mesh.add(stripe, second);
    mesh.position.copy(position);
    scene.add(mesh);
    movement.surfaces.shotObjects?.add(mesh);
    const pickup = { id, mesh, medical, base, angle: 0, life: SUPPLY_RESPAWN };
    pickups.push(pickup);
    return pickup;
  }

  function removePickup(index) {
    const { mesh } = pickups[index];
    movement.surfaces.shotObjects?.delete(mesh);
    mesh.removeFromParent();
    pickups.splice(index, 1);
  }

  function updateSupplies(dt, onFoot, team = null) {
    for (const crate of limitedAmmo || team ? supplies : crates) {
      if (crate.hp === 0 && (crate.respawn -= dt) <= 0) resetCrate(crate);
    }
    for (let i = pickups.length - 1; i >= 0; i--) {
      const pickup = pickups[i];
      const { mesh, medical, base } = pickup;
      pickup.life -= dt;
      pickup.angle += dt * 2.8;
      mesh.rotation.y += dt * 1.65;
      mesh.position.y += (base + Math.sin(pickup.angle) * 0.09 - mesh.position.y) * Math.min(1, dt * 12);
      const amount = medical ? MEDKIT_HP : AMMO_PACK;
      const close = (position) => mesh.position.distanceToSquared(position) < 1.85 ** 2;
      let collected;
      if (team) collected = team.players.some((player) => player && close(player.motion.current) && team.collect(player, medical, amount));
      else if (onFoot && close(movement.current) && (!medical || options.healPlayer(amount))) {
        if (!medical) reserve += AMMO_PACK;
        options.onPickup(medical, amount);
        collected = true;
      }
      if (collected || pickup.life <= 0) removePickup(i);
    }
  }

  function nearbySupply(position = movement.current) {
    return supplies.find((crate) => crate.hp > 0 && position.distanceToSquared(crate.body?.translation() ?? crate.group.position) < 2.35 ** 2);
  }

  function clearSupplies() {
    for (const { group, body, bar } of supplies) {
      movement.surfaces.moving.delete(group);
      if (body) world.removeRigidBody(body);
      scene.remove(group, bar);
      group.traverse((object) => { if (!object.userData.impactEffect) object.geometry?.dispose(); });
    }
    supplies.length = 0;
    while (pickups.length) removePickup(pickups.length - 1);
  }

  function drawCrates(camera, list, showBars) {
    for (const { group, body, bar, size, hp } of list) {
      if (body) {
        group.position.copy(body.translation());
        group.quaternion.copy(body.rotation());
      }
      const { x, y, z } = group.position;
      drawHealthBar(bar, camera, x, y + size * 0.82, z, showBars ? hp : 0, 5);
    }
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
        const loaded = reloadAmount(ammo, reserve);
        ammo += loaded;
        reserve -= loaded;
      }
    }

    if (dronesEnabled) updateDrones(dt);
    if (firing && cooldown <= 1e-6 && !reloading) {
      if (ammo > 0) {
        fire(origin, direction, right);
        ammo--;
        cooldown = FIRE_INTERVAL;
      } else {
        onEmpty();
        reload();
        cooldown = 0.22;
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
    if (reloading || !canReload(ammo, reserve)) return;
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
    reserve = limitedAmmo ? STARTING_ROUNDS - MAGAZINE_SIZE : Infinity;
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
        drone.hp = DRONE_HP;
        drone.model.visible = dronesEnabled;
        drone.model.position.copy(drone.origin);
      }
      for (const crate of crates) resetCrate(crate);
    }
  }

  return {
    step, reset, reload, updateSupplies,
    damageDrones(amount, inBlast) {
      if (!dronesEnabled) return;
      for (const drone of drones) {
        if (drone.hp > 0 && inBlast(drone.model.position)) damageDrone(drone, amount);
      }
    },
    nearbySupply,
    openNearbySupply(position) {
      const crate = nearbySupply(position);
      if (!crate?.body) return false;
      crate.hp = 1;
      damageCrate(crate);
      return true;
    },
    shootSupply(collider, direction, point) {
      const body = collider?.parent();
      const crate = body && supplies.find((entry) => entry.body?.handle === body.handle);
      if (!crate) return false;
      damageCrate(crate);
      if (crate.hp > 0) body.applyImpulseAtPoint(delta.copy(direction).multiplyScalar(4.8), point, true);
      return true;
    },
    setSupplyPoints(points) {
      clearSupplies();
      supplyEpoch++;
      for (const { x, y = GROUND_LEVEL, z } of points) addCrate(x, y + 0.73, z, 1.32, true);
    },
    supplyState() {
      return { epoch: supplyEpoch, crates: supplies.map(({ body, hp }) => {
        const { x, y, z } = body.translation();
        const { x: qx, y: qy, z: qz, w } = body.rotation();
        return [x, y, z, qx, qy, qz, w, hp];
      }), pickups: pickups.map(({ id, medical, mesh }) => [id, Number(medical), ...mesh.position.toArray(), mesh.rotation.y]) };
    },
    syncSupplies({ epoch, crates: states, pickups: drops }) {
      if (supplyEpoch !== epoch || supplies.length !== states.length) {
        clearSupplies();
        supplyEpoch = epoch;
        for (const [x, y, z] of states) addCrate(x, y, z, 1.32, true, true);
      }
      states.forEach(([x, y, z, qx, qy, qz, w, hp], i) => {
        const crate = supplies[i];
        crate.hp = hp;
        crate.group.visible = hp > 0;
        crate.group.position.set(x, y, z);
        crate.group.quaternion.set(qx, qy, qz, w);
      });
      const incoming = new Set();
      for (const [id, medical, x, y, z, angle] of drops) {
        const pickup = pickups.find((existing) => existing.id === id) ?? makePickup(id, Boolean(medical), { x, y, z }, y);
        pickup.mesh.position.set(x, y, z);
        pickup.mesh.rotation.y = angle;
        incoming.add(id);
      }
      for (let i = pickups.length - 1; i >= 0; i--) if (!incoming.has(pickups[i].id)) removePickup(i);
    },
    drawSupplies(camera, showBars) { drawCrates(camera, supplies, showBars); },
    get ammo() { return ammo; },
    get reserve() { return reserve; },
    get magazine() { return MAGAZINE_SIZE; },
    get reloading() { return reloading; },
    get reloadProgress() { return reloading ? 1 - Math.max(0, reloadTimer) / RELOAD_TIME : 0; },
    setActive(active, enableDrones = active, survival = false) {
      limitedAmmo = survival;
      if (!limitedAmmo) reserve = Infinity;
      dronesEnabled = active && enableDrones;
      for (const { model, bar, hp } of drones) {
        model.visible = dronesEnabled && hp > 0;
        bar.visible = false;
      }
      for (const { group, body, bar, hp } of crates) {
        group.visible = active && !survival && hp > 0;
        body.setEnabled(group.visible);
        bar.visible = false;
      }
    },
    draw(camera, showBars) {
      drawCrates(camera, limitedAmmo ? supplies : crates, showBars);
      for (const { model, bar, hp } of drones) {
        const { x, y, z } = model.position;
        drawHealthBar(bar, camera, x, y + 1.17, z, showBars && dronesEnabled ? hp : 0, DRONE_HP);
      }
    },
    get health() { return health; },
    get standingDrones() { return dronesEnabled ? drones.filter(({ hp }) => hp > 0).length : 0; },
    get kick() { return kick; },
    get muzzleFlash() { return muzzleFlash > 0; },
    get hitFlash() { return hitFlash > 0; },
    get hurtFlash() { return hurtFlash / 0.27; },
  };
}
