import * as THREE from 'three';
import { EDGE, STEP as STREET_SPACING, roadRoute } from './city.js';
import { angleDelta, Batch, distance, TAU } from './geometry.js';
import { posePerson } from './models.js';
import { rescueHelicopter } from './rescue.js';
import { characterHit, createHealthBar, drawHealthBar } from './targets.js';
import { PLATFORM, platformAt, platformPoint, stations, stationAccessAt, stationStairPath } from './skyline.js';

const HOLD_SECONDS = 180;
const DEBUG_HOLD_SECONDS = 5;
const HALF_SIZE = 19;
const HORDE_MULTIPLIER = 2;
const SLAM_RADIUS = 12;
const SLAM_WINDUP = 1.25;
const GIANT_SCALE = 7;
const MIN_SPAWN_DISTANCE = 34;
const streetCenter = (value) => THREE.MathUtils.clamp(Math.round(value / STREET_SPACING) * STREET_SPACING, -EDGE, EDGE);
const ZOMBIES = [
  { type: 7, name: 'Shamblers', pace: 2.0, scale: 1, damage: 5, reach: 1.48 },
  { type: 8, name: 'Runners', pace: 4.0, scale: 0.91, damage: 6, reach: 1.40 },
  { type: 11, name: 'Brutes', pace: 2.3, scale: 1.27, damage: 10, reach: 1.53 },
  { type: 12, name: 'Lungers', pace: 3.4, scale: 1.06, damage: 11, reach: 2.1 },
  { type: 13, name: 'Stalkers', pace: 4.5, scale: 1.02, damage: 14, reach: 1.65 },
];
export const OUTBREAK_START = { x: 0, z: 46 };
const zones = [
  { x: 0, z: 46, name: 'Old Quarter', message: 'The fever has spread to Marlow. Hold the relay so the hospital can call for help.' },
  { x: 144, z: 0, name: 'East Gardens', message: 'The hospital got through. Keep the east road open while the last ambulances get out.' },
  { x: 144, z: -144, name: 'Civic Center', message: 'The council shelter is still occupied. Draw the infected away from its doors.' },
  { x: -144, z: -72, name: 'West Docks', message: 'The last ferry is loading families. Hold the dock junction until it clears the bay.' },
  { x: -72, z: 144, name: 'Ironworks', message: 'One last transmitter. Keep it alive and I can guide our rescue bird in.' },
];
const landing = { x: 72, z: 144, name: 'Foundry Landing' };
const neckBox = new THREE.Box3();
const neckHit = new THREE.Vector3();
const PHASES = new Set(['arrival', 'hold', 'drive', 'board', 'flight', 'complete']);

export function validOutbreakState(state) {
  return state && PHASES.has(state.phase) && Number.isInteger(state.index) && state.index >= 0 && state.index <= zones.length &&
    (state.lock === null || Number.isInteger(state.lock) && state.lock >= 0 && state.lock < 4) &&
    Number.isFinite(state.windup) && state.windup >= 0 && state.windup <= SLAM_WINDUP &&
    Number.isFinite(state.remaining) && Number.isFinite(state.elapsed) && Number.isSafeInteger(state.kills) &&
    typeof state.radio === 'string' && state.radio.length < 500 && Number.isFinite(state.radioTime) &&
    Array.isArray(state.enemies) && state.enemies.length <= 60 && state.enemies.every((enemy) =>
      Array.isArray(enemy) && enemy.length === 13 && enemy.every(Number.isFinite) && Number.isInteger(enemy[1]) && enemy[1] >= 7 && enemy[1] <= 13) &&
    (state.slam === null || Array.isArray(state.slam) && state.slam.length === 3 && state.slam.every(Number.isFinite));
}

export function outbreakHit(ray, enemy, range) {
  const { x, z, giant, model: { root } } = enemy;
  const { y } = root.position;
  const scale = root.scale.y;
  const body = characterHit(ray, x, y, z, 1.8 * scale, range, scale);
  if (!giant) return body;
  const halfWidth = 0.15 * scale;
  neckBox.min.set(x - halfWidth, y + 1.43 * scale, z - halfWidth);
  neckBox.max.set(x + halfWidth, y + 1.54 * scale, z + halfWidth);
  if (!ray.intersectBox(neckBox, neckHit)) return body;
  const distance = ray.origin.distanceTo(neckHit);
  return distance < range ? { zone: 'neck', distance } : body;
}

