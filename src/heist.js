import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { STEP } from './physics.js';
import { MATCH_SIZE, teamForSlot } from './teams.js';
import { platformPoint } from './skyline.js';
import { grenadeForce, GRENADE_COOLDOWN, GRENADE_FUSE, GRENADE_RADIUS, launchGrenade } from './grenades.js';

const DEPOSIT_TIME = 8;
const WIN_SCORE = 3;
const INTERACT_RANGE = 2.4;
const TRACK_INTERVAL = 3;
const FIXED = RAPIER.QueryFilterFlags.ONLY_FIXED;
const DOWN = new THREE.Vector3(0, -1, 0);
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const COURSES = [
  { boxes: [[-22, -21], [22, -21], [22, 21]], atm: [0, 18] },
  { boxes: [[-22, 25], [22, 30], [-22, -30]], atm: [18, 0] },
  { boxes: [[-51, -24], [51, -24], [51, 24]], atm: [-18, 0] },
];
const isVector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const near = (a, b) => a.distanceToSquared(b) <= INTERACT_RANGE ** 2;

export function validHeistState(state) {
  return state && Number.isSafeInteger(state.round) && state.round >= 0 && state.round < 6 &&
    Number.isInteger(state.opened) && state.opened >= 0 && state.opened <= 7 &&
    (state.carrier === null || Number.isInteger(state.carrier) && state.carrier >= 0 && state.carrier < MATCH_SIZE) &&
    (state.winner === null || state.winner === 0 || state.winner === 1) &&
    (state.notice === null || Number.isInteger(state.notice) && state.notice >= 0 && state.notice < MATCH_SIZE * 2) &&
    (state.cash === null || isVector(state.cash)) && (state.ping === null || isVector(state.ping)) && isVector(state.atm) &&
    Number.isFinite(state.deposit) && state.deposit >= 0 && state.deposit <= DEPOSIT_TIME &&
    Array.isArray(state.grenades) && state.grenades.length <= MATCH_SIZE && state.grenades.every(isVector);
}

