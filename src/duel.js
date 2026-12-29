import * as THREE from 'three';
import { createMovement, ROPE_HEIGHT, STEP } from './physics.js';
import { canReload, reloadAmount, FIRE_INTERVAL, MAGAZINE_SIZE, PERSON_DAMAGE, RELOAD_TIME, SHOT_RANGE, STARTING_ROUNDS } from './combat.js';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';
import { MATCH_SIZE, TEAM_SPAWNS, teamForSlot } from './teams.js';
import { createHeist, HEIST_COOLDOWN, validHeistState } from './heist.js';
import { grappleCable } from './grapple.js';
import { Outbreak, outbreakHit, OUTBREAK_START, validOutbreakState } from './outbreak.js';
import { grenadeForce, GRENADE_COOLDOWN, GRENADE_RADIUS, grenadeVolley } from './grenades.js';

const DAMAGE = { head: 5, body: 3, legs: 1 };
const MEDKIT_LIMIT = 24;
const validNumber = (n, low, high) => Number.isFinite(n) && n >= low && n <= high;
const validSlot = (n) => Number.isInteger(n) && n >= 0 && n < MATCH_SIZE;
const validVector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

function validPlayer(player) {
  if (!player || !validVector(player.position) || !validVector(player.velocity)) return false;
  if (!validNumber(player.health, 0, 100) || !validNumber(player.ammo, 0, MAGAZINE_SIZE) ||
    !validNumber(player.reload, 0, RELOAD_TIME) || !Number.isSafeInteger(player.spawn) ||
    !Number.isSafeInteger(player.points) || !Number.isFinite(player.yaw) ||
    (player.reserve !== undefined && (!Number.isSafeInteger(player.reserve) || player.reserve < 0))) return false;
  const cable = player.rope ?? player.hook;
  if (!cable) return true;
  if (!validVector(cable.anchor?.position) || (cable.anchor.surfaceNormal && !validVector(cable.anchor.surfaceNormal))) return false;
  return player.rope ? Number.isFinite(cable.length) && Number.isFinite(cable.tension) :
    validVector(cable.origin) && validNumber(cable.progress, 0, 1);
}

