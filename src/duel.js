import * as THREE from 'three';
import { createMovement, ROPE_HEIGHT, STEP } from './physics.js';
import { FIRE_INTERVAL, MAGAZINE_SIZE, RELOAD_TIME, SHOT_RANGE } from './combat.js';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';

export const MATCH_SIZE = 4;
// Invite slots alternate teams so the first guest always plays against the host.
export const TEAM_SPAWNS = [
  { x: 141.8, z: -164, yaw: Math.PI },
  { x: -74.2, z: 168, yaw: 0 },
  { x: 146.2, z: -164, yaw: Math.PI },
  { x: -69.8, z: 168, yaw: 0 },
];
export const teamForSlot = (slot) => slot % 2 === 0 ? 'Blue' : 'Red';

const DAMAGE = { head: 5, body: 3, legs: 1 };
const TARGET_HP = 4;
const MEDKIT_LIMIT = 24;
const TARGET_LOCATIONS = [[-4.8, 0.1, 10], [4.8, 2.4, 17], [-5.7, 0.8, 39], [6.5, 1.4, 50],
  [-2.7, 0.4, 66], [3.2, 1.3, 83], [5.1, 0.8, -9], [-4.7, 1.5, -25], [25, 0.25, 5], [-27, 0.25, -5],
  [140.2, 0.9, -153], [147.8, 0.4, -133], [75.7, 0.8, -112],
  [-75.8, 0.9, 155], [-68.2, 0.4, 133], [-3.6, 0.8, 112]];
const validNumber = (n, low, high) => Number.isFinite(n) && n >= low && n <= high;
const validSlot = (n) => Number.isInteger(n) && n >= 0 && n < MATCH_SIZE;
const validVector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

function validPlayer(player) {
  if (!player || !validVector(player.position) || !validVector(player.velocity)) return false;
  if (!validNumber(player.health, 0, 100) || !validNumber(player.ammo, 0, MAGAZINE_SIZE) ||
    !validNumber(player.reload, 0, RELOAD_TIME) || !Number.isSafeInteger(player.spawn) ||
    !Number.isSafeInteger(player.points) || !Number.isFinite(player.yaw)) return false;
  const cable = player.rope ?? player.hook;
  if (!cable) return true;
  if (!validVector(cable.anchor?.position) || (cable.anchor.surfaceNormal && !validVector(cable.anchor.surfaceNormal))) return false;
  return player.rope ? Number.isFinite(cable.length) && Number.isFinite(cable.tension) :
    validVector(cable.origin) && validNumber(cable.progress, 0, 1);
}

function cableState(motion) {
  const { rope, hook } = motion;
  const cable = rope ?? hook;
  if (!cable) return {};
  const anchor = { position: cable.anchor.position.toArray(), surfaceNormal: cable.anchor.surfaceNormal?.toArray() };
  return rope ? { rope: { anchor, length: rope.length, tension: rope.tension } } :
    { hook: { anchor, origin: cable.origin.toArray(), progress: cable.progress } };
}

function restoreCable(cable) {
  if (!cable) return null;
  return {
    ...cable,
    origin: cable.origin ? new THREE.Vector3().fromArray(cable.origin) : undefined,
    anchor: {
      position: new THREE.Vector3().fromArray(cable.anchor.position),
      surfaceNormal: cable.anchor.surfaceNormal ? new THREE.Vector3().fromArray(cable.anchor.surfaceNormal) : undefined,
    },
  };
}

