import * as THREE from 'three';
import { createMovement, ROPE_HEIGHT, STEP } from './physics.js';
import { FIRE_INTERVAL, MAGAZINE_SIZE, RELOAD_TIME, SHOT_RANGE } from './combat.js';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';

const DAMAGE = { head: 5, body: 3, legs: 1 };
const TARGET_HP = 4;
const MEDKIT_LIMIT = 24;
const TARGET_LOCATIONS = [[-4.8, 0.1, 10], [4.8, 2.4, 17], [-5.7, 0.8, 39], [6.5, 1.4, 50],
  [-2.7, 0.4, 66], [3.2, 1.3, 83], [5.1, 0.8, -9], [-4.7, 1.5, -25], [25, 0.25, 5], [-27, 0.25, -5]];
const validNumber = (n, low, high) => Number.isFinite(n) && n >= low && n <= high;

const validVector = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function validPlayer(player) {
  if (!player || !validVector(player.position) || !validVector(player.velocity)) return false;
  if (!validNumber(player.health, 0, 100) || !validNumber(player.ammo, 0, MAGAZINE_SIZE) ||
    !validNumber(player.reload, 0, RELOAD_TIME) || ![player.spawn, player.yaw].every(Number.isFinite)) return false;
  const cable = player.rope ?? player.hook;
  if (!cable) return true;
  if (!validVector(cable.anchor?.position) || (cable.anchor.surfaceNormal && !validVector(cable.anchor.surfaceNormal))) return false;
  if (player.rope) return [cable.length, cable.tension, cable.facingAwayFor].every(Number.isFinite);
  return validVector(cable.origin) && Number.isFinite(cable.progress);
}

function ropeState(player) {
  const { rope, hook } = player;
  const active = rope ?? hook;
  if (!active) return {};
  const anchor = { position: active.anchor.position.toArray(), surfaceNormal: active.anchor.surfaceNormal?.toArray() };
  if (rope) return { rope: { anchor, length: rope.length, tension: rope.tension, facingAwayFor: rope.facingAwayFor } };
  return { hook: { anchor, origin: hook.origin.toArray(), progress: hook.progress } };
}

function restoreCable(cable) {
  if (!cable) return null;
  const { anchor } = cable;
  return {
    ...cable,
    origin: cable.origin ? new THREE.Vector3().fromArray(cable.origin) : undefined,
    anchor: {
      position: new THREE.Vector3().fromArray(anchor.position),
      surfaceNormal: anchor.surfaceNormal ? new THREE.Vector3().fromArray(anchor.surfaceNormal) : undefined,
    },
  };
}