function validSupplies(state) {
  const rows = (list, length) => Array.isArray(list) && list.length <= 32 &&
    list.every((row) => Array.isArray(row) && row.length === length && row.every(Number.isFinite));
  return Number.isSafeInteger(state?.epoch) && rows(state.crates, 8) && rows(state.pickups, 6) &&
    state.crates.every((row) => Number.isInteger(row[7]) && validNumber(row[7], 0, 5)) &&
    state.pickups.every(([id, medical]) => Number.isSafeInteger(id) && (medical === 0 || medical === 1));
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

export function createDuel({ role, slot, scene, world, city, movement, spawn, send, rules, game, onShot, onHurt, onNotice, onBlast }) {
  const host = role === 'host';
  const outbreakRoom = rules === 'outbreak' || rules === 'outbreak-debug';
  const initialReserve = outbreakRoom ? STARTING_ROUNDS - MAGAZINE_SIZE : Infinity;
  const starts = TEAM_SPAWNS.map((_, index) => {
    if (outbreakRoom) return new THREE.Vector3(OUTBREAK_START.x, spawn.y, OUTBREAK_START.z + index * 1.2);
    return new THREE.Vector3(index < 2 ? -4 : 4, spawn.y, index % 2 === 0 ? -56 : 56);
  });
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
  let heist = null;
  let campaign = null;
  let grenades = null;
  let seated = false;
  let transport = null;

  const armor = [0x4091ee, 0xf05e53].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.62 }));
  const dark = new THREE.MeshStandardMaterial({ color: 0x213340 });
  const visor = new THREE.MeshBasicMaterial({ color: 0xe9f9ff });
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
  const kitGeometry = new THREE.BoxGeometry(0.82, 0.3, 0.64);
  const crossGeometry = new THREE.BoxGeometry(0.43, 0.02, 0.12);
  const kitMaterial = new THREE.MeshStandardMaterial({ color: 0x9b3447, emissive: 0x3e101a });
  const crossMaterial = new THREE.MeshBasicMaterial({ color: 0xf6fff5 });
  const origin = new THREE.Vector3();
  const end = new THREE.Vector3();
  const ray = new THREE.Ray();
  const down = new THREE.Vector3(0, -1, 0);
  const blastDirection = new THREE.Vector3();
  const seatPosition = new THREE.Vector3();

  function makePlayer(id) {
    if (!host) {
      const current = starts[id].clone();
      return { id, motion: { current, velocity: new THREE.Vector3() }, target: current.clone(),
        health: 100, points: 0, ammo: MAGAZINE_SIZE, reserve: initialReserve, reload: 0, grenadeCooldown: 0, yaw: TEAM_SPAWNS[id].yaw, spawn: -1 };
    }
    const motion = id === slot ? movement : createMovement(world, starts[id], movement.surfaces, movement.climbableWalls);
    motion.reset(starts[id]);
    const yaw = TEAM_SPAWNS[id].yaw;
    return { id, motion, health: 100, points: 0, ammo: MAGAZINE_SIZE, reserve: initialReserve, reload: 0, cooldown: 0, yaw,
      spawn: ++spawnVersion, life: spawnVersion, protection: 1.25, eye: 0.69, age: 0, firing: false, tap: false,
      interactTap: false, grenadeTap: false, grenadeCooldown: 0,
      input: { move: new THREE.Vector3(), view: new THREE.Vector3(Math.sin(yaw), 0, -Math.cos(yaw)),
        slide: false, sprint: false, reel: false, feed: false, interact: false }, right: new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw)) };
  }

  players[slot] = makePlayer(slot);
  const local = players[slot];

  function startHeist() {
    heist = createHeist({ host, scene, world, city, spawn, players, slot, onNotice, skytrain: game.skytrain, shotObjects: movement.surfaces.shotObjects,
      onScore(player) {
        player.points++;
        return ++score[player.id % 2];
      },
      onDamage: hurtPlayer,
      onBlast(position) {
        const packet = { type: 'blast', position: position.toArray() };
        drawBlast(packet);
        send(packet);
      },
    });
  }

  function startCampaign(debug) {
    grenades = grenadeVolley(world, scene, MATCH_SIZE);
    campaign = new Outbreak(game, 0, false, {
      remote: !host, debug, slot,
      targets: () => seated || campaign?.flying ? [] : players.filter(Boolean).map((player) => ({
        id: player.life, slot: player.id, pos: player.motion.current, motion: player.motion,
        damage: (amount) => hurtPlayer(player, amount),
      })),
      setBounds: (bounds) => { if (host) for (const player of players) player?.motion.setBounds(bounds); },
      heal: () => { for (const player of players) if (player) player.health = 100; },
    });
  }

  if (host && outbreakRoom) startCampaign(rules === 'outbreak-debug');
  else if (host) startHeist();

  function createView(id) {
    const model = new THREE.Group();
    for (const [geometry, material, x, y, z] of bodyParts) {
      const mesh = new THREE.Mesh(geometry, material ?? armor[id % 2]);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      model.add(mesh);
    }
    const bar = createHealthBar(!outbreakRoom && id % 2 !== slot % 2);
    const cable = grappleCable(1, 0xffc787);
    scene.add(model, bar, cable);
    const view = { model, bar, cable, spawn: -1 };
    views.set(id, view);
    return view;
  }

  function removePlayer(id) {
    if (id === slot) return;
    if (host && players[id]) {
      heist?.dropCash(players[id]);
      players[id].motion.remove();
    }
    players[id] = null;
    const view = views.get(id);
    if (view) {
      scene.remove(view.model, view.bar, view.cable);
      view.cable.geometry.dispose();
      view.cable.material.dispose();
      views.delete(id);
    }
  }

  function drawShot(packet) {
    if (!host && packet.scenery && validVector(packet.scenery.from) && validVector(packet.scenery.point)) {
      game.impacts.receive(packet.scenery.from, packet.scenery.point, packet.scenery.effect);
    }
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

  function drawBlast(packet) {
    if (heist) {
      heist.showBlast(packet.position);
      onBlast();
    } else if (campaign) game.showExplosion(new THREE.Vector3().fromArray(packet.position), GRENADE_RADIUS);
  }

  function hurtPlayer(player, amount) {
    if (player.protection > 0) return;
    if (player.id === slot) onHurt();
    else send({ type: 'hurt', slot: player.id });
    damage(player, amount);
  }

  function coopBlast(position, owner) {
    for (const enemy of campaign.enemies) {
      if (enemy.giant || !enemy.hp) continue;
      seatPosition.set(enemy.x, enemy.model.root.position.y + 1.05, enemy.z);
      const force = grenadeForce(world, position, seatPosition, blastDirection);
      if (!force) continue;
      game.stepPerson(enemy, blastDirection.x * force * 4, blastDirection.z * force * 4);
      campaign.hit(enemy, Math.ceil(78 * force));
      if (!enemy.hp && players[owner]) players[owner].points++;
    }
    const thrower = players[owner];
    if (thrower && !seated) {
      const force = grenadeForce(world, position, thrower.motion.current, blastDirection);
      if (force) {
        thrower.motion.push(blastDirection.multiplyScalar(force * 17));
        hurtPlayer(thrower, Math.ceil(48 * force));
      }
    }
    const packet = { type: 'blast', position: position.toArray() };
    drawBlast(packet);
    send(packet);
  }

  function fire(shooter, direction, right) {
    origin.copy(shooter.motion.current).y += shooter.eye;
    const others = players.filter((player) => player && player !== shooter);
    const impact = shooter.motion.shotHit(origin, direction, SHOT_RANGE,
      (collider) => !collider.parent()?.userData?.trainCar && !others.some(({ motion }) => motion.ownsCollider(collider)));
    const colliderDistance = impact?.timeOfImpact ?? SHOT_RANGE;
    const surface = game.impacts.trace(origin, direction, Math.min(SHOT_RANGE, colliderDistance + 0.65));
    let range = Math.min(colliderDistance, surface?.distance ?? SHOT_RANGE);
    ray.set(origin, direction);
    let victim = null;
    let zone;
    for (const player of campaign ? [] : others) {
      const { current, height } = player.motion;
      const hit = characterHit(ray, current.x, current.y - height / 2, current.z, height, range);
      if (!hit) continue;
      range = hit.distance;
      victim = player;
      zone = hit.zone;
    }
    if (heist && !victim && colliderDistance <= range + 0.15) heist.shootAtm(impact?.collider, direction);
    let infected = null;
    let infectedHit = false;
    if (campaign) {
      for (const enemy of campaign.enemies) {
        if (!enemy.hp) continue;
        const match = outbreakHit(ray, enemy, range);
        if (!match) continue;
        range = match.distance;
        zone = match.zone;
        infected = enemy;
      }
      if (infected) infectedHit = campaign.hit(infected, zone === 'neck' ? 150 : PERSON_DAMAGE[zone], zone, shooter.motion);
      if (infectedHit && !infected.hp) shooter.points++;
    }
    const scenery = !victim && !infected && surface ? { from: origin.toArray(), point: surface.point.toArray(),
      effect: game.impacts.hit(surface) } : undefined;
    if (victim && (victim.id % 2 === shooter.id % 2 || victim.protection > 0)) victim = null;
    end.copy(origin).addScaledVector(direction, range);
    const supplyHit = campaign && !infected && colliderDistance <= range + 0.15 &&
      game.combat.shootSupply(impact?.collider, direction, end);
    origin.addScaledVector(right, 0.22).addScaledVector(direction, Math.min(0.55, range * 0.5)).y -= 0.17;
    const packet = { type: 'shot', shooter: shooter.id, victim: victim?.id ?? null,
      start: origin.toArray(), end: end.toArray(), hit: Boolean(victim || infectedHit || supplyHit), scenery };
    drawShot(packet);
    send(packet);
    if (victim) damage(victim, DAMAGE[zone]);
  }

  function damage(player, amount) {
    player.health -= amount;
    if (player.health <= 0) respawn(player, true);
  }

  function respawn(player, drop = false) {
    const { motion } = player;
    heist?.dropCash(player);
    if (heist) {
      player.grenadeCooldown = 0;
      player.towPress = false;
    }
    if (drop && !campaign) {
      if (kitViews.size >= MEDKIT_LIMIT) removeKit(kitViews.keys().next().value);
      const kit = addKit(++nextKit);
      kit.mesh.position.copy(motion.current);
      const floor = motion.shotHit(motion.current, down, 150);
      kit.floor = floor ? motion.current.y - floor.timeOfImpact + 0.22 : spawn.y - 0.8;
    }
    const checkpoint = campaign?.checkpoint;
    const restart = checkpoint ? campaignSpawn(checkpoint, player.id) : starts[player.id];
    motion.reset(heist?.respawnNear(motion.current, restart) ?? restart);
    if (!campaign) player.ammo = MAGAZINE_SIZE;
    Object.assign(player, { health: 100, reload: 0, cooldown: FIRE_INTERVAL,
      protection: 1.25, spawn: ++spawnVersion, life: spawnVersion, tap: false, interactTap: false, grenadeTap: false });
  }

  function campaignSpawn(at, id) {
    for (let offset = 0; offset < 8; offset++) {
      const angle = (id / MATCH_SIZE + offset / 8) * 2 * Math.PI;
      const x = at.x + Math.sin(angle) * 3.4;
      const z = at.z + Math.cos(angle) * 3.4;
      const car = game.coopVan;
      if (!city.blocked(x, z, 0.65) && (!car || Math.hypot(car.x - x, car.z - z) > 2.65)) return new THREE.Vector3(x, spawn.y, z);
    }
    return new THREE.Vector3(at.x, spawn.y, at.z);
  }

  function updateSeats() {
    if (!campaign) return;
    const car = game.coopVan;
    if (!car) return;
    transport = [car.x, car.z, car.h];
    const occupied = Boolean(game.car) || campaign.flying;
    const changed = occupied !== seated;
    seated = occupied;
    for (const player of players) {
      if (!player) continue;
      if (changed || player.seated !== seated) {
        player.seated = seated;
        player.motion.setEnabled(!seated);
        player.spawn = ++spawnVersion;
        if (!seated && player !== local) player.motion.reset(campaignSpawn(local.motion.current, player.id));
      }
      if (seated) player.motion.reset(seatPosition.set(car.x, spawn.y + 1.28, car.z));
    }
  }

  function addKit(id) {
    const mesh = new THREE.Mesh(kitGeometry, kitMaterial);
    const cross = new THREE.Mesh(crossGeometry, crossMaterial);
    cross.position.y = 0.16;
    const upright = cross.clone();
    upright.rotation.y = Math.PI / 2;
    mesh.add(cross, upright);
    scene.add(mesh);
    movement.surfaces.shotObjects.add(mesh);
    const kit = { mesh, life: 35, floor: 0 };
    kitViews.set(id, kit);
    return kit;
  }

  function removeKit(id) {
    const { mesh } = kitViews.get(id);
    movement.surfaces.shotObjects.delete(mesh);
    mesh.removeFromParent();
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
    if (!player.towPress && canReload(player.ammo, player.reserve) && player.reload === 0) player.reload = RELOAD_TIME;
  }

  function updateWeapon(player, firing) {
    player.cooldown -= STEP;
    if (player.reload > 0) {
      player.reload = Math.max(0, player.reload - STEP);
      if (player.reload === 0) {
        const rounds = reloadAmount(player.ammo, player.reserve);
        player.ammo += rounds;
        player.reserve -= rounds;
      }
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
    const { motion, health, points, spawn, yaw, ammo, reserve, reload } = player;
    return { position: motion.current.toArray(), velocity: motion.velocity.toArray(), grounded: motion.grounded,
      health, points, spawn, yaw, crouched: motion.crouched, ammo, reload,
      reserve: Number.isFinite(reserve) ? reserve : undefined, grenadeCooldown: player.grenadeCooldown, ...cableState(motion) };
  }

  function announcePickup(medical, amount) {
    game.sound.fx('job');
    onNotice(medical ? 'Medkit recovered' : 'Ammo recovered', medical ? `Restores up to ${amount} HP` : `+${amount} rounds`);
  }

  function collectSupply(player, medical, amount) {
    if (medical) {
      if (player.health >= 100) return false;
      player.health = Math.min(100, player.health + amount);
    } else player.reserve += amount;
    if (player === local) announcePickup(medical, amount);
    else send({ type: 'supply-pickup', slot: player.id, medical, amount });
    return true;
  }

  function hostStep(input, eyeHeight, right, yaw, firing) {
    local.yaw = yaw;
    local.eye = eyeHeight;
    local.input = input;
    local.hookHeld = input.hookHeld;
    updateSeats();
    for (const player of players) {
      if (!player || player === local) continue;
      player.age += STEP;
      if (player.age > 0.6) {
        const remote = player.input;
        remote.move.set(0, 0, 0);
        remote.slide = remote.sprint = remote.reel = remote.feed = remote.interact = player.firing = player.hookHeld = false;
        player.motion.release();
      }
    }
    if (input.hookRequested) {
      input.hookRequested = false;
      requestGrapple(local);
    }
    heist?.prepare();
    for (const player of players) {
      if (!player) continue;
      if (player.towPress) {
        player.motion.prepareStep({ move: player.input.move, view: player.input.view, sprint: player.input.sprint, slide: false });
        continue;
      }
      if (heist) player.input.reel = player.input.interact && !heist.context(player);
      if (!seated) player.motion.prepareStep(player.input);
    }
    world.step();
    for (const player of players) {
      if (!player || seated) continue;
      player.motion.finishStep();
      player.protection -= STEP;
      game.skytrain.checkPlayer(player.motion, game.defenseBoundary, (amount) => hurtPlayer(player, amount));
      if (player.motion.current.y < spawn.y - 18) respawn(player);
      if (player !== local) player.eye = THREE.MathUtils.damp(player.eye, player.motion.crouched ? 0.40 : 0.69, 14, STEP);
    }
    for (const player of players) {
      if (!player || heist?.finished || seated || player.towPress) continue;
      if (player === local) {
        if (updateWeapon(player, firing || player.tap)) fire(player, input.view, right);
      } else if (updateWeapon(player, player.firing || player.tap)) {
        fire(player, player.input.view, player.right);
      }
      player.tap = false;
    }
    if (campaign) {
      for (const player of players) {
        if (!player) continue;
        player.grenadeCooldown = Math.max(0, player.grenadeCooldown - STEP);
        if (!seated && player.grenadeTap) grenades.throw(player, player.input.view);
        player.grenadeTap = false;
      }
      grenades.update(STEP, coopBlast);
      game.combat.updateSupplies(STEP, false, { players: seated ? [] : players, collect: collectSupply });
    }
    heist?.step();
    if (!campaign) updatePickups();

    networkTime += STEP;
    const interval = campaign ? 1 / 20 : 1 / 30;
    if (networkTime >= interval) {
      networkTime -= interval;
      send({ type: 'state', trainTime: game.skytrain.clock, players: players.map(snapshot), score: [...score],
        kits: [...kitViews].map(([id, { mesh }]) => [id, ...mesh.position.toArray()]), heist: heist?.snapshot(),
        campaign: campaign ? { mission: campaign.snapshot(), debug: campaign.debug, seated, transport,
          grenades: grenades.snapshot(), supplies: game.combat.supplyState() } : undefined });
    }
  }

  function requestGrapple(player) {
    if (!player.hookHeld || player.towPress || seated || heist?.finished || heist?.tryTow(player)) return;
    const { motion, input } = player;
    origin.copy(motion.current).y += player.eye;
    end.copy(motion.current).y += ROPE_HEIGHT;
    motion.fireHook(motion.surfaceTarget(origin, input.view, end));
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
      for (const key of ['slide', 'sprint', 'reel', 'feed', 'interact']) input[key] = packet[key] === true;
      player.firing = packet.firing === true;
      player.hookHeld = packet.hookHeld === true;
      if (!player.hookHeld) motion.release();
    } else if (seated || player.towPress || heist?.finished) return;
    else if (packet.action === 'train') game.skytrain.interact(motion, game.defenseBoundary);
    else if (packet.action === 'supply' && campaign && !game.car && !campaign.flying) game.combat.openNearbySupply(motion.current);
    else if (packet.action === 'hook') requestGrapple(player);
    else if (packet.action === 'jump') motion.queueJump();
    else if (packet.action === 'slack') motion.slacken();
    else if (packet.action === 'shot') player.tap = true;
    else if (packet.action === 'reload') reload(player);
    else if (heist && packet.action === 'interact') player.interactTap = true;
    else if ((heist || campaign) && packet.action === 'grenade') player.grenadeTap = true;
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
    if (packet?.type === 'blast' && validVector(packet.position)) {
      drawBlast(packet);
      return;
    }
    if (packet?.type === 'scenery') {
      game.impacts.sync(packet.state);
      return;
    }
    if (packet?.type === 'hurt' && packet.slot === slot && (campaign || heist)) {
      hurtFlash = 0.24;
      onHurt();
      return;
    }
    if (packet?.type === 'supply-pickup' && packet.slot === slot && campaign &&
      typeof packet.medical === 'boolean' && Number.isSafeInteger(packet.amount) && validNumber(packet.amount, 1, 100)) {
      announcePickup(packet.medical, packet.amount);
      return;
    }
    if (packet?.type !== 'state' || !Array.isArray(packet.players) || packet.players.length !== MATCH_SIZE ||
      !packet.players[slot] || !packet.players.every((player) => player === null || validPlayer(player)) ||
      !Array.isArray(packet.score) || packet.score.length !== 2 || !packet.score.every(Number.isSafeInteger) ||
      !Array.isArray(packet.kits) ||
      packet.kits.length > MEDKIT_LIMIT || !packet.kits.every((kit) => Array.isArray(kit) && kit.length === 4 &&
        Number.isSafeInteger(kit[0]) && kit.slice(1).every(Number.isFinite)) ||
      (packet.heist !== undefined && !validHeistState(packet.heist))) return;
    if (packet.campaign !== undefined) {
      const state = packet.campaign;
      if (!validOutbreakState(state?.mission) || (state.transport !== null && !validVector(state.transport)) ||
        !Array.isArray(state.grenades) || state.grenades.length > MATCH_SIZE || !state.grenades.every(validVector) ||
        !validSupplies(state.supplies)) return;
    }

    if (Number.isFinite(packet.trainTime)) game.skytrain.sync(packet.trainTime);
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
      if (state.reserve !== undefined) player.reserve = state.reserve;
      player.grenadeCooldown = validNumber(state.grenadeCooldown, 0, packet.heist ? HEIST_COOLDOWN : GRENADE_COOLDOWN) ? state.grenadeCooldown : 0;
    });
    if (packet.heist) {
      if (!heist) startHeist();
      heist.receive(packet.heist);
    }
    if (packet.campaign) {
      if (!campaign) startCampaign(packet.campaign.debug === true);
      seated = packet.campaign.seated === true;
      transport = packet.campaign.transport;
      campaign.receive(packet.campaign.mission);
      grenades.receive(packet.campaign.grenades);
      game.combat.syncSupplies(packet.campaign.supplies);
    }
    [score[0], score[1]] = packet.score;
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
    if (!host) game.skytrain.drawRemote(blend);
    for (const player of players) {
      if (!player) continue;
      const { id, motion } = player;
      if (!host) motion.current.lerp(player.target, blend);
      if (id === slot) continue;
      const view = views.get(id) ?? createView(id);
      view.model.visible = !seated;
      if (seated) {
        view.cable.visible = view.bar.visible = false;
        continue;
      }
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
      view.cable.updatePoints((fraction) => fraction === 0 ? origin : end);
    }
    heist?.draw(dt);
    if (!host) campaign?.drawRemote(dt);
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
    aim(view, eye) {
      if (!host) {
        local.input = { view };
        local.eye = eye;
      }
    },
    localStart: starts[slot], yaw: TEAM_SPAWNS[slot].yaw, team: teamForSlot(slot),
    addPlayer(id) {
      if (!host || !validSlot(id) || players[id]) return;
      const player = players[id] = makePlayer(id);
      if (campaign) {
        respawn(player);
        player.motion.setBounds(campaign.bounds);
      }
      send({ type: 'scenery', state: game.impacts.snapshot() });
    },
    removePlayer,
    reload() { reload(local); },
    interact() { if (heist) local.interactTap = true; },
    grenade() { if (heist || campaign) local.grenadeTap = true; },
    drawBars(camera) {
      campaign?.drawBars(camera);
      if (campaign) game.combat.drawSupplies(camera, !seated);
      for (const [id, { model, bar }] of views) {
        if (seated) { bar.visible = false; continue; }
        const { x, y, z } = model.position;
        const { motion, health } = players[id];
        drawHealthBar(bar, camera, x, y + (motion.crouched ? 0.9 : 1.31), z, health, 100, 65);
      }
    },
    get player() { return local.motion; },
    get health() { return local.health; },
    get points() { return local.points; },
    get results() {
      return players.filter(Boolean).map(({ id, points }) => ({ id, points, mine: id === slot,
        team: campaign ? 'Survivor' : teamForSlot(id) }));
    },
    get heist() { return heist; },
    get campaign() { return campaign; },
    get seated() { return seated; },
    get transport() { return transport; },
    get grenadeCooldown() { return local.grenadeCooldown; },
    get score() { return `${score[0]} · ${score[1]}`; },
    get playerCount() { return players.filter(Boolean).length; },
    get mapPlayers() {
      return players.filter((player) => player && player !== local && !seated && (!heist || player.id % 2 === slot % 2)).map(({ id, motion, yaw }) => ({
        x: motion.current.x, z: motion.current.z, h: yaw, team: campaign ? 'Blue' : teamForSlot(id),
      }));
    },
    get ammo() { return local.ammo; },
    get reserve() { return local.reserve; },
    get magazine() { return MAGAZINE_SIZE; },
    get reloading() { return local.reload > 0; },
    get reloadProgress() { return 1 - local.reload / RELOAD_TIME; },
    get kick() { return kick; },
    get muzzleFlash() { return muzzleFlash > 0; },
    get hitFlash() { return hitFlash > 0; },
    get hurtFlash() { return hurtFlash / 0.24; },
    dispose() {
      for (let id = 0; id < MATCH_SIZE; id++) removePlayer(id);
      heist?.dispose();
      campaign?.dispose();
      grenades?.dispose();
      if (host) local.motion.setEnabled(true);
      for (const id of kitViews.keys()) removeKit(id);
      for (const [geometry] of bodyParts) geometry.dispose();
      for (const material of [...armor, dark, visor, tracerMaterial, kitMaterial, crossMaterial]) material.dispose();
      for (const geometry of [kitGeometry, crossGeometry]) geometry.dispose();
      for (const { line } of tracers) {
        line.removeFromParent();
        line.geometry.dispose();
      }
    },
  };
}