function clock(seconds) {
  const remaining = Math.ceil(seconds);
  return `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
}

export class Outbreak {
  constructor(game, checkpoint = 0, transfer = false, party = null) {
    this.game = game;
    this.party = party;
    this.debug = party?.debug ?? game.playMode === 'zombie-debug';
    this.holdSeconds = this.debug ? DEBUG_HOLD_SECONDS : HOLD_SECONDS;
    this.enemies = [];
    this.pool = [];
    this.nextEnemyId = 0;
    this.slam = new THREE.Mesh(new THREE.CircleGeometry(SLAM_RADIUS, 48), new THREE.MeshBasicMaterial({
      color: 0xff4d24, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.slam.rotation.x = -Math.PI / 2;
    this.slam.visible = false;
    game.scene.add(this.slam);
    this.helicopter = rescueHelicopter(game.scene, landing);
    game.movement.surfaces.moving.add(this.helicopter.root);
    const line = new Batch();
    for (const side of [-1, 1]) {
      line.floor(0, 0, side * HALF_SIZE, HALF_SIZE * 2, 0.3, '#ffc466');
      line.floor(side * HALF_SIZE, 0, 0, 0.3, HALF_SIZE * 2, '#ffc466');
    }
    this.perimeter = line.build(game.scene);
    this.radio = '';
    this.radioTime = 0;
    this.index = checkpoint;
    this.kills = 0;
    this.elapsed = 0;
    if (party?.remote) {
      this.phase = 'arrival';
      this.perimeter.visible = false;
    } else if (transfer) this.beginDrive();
    else if (checkpoint === zones.length) {
      this.phase = 'board';
      this.perimeter.visible = false;
      this.helicopter.root.visible = true;
      this.transmit('Bird is on the ground. Press F beside the cabin.');
    } else this.beginArrival();
  }

  get objective() { return zones[this.index] ?? landing; }
  get checkpoint() { return this.phase === 'drive' ? zones[this.index - 1] : this.objective; }
  get halfSize() { return HALF_SIZE; }
  get bounds() { return this.phase === 'hold' && this.round < 5 ? { x: this.objective.x, z: this.objective.z, halfSize: HALF_SIZE } : null; }
  get round() { return Math.min(5, this.index + 1); }
  get flying() { return this.phase === 'flight' || this.phase === 'complete'; }
  get giantWarning() {
    if (!this.boss?.giant || !this.boss.hp || this.boss.lock == null) return null;
    const mine = this.boss.lock === (this.party?.slot ?? 0);
    const label = mine ? 'GIANT LOCKED ON YOU' : `GIANT TARGET · SURVIVOR ${this.boss.lock + 1}`;
    const remaining = this.boss.slamTime;
    const player = this.game.footPlayer.current;
    const danger = this.slam.visible && player.y < 3.6 && distance(player, this.slam.position) < SLAM_RADIUS;
    return { danger, label, time: this.slam.visible ? Math.max(0, remaining) : null,
      progress: this.slam.visible ? Math.max(0, remaining / SLAM_WINDUP) : 0 };
  }
  get inZone() {
    if (this.party?.remote) return this.remoteInZone;
    const { car, player } = this.game;
    if (car) return false;
    if (this.phase === 'hold' && this.round === 5) return true;
    return this.party ? this.party.targets().some((target) => this.contains(target.pos)) : this.contains(player);
  }
  get roster() {
    if (this.party) return this.party.targets();
    const g = this.game;
    return g.health > 0 ? [{ id: 0, pos: g.pos, motion: g.movement, car: g.car, damage: (damage) => g.damage(damage) }] : [];
  }
  contains({ x, z }, margin = 0) {
    return Math.abs(x - this.objective.x) <= HALF_SIZE - margin &&
      Math.abs(z - this.objective.z) <= HALF_SIZE - margin;
  }
  get canBoard() {
    return this.phase === 'board' && !this.game.car && distance(this.game.pos, landing) < 4.8 && this.game.movement.current.y < 4;
  }
  get instruction() {
    if (this.phase === 'complete') return 'All five districts secured.';
    if (this.phase === 'flight') return 'On board. Leaving Port Sable.';
    if (this.phase === 'board') return this.game.car ? 'Stop and press F to get out.' : 'Walk to the helicopter and press F to board.';
    if (this.phase === 'drive') return this.game.car ? 'Drive to the amber marker.' : 'Press F beside a car. Drive to the next marker.';
    if (this.phase === 'arrival') return this.game.car ? 'Stop and press F to start the defense on foot.' : 'Enter the amber square on foot to start the defense.';
    if (!this.inZone) return this.game.car ? 'Get out inside the square to defend it.' : 'Stay inside the amber square.';
    if (this.boss?.giant && this.boss.hp > 0) return `Grapple the giant and shoot its glowing neck · ${this.boss.hp} HP`;
    if (!this.debug && this.boss?.hp > 0) return `Defeat ${this.boss.name} · ${this.boss.hp} HP`;
    return this.round === 5 ? 'Survive the final wave anywhere in the city.' : 'Hold the amber square on foot.';
  }
  get progress() {
    if (this.phase === 'hold') return `${clock(this.remaining)} ${this.inZone ? 'remaining' : '· paused'} · ${this.kills} down`;
    if (this.flying) return `5 / 5 secure · ${this.kills} down`;
    return `${this.index} / 5 secure · ${Math.round(distance(this.game.pos, this.objective))} m`;
  }

  transmit(text) {
    this.radio = text;
    this.radioTime = Math.max(6, text.length / 13);
    this.game.sound.dispatch(text);
  }

  beginHold() {
    this.phase = 'hold';
    this.remaining = this.holdSeconds;
    this.spawnIn = 0;
    this.boss = null;
    this.attackCooldown = 1.2;
    this.perimeter.visible = this.round < 5;
    this.perimeter.position.set(this.objective.x, 0.24, this.objective.z);
    this.setBounds(this.bounds);
    this.game.combat.setSupplyPoints(this.supplyPoints());
    this.transmit(`${this.objective.message} Incoming: ${ZOMBIES[this.index].name}.`);
    for (let i = 0; i < HORDE_MULTIPLIER * (6 + this.round); i++) this.spawn();
  }

  supplyPoints() {
    const { x, z } = this.objective;
    const clear = (point) => !this.game.city.blocked(point.x, point.z, 1.5) &&
      !this.game.vehicles.some((car) => distance(car, point) < 3);
    const points = [[5, 5], [-5, -5], [12, 4], [-12, -4], [-4, 12], [4, -12]]
      .map(([dx, dz]) => ({ x: x + dx, z: z + dz })).filter(clear);
    // Keep the solo placements and add one shared supply per extra survivor.
    const extra = Math.max(0, (this.party?.targets().length ?? 1) - 1);
    const backup = [[-4, -12], [4, 12], [-5, 5], [5, -5], [0, 16], [0, -16]];
    points.push(...backup.map(([dx, dz]) => ({ x: x + dx, z: z + dz })).filter(clear).slice(0, extra));
    stations.forEach((station, i) => {
      if (this.round === 5 || this.contains(station)) points.push(platformPoint(i, -5.9, 5));
    });
    return points;
  }

  spawn(boss = false) {
    const g = this.game;
    const targets = this.roster;
    const focus = this.round === 5 && targets.length ? targets[Math.floor(g.rng() * targets.length)].pos : this.objective;
    let point;
    for (let attempt = 0; attempt < 72; attempt++) {
      const angle = g.rng() * TAU;
      const r = 40 + g.rng() * 27;
      let x = focus.x + Math.sin(angle) * r;
      let z = focus.z + Math.cos(angle) * r;
      const lane = (g.rng() - 0.5) * 9;
      const streetX = streetCenter(x), streetZ = streetCenter(z);
      if (Math.abs(x - streetX) < Math.abs(z - streetZ)) x = streetX + lane;
      else z = streetZ + lane;
      const candidate = { x, z };
      const approach = distance(candidate, focus);
      if (approach < MIN_SPAWN_DISTANCE || approach > 78 || g.city.blocked(x, z, 0.9) ||
        targets.some(({ pos }) => distance(candidate, pos) < MIN_SPAWN_DISTANCE) ||
        g.vehicles.some((car) => distance(car, candidate) < 3) || this.enemies.some((e) => distance(e, candidate) < 1.65)) continue;
      point = candidate;
      break;
    }
    if (!point) return;
    const final = boss && this.round === 5;
    const variant = ZOMBIES[this.index];
    const type = boss ? (final ? 10 : 9) : variant.type;
    const pooled = this.pool.findIndex((e) => e.type === type);
    const enemy = pooled < 0 ? { type, model: g.models.person(type), bar: createHealthBar(true) } : this.pool.splice(pooled, 1)[0];
    const hp = boss ? (final ? 2400 : 450 + 130 * this.round) : 120 + 50 * this.index;
    const scale = boss ? (final ? GIANT_SCALE : 1.52) : variant.scale;
    Object.assign(enemy, point, { id: ++this.nextEnemyId, hp, maxHp: hp, boss, giant: final, phase: g.rng() * TAU,
      swing: 0, hitWait: 0, downTime: 0, targetId: null, lock: null, slamTime: 0, slamCooldown: 3, leap: null, platform: null, stairs: null,
      pace: boss ? (final ? 5.5 : 3.45) : variant.pace + g.rng() * 0.55,
      reach: variant.reach, damage: variant.damage,
      h: Math.atan2(g.pos.x - point.x, point.z - g.pos.z) });
    enemy.model.root.scale.setScalar(scale);
    enemy.model.root.userData.actor = true;
    enemy.model.root.rotation.set(0, -enemy.h, 0);
    g.placePerson(enemy);
    g.scene.add(enemy.model.root, enemy.bar);
    if (final) g.movement.surfaces.moving.add(enemy.model.root);
    this.enemies.push(enemy);
    if (boss) {
      this.boss = enemy;
      enemy.name = final ? 'the Foundry King' : 'the Breaker';
      this.transmit(final ? 'Grapple the Foundry King and shoot its glowing neck. Run or swing out of the red circle before it slams.' :
        this.debug ? 'A Breaker is here. Hold the square until the timer runs out.' : 'A Breaker is coming through. Take it down before we move on.');
    }
  }

  retire(enemy) {
    if (enemy.giant) {
      this.game.movement.surfaces.moving.delete(enemy.model.root);
      this.slam.visible = false;
    }
    this.game.scene.remove(enemy.model.root, enemy.bar);
    this.enemies.splice(this.enemies.indexOf(enemy), 1);
    this.pool.push(enemy);
  }

  clearHorde() {
    for (const enemy of [...this.enemies]) this.retire(enemy);
  }

  hit(enemy, amount, zone, motion) {
    if (enemy.hp <= 0) return false;
    if (enemy.giant) {
      const height = motion?.current.y ?? 0;
      if (zone !== 'neck' || motion?.rope?.anchor.object !== enemy.model.root ||
        height < enemy.model.root.position.y + 0.8 * GIANT_SCALE) return false;
    }
    enemy.hp = Math.max(0, enemy.hp - amount);
    if (enemy.hp === 0) {
      if (enemy.giant) this.slam.visible = false;
      enemy.downTime = 1.3;
      this.kills++;
      if (enemy.boss) this.transmit('Heavy down. Keep the perimeter clear.');
    }
    return true;
  }

  setBounds(bounds) {
    if (this.party) this.party.setBounds(bounds);
    else this.game.movement.setBounds(bounds);
  }

  updateSlam(enemy, dt, targets, target) {
    if (enemy.slamTime > 0) {
      enemy.slamTime -= dt;
      if (enemy.slamTime > 0) return true;
      for (const player of targets) {
        if (distance(player.pos, this.slam.position) < SLAM_RADIUS && player.motion.current.y < 3.6) player.damage(45);
      }
      this.slam.visible = false;
      this.game.sound.fx('explosion');
      enemy.slamCooldown = 4.25;
      return true;
    }
    enemy.slamCooldown -= dt;
    if (enemy.slamCooldown <= 0 && distance(enemy, target.pos) < SLAM_RADIUS + 2) {
      enemy.slamTime = SLAM_WINDUP;
      this.slam.position.set(enemy.x, 0.25, enemy.z);
      this.slam.visible = true;
      this.game.sound.fx('impact');
      return true;
    }
    return false;
  }

  // Stalkers approach the end of the deck before vaulting up, so they cannot
  // attack through a station floor or simply materialize beside a survivor.
  stalkerTarget(enemy, target, dt) {
    const platform = platformAt(target.motion.current);
    const sameSide = platform && enemy.platform && platform.index === enemy.platform.index &&
      Math.sign(platform.across) === Math.sign(enemy.platform.across);
    if (!enemy.leap && (!platform && !enemy.platform || sameSide)) return target.pos;
    if (!enemy.leap) {
      const { index, across, along } = enemy.platform ?? platform;
      const end = Math.sign(along || 1);
      const edge = platformPoint(index, 6 * Math.sign(across), end * 17);
      const street = platformPoint(index, 6 * Math.sign(across), end * 22, -PLATFORM);
      const approach = enemy.platform ? edge : street;
      if (distance(enemy, approach) > 1.15) return approach;
      enemy.leap = { from: enemy.model.root.position.clone(), to: enemy.platform ? street : edge,
        platform: enemy.platform ? null : platform, time: 0 };
    }
    const jump = enemy.leap;
    const t = Math.min(1, jump.time += dt / 1.2);
    const p = enemy.model.root.position.lerpVectors(jump.from, jump.to, t);
    p.y += 6.3 * Math.sin(Math.PI * t);
    enemy.x = p.x;
    enemy.z = p.z;
    if (t === 1) {
      enemy.platform = jump.platform;
      enemy.leap = null;
    }
    return null;
  }

  stationTarget(enemy, target, dt) {
    const platform = stationAccessAt(target.motion.current);
    const from = enemy.platform;
    if (!enemy.stairs) {
      const sameDeck = from && platform && !platform.onStairs && from.index === platform.index &&
        Math.sign(from.across) === Math.sign(platform.across);
      if ((!from && !platform) || sameDeck) return target.pos;
      const { index, across } = from ?? platform;
      const path = stationStairPath(index, Math.sign(across));
      if (from) path.reverse();
      if (distance(enemy, path[0]) > 0.52) return path[0];
      enemy.stairs = { path, next: 0, destination: from ? null : platform };
    }
    const { stairs } = enemy;
    const goal = stairs.path[stairs.next];
    const current = enemy.model.root.position;
    const dx = goal.x - current.x, dy = goal.y - current.y, dz = goal.z - current.z;
    const left = Math.hypot(dx, dy, dz);
    const step = enemy.pace * 0.9 * dt;
    const travel = left <= step ? 1 : step / left;
    if (Math.hypot(dx, dz) > 0.015) enemy.h += angleDelta(enemy.h, Math.atan2(dx, -dz)) * Math.min(1, dt * 10);
    current.set(current.x + dx * travel, current.y + dy * travel, current.z + dz * travel);
    enemy.x = current.x;
    enemy.z = current.z;
    if (travel === 1 && ++stairs.next === stairs.path.length) {
      enemy.platform = stairs.destination;
      enemy.stairs = null;
    }
    return null;
  }

  animateEnemy(enemy, dt, pace, slamming = false) {
    const { model } = enemy;
    enemy.phase += dt * (pace || enemy.pace * 0.35) * 2.7;
    model.root.rotation.y = -enemy.h;
    posePerson(model, enemy.phase, pace);
    model.arms[0].rotation.x = slamming ? 2.4 : 1.19 + 0.18 * Math.sin(enemy.phase);
    model.arms[1].rotation.x = slamming ? 2.4 : enemy.swing ? 1.7 : 1.07 - 0.2 * Math.sin(enemy.phase);
    model.root.rotation.z = Math.sin(enemy.phase / 2) * 0.066;
  }

  chase(enemy, dt, targets) {
    const g = this.game;
    const { model } = enemy;
    if (enemy.hp <= 0) {
      enemy.downTime -= dt;
      model.root.rotation.z = Math.min(Math.PI / 2, model.root.rotation.z + dt * 5);
      if (enemy.downTime <= 0) this.retire(enemy);
      return;
    }
    enemy.swing = Math.max(0, enemy.swing - dt);
    enemy.hitWait = Math.max(0, enemy.hitWait - dt);
    let player = enemy.giant ? targets.find((target) => target.id === enemy.targetId) : null;
    if (!player) {
      for (const candidate of targets) {
        if (!player || distance(candidate.pos, enemy) < distance(player.pos, enemy)) player = candidate;
      }
    }
    if (!player) return;
    if (enemy.giant) {
      enemy.targetId = player.id;
      enemy.lock = player.slot ?? 0;
    }
    const vault = enemy.type === 13 && (enemy.leap || (!enemy.stairs && platformAt(player.motion.current)));
    const goal = enemy.giant ? player.pos : vault ? this.stalkerTarget(enemy, player, dt) : this.stationTarget(enemy, player, dt);
    if (!goal) {
      // Attack players on the same staircase without hitting anyone through a deck.
      if (enemy.stairs) this.tryBite(enemy, player, distance(player.pos, enemy));
      this.animateEnemy(enemy, dt, enemy.pace);
      return;
    }
    const near = distance(goal, enemy);
    const clear = g.city.sight(enemy, goal);
    const target = clear ? goal : roadRoute(enemy, goal).find((p) => distance(enemy, p) > 1) ?? goal;
    const bearing = Math.atan2(target.x - enemy.x, enemy.z - target.z);
    enemy.h += angleDelta(enemy.h, bearing) * Math.min(1, dt * 7);
    const scale = model.root.scale.y;
    const slamming = enemy.giant && this.updateSlam(enemy, dt, targets, player);
    const pace = !slamming && near > (goal === player.pos ? 0.95 * scale : 0.36) ? enemy.pace : 0;
    let vx = Math.sin(enemy.h) * pace, vz = -Math.cos(enemy.h) * pace;
    for (const other of this.enemies) {
      if (other === enemy || other.hp <= 0) continue;
      if (Math.abs(other.model.root.position.y - model.root.position.y) > 2) continue;
      const dx = enemy.x - other.x, dz = enemy.z - other.z;
      const spacing = 0.49 * (scale + other.model.root.scale.y);
      const d2 = dx * dx + dz * dz;
      if (d2 === 0 || d2 >= spacing * spacing) continue;
      const force = (spacing / Math.sqrt(d2) - 1) * 5;
      vx += dx * force;
      vz += dz * force;
    }
    const prevX = enemy.x, prevZ = enemy.z;
    if (!slamming) g.stepPerson(enemy, vx * dt, vz * dt);
    if (pace && prevX === enemy.x && prevZ === enemy.z) {
      g.stepPerson(enemy, -vz * dt, vx * dt);
    }
    if (goal === player.pos && !enemy.giant && !enemy.platform && player.car && near < 2.4 && Math.abs(player.car.speed) > 5 && !enemy.hitWait) {
      this.hit(enemy, Math.round(Math.abs(player.car.speed) * 9));
      enemy.hitWait = 1;
    } else if (goal === player.pos && !enemy.giant && clear) this.tryBite(enemy, player, near);
    g.placePerson(enemy);
    if (enemy.platform) model.root.position.y = PLATFORM;
    this.animateEnemy(enemy, dt, pace, slamming);
  }

  tryBite(enemy, player, near) {
    const root = enemy.model.root;
    const height = player.motion.current.y - root.position.y;
    if (player.car || enemy.hitWait || near >= enemy.reach * root.scale.y || height < -0.5 || height >= 2.1 * root.scale.y) return;
    enemy.hitWait = 1.35;
    enemy.swing = 0.4;
    if (this.attackCooldown <= 0) {
      this.attackCooldown = 0.65;
      player.damage(enemy.boss ? 17 : enemy.damage);
    }
  }

  secure() {
    const g = this.game;
    this.clearHorde();
    this.boss = null;
    this.index++;
    if (this.party) this.party.heal();
    else g.health = 100;
    const previous = zones[this.index - 1];
    if (!this.party && !g.vehicles.some((v) => v.hp > 0 && distance(v, previous) < 32)) {
      const side = g.vehicles.some((v) => distance(v, { x: previous.x + 6, z: previous.z + 6 }) < 5) ? -6 : 6;
      const spare = g.addCar('sedan', '#577e83', previous.x + side, previous.z + 6, 0, 'parked');
      spare.owned = true;
    }
    g.sound.fx('job');
    g.waypoint = null;
    this.beginDrive();
    g.updateMarker();
    g.setRoute();
  }

  beginDrive() {
    this.phase = 'drive';
    this.driven = 0;
    this.perimeter.visible = false;
    this.setBounds(null);
    this.game.combat.setSupplyPoints([]);
    this.helicopter.root.visible = this.index === zones.length;
    this.transmit(this.index === zones.length ? 'All five districts are clear. Drive to Foundry Landing, get out and board the helicopter.' :
      `Sector secure. Grab a car and drive to ${this.objective.name}. We need you there on foot.`);
  }

  beginArrival() {
    this.phase = 'arrival';
    this.perimeter.visible = false;
    this.transmit(this.party && this.index === 0 ? 'The squad starts on foot. Clear this district to unlock the convoy.' :
      'You are at the perimeter. Get out inside the amber square to start the defense.');
  }

  board() {
    if (!this.canBoard) return;
    const g = this.game;
    this.phase = 'flight';
    this.elapsed = 0;
    g.movement.release();
    g.clearFootControls();
    g.marker.visible = false;
    g.route = [];
    this.transmit('You got them out. Five districts, one last flight. Welcome aboard.');
  }

  updateFlight(dt) {
    if (this.phase === 'complete') return;
    const g = this.game;
    this.elapsed += dt;
    this.helicopter.spin(dt);
    this.positionFlight(this.elapsed);
    if (this.elapsed >= 7) {
      this.phase = 'complete';
      g.sound.fx('job');
      g.onEvacuated?.();
    }
  }

  positionFlight(elapsed) {
    const g = this.game;
    const t = Math.min(1, elapsed / 7);
    const { root } = this.helicopter;
    root.position.set(landing.x, 0.15 + 31 * t * t, landing.z - 29 * t * t * t);
    root.rotation.x = -0.13 * t;
    g.camera.position.set(landing.x + 7, 3 + 19 * t * t, landing.z + 8 - 20 * t * t * t);
    g.camera.lookAt(root.position.x, root.position.y + 1.6, root.position.z);
    g.camera.updateMatrixWorld();
  }

  update(dt) {
    const g = this.game;
    this.radioTime = Math.max(0, this.radioTime - dt);
    if (this.helicopter.root.visible) this.helicopter.spin(dt);
    if (this.phase === 'drive') {
      if (!g.car) return;
      if (this.driven >= 20 && distance(g.car, this.objective) < 12) {
        g.car.speed = g.car.vx = g.car.vz = 0;
        if (this.index === zones.length) {
          this.phase = 'board';
          this.transmit('Bird is on the ground. Get out and press F beside the cabin.');
        } else {
          this.beginArrival();
        }
      }
      return;
    }
    if (this.phase === 'arrival') {
      if (this.inZone) this.beginHold();
      return;
    }
    if (this.phase !== 'hold') return;
    if (this.inZone) this.remaining = this.remaining <= dt + 1e-8 ? 0 : this.remaining - dt;
    this.attackCooldown -= dt;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      const limit = HORDE_MULTIPLIER * (9 + this.round * 3);
      for (let i = 0; i < HORDE_MULTIPLIER && this.enemies.length < limit; i++) this.spawn();
      this.spawnIn = 2.9 - 0.28 * this.round;
    }
    if (this.round > 1 && !this.boss && (this.round === 5 || this.remaining <= this.holdSeconds / 2)) this.spawn(true);
    const targets = this.roster;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      this.chase(this.enemies[i], dt, targets);
      if (!this.party && !g.health) return;
    }
    if (this.remaining <= 0 && this.inZone && (this.debug || this.round === 1 || this.boss?.hp === 0)) this.secure();
  }

  drawBars(camera) {
    for (const p of this.enemies) {
      drawHealthBar(p.bar, camera, p.x, p.model.root.position.y + 2.05 * p.model.root.scale.y, p.z, p.hp, p.maxHp, 48);
    }
  }

  snapshot() {
    const round = (number) => Math.round(number * 100) / 100;
    return { phase: this.phase, index: this.index, kills: this.kills, remaining: this.remaining ?? 0,
      elapsed: this.elapsed, radio: this.radio, radioTime: this.radioTime, inZone: this.inZone,
      lock: this.boss?.lock ?? null, windup: this.slam.visible ? this.boss.slamTime : 0,
      slam: this.slam.visible ? this.slam.position.toArray() : null,
      enemies: this.enemies.map((enemy) => {
        const root = enemy.model.root;
        return [enemy.id, enemy.type, round(enemy.x), round(enemy.z), root.position.y, round(enemy.h), enemy.hp, enemy.maxHp,
          root.scale.y, round(enemy.phase), round(enemy.pace), round(enemy.swing), round(root.rotation.z)];
      }),
    };
  }

  receive(state) {
    const { game } = this;
    const changedRadio = this.radio !== state.radio;
    const completed = this.phase !== 'complete' && state.phase === 'complete';
    const frame = new Map(this.enemies.map((enemy) => [enemy.id, enemy]));
    const deadOrGone = new Set(frame.keys());
    const wasSlamming = this.slam.visible;
    ({ phase: this.phase, index: this.index, kills: this.kills, remaining: this.remaining,
      radio: this.radio, radioTime: this.radioTime, inZone: this.remoteInZone } = state);
    this.perimeter.visible = Boolean(this.bounds);
    this.perimeter.position.set(this.objective.x, 0.24, this.objective.z);
    this.helicopter.root.visible = this.index === zones.length;
    this.slam.visible = Boolean(state.slam);
    if (state.slam) this.slam.position.fromArray(state.slam);
    if (wasSlamming !== this.slam.visible) game.sound.fx(this.slam.visible ? 'impact' : 'explosion');
    this.boss = null;
    for (const [id, type, x, z, y, h, hp, maxHp, scale, phase, pace, swing, tilt] of state.enemies) {
      let enemy = frame.get(id);
      if (!enemy) {
        const pooled = this.pool.findIndex((entry) => entry.type === type);
        enemy = pooled < 0 ? { type, model: game.models.person(type), bar: createHealthBar(true), target: new THREE.Vector3() } : this.pool.splice(pooled, 1)[0];
        enemy.model.root.position.set(x, y, z);
        game.scene.add(enemy.model.root, enemy.bar);
        this.enemies.push(enemy);
      }
      const giant = type === 10;
      Object.assign(enemy, { id, x, z, h, hp, maxHp, giant, phase, pace, swing, tilt });
      enemy.target.set(x, y, z);
      enemy.model.root.scale.setScalar(scale);
      if (type === 9 || giant) {
        this.boss = enemy;
        enemy.lock = state.lock;
        enemy.slamTime = state.windup;
        enemy.name = giant ? 'the Foundry King' : 'the Breaker';
      }
      deadOrGone.delete(id);
    }
    for (const id of deadOrGone) this.retire(frame.get(id));
    if (changedRadio && this.radio) game.sound.dispatch(this.radio);
    if (this.flying) this.positionFlight(state.elapsed);
    if (completed) game.onEvacuated?.();
  }

  drawRemote(dt) {
    if (this.helicopter.root.visible) this.helicopter.spin(dt);
    for (const enemy of this.enemies) {
      const { model } = enemy;
      model.root.position.lerp(enemy.target, 1 - Math.exp(-22 * dt));
      model.root.rotation.y = -enemy.h;
      posePerson(model, enemy.phase, enemy.hp > 0 ? enemy.pace : 0);
      model.root.rotation.z = enemy.tilt;
      const slamming = enemy.giant && this.slam.visible;
      model.arms[0].rotation.x = slamming ? 2.4 : 1.2;
      model.arms[1].rotation.x = slamming ? 2.4 : enemy.swing ? 1.7 : 1.1;
    }
  }

  dispose() {
    this.clearHorde();
    this.setBounds(null);
    this.game.combat.setSupplyPoints([]);
    this.game.sound.stopDispatch();
    this.game.movement.surfaces.moving.delete(this.helicopter.root);
    this.helicopter.dispose();
    this.perimeter.removeFromParent();
    this.perimeter.traverse((object) => object.geometry?.dispose());
    this.slam.removeFromParent();
    this.slam.geometry.dispose();
    this.slam.material.dispose();
  }
}