export function createDuel({ role, scene, world, movement, spawn, send, onShot, onHurt }) {
  const host = role === 'host';
  const HOST_START = new THREE.Vector3(-3.8, spawn.y, spawn.z - 12);
  const GUEST_START = new THREE.Vector3(3.8, spawn.y, spawn.z + 12);
  const remoteMovement = host ? createMovement(world, GUEST_START) : null;
  const localStart = host ? HOST_START : GUEST_START;
  movement.reset(localStart);

  const model = new THREE.Group();
  const armor = new THREE.MeshStandardMaterial({ color: host ? 0xf6a052 : 0x5cd5e0, roughness: 0.62 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x213340 });
  const visor = new THREE.MeshBasicMaterial({ color: 0xe9f9ff });
  function part(geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    model.add(mesh);
  }
  part(new THREE.BoxGeometry(0.68, 0.80, 0.46), armor, 0, 0.255, 0);
  part(new THREE.BoxGeometry(0.23, 0.85, 0.40), dark, -0.14, -0.57, 0);
  part(new THREE.BoxGeometry(0.23, 0.85, 0.40), dark, 0.14, -0.57, 0);
  part(new THREE.BoxGeometry(0.50, 0.37, 0.45), dark, 0, 0.84, 0);
  part(new THREE.BoxGeometry(0.45, 0.105, 0.025), visor, 0, 0.88, -0.234);
  part(new THREE.BoxGeometry(0.15, 0.14, 0.72), dark, 0.32, 0.17, -0.39);
  const opponentBar = createHealthBar(true);
  scene.add(model, opponentBar);
  const ropePoints = new THREE.BufferAttribute(new Float32Array(6), 3);
  const ropeGeometry = new THREE.BufferGeometry().setAttribute('position', ropePoints);
  const cable = new THREE.Line(ropeGeometry, new THREE.LineBasicMaterial({ color: 0xffc787 }));
  cable.frustumCulled = false;
  cable.visible = false;
  scene.add(cable);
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
  const kits = new Map();
  let nextKit = 0;

  const guestPose = { current: GUEST_START.clone(), velocity: new THREE.Vector3(), grounded: false, crouched: false, rope: null, hook: null };
  const guestTarget = GUEST_START.clone();
  const remoteTarget = (host ? GUEST_START : HOST_START).clone();
  model.position.copy(remoteTarget);
  let remoteCable = null;
  let remoteYaw = host ? 0 : Math.PI;
  let remoteCrouched = false;
  const remoteInput = { move: new THREE.Vector3(), view: new THREE.Vector3(0, 0, -1), slide: false, sprint: false, reel: false, feed: false };
  const remoteForward = new THREE.Vector3();
  const remoteRight = new THREE.Vector3();
  let remoteFiring = false;
  let remoteShot = false;
  let remoteAge = 0;
  let remoteEye = 0.69;
  let localHealth = 100;
  let remoteHealth = 100;
  let localPoints = 0;
  let remotePoints = 0;
  let localSpawn = 0;
  let remoteSpawn = 0;
  let localProtection = 1.25;
  let remoteProtection = 1.25;
  const localWeapon = { ammo: MAGAZINE_SIZE, reload: 0, cooldown: 0 };
  const remoteWeapon = { ...localWeapon };
  let networkTime = 0;
  let kick = 0;
  let muzzleFlash = 0;
  let hitFlash = 0;
  let hurtFlash = 0;
  const origin = new THREE.Vector3();
  const end = new THREE.Vector3();
  const ray = new THREE.Ray();
  const sphere = new THREE.Sphere(new THREE.Vector3(), 0.61);
  const intersection = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);

  function setRemoteAim(yaw, pitch) {
    remoteYaw = yaw;
    remoteForward.set(Math.sin(yaw), 0, -Math.cos(yaw));
    remoteRight.set(Math.cos(yaw), 0, Math.sin(yaw));
    remoteInput.view.copy(remoteForward).multiplyScalar(Math.cos(pitch)).y = Math.sin(pitch);
  }

  function drawShot(packet, mine) {
    if (mine) {
      kick = Math.min(0.12, kick + 0.07);
      muzzleFlash = 0.038;
      if (packet.hit) hitFlash = 0.16;
    } else if (packet.hurt) {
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

  function fire(player, opponent, direction, right, eyeHeight, mine) {
    origin.copy(player.current).y += eyeHeight;
    const impact = player.shotHit(origin, direction, SHOT_RANGE, (collider) => !opponent.ownsCollider(collider));
    let range = impact?.timeOfImpact ?? SHOT_RANGE;
    ray.set(origin, direction);
    let opponentHit = characterHit(ray, opponent.current.x, opponent.current.y - opponent.height / 2,
      opponent.current.z, opponent.height, range);
    if (opponentHit) range = opponentHit.distance;
    let targetHit = null;
    for (const target of targets) {
      if (target.hp === 0) continue;
      sphere.center.copy(target.mesh.position);
      if (!ray.intersectSphere(sphere, intersection)) continue;
      const distance = origin.distanceTo(intersection);
      if (distance >= range) continue;
      targetHit = target;
      opponentHit = null;
      range = distance;
    }
    const hurt = Boolean(opponentHit && (mine ? remoteProtection : localProtection) <= 0);
    end.copy(origin).addScaledVector(direction, range);
    origin.addScaledVector(right, 0.22).addScaledVector(direction, Math.min(0.55, range * 0.5)).y -= 0.17;
    const packet = { type: 'shot', host: mine, start: origin.toArray(), end: end.toArray(), hit: hurt || Boolean(targetHit), hurt };
    drawShot(packet, mine);
    send(packet);
    if (targetHit) {
      if (--targetHit.hp === 0) targetHit.respawn = 3;
      if (mine) localPoints++;
      else remotePoints++;
    } else if (hurt && mine) {
      remotePoints -= 5;
      remoteHealth -= DAMAGE[opponentHit.zone];
      if (remoteHealth <= 0) respawn(false, true);
    } else if (hurt) {
      localPoints -= 5;
      localHealth -= DAMAGE[opponentHit.zone];
      if (localHealth <= 0) respawn(true, true);
    }
  }

  function respawn(mine, drop = false) {
    const player = mine ? movement : remoteMovement;
    const weapon = mine ? localWeapon : remoteWeapon;
    if (drop) {
      if (kits.size >= MEDKIT_LIMIT) removeKit(kits.keys().next().value);
      const kit = addKit(++nextKit);
      kit.mesh.position.copy(player.current);
      const floor = player.shotHit(player.current, down, 150);
      kit.floor = floor ? player.current.y - floor.timeOfImpact + 0.22 : spawn.y - 0.8;
    }
    Object.assign(weapon, { ammo: MAGAZINE_SIZE, reload: 0, cooldown: FIRE_INTERVAL });
    if (mine) {
      movement.reset(HOST_START);
      localHealth = 100;
      localProtection = 1.25;
      localSpawn++;
    } else {
      remoteMovement.reset(GUEST_START);
      remoteHealth = 100;
      remoteProtection = 1.25;
      remoteSpawn++;
      model.position.copy(GUEST_START);
    }
  }

  function state(player, health, spawn, yaw, weapon) {
    return {
      position: player.current.toArray(), velocity: player.velocity.toArray(), grounded: player.grounded,
      grappleJumpReady: player.grappleJumpReady, grappleJumpFlash: player.grappleJumpFlash,
      health, spawn, yaw, crouched: player.crouched, ammo: weapon.ammo, reload: weapon.reload, ...ropeState(player),
    };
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
    kits.set(id, kit);
    return kit;
  }

  function removeKit(id) {
    kits.get(id).mesh.removeFromParent();
    kits.delete(id);
  }

  function updatePickups() {
    for (const [id, kit] of kits) {
      kit.life -= STEP;
      const { position } = kit.mesh;
      position.y = Math.max(kit.floor, position.y - 5 * STEP);
      const near = (player) => player.current.distanceToSquared(position) < 1.65 ** 2;
      if (kit.life <= 0) removeKit(id);
      else if (localHealth < 100 && near(movement)) {
        localHealth = Math.min(100, localHealth + 35);
        removeKit(id);
      } else if (remoteHealth < 100 && near(remoteMovement)) {
        remoteHealth = Math.min(100, remoteHealth + 35);
        removeKit(id);
      }
    }
  }

  function reload(weapon) {
    if (weapon.ammo < MAGAZINE_SIZE && weapon.reload === 0) weapon.reload = RELOAD_TIME;
  }

  function updateWeapon(weapon, firing) {
    weapon.cooldown -= STEP;
    if (weapon.reload > 0) {
      weapon.reload = Math.max(0, weapon.reload - STEP);
      if (weapon.reload === 0) weapon.ammo = MAGAZINE_SIZE;
    }
    if (!firing || weapon.cooldown > 1e-6 || weapon.reload > 0) return false;
    if (weapon.ammo === 0) {
      reload(weapon);
      return false;
    }
    weapon.ammo--;
    weapon.cooldown = FIRE_INTERVAL;
    return true;
  }

  function hostStep(input, eyeHeight, right, yaw, firing) {
    remoteAge += STEP;
    if (remoteAge > 0.6) {
      remoteInput.move.set(0, 0, 0);
      remoteInput.slide = remoteInput.sprint = remoteInput.reel = remoteInput.feed = false;
      remoteFiring = false;
      remoteMovement.release();
    }
    movement.prepareStep(input);
    remoteMovement.prepareStep(remoteInput);
    world.step();
    movement.finishStep();
    remoteMovement.finishStep();
    remoteEye = THREE.MathUtils.damp(remoteEye, remoteMovement.crouched ? 0.40 : 0.69, 14, STEP);
    localProtection -= STEP;
    remoteProtection -= STEP;
    if (updateWeapon(localWeapon, firing)) fire(movement, remoteMovement, input.view, right, eyeHeight, true);
    if (updateWeapon(remoteWeapon, remoteFiring || remoteShot)) fire(remoteMovement, movement, remoteInput.view, remoteRight, remoteEye, false);
    remoteShot = false;
    if (movement.current.y < spawn.y - 18) respawn(true);
    if (remoteMovement.current.y < spawn.y - 18) respawn(false);
    remoteTarget.copy(remoteMovement.current);
    remoteCable = remoteMovement.rope ?? remoteMovement.hook;
    remoteCrouched = remoteMovement.crouched;
    for (const target of targets) {
      if (target.hp === 0 && (target.respawn -= STEP) <= 0) target.hp = TARGET_HP;
    }
    updatePickups();

    networkTime += STEP;
    if (networkTime >= 1 / 30) {
      networkTime -= 1 / 30;
      send({ type: 'state',
        players: [state(movement, localHealth, localSpawn, yaw, localWeapon), state(remoteMovement, remoteHealth, remoteSpawn, remoteYaw, remoteWeapon)],
        score: [localPoints, remotePoints], targets: targets.map(({ hp }) => hp),
        kits: [...kits].map(([id, { mesh }]) => [id, ...mesh.position.toArray()]),
      });
    }
  }

  function receive(packet) {
    if (host) {
      if (packet?.type !== 'input' && packet?.type !== 'action') return;
      if (!Number.isFinite(packet.yaw) || !Number.isFinite(packet.pitch)) return;
      setRemoteAim(packet.yaw % (2 * Math.PI), THREE.MathUtils.clamp(packet.pitch, -1.48, 1.48));
      if (packet.type === 'input') {
        remoteAge = 0;
        const forward = validNumber(packet.forward, -1, 1) ? packet.forward : 0;
        const strafe = validNumber(packet.strafe, -1, 1) ? packet.strafe : 0;
        remoteInput.move.copy(remoteForward).multiplyScalar(forward).addScaledVector(remoteRight, strafe).normalize();
        for (const key of ['slide', 'sprint', 'reel', 'feed']) remoteInput[key] = packet[key] === true;
        remoteFiring = packet.firing === true;
        if (packet.hookHeld !== true) remoteMovement.release();
      } else if (packet.action === 'hook') {
        origin.copy(remoteMovement.current).y += remoteEye;
        end.copy(remoteMovement.current).y += ROPE_HEIGHT;
        remoteMovement.fireHook(remoteMovement.surfaceTarget(origin, remoteInput.view, end));
      } else if (packet.action === 'release') remoteMovement.release();
      else if (packet.action === 'jump') remoteMovement.queueJump();
      else if (packet.action === 'slack') remoteMovement.slacken();
      else if (packet.action === 'shot') remoteShot = true;
      else if (packet.action === 'reload') reload(remoteWeapon);
      return;
    }

    if (packet?.type === 'shot' && validVector(packet.start) && validVector(packet.end)) {
      drawShot(packet, packet.host === false);
    } else if (packet?.type === 'state' && Array.isArray(packet.players) && packet.players.length === 2 && packet.players.every(validPlayer)
      && Array.isArray(packet.score) && packet.score.length === 2 && packet.score.every(Number.isSafeInteger)
      && Array.isArray(packet.targets) && packet.targets.length === targets.length && packet.targets.every((hp) => validNumber(hp, 0, TARGET_HP))
      && Array.isArray(packet.kits) && packet.kits.length <= MEDKIT_LIMIT && packet.kits.every((kit) =>
        Array.isArray(kit) && kit.length === 4 && Number.isSafeInteger(kit[0]) && kit.slice(1).every(Number.isFinite))) {
      const [other, own] = packet.players;
      guestTarget.fromArray(own.position);
      if (localSpawn !== own.spawn) guestPose.current.copy(guestTarget);
      localSpawn = own.spawn;
      guestPose.velocity.fromArray(own.velocity);
      guestPose.grounded = own.grounded;
      guestPose.crouched = own.crouched === true;
      guestPose.grappleJumpReady = own.grappleJumpReady;
      guestPose.grappleJumpFlash = own.grappleJumpFlash;
      guestPose.rope = restoreCable(own.rope);
      guestPose.hook = restoreCable(own.hook);
      localHealth = own.health;
      localWeapon.ammo = own.ammo;
      localWeapon.reload = own.reload;
      remoteHealth = other.health;
      remoteTarget.fromArray(other.position);
      if (remoteSpawn !== other.spawn) model.position.copy(remoteTarget);
      remoteSpawn = other.spawn;
      remoteYaw = other.yaw;
      remoteCrouched = other.crouched === true;
      remoteCable = restoreCable(other.rope ?? other.hook);
      [remotePoints, localPoints] = packet.score;
      targets.forEach((target, index) => { target.hp = packet.targets[index]; });
      const incomingKits = new Set();
      for (const [id, x, y, z] of packet.kits) {
        incomingKits.add(id);
        const kit = kits.get(id) ?? addKit(id);
        kit.mesh.position.set(x, y, z);
      }
      for (const id of kits.keys()) if (!incomingKits.has(id)) removeKit(id);
    }
  }

  function draw(dt) {
    const blend = 1 - Math.exp(-24 * dt);
    guestPose.current.lerp(guestTarget, blend);
    model.position.lerp(remoteTarget, blend);
    model.rotation.y = -remoteYaw;
    model.scale.y = remoteCrouched ? 0.66 : 1;
    cable.visible = Boolean(remoteCable);
    if (remoteCable) {
      const { anchor, progress } = remoteCable;
      origin.copy(model.position).y += ROPE_HEIGHT;
      end.copy(anchor.position);
      if (progress !== undefined) end.lerp(remoteCable.origin, 1 - progress);
      ropePoints.setXYZ(0, origin.x, origin.y, origin.z);
      ropePoints.setXYZ(1, end.x, end.y, end.z);
      ropePoints.needsUpdate = true;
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
    host, localStart, receive, hostStep, draw,
    send,
    reload() { reload(localWeapon); },
    drawBars(camera) {
      for (const { mesh, bar, hp } of targets) {
        mesh.visible = hp > 0;
        mesh.rotation.y += 0.024;
        const { x, y, z } = mesh.position;
        drawHealthBar(bar, camera, x, y + 0.87, z, hp, TARGET_HP, 55);
      }
      const { x, y, z } = model.position;
      drawHealthBar(opponentBar, camera, x, y + (remoteCrouched ? 0.9 : 1.31), z, remoteHealth, 100, 65);
    },
    get player() { return host ? movement : guestPose; },
    get health() { return localHealth; },
    get score() { return `${localPoints} · ${remotePoints}`; },
    get ammo() { return localWeapon.ammo; },
    get magazine() { return MAGAZINE_SIZE; },
    get reloading() { return localWeapon.reload > 0; },
    get reloadProgress() { return 1 - localWeapon.reload / RELOAD_TIME; },
    get kick() { return kick; },
    get muzzleFlash() { return muzzleFlash > 0; },
    get hitFlash() { return hitFlash > 0; },
    get hurtFlash() { return hurtFlash / 0.24; },
    dispose() {
      remoteMovement?.remove();
      model.removeFromParent();
      opponentBar.removeFromParent();
      for (const { mesh, bar } of targets) scene.remove(mesh, bar);
      for (const id of kits.keys()) removeKit(id);
      for (const part of model.children) part.geometry.dispose();
      for (const material of [armor, dark, visor, cable.material, tracerMaterial, targetMaterial, kitMaterial, crossMaterial]) material.dispose();
      for (const geometry of [targetGeometry, kitGeometry, crossGeometry]) geometry.dispose();
      cable.removeFromParent();
      ropeGeometry.dispose();
      for (const { line } of tracers) {
        line.removeFromParent();
        line.geometry.dispose();
      }
    },
  };
}
