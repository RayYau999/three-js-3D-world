import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { STEP } from './physics.js';
import { MATCH_SIZE, teamForSlot } from './teams.js';
import { platformPoint } from './skyline.js';
import { grenadeForce, GRENADE_FUSE, GRENADE_RADIUS, launchGrenade } from './grenades.js';
import { createAtm } from './atm.js';
import { EDGE, STEP as BLOCK } from './city.js';

export const HEIST_COOLDOWN = 20;
const MAX_GRENADES = MATCH_SIZE * 2;
const DEPOSIT_TIME = 8;
const UNLOCK_TIME = 8;
const SUPPLIES = [[-72, -72], [72, -72], [-72, 72], [72, 72], [0, -144], [0, 144]];
const ROCKET_SPEED = 66;
const WIN_SCORE = 3;
const INTERACT_RANGE = 2.4;
const BEAM_HEIGHT = 120;
const CRATE_COLOR = '#4cff77';
const CASH_COLOR = '#ff3946';
const FIXED = RAPIER.QueryFilterFlags.ONLY_FIXED;
const DOWN = new THREE.Vector3(0, -1, 0);
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const COURSES = [
  { name: 'Old Quarter', boxes: [[-96, -52], [96, -52], [22, 96]], atm: [0, 18], routes: 'Marlow Avenue / station rooftops' },
  { name: 'Civic Center', boxes: [[-94, -165], [22, -52], [166, -165]], station: 0, routes: 'Belford Street / Civic Center bridge' },
  { name: 'Ironworks', boxes: [[-165, 95], [96, 122]], atm: [-72, 136], stationCrate: 3,
    routes: 'Foundry Street / Ironworks train' },
];
const isVector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const near = (a, b) => a.distanceToSquared(b) <= INTERACT_RANGE ** 2;

export function validHeistState(state) {
  return state && Number.isSafeInteger(state.round) && state.round >= 0 && state.round < 6 &&
    Number.isInteger(state.opened) && state.opened >= 0 && state.opened <= 7 &&
    (state.carrier === null || Number.isInteger(state.carrier) && state.carrier >= 0 && state.carrier < MATCH_SIZE) &&
    (state.operator === null || Number.isInteger(state.operator) && state.operator >= 0 && state.operator < MATCH_SIZE) &&
    (state.trainId === null || Number.isInteger(state.trainId) && state.trainId >= 0 && state.trainId < 4) &&
    (state.winner === null || state.winner === 0 || state.winner === 1) &&
    (state.notice === null || Number.isInteger(state.notice) && state.notice >= 0 && state.notice < MATCH_SIZE * 2) &&
    (state.cash === null || isVector(state.cash)) && isVector(state.atm) &&
    Number.isFinite(state.deposit) && state.deposit >= 0 && state.deposit <= DEPOSIT_TIME &&
    Number.isInteger(state.supplies) && state.supplies >= 0 && state.supplies < 2 ** SUPPLIES.length &&
    Array.isArray(state.rockets) && state.rockets.length <= SUPPLIES.length && state.rockets.every(isVector) &&
    Array.isArray(state.grenades) && state.grenades.length <= MAX_GRENADES && state.grenades.every(isVector);
}