export function createDuel({ role, slot, scene, world, movement, spawn, send, onShot, onHurt }) {
  const host = role === 'host';
  const starts = TEAM_SPAWNS.map(({ x, z }) => new THREE.Vector3(x, spawn.y, z));
  const players = Array(MATCH_SIZE).fill(null);
  const views = new Map();
  const score = [0, 0];
  const kitViews = new Map();
  let spawnVersion = 0;
  let nextKit = 0;
  let networkTime = 0;
  let kick = 0;
  let muzzleFlash = 0;
  let hitFlash = 0;
  let hurtFlash = 0;

  const armor = [0x4091ee, 0xf05e53].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.62 }));
  const dark = new THREE.MeshStandardMaterial({ color: 0x213340 });
  const visor = new THREE.MeshBasicMaterial({ color: 0xe9f9ff });
  const cableMaterial = new THREE.LineBasicMaterial({ color: 0xffc787 });
  const bodyParts = [
    [new THREE.BoxGeometry(0.68, 0.8, 0.46), null, 0, 0.255, 0],
    [new THREE.BoxGeometry(0.23, 0.85, 0.4), dark, -0.14, -0.57, 0],
    [new THREE.BoxGeometry(0.23, 0.85, 0.4), dark, 0.14, -0.57, 0],
    [new THREE.BoxGeometry(0.5, 0.37, 0.45), dark, 0, 0.84, 0],
    [new THREE.BoxGeometry(0.45, 0.105, 0.025), visor, 0, 0.88, -0.234],
    [new THREE.BoxGeometry(0.15, 0.14, 0.72), dark, 0.32, 0.17, -0.39],
  ];
  const tracerMaterial = new THREE.LineBasicMaterial({ color: 0xffd18a });
  const tracers = [];
  const targetGeometry = new THREE.IcosahedronGeometry(0.61, 1);
  const targetMaterial = new THREE.MeshStandardMaterial({ color: 0x58d9ba, emissive: 0x1e674e, metalness: 0.48 });
  const targets = TARGET_LOCATIONS.map(([x, y, z]) => {
    const mesh = new THREE.Mesh(targetGeometry, targetMaterial);
    const bar = createHealthBar();
    mesh.position.set(x, spawn.y + y, z);
    scene.add(mesh, bar);
    return { mesh, bar, hp: TARGET_HP, respawn: 0 };
  });
  const kitGeometry = new THREE.BoxGeometry(0.82, 0.3, 0.64);
  const crossGeometry = new THREE.BoxGeometry(0.43, 0.02, 0.12);
  const kitMaterial = new THREE.MeshStandardMaterial({ color: 0x9b3447, emissive: 0x3e101a });
  const crossMaterial = new THREE.MeshBasicMaterial({ color: 0xf6fff5 });
  const origin = new THREE.Vector3();
  const end = new THREE.Vector3();
  const ray = new THREE.Ray();
  const sphere = new THREE.Sphere(new THREE.Vector3(), 0.61);
  const intersection = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);

  function makePlayer(id) {
    if (!host) {
      const current = starts[id].clone();
      return { id, motion: { current, velocity: new THREE.Vector3() }, target: current.clone(),
        health: 100, points: 0, ammo: MAGAZINE_SIZE, reload: 0, yaw: TEAM_SPAWNS[id].yaw, spawn: -1 };
    }
    const motion = id === slot ? movement : createMovement(world, starts[id]);
    motion.reset(starts[id]);
    const yaw = TEAM_SPAWNS[id].yaw;
    return { id, motion, health: 100, points: 0, ammo: MAGAZINE_SIZE, reload: 0, cooldown: 0, yaw,
      spawn: ++spawnVersion, protection: 1.25, eye: 0.69, age: 0, firing: false, tap: false,
      input: { move: new THREE.Vector3(), view: new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)),
        slide: false, sprint: false, reel: false, feed: false }, right: new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)) };
  }

  players[slot] = makePlayer(slot);
  const local = players[slot];

  function createView(id) {
    const model = new THREE.Group();
    for (const [geometry, material, x, y, z] of bodyParts) {
      const mesh = new THREE.Mesh(geometry, material ?? armor[id % 2]);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      model.add(mesh);
    }
    const bar = createHealthBar(id % 2 !== slot % 2);
    const ropePoints = new THREE.BufferAttribute(new Float32Array(6), 3);
    const geometry = new THREE.BufferGeometry().setAttribute('position', ropePoints);
    const cable = new THREE.Line(geometry, cableMaterial);
    cable.frustumCulled = false;
    scene.add(model, bar, cable);
    const view = { model, bar, cable, ropePoints, spawn: -1 };
    views.set(id, view);
    return view;
  }

  function removePlayer(id) {
    if (id === slot) return;
    if (host) players[id]?.motion.remove();
    players[id] = null;
    const view = views.get(id);
    if (view) {
      scene.remove(view.model, view.bar, view.cable);
      view.cable.geometry.dispose();
      views.delete(id);
    }
  }

  function drawShot(packet) {
    const mine = packet.shooter === slot;
    if (mine) {
      kick = Math.min(0.12, kick + 0.07);
      muzzleFlash = 0.038;
      if (packet.hit) hitFlash = 0.16;
    } else if (packet.victim === slot) {
      hurtFlash = 0.24;
      onHurt();
    }
    onShot(mine);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3().fromArray(packet.start), new THREE.Vector3().fromArray(packet.end),
    ]), tracerMaterial);
    tracers.push({ line, life: 0.075 });
    scene.add(line);
  }

  function fire(shooter, direction, right) {
    origin.copy(shooter.motion.current).y += shooter.eye;
    const others = players.filter((player) => player && player !== shooter);
    const impact = shooter.motion.shotHit(origin, direction, SHOT_RANGE,
      (collider) => !others.some(({ motion }) => motion.ownsCollider(collider)));
    let range = impact?.timeOfImpact ?? SHOT_RANGE;
    ray.set(origin, direction);
    let victim = null;
    let zone;
    for (const player of others) {
      const { current, height } = player.motion;
      const hit = characterHit(ray, current.x, current.y - height / 2, current.z, height, range);
      if (!hit) continue;
      range = hit.distance;
      victim = player;
      zone = hit.zone;
    }
    let targetHit = null;
    for (const target of targets) {
      if (target.hp === 0) continue;
      sphere.center.copy(target.mesh.position);
      if (!ray.intersectSphere(sphere, intersection)) continue;
      const distance = origin.distanceTo(intersection);
      if (distance >= range) continue;
      targetHit = target;
      victim = null;
      range = distance;
    }
    if (victim && (victim.id % 2 === shooter.id % 2 || victim.protection > 0)) victim = null;
    end.copy(origin).addScaledVector(direction, range);
    origin.addScaledVector(right, 0.22).addScaledVector(direction, Math.min(0.55, range * 0.5)).y -= 0.17;
    const packet = { type: 'shot', shooter: shooter.id, victim: victim?.id ?? null,
      start: origin.toArray(), end: end.toArray(), hit: Boolean(victim || targetHit) };
    drawShot(packet);
    send(packet);
    if (targetHit) {
      if (--targetHit.hp === 0) targetHit.respawn = 3;
      shooter.points++;
      score[shooter.id % 2]++;
    } else if (victim) {
      victim.points -= 5;
      score[victim.id % 2] -= 5;
      victim.health -= DAMAGE[zone];
      if (victim.health <= 0) respawn(victim, true);
    }
  }

  function respawn(player, drop = false) {
    const { motion } = player;
    if (drop) {
      if (kitViews.size >= MEDKIT_LIMIT) removeKit(kitViews.keys().next().value);
      const kit = addKit(++nextKit);
      kit.mesh.position.copy(motion.current);
      const floor = motion.shotHit(motion.current, down, 150);
      kit.floor = floor ? motion.current.y - floor.timeOfImpact + 0.22 : spawn.y - 0.8;
    }
    motion.reset(starts[player.id]);
    Object.assign(player, { health: 100, ammo: MAGAZINE_SIZE, reload: 0, cooldown: FIRE_INTERVAL,
      protection: 1.25, spawn: ++spawnVersion, tap: false });
  }

  function addKit(id) {
    const mesh = new THREE.Mesh(kitGeometry, kitMaterial);
    const cross = new THREE.Mesh(crossGeometry, crossMaterial);
    cross.position.y = 0.16;
    const upright = cross.clone();
    upright.rotation.y = Math.PI / 2;
    mesh.add(cross, upright);
    scene.add(mesh);
    const kit = { mesh, life: 35, floor: 0 };
    kitViews.set(id, kit);
    return kit;
  }

  function removeKit(id) {
    kitViews.get(id).mesh.removeFromParent();
    kitViews.delete(id);
  }

  function updatePickups() {
    for (const [id, kit] of kitViews) {
      kit.life -= STEP;
      const { position } = kit.mesh;
      position.y = Math.max(kit.floor, position.y - 5 * STEP);
      if (kit.life <= 0) {
        removeKit(id);
        continue;
      }
      const player = players.find((p) => p && p.health < 100 && p.motion.current.distanceToSquared(position) < 1.65 ** 2);
      if (player) {
        player.health = Math.min(100, player.health + 35);
        removeKit(id);
      }
    }
  }

  function reload(player) {
    if (player.ammo < MAGAZINE_SIZE && player.reload === 0) player.reload = RELOAD_TIME;
  }

  function updateWeapon(player, firing) {
    player.cooldown -= STEP;
    if (player.reload > 0) {
      player.reload = Math.max(0, player.reload - STEP);
      if (player.reload === 0) player.ammo = MAGAZINE_SIZE;
    }
    if (!firing || player.cooldown > 1e-6 || player.reload > 0) return false;
    if (player.ammo === 0) {
      reload(player);
      return false;
    }
    player.ammo--;
    player.cooldown = FIRE_INTERVAL;
    return true;
  }

  function snapshot(player) {
    if (!player) return null;
    const { motion, health, points, spawn, yaw, ammo, reload } = player;
    return { position: motion.current.toArray(), velocity: motion.velocity.toArray(), grounded: motion.grounded,
      health, points, spawn, yaw, crouched: motion.crouched, ammo, reload, ...cableState(motion) };
  }

  function hostStep(input, eyeHeight, right, yaw, firing) {
    local.yaw = yaw;
    local.eye = eyeHeight;
    local.motion.prepareStep(input);
    for (const player of players) {
      if (!player || player === local) continue;
      player.age += STEP;
      if (player.age > 0.6) {
        const remote = player.input;
        remote.move.set(0, 0, 0);
        remote.slide = remote.sprint = remote.reel = remote.feed = player.firing = false;
        player.motion.release();
      }
      player.motion.prepareStep(player.input);
    }
    world.step();
    for (const player of players) {
      if (!player) continue;
      player.motion.finishStep();
      player.protection -= STEP;
      if (player.motion.current.y < spawn.y - 18) respawn(player);
      if (player !== local) player.eye = THREE.MathUtils.damp(player.eye, player.motion.crouched ? 0.40 : 0.69, 14, STEP);
    }
    for (const player of players) {
      if (!player) continue;
      if (player === local) {
        if (updateWeapon(player, firing)) fire(player, input.view, right);
      } else if (updateWeapon(player, player.firing || player.tap)) {
        fire(player, player.input.view, player.right);
      }
      player.tap = false;
    }
    for (const target of targets) {
      if (target.hp === 0 && (target.respawn -= STEP) <= 0) target.hp = TARGET_HP;
    }
    updatePickups();

    networkTime += STEP;
    if (networkTime >= 1 / 30) {
      networkTime -= 1 / 30;
      send({ type: 'state', players: players.map(snapshot), score: [...score], targets: targets.map(({ hp }) => hp),
        kits: [...kitViews].map(([id, { mesh }]) => [id, ...mesh.position.toArray()]) });
    }
  }

  function receiveInput(packet, id) {
    const player = players[id];
    if (!player || player === local || (packet?.type !== 'input' && packet?.type !== 'action') ||
      !Number.isFinite(packet.yaw) || !Number.isFinite(packet.pitch)) return;
    const { motion, input, right } = player;
    const yaw = packet.yaw % (2 * Math.PI);
    const pitch = THREE.MathUtils.clamp(packet.pitch, -1.48, 1.48);
    player.yaw = yaw;
    right.set(Math.cos(yaw), 0, Math.sin(yaw));
    input.view.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (packet.type === 'input') {
      player.age = 0;
      const forward = validNumber(packet.forward, -1, 1) ? packet.forward : 0;
      const strafe = validNumber(packet.strafe, -1, 1) ? packet.strafe : 0;
      input.move.set(Math.sin(yaw) * forward, 0, -Math.cos(yaw) * forward).addScaledVector(right, strafe).normalize();
      for (const key of ['slide', 'sprint', 'reel', 'feed']) input[key] = packet[key] === true;
      player.firing = packet.firing === true;
      if (packet.hookHeld !== true) motion.release();
    } else if (packet.action === 'hook') {
      origin.copy(motion.current).y += player.eye;
      end.copy(motion.current).y += ROPE_HEIGHT;
      motion.fireHook(motion.surfaceTarget(origin, input.view, end));
    } else if (packet.action === 'jump') motion.queueJump();
    else if (packet.action === 'slack') motion.slacken();
    else if (packet.action === 'shot') player.tap = true;
    else if (packet.action === 'reload') reload(player);
  }

  function receive(packet, id) {
    if (host) {
      receiveInput(packet, id);
      return;
    }
    if (packet?.type === 'shot' && validSlot(packet.shooter) && (packet.victim === null || validSlot(packet.victim)) &&
      validVector(packet.start) && validVector(packet.end)) {
      drawShot(packet);
      return;
    }
    if (packet?.type !== 'state' || !Array.isArray(packet.players) || packet.players.length !== MATCH_SIZE ||
      !packet.players[slot] || !packet.players.every((player) => player === null || validPlayer(player)) ||
      !Array.isArray(packet.score) || packet.score.length !== 2 || !packet.score.every(Number.isSafeInteger) ||
      !Array.isArray(packet.targets) || packet.targets.length !== targets.length ||
      !packet.targets.every((hp) => validNumber(hp, 0, TARGET_HP)) || !Array.isArray(packet.kits) ||
      packet.kits.length > MEDKIT_LIMIT || !packet.kits.every((kit) => Array.isArray(kit) && kit.length === 4 &&
        Number.isSafeInteger(kit[0]) && kit.slice(1).every(Number.isFinite))) return;

    packet.players.forEach((state, index) => {
      if (!state) {
        removePlayer(index);
        return;
      }
      const player = players[index] ?? (players[index] = makePlayer(index));
      const { motion, target } = player;
      target.fromArray(state.position);
      if (player.spawn !== state.spawn) motion.current.copy(target);
      motion.velocity.fromArray(state.velocity);
      motion.grounded = state.grounded === true;
      motion.crouched = state.crouched === true;
      motion.rope = restoreCable(state.rope);
      motion.hook = restoreCable(state.hook);
      const { health, points, ammo, reload, yaw, spawn } = state;
      Object.assign(player, { health, points, ammo, reload, yaw, spawn });
    });
    [score[0], score[1]] = packet.score;
    targets.forEach((target, index) => { target.hp = packet.targets[index]; });
    const incomingKits = new Set();
    for (const [id, x, y, z] of packet.kits) {
      incomingKits.add(id);
      const kit = kitViews.get(id) ?? addKit(id);
      kit.mesh.position.set(x, y, z);
    }
    for (const id of kitViews.keys()) if (!incomingKits.has(id)) removeKit(id);
  }

  function draw(dt) {
    const blend = 1 - Math.exp(-24 * dt);
    for (const player of players) {
      if (!player) continue;
      const { id, motion } = player;
      if (!host) motion.current.lerp(player.target, blend);
      if (id === slot) continue;
      const view = views.get(id) ?? createView(id);
      if (view.spawn !== player.spawn) view.model.position.copy(motion.current);
      else view.model.position.lerp(motion.current, blend);
      view.spawn = player.spawn;
      view.model.rotation.y = -player.yaw;
      view.model.scale.y = motion.crouched ? 0.66 : 1;
      const attachment = motion.rope ?? motion.hook;
      view.cable.visible = Boolean(attachment);
      if (!attachment) continue;
      origin.copy(view.model.position).y += ROPE_HEIGHT;
      end.copy(attachment.anchor.position);
      if (motion.hook) end.lerp(attachment.origin, 1 - attachment.progress);
      view.ropePoints.setXYZ(0, origin.x, origin.y, origin.z);
      view.ropePoints.setXYZ(1, end.x, end.y, end.z);
      view.ropePoints.needsUpdate = true;
    }
    kick = THREE.MathUtils.damp(kick, 0, 18, dt);
    muzzleFlash = Math.max(0, muzzleFlash - dt);
    hitFlash = Math.max(0, hitFlash - dt);
    hurtFlash = Math.max(0, hurtFlash - dt);
    for (let index = tracers.length - 1; index >= 0; index--) {
      const tracer = tracers[index];
      tracer.life -= dt;
      if (tracer.life > 0) continue;
      tracer.line.removeFromParent();
      tracer.line.geometry.dispose();
      tracers.splice(index, 1);
    }
  }

  return {
    host, receive, hostStep, draw, send,
    localStart: starts[slot], yaw: TEAM_SPAWNS[slot].yaw, team: teamForSlot(slot),
    addPlayer(id) {
      if (host && validSlot(id) && !players[id]) players[id] = makePlayer(id);
    },
    removePlayer,
    reload() { reload(local); },
    drawBars(camera) {
      for (const { mesh, bar, hp } of targets) {
        mesh.visible = hp > 0;
        mesh.rotation.y += 0.024;
        const { x, y, z } = mesh.position;
        drawHealthBar(bar, camera, x, y + 0.87, z, hp, TARGET_HP, 55);
      }
      for (const [id, { model, bar }] of views) {
        const { x, y, z } = model.position;
        const { motion, health } = players[id];
        drawHealthBar(bar, camera, x, y + (motion.crouched ? 0.9 : 1.31), z, health, 100, 65);
      }
    },
    get player() { return local.motion; },
    get health() { return local.health; },
    get points() { return local.points; },
    get score() { return `${score[0]} · ${score[1]}`; },
    get playerCount() { return players.filter(Boolean).length; },
    get ammo() { return local.ammo; },
    get magazine() { return MAGAZINE_SIZE; },
    get reloading() { return local.reload > 0; },
    get reloadProgress() { return 1 - local.reload / RELOAD_TIME; },
    get kick() { return kick; },
    get muzzleFlash() { return muzzleFlash > 0; },
    get hitFlash() { return hitFlash > 0; },
    get hurtFlash() { return hurtFlash / 0.24; },
    dispose() {
      for (let id = 0; id < MATCH_SIZE; id++) removePlayer(id);
      for (const { mesh, bar } of targets) scene.remove(mesh, bar);
      for (const id of kitViews.keys()) removeKit(id);
      for (const [geometry] of bodyParts) geometry.dispose();
      for (const material of [...armor, dark, visor, cableMaterial, tracerMaterial, targetMaterial, kitMaterial, crossMaterial]) material.dispose();
      for (const geometry of [targetGeometry, kitGeometry, crossGeometry]) geometry.dispose();
      for (const { line } of tracers) {
        line.removeFromParent();
        line.geometry.dispose();
      }
    },
  };
}