export function createHeist({ host, scene, world, city, spawn, players, slot, onScore, onDamage, onNotice, onBlast }) {
  const ground = spawn.y - 1.07;
  const material = (color, emissive = 0) => new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.6 });
  const crateMaterial = material(0xbf7938);
  const openMaterial = material(0x473c32);
  const cashMaterial = material(0x92e790, 0x346830);
  const atmMaterial = material(0x385063);
  const screenMaterial = material(0x8dedff, 0x397f8f);
  const grenadeMaterial = material(0x779956, 0x19240e);
  const crateGeometry = new THREE.BoxGeometry(1.45, 0.85, 1.12);
  const cashGeometry = new THREE.BoxGeometry(0.62, 0.28, 0.45);
  const atmGeometry = new THREE.BoxGeometry(1.15, 1.95, 0.95);
  const screenGeometry = new THREE.BoxGeometry(0.77, 0.39, 0.05);
  const grenadeGeometry = new THREE.SphereGeometry(0.17, 10, 8);
  const blastGeometry = new THREE.SphereGeometry(1, 16, 12);
  const crates = Array.from({ length: 3 }, () => new THREE.Mesh(crateGeometry, crateMaterial));
  const cash = new THREE.Mesh(cashGeometry, cashMaterial);
  const atm = new THREE.Mesh(atmGeometry, atmMaterial);
  const screen = new THREE.Mesh(screenGeometry, screenMaterial);
  screen.position.set(0, 0.43, 0.48);
  atm.add(screen);
  const grenadeViews = Array.from({ length: MATCH_SIZE }, () => new THREE.Mesh(grenadeGeometry, grenadeMaterial));
  scene.add(...crates, cash, atm, ...grenadeViews);

  const atmBody = host ? world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().lockRotations()
    .setLinearDamping(1.35).setCcdEnabled(true)) : null;
  const atmCollider = host ? world.createCollider(RAPIER.ColliderDesc.cuboid(0.575, 0.975, 0.475)
    .setMass(3).setFriction(0.25), atmBody) : null;
  const capsule = new RAPIER.Capsule(0.6, 0.43);
  const delta = new THREE.Vector3();
  const center = new THREE.Vector3();
  const impulse = new THREE.Vector3();
  const grenades = [];
  const blasts = [];
  const atmStart = new THREE.Vector3();
  let cashBody = null;
  let round = 0;
  let opened = 0;
  let loadedCrate = 0;
  let carrier = null;
  let deposit = 0;
  let winner = null;
  let notice = null;
  let ping = null;
  let pingTime = 0;

  function resetAtm() {
    atm.position.copy(atmStart);
    atmBody?.setTranslation(atmStart, true);
    atmBody?.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  function layout() {
    const course = COURSES[round % COURSES.length];
    const roofs = city.blocks.filter((b) => b.h >= 7 && b.h <= 26 && b.w >= 12 && b.d >= 10);
    const chosen = new Set();
    for (const [index, [x, z]] of course.boxes.entries()) {
      let best = null;
      let nearest = Infinity;
      for (const roof of roofs) {
        const distance = (roof.x - x) ** 2 + (roof.z - z) ** 2;
        if (distance >= nearest || chosen.has(roof)) continue;
        nearest = distance;
        best = roof;
      }
      if (best) {
        chosen.add(best);
        crates[index].position.set(best.x - best.w * 0.19, best.h + 0.5, best.z + best.d * 0.15);
      } else crates[index].position.set(x, ground + 0.43, z);
    }
    if (round % COURSES.length === 1) atmStart.copy(platformPoint(2, 6.05, -6, 0.98));
    else atmStart.set(course.atm[0], ground + 0.98, course.atm[1]);
    if (round % COURSES.length === 2) crates[2].position.copy(platformPoint(2, -5.95, 5.5, 0.45));
  }

  function showObjects() {
    crates.forEach((mesh, index) => {
      const empty = (opened & (1 << index)) !== 0;
      mesh.visible = opened !== 7 && winner === null;
      mesh.material = empty ? openMaterial : crateMaterial;
      mesh.scale.y = empty ? 0.45 : 1;
    });
    atm.visible = opened === 7 || winner !== null;
  }

  function clearLooseCash() {
    if (cashBody) world.removeRigidBody(cashBody);
    cashBody = null;
  }

  function resetRound() {
    opened = 0;
    loadedCrate = Math.floor(Math.random() * crates.length);
    carrier = null;
    deposit = 0;
    ping = null;
    cash.visible = false;
    clearLooseCash();
    layout();
    resetAtm();
    atmBody?.setEnabled(false);
    showObjects();
  }

  function announce(id) {
    notice = id;
    const team = teamForSlot(id % MATCH_SIZE);
    if (id < MATCH_SIZE) onNotice('Cash found', `${team} Team has the cash. The ATM is now active.`);
    else onNotice(`${team} Team ${winner === null ? 'banked the cash' : 'wins!'}`, winner === null ? 'Three new crates are ready.' : 'The team reached three deposits.');
  }

  function context(player) {
    if (!player || winner !== null) return '';
    const position = player.motion.current;
    if (carrier === player.id && near(position, atm.position)) return 'deposit';
    if (carrier === null && cash.visible && near(position, cash.position)) return 'pickup';
    if (opened !== 7 && crates.some((mesh, index) => !(opened & (1 << index)) && near(position, mesh.position))) return 'crate';
    return '';
  }

  function interact(player) {
    const action = context(player);
    if (action === 'pickup') {
      clearLooseCash();
      carrier = player.id;
      pingTime = 0;
    } else if (action === 'crate') {
      const index = crates.findIndex((mesh, index) => !(opened & (1 << index)) && near(player.motion.current, mesh.position));
      if (index === loadedCrate) {
        opened = 7;
        carrier = player.id;
        pingTime = 0;
        atmBody.setEnabled(true);
        announce(player.id);
      } else opened |= 1 << index;
      showObjects();
    }
  }

  function dropCash(player) {
    if (carrier !== player.id) return;
    carrier = null;
    ping = null;
    deposit = 0;
    cash.position.copy(player.motion.current);
    if (cash.position.y < ground) cash.position.copy(atmStart);
    cash.visible = true;
    cashBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...cash.position.toArray())
      .lockRotations().setLinearDamping(1.8).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.31, 0.14, 0.225).setMass(1).setFriction(0.75), cashBody);
  }

  function respawnNear(position, fallback) {
    for (let i = 0; i < 144; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = i < 96 ? 35 + 15 * Math.random() : 35 * Math.random();
      center.set(position.x + Math.cos(angle) * radius, 74, position.z + Math.sin(angle) * radius);
      if (city.blocked(center.x, center.z, 0.7)) continue;
      const hit = world.castRay(new RAPIER.Ray(center, DOWN), 76, true, FIXED);
      if (!hit) continue;
      center.y += spawn.y - ground - hit.timeOfImpact;
      if (!world.intersectionWithShape(center, IDENTITY, capsule)) return center;
    }
    return fallback;
  }

  function shootAtm(collider, direction) {
    if (atm.visible && collider && collider.handle === atmCollider.handle) {
      impulse.copy(direction).multiplyScalar(3.4);
      impulse.y = Math.max(0.55, impulse.y);
      atmBody.applyImpulse(impulse, true);
    }
  }

  function throwGrenade(player, aim) {
    if (player.grenadeCooldown > 0 || grenades.length >= MATCH_SIZE) return;
    player.grenadeCooldown = GRENADE_COOLDOWN;
    grenades.push({ body: launchGrenade(world, player.motion, aim, player.eye), owner: player.id, fuse: GRENADE_FUSE });
  }

  function blast(position, owner) {
    function push(point, strength, apply) {
      const force = grenadeForce(world, position, point, delta);
      if (force > 0) apply(delta.multiplyScalar(force * strength));
      return force;
    }
    for (const player of players) {
      if (!player) continue;
      const force = push(player.motion.current, 17, (vector) => player.motion.push(vector));
      if (force > 0 && player.protection <= 0 && (owner % 2 !== player.id % 2 || owner === player.id)) {
        onDamage(player, Math.ceil(48 * force));
      }
    }
    if (atm.visible) push(atmBody.translation(), 48, (vector) => atmBody.applyImpulse(vector, true));
    if (cashBody) push(cashBody.translation(), 9, (vector) => cashBody.applyImpulse(vector, true));
    onBlast(position);
  }

  function showBlast(position) {
    const mesh = new THREE.Mesh(blastGeometry, new THREE.MeshBasicMaterial({ color: 0xffac58,
      transparent: true, opacity: 0.55, depthWrite: false, wireframe: true }));
    mesh.position.fromArray(position);
    scene.add(mesh);
    blasts.push({ mesh, age: 0 });
  }

  function step() {
    for (const player of players) {
      if (!player) continue;
      player.grenadeCooldown = Math.max(0, player.grenadeCooldown - STEP);
      if (winner === null && player.interactTap) interact(player);
      if (winner === null && player.grenadeTap) throwGrenade(player, player.input.view);
      player.interactTap = player.grenadeTap = false;
    }
    if (atm.visible) {
      atm.position.copy(atmBody.translation());
      if (atm.position.y < ground - 4) resetAtm();
    }
    if (cashBody) {
      cash.position.copy(cashBody.translation());
      if (cash.position.y < ground - 4) {
        cashBody.setTranslation(atmStart, true);
        cashBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
        cash.position.copy(atmStart);
      }
    }
    for (let index = grenades.length - 1; index >= 0; index--) {
      const grenade = grenades[index];
      if ((grenade.fuse -= STEP) > 0) continue;
      const position = new THREE.Vector3().copy(grenade.body.translation());
      world.removeRigidBody(grenade.body);
      grenades.splice(index, 1);
      if (winner === null) blast(position, grenade.owner);
    }
    const player = players[carrier];
    if (player && (pingTime -= STEP) <= 0) {
      ping = player.motion.current.toArray();
      pingTime = TRACK_INTERVAL;
    }
    if (player?.input.interact && context(player) === 'deposit') {
      deposit += STEP;
      if (deposit >= DEPOSIT_TIME - 1e-8) {
        if (onScore(player) >= WIN_SCORE) winner = player.id % 2;
        if (winner === null) {
          round++;
          resetRound();
        } else {
          carrier = null;
          ping = null;
          cash.visible = false;
          deposit = 0;
          showObjects();
        }
        announce(player.id + MATCH_SIZE);
      }
    } else deposit = 0;
    grenadeViews.forEach((mesh, index) => {
      mesh.visible = Boolean(grenades[index]);
      if (mesh.visible) mesh.position.copy(grenades[index].body.translation());
    });
  }

  resetRound();
  grenadeViews.forEach((mesh) => { mesh.visible = false; });
  return {
    context, step, dropCash, respawnNear, shootAtm, showBlast,
    get finished() { return winner !== null; },
    get markers() {
      const positions = [];
      if (opened !== 7) crates.forEach((mesh, index) => {
        if (!(opened & (1 << index))) positions.push({ position: mesh.position, label: String(index + 1), color: '#ffbf6e' });
      });
      if (atm.visible) positions.push({ position: atm.position, label: 'A', color: '#8dedff' });
      const opposingCarrier = carrier !== null && carrier % 2 !== slot % 2;
      if (opposingCarrier && ping) positions.push({ position: new THREE.Vector3().fromArray(ping), label: '$', color: '#a8ed84' });
      else if (!opposingCarrier && (cash.visible || carrier !== null)) positions.push({ position: cash.position, label: '$', color: '#a8ed84' });
      return positions;
    },
    get instruction() {
      if (winner !== null) return `${teamForSlot(winner)} Team wins · first to 3 deposits`;
      if (opened !== 7) return 'Search three marked crates · E to open';
      if (carrier === slot) return 'Take the cash to the ATM · hold E for 8 seconds';
      if (carrier === null) return 'Cash dropped · press E to pick it up';
      return carrier % 2 === slot % 2 ? 'Escort your cash carrier to the ATM' : 'Stop the opposing cash carrier';
    },
    get hint() {
      const action = context(players[slot]);
      if (action === 'deposit') return `Hold E to deposit · ${deposit.toFixed(1)} / ${DEPOSIT_TIME}s`;
      if (action === 'crate') return 'E · Open crate';
      if (action === 'pickup') return 'E · Pick up cash';
      return '';
    },
    snapshot() {
      return { round, opened, carrier, deposit, winner, notice, ping, atm: atm.position.toArray(),
        cash: cashBody ? cash.position.toArray() : null, grenades: grenades.map(({ body }) => new THREE.Vector3().copy(body.translation()).toArray()) };
    },
    receive(state) {
      const notify = round !== state.round || notice !== state.notice;
      if (round !== state.round) {
        round = state.round;
        layout();
      }
      ({ opened, carrier, deposit, winner, notice, ping } = state);
      atm.position.fromArray(state.atm);
      cash.visible = state.cash !== null;
      if (cash.visible) cash.position.fromArray(state.cash);
      grenadeViews.forEach((mesh, index) => {
        mesh.visible = Boolean(state.grenades[index]);
        if (mesh.visible) mesh.position.fromArray(state.grenades[index]);
      });
      showObjects();
      if (notify && notice !== null) announce(notice);
    },
    draw(dt) {
      if (carrier !== null && players[carrier]) {
        cash.position.copy(players[carrier].motion.current).y += 1.42;
        cash.visible = carrier !== slot;
      }
      cash.rotation.y += dt * 2;
      for (let i = blasts.length - 1; i >= 0; i--) {
        const effect = blasts[i];
        effect.age += dt;
        effect.mesh.scale.setScalar(0.35 + GRENADE_RADIUS * effect.age / 0.42);
        effect.mesh.material.opacity = 0.55 * (1 - effect.age / 0.42);
        if (effect.age >= 0.42) {
          effect.mesh.removeFromParent();
          effect.mesh.material.dispose();
          blasts.splice(i, 1);
        }
      }
    },
    dispose() {
      clearLooseCash();
      if (atmBody) world.removeRigidBody(atmBody);
      for (const { body } of grenades) world.removeRigidBody(body);
      for (const { mesh } of blasts) {
        mesh.removeFromParent();
        mesh.material.dispose();
      }
      scene.remove(...crates, cash, atm, ...grenadeViews);
      for (const geometry of [crateGeometry, cashGeometry, atmGeometry, screenGeometry, grenadeGeometry, blastGeometry]) geometry.dispose();
      for (const surface of [crateMaterial, openMaterial, cashMaterial, atmMaterial, screenMaterial, grenadeMaterial]) surface.dispose();
    },
  };
}