function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color(color) }, time: { value: 0 } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 beamUv;
      void main() {
        beamUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 tint;
      uniform float time;
      varying vec2 beamUv;
      void main() {
        float fade = 1.0 - smoothstep(0.62, 1.0, beamUv.y);
        float pulse = 0.63 + 0.09 * sin((beamUv.y * 5.5 - time * 1.5) * 6.283185);
        gl_FragColor = vec4(tint, fade * pulse);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createHeist({ host, scene, world, city, spawn, players, slot, skytrain, shotObjects, onScore, onDamage, onNotice, onBlast }) {
  const ground = spawn.y - 1.07;
  const material = (color, emissive = 0) => new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.6 });
  const crateMaterial = material(0xbf7938);
  const openMaterial = material(0x473c32);
  const cashMaterial = material(0x92e790, 0x346830);
  const grenadeMaterial = material(0x779956, 0x19240e);
  const crateGeometry = new THREE.BoxGeometry(1.45, 0.85, 1.12);
  const cashGeometry = new THREE.BoxGeometry(0.62, 0.28, 0.45);
  const grenadeGeometry = new THREE.SphereGeometry(0.17, 10, 8);
  const blastGeometry = new THREE.SphereGeometry(1, 16, 12);
  const crates = Array.from({ length: 3 }, () => new THREE.Mesh(crateGeometry, crateMaterial));
  const cash = new THREE.Mesh(cashGeometry, cashMaterial);
  const beamGeometry = new THREE.CylinderGeometry(0.36, 0.76, BEAM_HEIGHT, 12, 1, true);
  const greenBeam = beamMaterial(CRATE_COLOR);
  const redBeam = beamMaterial(CASH_COLOR);
  const crateBeams = crates.map((_, index) => {
    const beam = new THREE.Mesh(beamGeometry, greenBeam);
    beam.name = `Cash Heist crate beam ${index + 1}`;
    return beam;
  });
  const cashBeam = new THREE.Mesh(beamGeometry, redBeam);
  cashBeam.name = 'Cash Heist cash beam';
  const bank = createAtm({ host, scene, world, skytrain, players, slot, shotObjects });
  const atm = bank.mesh;
  const grenadeViews = Array.from({ length: MAX_GRENADES }, () => new THREE.Mesh(grenadeGeometry, grenadeMaterial));
  const supplyMaterial = material(0x155e71, 0x083642), stripeMaterial = material(0xffca55, 0xc68200);
  const supplyGeometry = new THREE.BoxGeometry(1.1, 0.78, 0.9), stripeGeometry = new THREE.BoxGeometry(0.22, 0.8, 0.92);
  const supplies = SUPPLIES.map(([x, z]) => {
    const mesh = new THREE.Mesh(supplyGeometry, supplyMaterial);
    mesh.add(new THREE.Mesh(stripeGeometry, stripeMaterial));
    mesh.position.set(x + 3, ground + 0.4, z + 3);
    mesh.visible = false;
    return mesh;
  });
  const rocketGeometry = new THREE.SphereGeometry(0.18, 8, 6);
  const rocketViews = supplies.map(() => new THREE.Mesh(rocketGeometry, stripeMaterial));
  const rockets = [];
  let elapsed = 0, supplyMask = 0, deployed = false;
  scene.add(...supplies, ...rocketViews);
  for (const mesh of rocketViews) mesh.visible = false;
  scene.add(...crates, ...crateBeams, cash, cashBeam, ...grenadeViews);
  for (const prop of [...crates, cash]) shotObjects.add(prop);
  const capsule = new RAPIER.Capsule(0.6, 0.43);
  const delta = new THREE.Vector3();
  const center = new THREE.Vector3();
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
    if (course.station !== undefined) atmStart.copy(platformPoint(course.station, 6.05, -6, 0.98));
    else atmStart.set(course.atm[0], ground + 0.98, course.atm[1]);
    if (course.stationCrate !== undefined) crates[2].position.copy(platformPoint(course.stationCrate, -5.95, 5.5, 0.45));
  }

  function showObjects() {
    crates.forEach((mesh, index) => {
      const empty = (opened & (1 << index)) !== 0;
      mesh.visible = opened !== 7 && winner === null;
      mesh.material = empty ? openMaterial : crateMaterial;
      mesh.scale.y = empty ? 0.45 : 1;
      const beam = crateBeams[index];
      beam.visible = mesh.visible && !empty;
      beam.position.set(mesh.position.x, ground + BEAM_HEIGHT / 2, mesh.position.z);
    });
    if (opened !== 7 || winner !== null) cashBeam.visible = false;
  }

  function clearLooseCash() {
    if (cashBody) world.removeRigidBody(cashBody);
    cashBody = null;
  }

  function resetRound() {
    for (const player of players) if (player) player.unlock = 0;
    opened = 0;
    loadedCrate = Math.floor(Math.random() * crates.length);
    carrier = null;
    deposit = 0;
    cash.visible = false;
    clearLooseCash();
    layout();
    bank.reset(atmStart);
    showObjects();
  }

  function announce(id) {
    notice = id;
    const team = teamForSlot(id % MATCH_SIZE);
    if (id < MATCH_SIZE) onNotice('Cash found', `${team} Team has the cash. ${bank.trainId === null ? 'ATM is active.' : 'ATM on the SkyTrain roof!'}`);
    else onNotice(`${team} Team ${winner === null ? 'banked the cash' : 'wins!'}`, winner === null ? 'Three new crates are ready.' : 'The team reached three deposits.');
  }

  function context(player) {
    if (!player?.health || winner !== null || bank.operator === player.id) return '';
    const position = player.motion.current;
    if (carrier === player.id && near(position, atm.position)) return 'deposit';
    if (carrier === null && cash.visible && near(position, cash.position)) return 'pickup';
    if (opened !== 7 && crates.some((mesh, index) => !(opened & (1 << index)) && near(position, mesh.position))) return 'crate';
    if (supplies.some((mesh) => mesh.visible && near(position, mesh.position))) return 'supply';
    return '';
  }

  function interact(player) {
    const action = context(player);
    if (action !== 'crate' || !player.input.interact) player.unlock = 0;
    if (action === 'supply' && player.interactTap) {
      const index = supplies.findIndex((mesh) => mesh.visible && near(player.motion.current, mesh.position));
      const armor = player.health <= 100 && (player.rockets > 0 || Math.random() < 0.5);
      if (armor) player.health += 100;
      else player.rockets++;
      setSupplies(supplyMask & ~(1 << index));
    } else if (action === 'pickup' && player.interactTap) {
      clearLooseCash();
      carrier = player.id;
    } else if (action === 'crate' && player.input.interact) {
      const index = crates.findIndex((mesh, index) => !(opened & (1 << index)) && near(player.motion.current, mesh.position));
      if (player.unlockIndex !== index) player.unlock = 0;
      player.unlockIndex = index;
      player.unlock += STEP;
      if (player.unlock < UNLOCK_TIME - 1e-8) return;
      for (const other of players) if (other && (index === loadedCrate || other.unlockIndex === index)) other.unlock = 0;
      if (index === loadedCrate) {
        opened = 7;
        carrier = player.id;
        bank.reveal();
        announce(player.id);
      } else opened |= 1 << index;
      showObjects();
    }
  }

  function dropCash(player) {
    player.unlock = 0;
    bank.release(player.id);
    if (carrier !== player.id) return;
    carrier = null;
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
      const radius = i < 96 ? 120 + 80 * Math.random() : 100 * Math.random();
      center.set(position.x + Math.cos(angle) * radius, 74, position.z + Math.sin(angle) * radius);
      if (Math.max(Math.abs(center.x), Math.abs(center.z)) > EDGE || city.blocked(center.x, center.z, 0.7)) continue;
      const street = (v) => Math.abs(v - Math.round(v / BLOCK) * BLOCK);
      if (Math.min(street(center.x), street(center.z)) > 7) continue;
      const hit = world.castRay(new RAPIER.Ray(center, DOWN), 76, true, FIXED);
      if (!hit) continue;
      center.y += spawn.y - ground - hit.timeOfImpact;
      if (Math.abs(center.y - spawn.y) > 0.3) continue;
      if (!world.intersectionWithShape(center, IDENTITY, capsule)) return center;
    }
    return fallback;
  }

  function cashLocation() {
    if (carrier !== null) return players[carrier]?.motion.current;
    return cash.visible ? cash.position : null;
  }

  function throwGrenade(player, aim) {
    if (player.grenadeCooldown > 0 || grenades.length >= MAX_GRENADES) return;
    player.grenadeCooldown = HEIST_COOLDOWN;
    grenades.push({ body: launchGrenade(world, player.motion, aim, player.eye), owner: player.id, fuse: GRENADE_FUSE });
  }

  function blast(position, owner, rocket = false) {
    function push(point, strength, apply) {
      const force = grenadeForce(world, position, point, delta);
      if (force > 0) apply(delta.multiplyScalar(force * strength * (rocket ? 1.65 : 1)));
      return force;
    }
    for (const player of players) {
      if (!player?.health) continue;
      const force = push(player.motion.current, 17, (vector) => player.motion.push(vector));
      if (force > 0 && player.protection <= 0 && (owner % 2 !== player.id % 2 || owner === player.id)) {
        onDamage(player, Math.ceil((rocket ? 125 : 48) * force));
      }
    }
    if (atm.visible) push(atm.position, 48, bank.push);
    if (cashBody) push(cashBody.translation(), 9, (vector) => cashBody.applyImpulse(vector, true));
    if (rocket) for (const { body } of grenades) push(body.translation(), 3, (v) => body.applyImpulse(v, true));
    onBlast(position);
  }

  function showBlast(position) {
    const mesh = new THREE.Mesh(blastGeometry, new THREE.MeshBasicMaterial({ color: 0xffac58,
      transparent: true, opacity: 0.55, depthWrite: false, wireframe: true }));
    mesh.position.fromArray(position);
    scene.add(mesh);
    blasts.push({ mesh, age: 0 });
  }

  function setSupplies(mask) {
    if (mask && !deployed) {
      deployed = true;
      onNotice('Street supplies', 'Gold + markers · E for armor or rockets');
    }
    supplyMask = mask;
    supplies.forEach((mesh, i) => { mesh.visible = Boolean(mask & (1 << i)); });
  }

  function updateRockets() {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const { position, direction, shooter } = rockets[i];
      const travel = ROCKET_SPEED * STEP;
      const hit = world.castRay(new RAPIER.Ray(position, direction), travel, true, undefined, undefined,
        undefined, undefined, (c) => players[shooter.id] !== shooter || !shooter.motion.ownsCollider(c));
      position.addScaledVector(direction, hit ? Math.max(0, hit.timeOfImpact - 0.04) : travel);
      if (!hit && (rockets[i].life -= STEP) > 0) continue;
      rockets.splice(i, 1);
      if (winner === null) blast(position, shooter.id, true);
    }
    rocketViews.forEach((mesh, i) => {
      mesh.visible = Boolean(rockets[i]);
      if (mesh.visible) mesh.position.copy(rockets[i].position);
    });
  }

  function step(started = true) {
    if (started && !deployed && winner === null) {
      elapsed += STEP;
      if (elapsed >= 60 - 1e-8) setSupplies(2 ** supplies.length - 1);
    }
    updateRockets();
    bank.update();
    for (const player of players) {
      if (!player?.health) continue;
      player.grenadeCooldown = Math.max(0, player.grenadeCooldown - STEP);
      if (winner === null && !player.towPress) interact(player);
      else player.unlock = 0;
      if (winner === null && !player.towPress && player.grenadeTap) throwGrenade(player, player.input.view);
      player.interactTap = player.grenadeTap = false;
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
    if (player?.input.interact && !player.towPress && context(player) === 'deposit') {
      deposit += STEP;
      if (deposit >= DEPOSIT_TIME - 1e-8) {
        if (onScore(player) >= WIN_SCORE) winner = player.id % 2;
        if (winner === null) {
          round++;
          resetRound();
        } else {
          bank.release(bank.operator);
          carrier = null;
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
    context, step, dropCash, respawnNear, shootAtm: bank.shoot, showBlast,
    launch(shooter, direction) {
      const position = shooter.motion.current.clone();
      position.y += shooter.eye;
      rockets.push({ position, direction: direction.clone(), shooter, life: 3 });
    },
    tryTow(player) { return winner === null && bank.tryTow(player); },
    prepare() { if (winner === null) bank.beforeStep(); },
    get towing() { return bank.operator === slot; },
    get trainId() { return bank.trainId; },
    get course() { return COURSES[round % COURSES.length]; },
    get result() { return winner === null ? null : teamForSlot(winner); },
    get banking() {
      if (deposit <= 0 || carrier === null) return null;
      return { team: teamForSlot(carrier), progress: deposit / DEPOSIT_TIME, left: DEPOSIT_TIME - deposit };
    },
    get finished() { return winner !== null; },
    get markers() {
      const positions = [];
      if (opened !== 7) crates.forEach((mesh, index) => {
        if (!(opened & (1 << index))) positions.push({ position: mesh.position, label: String(index + 1), color: CRATE_COLOR });
      });
      if (atm.visible) positions.push({ position: atm.position, label: 'A', color: '#8dedff' });
      const tracked = cashLocation();
      if (tracked) positions.push({ position: tracked, label: '$', color: CASH_COLOR });
      for (const mesh of supplies) if (mesh.visible) positions.push({ position: mesh.position, label: '+', color: '#ffca55' });
      return positions;
    },
    get instruction() {
      if (winner !== null) return `${teamForSlot(winner)} Team wins · first to 3 deposits`;
      if (opened !== 7) return 'Search the green beams · hold E for 8s';
      if (carrier === slot) return bank.trainId !== null ? 'Bank on the SkyTrain roof · hold E for 8s' : 'Take the cash to the ATM · hold E for 8 seconds';
      if (carrier === null) return 'Cash dropped · press E to pick it up';
      return carrier % 2 === slot % 2 ? 'Escort your cash carrier to the ATM' : 'Stop the opposing cash carrier';
    },
    get hint() {
      if (bank.operator === slot) return 'Towing ATM · walk or sprint · release RMB to drop';
      const player = players[slot];
      const action = context(player);
      if (action === 'deposit') return `Hold E to deposit · ${deposit.toFixed(1)} / ${DEPOSIT_TIME}s`;
      if (action === 'crate') return `Hold E to unlock · ${player.unlock.toFixed(1)} / ${UNLOCK_TIME}s`;
      if (action === 'supply') return 'E · Collect armor or rocket';
      if (action === 'pickup') return 'E · Pick up cash';
      if (player?.input?.view && bank.operator === null && bank.inSight(player, player.input.view)) return player.weapon === 2 ? 'Hold RMB · Tow ATM' : '2 · Equip grapple to tow';
      return '';
    },
    snapshot() {
      return { round, opened, carrier, deposit, winner, notice, supplies: supplyMask, rockets: rockets.map((r) => r.position.toArray()),
        atm: atm.position.toArray(), operator: bank.operator, trainId: bank.trainId,
        cash: cashBody ? cash.position.toArray() : null, grenades: grenades.map(({ body }) => new THREE.Vector3().copy(body.translation()).toArray()) };
    },
    receive(state) {
      const notify = round !== state.round || notice !== state.notice;
      if (round !== state.round) {
        round = state.round;
        layout();
      }
      ({ opened, carrier, deposit, winner, notice } = state);
      bank.receive(state);
      if (supplyMask !== state.supplies) setSupplies(state.supplies);
      rocketViews.forEach((mesh, i) => {
        mesh.visible = Boolean(state.rockets[i]);
        if (mesh.visible) mesh.position.fromArray(state.rockets[i]);
      });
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
      bank.draw();
      const tracked = cashLocation();
      cashBeam.visible = Boolean(tracked);
      if (tracked) cashBeam.position.set(tracked.x, ground + BEAM_HEIGHT / 2, tracked.z);
      greenBeam.uniforms.time.value += dt;
      redBeam.uniforms.time.value += dt;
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
      bank.dispose();
      scene.remove(...supplies, ...rocketViews);
      for (const resource of [supplyMaterial, stripeMaterial, supplyGeometry, stripeGeometry, rocketGeometry]) resource.dispose();
      for (const { body } of grenades) world.removeRigidBody(body);
      for (const { mesh } of blasts) {
        mesh.removeFromParent();
        mesh.material.dispose();
      }
      scene.remove(...crates, ...crateBeams, cash, cashBeam, ...grenadeViews);
      for (const prop of [...crates, cash]) shotObjects.delete(prop);
      for (const geometry of [crateGeometry, beamGeometry, cashGeometry, grenadeGeometry, blastGeometry]) geometry.dispose();
      for (const surface of [crateMaterial, openMaterial, greenBeam, redBeam, cashMaterial, grenadeMaterial]) surface.dispose();
    },
  };
}
