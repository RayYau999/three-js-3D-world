import * as THREE from 'three';
import { angleDelta, clamp, damp, distance, mix, random, TAU } from './geometry.js';
import { STEP, STREETS, EDGE, ROAD } from './city.js';
import { cars, posePerson } from './models.js';

export const contracts = [
  {
    name: 'Night Courier',
    pickup: { x: 3.4, z: -58 },
    drop: { x: -143.7, z: 45 },
    first: 'Pick up the parcel on Lantern Row.',
    last: 'Deliver the parcel to West Docks.',
    reward: 650,
  },
  {
    name: 'Last Fare',
    pickup: { x: 75.2, z: 33 },
    drop: { x: 144, z: -122 },
    first: 'Meet the passenger on Lantern Street.',
    last: 'Take your passenger to Civic Center.',
    reward: 850,
  },
  {
    name: 'Closing Time',
    pickup: { x: 32, z: 141 },
    drop: { x: -68.8, z: -39 },
    first: 'Collect the case in the Ironworks.',
    last: 'Bring the case to the Orchid Lounge.',
    reward: 950,
  },
];
const dirs = [
  { x: 0, z: -1 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
];
const colors = ['#8e4642', '#586e82', '#c0ae8b', '#4a7772', '#6e6573', '#9299a1', '#806749'];
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const screenCentre = new THREE.Vector2(0, 0);
const approach = (x, target, max) => x + clamp(target - x, -max, max);
function readSave() {
  try {
    return JSON.parse(localStorage.getItem('afterdark-progress') || '{}') || {};
  } catch {
    return {};
  }
}

export class Game {
  constructor(scene, camera, art, city, models, sound) {
    Object.assign(this, { scene, camera, art, city, models, sound });
    this.rng = random(90763);
    this.keys = new Set();
    this.vehicles = [];
    this.people = [];
    this.effects = [];
    this.time = 0;
    this.paused = false;
    this.menu = '';
    this.health = 100;
    this.heat = 0;
    this.crimeScore = 0;
    this.escape = 0;
    this.searching = false;
    this.spawnDelay = 0;
    this.lastSeen = { ...city.start };
    const save = readSave();
    this.money = Number.isFinite(save.money) ? clamp(Math.floor(save.money), 0, 99999999) : 1250;
    this.completed = Number.isInteger(save.completed) ? clamp(save.completed, 0, 999999) : 0;
    this.jobStage = save.stage === 1 ? 1 : 0;
    this.waypoint = null;
    this.route = [];
    this.routeTime = 0;
    sound.muted = save.muted === true;
    sound.radio = save.radio === true;
    this.equipment = 0;
    this.aimRay = new THREE.Raycaster();
    this.viewForward = vec();
    this.armPitch = Math.PI / 2;
    this.attackWait = 0;
    this.attackAnim = 0;
    this.phase = 0;
    this.stepHeight = 0;
    this.verticalSpeed = 0;
    this.camYaw = 0.45;
    this.camPitch = 0;
    this.camMode = 0;
    this.orbitTime = 0;
    this.dragging = false;
    this.camLook = vec();
    this.cameraSettled = false;
    const { x, z, h = 0 } = city.start;
    this.player = { x, z, h, model: models.person(0) };
    scene.add(this.player.model.root);
    this.ownCar = this.addCar('coupe', '#a62b38', x, z, h, 'parked');
    this.ownCar.owned = true;
    this.car = this.ownCar;
    this.car.mode = 'player';
    this.player.model.root.visible = false;
    this.populate();
    this.makeMarker();
    this.updateMarker();
    this.updateCamera(1, true);
    this.setRoute();
  }
  get pos() {
    return this.car || this.player;
  }
  get aiming() {
    return !this.car && this.equipment === 1;
  }
  get job() {
    const jobs = this.city.contracts || contracts;
    return jobs[this.completed % jobs.length];
  }
  get objective() {
    return this.jobStage ? this.job.drop : this.job.pickup;
  }
  save() {
    try {
      localStorage.setItem(
        'afterdark-progress',
        JSON.stringify({
          money: this.money,
          completed: this.completed,
          stage: this.jobStage,
          muted: this.sound.muted,
          radio: this.sound.radio,
        }),
      );
    } catch {
      /* Storage is optional. */
    }
  }
  notify(title, detail = '', type = 'info') {
    this.onNotice?.({ title, detail, type });
  }
  addCar(type, paint, x, z, h, mode) {
    const model = this.models.car(type, paint),
      v = {
        type,
        paint,
        x,
        z,
        h,
        mode,
        model,
        speed: 0,
        vx: 0,
        vz: 0,
        steer: 0,
        spin: 0,
        hp: 100,
        hitWait: 0,
        ai: [],
        policeRoute: [],
        repath: 0,
      };
    model.root.position.set(x, this.city.groundHeight(x, z), z);
    model.root.rotation.y = -h;
    this.scene.add(model.root);
    this.vehicles.push(v);
    return v;
  }
  traffic(ix, iz, dir, t, type, paint) {
    const d = dirs[dir],
      gx = STREETS[ix],
      gz = STREETS[iz],
      lane = 3.45;
    const v = this.addCar(
      type,
      paint,
      gx + d.x * t - d.z * lane,
      gz + d.z * t + d.x * lane,
      (dir * Math.PI) / 2,
      'traffic',
    );
    v.node = { ix: ix + d.x, iz: iz + d.z, dir };
    v.cruise = 5.1 + this.rng() * 3.8;
    v.speed = v.cruise;
    return v;
  }
  addPerson(index, x, z, officer = false) {
    const model = this.models.person(index),
      p = {
        x,
        z,
        h: 0,
        model,
        officer,
        phase: this.rng() * 6,
        pace: 0.83 + this.rng() * 0.49,
        panic: 0,
        stun: 0,
        hitWait: 0,
        swing: 0,
        points: [],
        next: 0,
      };
    model.root.position.set(x, this.city.groundHeight(x, z), z);
    this.scene.add(model.root);
    this.people.push(p);
    return p;
  }
  walker(ix, iz, side, t, index) {
    const x = STREETS[ix],
      z = STREETS[iz],
      a = ROAD + 1.42 + this.rng() * 1.25,
      b = STEP - a;
    const points = [
      { x: x + a, z: z + b },
      { x: x + a, z: z + a },
      { x: x + b, z: z + a },
      { x: x + b, z: z + b },
    ];
    const start = points[side],
      end = points[(side + 1) % 4],
      p = this.addPerson(index, mix(start.x, end.x, t), mix(start.z, end.z, t));
    p.points = points;
    p.next = (side + 1) % 4;
    return p;
  }
  populate() {
    const r = this.rng;
    if (this.city.tiles) {
      for (const [i, job] of this.city.contracts.entries()) {
        const stop = this.city.snapWaypoint({ x: job.pickup.x + 12, z: job.pickup.z + 8 });
        const heading = [0, Math.PI / 2].find((h) => !this.carBlocked(stop.x, stop.z, h));
        if (heading !== undefined && this.vehicles.every((v) => distance(v, stop) > 6)) {
          this.addCar(i ? 'sedan' : 'taxi', i ? colors[i] : '#c69b48', stop.x, stop.z, heading, 'parked').owned = true;
        }
        const end = this.city.snapWaypoint({ x: stop.x + 25, z: stop.z - 40 });
        const walk = this.city.roadRoute(job.pickup, end);
        const npc = this.addPerson(i + 1, job.pickup.x, job.pickup.z);
        npc.points = [...walk, ...walk.slice(1, -1).reverse()];
      }
      return;
    }
    this.addCar('taxi', '#c69b48', 7.29, 18.3, -0.03, 'parked');
    this.addCar('sedan', '#536d87', -7.22, 29.3, Math.PI + 0.018, 'parked');
    this.addCar('coupe', '#537f79', 7.28, -39, 0, 'parked');
    this.addCar('sedan', '#b8a48c', -7.16, -21, Math.PI, 'parked');
    this.traffic(3, 2, 2, 59, 'sedan', '#a8a9b0');
    this.traffic(2, 3, 1, 39, 'taxi', '#d4a64e');
    this.traffic(3, 2, 0, 22, 'coupe', '#526a75');
    for (let i = 0; i < 24; i++) {
      const ix = Math.floor(r() * 6),
        iz = Math.floor(r() * 6),
        dir = Math.floor(r() * 2),
        t = 16 + r() * 36;
      let x = STREETS[ix] + (dir ? t : 7.18),
        z = STREETS[iz] + (dir ? -7.15 : t);
      if (this.vehicles.every((v) => Math.hypot(v.x - x, v.z - z) > 6))
        this.addCar(
          i % 4 === 0 ? 'coupe' : 'sedan',
          colors[i % colors.length],
          x,
          z,
          dir ? Math.PI / 2 : 0,
          'parked',
        );
    }
    for (let i = 0; i < 15; i++) {
      const dir = i % 4,
        ix = 1 + Math.floor(r() * 5),
        iz = 1 + Math.floor(r() * 5);
      this.traffic(
        ix,
        iz,
        dir,
        12 + r() * 41,
        i % 5 === 0 ? 'taxi' : i % 4 === 0 ? 'coupe' : 'sedan',
        i % 5 === 0 ? '#d3a454' : colors[i % 7],
      );
    }
    this.walker(3, 3, 0, 0.53, 1);
    this.walker(2, 3, 2, 0.32, 4);
    this.walker(2, 3, 2, 0.58, 2);
    this.walker(3, 3, 0, 0.85, 5);
    this.walker(3, 2, 0, 0.2, 3);
    for (let i = 0; i < 39; i++)
      this.walker(Math.floor(r() * 6), Math.floor(r() * 6), i % 4, r(), 1 + (i % 5));
  }
  makeMarker() {
    this.marker = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffbd5e,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.52, 56), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.095;
    this.marker.add(ring);
    const fade = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), mat.clone());
    fade.material.opacity = 0.09;
    fade.rotation.x = -Math.PI / 2;
    fade.position.y = 0.09;
    this.marker.add(fade);
    this.scene.add(this.marker);
  }
  updateMarker() {
    const { x, z } = this.objective;
    this.marker.position.set(x, this.city.groundHeight(x, z), z);
    this.routeTime = 0;
  }
  setRoute() {
    const { x, z } = this.pos;
    this.route = this.city.roadRoute({ x, z }, this.waypoint || this.objective);
    this.routeTime = 0.65;
  }
  setWaypoint(p) {
    this.waypoint = p;
    this.setRoute();
  }
  jobUpdate() {
    if (this.waypoint && distance(this.pos, this.waypoint) < 5) {
      this.waypoint = null;
      this.routeTime = 0;
      this.notify('Waypoint reached');
    }
    if (distance(this.pos, this.objective) > 4.8) return;
    if (this.jobStage === 0) {
      this.jobStage = 1;
      this.notify(this.completed % 3 === 1 ? 'Passenger on board' : 'Pickup complete', this.job.last, 'job');
    } else {
      const reward = this.job.reward;
      this.money += reward;
      this.completed++;
      this.jobStage = 0;
      this.health = clamp(this.health + 20, 0, 100);
      this.notify('Contract complete', `+$${reward.toLocaleString()}  ·  Next job: ${this.job.name}`, 'job');
    }
    this.sound.fx('job');
    this.updateMarker();
    this.save();
  }
  nearestCar() {
    let best = null,
      min = 4.05;
    for (const c of this.vehicles) {
      const d = distance(c, this.player);
      if (d < min && this.city.sight(c, this.player)) {
        best = c;
        min = d;
      }
    }
    return best;
  }
  carBlocked(x, z, h) {
    const sx = Math.sin(h) * 1.46,
      sz = -Math.cos(h) * 1.46;
    return (
      this.city.blocked(x + sx, z + sz, 1.02) ||
      this.city.blocked(x - sx, z - sz, 1.02) ||
      this.city.blocked(x, z, 1.03)
    );
  }
  stepPerson(p, dx, dz) {
    const lift = p === this.player ? this.stepHeight : 0;
    if (!this.city.blocked(p.x + dx, p.z, 0.31, lift)) p.x += dx;
    if (!this.city.blocked(p.x, p.z + dz, 0.31, lift)) p.z += dz;
  }
  interact() {
    if (this.car) {
      const c = this.car;
      if (Math.abs(c.speed) > 4.3) {
        this.notify('Slow down', 'Brake before getting out.');
        return;
      }
      const exits = [
        [-1.85, 0],
        [1.85, 0],
        [0, 3.0],
        [0, -3.0],
      ];
      const open = exits
        .map(([x, z]) => ({
          x: c.x + x * Math.cos(c.h) - z * Math.sin(c.h),
          z: c.z + x * Math.sin(c.h) + z * Math.cos(c.h),
        }))
        .find(
          (p) =>
            !this.city.blocked(p.x, p.z, 0.35) && this.city.sight(c, p) &&
            !this.vehicles.some((v) => v !== c && distance(v, p) < 1.5),
        );
      if (!open) {
        this.notify('Door blocked', 'Move the vehicle into the clear.');
        return;
      }
      Object.assign(this.player, open, { h: c.h });
      this.player.model.root.visible = true;
      this.player.model.root.position.set(open.x, this.city.groundHeight(open.x, open.z), open.z);
      c.mode = 'parked';
      c.speed = c.vx = c.vz = 0;
      this.car = null;
      this.camYaw = c.h;
      this.camPitch = -0.08;
      this.orbitTime = 0;
      this.cameraSettled = false;
    } else {
      const c = this.nearestCar();
      if (!c) {
        this.notify('No vehicle nearby', 'Move beside a vehicle to get in.');
        return;
      }
      if (c.mode === 'traffic') {
        const ix = clamp(Math.floor((c.x + EDGE) / STEP), 0, 5),
          iz = clamp(Math.floor((c.z + EDGE) / STEP), 0, 5);
        const driver = this.walker(ix, iz, 0, 0.5, 1 + Math.floor(this.rng() * 5));
        driver.x = this.player.x;
        driver.z = this.player.z;
        driver.h = c.h + Math.PI / 2;
        driver.panic = 6;
      }
      if (!c.owned) {
        this.crime(c.type === 'police' ? 1.5 : 0.85, 'Vehicle theft');
        c.owned = true;
      }
      this.car = c;
      c.mode = 'player';
      this.player.model.root.visible = false;
      c.vx = Math.sin(c.h) * c.speed;
      c.vz = -Math.cos(c.h) * c.speed;
      this.camYaw = c.h + 0.12;
      this.camPitch = 0;
      this.orbitTime = 0;
      this.stepHeight = 0;
      this.verticalSpeed = 0;
    }
    this.routeTime = 0;
    this.sound.fx('door');
  }
  crime(weight, label) {
    if (!this.city.combat) return;
    const old = this.heat;
    this.crimeScore = clamp(this.crimeScore + weight, 0.2, 5);
    this.heat = Math.ceil(this.crimeScore);
    this.escape = 14 + this.heat * 3;
    this.lastSeen = { x: this.pos.x, z: this.pos.z };
    if (this.heat !== old) {
      this.notify(label, `Wanted level ${this.heat}  ·  Patrol dispatched`, 'heat');
      this.sound.fx('heat');
      this.spawnDelay = Math.min(0.65, this.spawnDelay);
    }
  }
  spawnPolice() {
    const p = this.lastSeen;
    let best = null,
      score = Infinity;
    for (const x of STREETS)
      for (const z of STREETS) {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < 46 || d > 139) continue;
        const s = Math.abs(d - 78) + this.rng() * 31;
        if (s < score && !this.vehicles.some((v) => Math.hypot(x - v.x, z - v.z) < 7)) {
          best = { x: x + 2.9, z };
          score = s;
        }
      }
    if (!best) return;
    const h = Math.atan2(p.x - best.x, best.z - p.z);
    this.addCar('police', '#2f4055', best.x, best.z, h, 'police');
  }
  clearPatrols() {
    for (const v of this.vehicles.filter((v) => v.mode === 'police')) {
      this.scene.remove(v.model.root);
      for (const beacon of v.model.beacons) beacon.material.dispose();
      this.vehicles.splice(this.vehicles.indexOf(v), 1);
    }
    for (const p of this.people.filter((p) => p.officer)) {
      this.scene.remove(p.model.root);
      this.people.splice(this.people.indexOf(p), 1);
    }
  }
  heatUpdate(dt) {
    if (!this.heat) return;
    const patrols = this.vehicles.filter((c) => c.mode === 'police');
    const count = Math.min(3, this.heat + 1);
    this.spawnDelay -= dt;
    if (patrols.length < count && this.spawnDelay <= 0) {
      this.spawnPolice();
      this.spawnDelay = 4.5;
    }
    const spotted = [...patrols, ...this.people.filter((p) => p.officer && !p.stun)].some(
      (c) => distance(c, this.pos) < (this.car ? 35 : 23) && this.city.sight(c, this.pos),
    );
    if (spotted) {
      this.escape = 14 + this.heat * 3;
      this.lastSeen.x = this.pos.x;
      this.lastSeen.z = this.pos.z;
    } else this.escape -= dt;
    this.searching = !spotted && this.escape < 12 + this.heat * 3;
    if (this.escape <= 0) {
      this.money += this.heat * 75;
      this.heat = this.crimeScore = 0;
      this.searching = false;
      this.clearPatrols();
      this.notify('Pursuit escaped', 'The streets are quiet again.');
      this.save();
    }
  }
  restart(reason = 'Back at the garage') {
    this.clearPatrols();
    if (this.car && this.car !== this.ownCar) {
      this.car.mode = 'parked';
      this.car.speed = 0;
    }
    const c = this.ownCar;
    Object.assign(c, { h: 0, ...this.city.start, hp: 100, vx: 0, vz: 0, speed: 0, steer: 0, mode: 'player' });
    this.car = c;
    this.health = 100;
    this.heat = this.crimeScore = 0;
    this.searching = false;
    this.player.model.root.visible = false;
    this.cancelPointer?.();
    this.waypoint = null;
    this.keys.clear();
    this.camYaw = c.h + 0.48;
    this.camPitch = 0;
    this.camMode = 0;
    this.orbitTime = 0;
    this.cameraSettled = false;
    this.setRoute();
    this.updateCarModel(c, 0);
    this.notify(reason, `${this.city.streetName(c)}  ·  ${this.city.district(c)}`);
  }
  damage(amount) {
    this.health = Math.max(0, this.health - amount);
    this.onDamage?.();
    if (this.health <= 0) {
      this.money = Math.max(0, this.money - 175);
      this.save();
      this.restart('Busted');
    }
  }
  impact(v, amount) {
    if (v.hitWait > 0) return;
    v.hitWait = 0.85;
    v.hp = Math.max(0, v.hp - amount);
    this.sound.fx('impact');
    this.onDamage?.();
    if (v.hp <= 0) {
      this.money = Math.max(0, this.money - 125);
      this.save();
      this.restart('Vehicle wrecked');
    }
  }
  drive(dt) {
    const c = this.car,
      data = cars[c.type],
      forward = this.down('KeyW', 'ArrowUp'),
      back = this.down('KeyS', 'ArrowDown'),
      slide = this.down('Space');
    const turn = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0),
      oldSpeed = c.speed;
    const sidewalk = this.city.sidewalk(c.x, c.z),
      limit = sidewalk ? 15 : data.top;
    if (forward && !back)
      c.speed += dt * (c.speed < 0 ? 18 : data.accel * (1 - (0.64 * Math.max(c.speed, 0)) / data.top));
    else if (back && !forward) c.speed -= dt * (c.speed > 0 ? 19 : 5.7);
    else c.speed = approach(c.speed, 0, dt * (1.65 + Math.abs(c.speed) * 0.067));
    if (slide) c.speed = approach(c.speed, 0, dt * 6.2);
    c.speed = clamp(c.speed, -8.6, data.top);
    if (c.speed > limit) c.speed = approach(c.speed, limit, dt * 12);
    c.steer = damp(c.steer, turn, 7, dt);
    const gain =
      clamp(Math.abs(c.speed) / 4.3, 0, 1) *
      (1.6 - Math.min(0.62, Math.abs(c.speed) * 0.021)) *
      (slide ? 1.52 : 1);
    const h = c.h + c.steer * gain * dt * Math.sign(c.speed);
    if (!this.carBlocked(c.x, c.z, h)) c.h = h;
    const grip = slide ? 2.45 : 7.3;
    c.vx = damp(c.vx, Math.sin(c.h) * c.speed, grip, dt);
    c.vz = damp(c.vz, -Math.cos(c.h) * c.speed, grip, dt);
    let hit = false;
    const x = c.x + c.vx * dt,
      z = c.z + c.vz * dt;
    if (!this.carBlocked(x, c.z, c.h)) c.x = x;
    else {
      c.vx = 0;
      hit = true;
    }
    if (!this.carBlocked(c.x, z, c.h)) c.z = z;
    else {
      c.vz = 0;
      hit = true;
    }
    if (hit) {
      if (Math.abs(c.speed) > 5) this.impact(c, Math.min(26, Math.abs(c.speed) * 0.71));
      c.speed *= -0.23;
    }
    for (const o of this.vehicles) {
      if (o === c || distance(c, o) > 5.1) continue;
      let overlap = 0,
        nx = 0,
        nz = 0;
      for (const ca of [-1.34, 0, 1.34])
        for (const cb of [-1.34, 0, 1.34]) {
          const dx = c.x + Math.sin(c.h) * ca - o.x - Math.sin(o.h) * cb,
            dz = c.z - Math.cos(c.h) * ca - o.z + Math.cos(o.h) * cb,
            dist = Math.hypot(dx, dz),
            depth = 1.94 - dist;
          if (depth > overlap) {
            overlap = depth;
            nx = dx / (dist || 1);
            nz = dz / (dist || 1);
          }
        }
      if (overlap > 0) {
        const xx = c.x + nx * (overlap + 0.015),
          zz = c.z + nz * (overlap + 0.015);
        if (!this.carBlocked(xx, zz, c.h)) {
          c.x = xx;
          c.z = zz;
        }
        if (Math.abs(oldSpeed - o.speed) > 5.5 && c.hitWait <= 0) {
          this.impact(c, Math.min(21, Math.abs(oldSpeed - o.speed) * 0.66));
          if (o.mode === 'police') this.damage(3);
          else if (Math.abs(oldSpeed) > 8) this.crime(0.4, 'Hit and run');
        }
        if (c.vx * nx + c.vz * nz < 0) {
          c.speed *= -0.19;
          c.vx = nx * 0.5;
          c.vz = nz * 0.5;
        }
        o.speed *= 0.85;
      }
    }
    c.model.body.rotation.z = damp(
      c.model.body.rotation.z,
      c.steer * clamp(c.speed / 30, -1, 1) * 0.04,
      6,
      dt,
    );
    c.model.body.rotation.x = damp(
      c.model.body.rotation.x,
      clamp((c.speed - oldSpeed) * 0.016, -0.025, 0.025),
      5,
      dt,
    );
  }
  foot(dt) {
    const p = this.player;
    let x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0),
      z = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    const len = Math.hypot(x, z),
      pace = len ? (this.down('ShiftLeft', 'ShiftRight') ? 6.6 : 3.48) : 0;
    if (len) {
      x /= len;
      z /= len;
      const dx = Math.cos(this.camYaw) * x + Math.sin(this.camYaw) * z,
        dz = Math.sin(this.camYaw) * x - Math.cos(this.camYaw) * z;
      if (!this.aiming) p.h += angleDelta(p.h, Math.atan2(dx, -dz)) * (1 - Math.exp(-14 * dt));
      const ox = p.x,
        oz = p.z;
      this.stepPerson(p, dx * pace * dt, dz * pace * dt);
      for (const c of this.vehicles) {
        if (distance(c, p) > 3.15) continue;
        const rx = p.x - c.x,
          rz = p.z - c.z,
          across = rx * Math.cos(c.h) + rz * Math.sin(c.h),
          along = rx * Math.sin(c.h) - rz * Math.cos(c.h);
        if (Math.abs(across) < 1.38 && Math.abs(along) < 2.57) {
          p.x = ox;
          p.z = oz;
          if (Math.abs(c.speed) > 4 && c.hitWait <= 0) {
            this.damage(8);
            c.hitWait = 1.2;
            c.speed *= 0.35;
          }
          break;
        }
      }
      this.phase += dt * pace * 2.35;
    }
    if (this.stepHeight > 0 || this.verticalSpeed > 0) {
      this.verticalSpeed -= 15.5 * dt;
      const next = Math.max(0, this.stepHeight + this.verticalSpeed * dt);
      const clearance = this.verticalSpeed > 0 ? 1.8 : 0.46;
      const from = Math.min(next, this.stepHeight) + clearance;
      const to = Math.max(next, this.stepHeight) + clearance;
      if (this.city.verticalBlocked?.(p.x, p.z, from, to)) {
        this.verticalSpeed = 0;
      } else {
        this.stepHeight = next;
      }
    }
    p.model.root.position.set(p.x, this.city.groundHeight(p.x, p.z) + this.stepHeight, p.z);
    this.updateCamera(dt);
    posePerson(
      p.model,
      this.phase,
      pace,
      this.attackAnim > 0 ? Math.sin((1 - this.attackAnim / 0.28) * Math.PI) : 0,
    );
    p.model.emitter.visible = this.aiming;
    if (p.model.emitter.visible) {
      // Follow the rendered view. Passing a nearby wall or a pedestrian should
      // never tug the character's arm away from the mouse-look direction.
      const forward = this.camera.getWorldDirection(this.viewForward);
      const heading = Math.atan2(forward.x, -forward.z);
      p.h += angleDelta(p.h, heading) * (1 - Math.exp(-18 * dt));
      const elevation = Math.asin(clamp(forward.y, -1, 1));
      this.armPitch = damp(this.armPitch, Math.PI / 2 + elevation, 22, dt);
      p.model.arms[1].rotation.x = this.armPitch + this.attackAnim * 0.24;
    }
    p.model.root.rotation.y = -p.h;
    if (this.down('KeyJ', 'Attack')) this.attack();
  }
  meleeOpponent() {
    const p = this.player;
    let target = null,
      score = Infinity;
    for (const npc of this.people) {
      const d = distance(p, npc);
      if (d > 2.45 || npc.stun > 0) continue;
      const a = Math.abs(angleDelta(p.h, Math.atan2(npc.x - p.x, p.z - npc.z)));
      if ((d < 1.6 || a < 1.55) && d + a * 3 < score && this.city.sight(p, npc)) {
        score = d + a * 3;
        target = npc;
      }
    }
    return target;
  }
  pulseTrace(ray, limit) {
    const point = vec();
    let target = null;
    for (let d = 0.12; d < limit; d += 0.24) {
      ray.at(d, point);
      if (this.city.occludes(point.x, point.y, point.z)) { limit = d; break; }
    }
    if (this.city.combat) {
      const picker = new THREE.Raycaster(ray.origin, ray.direction, 0, limit);
      for (const entity of [...this.people, ...this.vehicles]) {
        if (!entity.model.root.visible || distance(this.player, entity) > 24) continue;
        entity.model.root.updateWorldMatrix(true, true);
        const parts = entity.model.wheels ? [entity.model.body, ...entity.model.wheels] : [entity.model.root];
        const hit = picker.intersectObjects(parts, true)[0];
        if (hit && hit.distance < limit) {
          picker.far = limit = hit.distance;
          target = entity.model.torso ? entity : null;
        }
      }
    }
    return { point: ray.at(limit, point), target };
  }
  aimHit() {
    this.aimRay.setFromCamera(screenCentre, this.camera);
    const ray = this.aimRay.ray, shoulder = this.player.model.root.position.clone();
    shoulder.y += 1.38;
    const end = ray.intersectSphere(new THREE.Sphere(shoulder, 18), vec());
    return this.pulseTrace(ray, end ? end.distanceTo(ray.origin) : 18);
  }
  pulse() {
    const start = this.player.model.emitter.localToWorld(vec(0.028, -0.745, -0.1));
    const direction = this.aimHit().point.sub(start);
    const limit = Math.min(18, direction.length() + 0.015);
    // Trace from the hand as well: a clear cursor ray may pass a corner that
    // the character is standing behind. Both traces stop at the first contact.
    const { point, target } = this.pulseTrace(new THREE.Ray(start, direction.normalize()), limit);
    const beam = point.clone().sub(start);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.065, beam.length(), 6),
      new THREE.MeshBasicMaterial({ color: 0x9effe7, transparent: true }),
    );
    mesh.position.copy(start).lerp(point, 0.5);
    mesh.quaternion.setFromUnitVectors(vec(0, 1, 0), beam.normalize());
    this.scene.add(mesh);
    this.effects.push({ mesh, life: 0.17 });
    this.sound.fx('pulse');
    return target;
  }
  attack() {
    if (this.attackWait > 0 || this.paused) return;
    if (this.car) {
      this.sound.fx('horn');
      this.attackWait = 0.5;
      for (const p of this.people) if (!p.officer && distance(p, this.car) < 11) p.panic = 2.5;
      return;
    }
    const p = this.player, pulse = this.equipment === 1;
    if (!pulse && !this.city.combat) return;
    this.attackWait = pulse ? 0.54 : 0.38;
    this.attackAnim = 0.28;
    const target = pulse ? this.pulse() : this.meleeOpponent();
    if (target) {
      const heading = Math.atan2(target.x - p.x, p.z - target.z);
      if (!pulse) p.h = heading;
      target.stun = pulse ? 4.7 : 2.6;
      target.panic = 6;
      this.stepPerson(target, Math.sin(heading) * 0.57, -Math.cos(heading) * 0.57);
      this.crime(target.officer ? 1.15 : 0.66, target.officer ? 'Officer engaged' : 'Street disturbance');
    }
    if (!pulse) this.sound.fx('impact');
    else if (!target) this.crime(0.24, 'Public disturbance');
  }
  nextTraffic(v) {
    const n = v.node,
      x = STREETS[n.ix],
      z = STREETS[n.iz],
      old = dirs[n.dir];
    const choices = [n.dir, n.dir, (n.dir + 1) % 4, (n.dir + 3) % 4].filter((i) => {
      const d = dirs[i];
      return n.ix + d.x >= 0 && n.ix + d.x < 7 && n.iz + d.z >= 0 && n.iz + d.z < 7;
    });
    const choice = choices[Math.floor(this.rng() * choices.length)],
      d = dirs[choice],
      lane = 3.45;
    v.ai.push(
      { x: x - old.x * 8.6 - old.z * lane, z: z - old.z * 8.6 + old.x * lane },
      { x: x + d.x * 8.6 - d.z * lane, z: z + d.z * 8.6 + d.x * lane },
    );
    v.node = { ix: n.ix + d.x, iz: n.iz + d.z, dir: choice };
  }
  autoMove(v, target, desired, dt, isPolice) {
    const h = Math.atan2(target.x - v.x, v.z - target.z),
      turn = angleDelta(v.h, h);
    v.steer = clamp(turn * 2, -1, 1);
    v.h += clamp(turn, -dt * (isPolice ? 2.55 : 1.9), dt * (isPolice ? 2.55 : 1.9));
    v.speed = approach(v.speed, desired, dt * (desired < v.speed ? 10 : 4.7));
    const nx = v.x + Math.sin(v.h) * v.speed * dt,
      nz = v.z - Math.cos(v.h) * v.speed * dt;
    if (!this.carBlocked(nx, nz, v.h)) {
      v.x = nx;
      v.z = nz;
    } else {
      v.speed = 0;
      v.repath = 0;
    }
  }
  trafficUpdate(v, dt) {
    if (!v.ai.length) this.nextTraffic(v);
    const pt = v.ai[0];
    if (distance(v, pt) < 1.75) {
      v.ai.shift();
      return;
    }
    let desired = v.cruise;
    const sx = Math.sin(v.h),
      sz = -Math.cos(v.h);
    if (Math.abs(angleDelta(v.h, Math.atan2(pt.x - v.x, v.z - pt.z))) > 0.32) desired *= 0.67;
    for (const o of this.vehicles) {
      if (o === v) continue;
      const dx = o.x - v.x,
        dz = o.z - v.z,
        along = dx * sx + dz * sz,
        across = Math.abs(dx * sz - dz * sx);
      if (along > 0 && along < 8.5 && across < 1.78) {
        desired = Math.min(desired, Math.max(0, (along - 4.9) * 1.9));
      }
    }
    if (!this.car) {
      const dx = this.player.x - v.x,
        dz = this.player.z - v.z,
        along = dx * sx + dz * sz;
      if (along > 0 && along < 6 && Math.abs(dx * sz - dz * sx) < 1.42) desired = 0;
    }
    this.autoMove(v, pt, desired, dt, false);
  }
  policeUpdate(v, dt) {
    const p = this.pos,
      d = distance(v, p);
    v.repath -= dt;
    if (!this.car && d < 14 && !v.officer && this.city.sight(v, p)) {
      const xx = v.x + Math.cos(v.h) * 1.73,
        zz = v.z + Math.sin(v.h) * 1.73;
      if (!this.city.blocked(xx, zz, 0.33)) v.officer = this.addPerson(6, xx, zz, true);
    }
    if (!this.car && d < 15 && v.officer) {
      v.speed = approach(v.speed, 0, dt * 16);
      return;
    }
    const destination = this.lastSeen;
    const remaining = distance(v, destination);
    const direct = remaining < 39 && this.city.sight(v, destination);
    if (v.repath <= 0 && !direct) {
      v.policeRoute = this.city.roadRoute(v, destination).slice(1);
      v.repath = 1.67;
    }
    while (v.policeRoute.length && distance(v, v.policeRoute[0]) < 3.6) v.policeRoute.shift();
    const target = direct ? destination : v.policeRoute[0] || destination;
    let desired = Math.min(25, 8 + this.heat * 2.2 + remaining * 0.1);
    if (remaining < 5) desired = this.car && d < 6 ? 3.9 : 0;
    if (Math.abs(angleDelta(v.h, Math.atan2(target.x - v.x, v.z - target.z))) > 0.52) desired *= 0.44;
    this.autoMove(v, target, desired, dt, true);
    if (d < 3.65 && this.car && Math.abs(this.car.speed) < 3.6 && v.hitWait <= 0) {
      v.hitWait = 1.5;
      this.damage(11);
    }
  }
  peopleUpdate(dt) {
    for (const p of this.people) {
      p.hitWait = Math.max(0, p.hitWait - dt);
      p.swing = Math.max(0, p.swing - dt);
      p.stun = Math.max(0, p.stun - dt);
      p.panic = Math.max(0, p.panic - dt);
      const near = distance(p, this.pos),
        visible = near < 102;
      p.model.root.visible = visible;
      if (!visible && !p.officer) continue;
      let pace = p.pace,
        target;
      if (this.city.combat && this.car && near < 3.25 && Math.abs(this.car.speed) > 3.0 && p.hitWait <= 0) {
        const c = this.car,
          dx = p.x - c.x,
          dz = p.z - c.z,
          side = dx * Math.cos(c.h) + dz * Math.sin(c.h),
          along = dx * Math.sin(c.h) - dz * Math.cos(c.h);
        if (Math.abs(side) < 1.38 && Math.abs(along) < 2.65) {
          p.hitWait = 4.4;
          p.stun = 2.7;
          p.panic = 6;
          this.stepPerson(
            p,
            Math.cos(c.h) * Math.sign(side || 1) * 1.45,
            Math.sin(c.h) * Math.sign(side || 1) * 1.45,
          );
          this.crime(p.officer ? 1.2 : 0.69, 'Reckless driving');
          this.sound.fx('impact');
          c.speed *= 0.82;
        }
      }
      if (p.stun) pace = 0;
      else if (p.officer) {
        target = this.lastSeen;
        pace = distance(p, target) < 1.35 ? 0 : 4.42;
        if (!this.city.sight(p, target)) {
          const route = this.city.roadRoute(p, target);
          target = route.slice(1).find((q) => distance(q, p) > 1.2) || target;
        }
        if (near < (this.car ? 2.6 : 1.73) && p.hitWait <= 0) {
          p.hitWait = 1.4;
          p.swing = 0.32;
          this.damage(this.car ? 4 : 9);
        }
      } else if (p.panic > 0 || (this.heat && near < 6)) {
        target = { x: p.x + (p.x - this.pos.x), z: p.z + (p.z - this.pos.z) };
        pace = 3.1;
      } else if (p.points.length) {
        target = p.points[p.next];
        if (distance(p, target) < 0.74) {
          p.next = (p.next + 1) % 4;
          target = p.points[p.next];
        }
      }
      if (target) {
        const h = Math.atan2(target.x - p.x, p.z - target.z);
        p.h += angleDelta(p.h, h) * Math.min(1, dt * 6.8);
        const oldX = p.x, oldZ = p.z;
        this.stepPerson(p, Math.sin(p.h) * pace * dt, -Math.cos(p.h) * pace * dt);
        // Step around a lamp or tree when it interrupts a sidewalk route.
        if (pace > 0 && Math.hypot(p.x - oldX, p.z - oldZ) < pace * dt * 0.18) {
          const dx = Math.cos(p.h) * pace * dt, dz = Math.sin(p.h) * pace * dt;
          const side = this.city.blocked(p.x + dx, p.z + dz, 0.31) ? -1 : 1;
          this.stepPerson(p, dx * side, dz * side);
        }
      }
      p.phase += dt * pace * 2.6;
      p.model.root.position.set(p.x, this.city.groundHeight(p.x, p.z) - (p.stun ? 0.09 : 0), p.z);
      p.model.root.rotation.y = -p.h;
      posePerson(p.model, p.phase, pace, p.swing > 0 ? 0.92 : 0, p.stun > 0);
    }
  }
  updateCarModel(v, dt) {
    v.model.root.position.set(v.x, this.city.groundHeight(v.x, v.z), v.z);
    v.model.root.rotation.y = -v.h;
    if (this.city.tiles) {
      const { groundHeight } = this.city, sin = Math.sin(v.h), cos = Math.cos(v.h);
      const pitch = groundHeight(v.x + 1.49*sin, v.z - 1.49*cos) - groundHeight(v.x - 1.49*sin, v.z + 1.49*cos);
      const roll = groundHeight(v.x + cos, v.z + sin) - groundHeight(v.x - cos, v.z - sin);
      const rotation = v.model.root.rotation;
      rotation.order = 'YXZ';
      rotation.x = damp(rotation.x, Math.atan2(pitch || 0, 2.98), 14, dt);
      rotation.z = damp(rotation.z, Math.atan2(roll || 0, 2), 14, dt);
    }
    v.spin = (v.spin - (v.speed * dt) / 0.442) % TAU;
    for (const w of v.model.wheels) {
      if (w.name === 'frontWheel') w.rotation.y = -v.steer * 0.34;
      w.children[0].rotation.x = v.spin;
    }
    v.model.beacons.forEach((lamp, i) => {
      lamp.material.opacity = this.heat && Math.floor(this.time * 6) % 2 === i ? 0.94 : 0.08;
    });
  }
  orbit(dx, dy) {
    if (!this.car) {
      this.camYaw += dx * 0.003;
      this.camPitch = clamp(this.camPitch - dy * 0.003, -1.15, 1.05);
      return;
    }
    this.camYaw += dx * 0.006;
    this.camPitch = clamp(this.camPitch + dy * 0.013, -0.97, 4.0);
    this.orbitTime = 3.25;
  }
  changeCamera() {
    if (this.car) this.camMode = (this.camMode + 1) % 3;
    else this.camYaw = this.player.h;
    this.camPitch = 0;
    this.orbitTime = 0;
    this.notify('Camera', this.car ? ['Chase view', 'Wide view', 'Close view'][this.camMode] : 'Centered');
  }
  updateCamera(dt, snap = false) {
    const p = this.pos,
      driving = !!this.car,
      vel = driving ? Math.abs(p.speed) : 0;
    this.orbitTime = Math.max(0, this.orbitTime - dt);
    if (driving && !this.orbitTime && !this.dragging) {
      const shoulder = clamp((this.camera.aspect - 0.25) / 0.8, 0.15, 1);
      const offset = vel < 1.4 ? 0.46 * shoulder : 0;
      const follow = snap || !this.cameraSettled ? 1 : 1 - Math.exp(-dt * (vel > 1 ? 2.5 : 0.42));
      this.camYaw += angleDelta(this.camYaw, p.h + offset) * follow;
      this.camPitch = damp(this.camPitch, 0, 1.8, dt);
    }
    const narrow = clamp(1.12 - this.camera.aspect, 0, 0.82);
    const base = this.city.groundHeight(p.x, p.z) + (!driving ? this.stepHeight * 0.58 : 0);
    const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
    const anchor = vec(p.x, base + (driving ? 1.3 : 1.55), p.z);
    let eye, look;
    if (driving) {
      const behind = [7.85, 10.2, 5.75][this.camMode] + Math.min(1.35, vel * 0.04) + narrow * 5.4;
      const elevation = [3.09, 4.9, 2.29][this.camMode] + this.camPitch + narrow * 0.87;
      const lead = this.orbitTime ? 0.62 : 4.15;
      const aim = !this.orbitTime && !this.dragging
        ? this.camYaw + angleDelta(this.camYaw, p.h) * clamp((this.camera.aspect - 0.54) / 0.55, 0, 1)
        : this.camYaw;
      eye = vec(p.x - sin * behind, base + elevation, p.z + cos * behind);
      look = vec(p.x + Math.sin(aim) * lead, base + 1.58, p.z - Math.cos(aim) * lead);
    } else {
      const pitchCos = Math.cos(this.camPitch);
      const forward = vec(sin * pitchCos, Math.sin(this.camPitch), -cos * pitchCos);
      // Offset the view over the shoulder so the centred reticle clears the avatar.
      const shoulder = this.aiming ? 0.75 : 0.3;
      const pivot = vec(p.x + cos * shoulder, anchor.y + 0.28, p.z + sin * shoulder);
      look = pivot.clone().addScaledVector(forward, 8);
      eye = pivot.addScaledVector(forward, -(4.0 + narrow * 1.55));
    }
    const smoothing = snap || !this.cameraSettled ? 1 : 1 - Math.exp(-dt * (driving ? 11 : 28));
    eye.lerp(this.camera.position, 1 - smoothing);
    this.camLook.lerp(look, smoothing);
    // Clip the actual smoothed position, including on the way out of a turn.
    // Clipping just the desired eye lets the interpolated camera cross walls.
    const delta = eye.clone().sub(anchor),
      len = delta.length();
    for (let d = 0.15; d < len + 0.24; d += 0.24) {
      const t = Math.min(d / len, 1);
      if (this.city.occludes(anchor.x + delta.x * t, anchor.y + delta.y * t, anchor.z + delta.z * t)) {
        eye.copy(anchor).addScaledVector(delta, Math.max(0, t - 0.32 / len));
        break;
      }
    }
    this.camera.position.copy(eye);
    this.cameraSettled = true;
    this.camera.lookAt(this.camLook);
    const fov = (driving ? 55 : 57) + Math.min(4, vel * 0.12);
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }
  down(...keys) {
    return keys.some((k) => this.keys.has(k));
  }
  action(code) {
    if (code === 'KeyF') this.interact();
    if (code === 'KeyC') this.changeCamera();
    if (code === 'KeyH' && this.car) this.attack();
    if (code === 'KeyR') {
      this.sound.radio = !this.sound.radio;
      this.save();
      this.notify(
        this.sound.radio ? 'Dusk FM  ·  98.6' : 'Radio off',
        this.sound.radio ? `${this.city.name} after-hours radio` : '',
      );
    }
    if (!this.car && (code === 'KeyQ' || code === 'Digit1' || code === 'Digit2')) {
      this.equipment = code === 'Digit1' ? 0 : code === 'Digit2' ? 1 : 1 - this.equipment;
      const slots = this.city.combat ? ['Fists', 'Pulse stunner'] : ['Unarmed', 'Pulse light'];
      this.notify('Equipped', slots[this.equipment]);
    }
    if (!this.car && code === 'Space' && this.stepHeight === 0) this.verticalSpeed = 5.0;
    if (code === 'Attack' || code === 'KeyJ') this.attack();
  }
  update(dt) {
    if (this.paused) {
      this.sound.update(0, false, false, true, 0, this.time);
      return;
    }
    this.time += dt;
    this.attackWait = Math.max(0, this.attackWait - dt);
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.routeTime -= dt;
    if (this.car) this.drive(dt);
    else this.foot(dt);
    for (const c of this.vehicles) {
      c.hitWait = Math.max(0, c.hitWait - dt);
      if (c.mode === 'traffic') this.trafficUpdate(c, dt);
      if (c.mode === 'police') this.policeUpdate(c, dt);
      c.model.root.visible = distance(c, this.pos) < 133;
      if (c.model.root.visible) this.updateCarModel(c, dt);
    }
    this.peopleUpdate(dt);
    this.heatUpdate(dt);
    this.jobUpdate();
    if (this.routeTime <= 0) this.setRoute();
    this.marker.children[0].material.opacity = 0.62 + Math.sin(this.time * 2.9) * 0.19;
    if (
      !this.heat &&
      this.car &&
      Math.abs(this.car.speed) < 0.35 &&
      distance(this.car, this.city.garage) < 4.0 &&
      (this.health < 100 || this.car.hp < 100)
    ) {
      this.car.hp = this.health = 100;
      this.notify('Service complete', 'Vehicle and health restored');
      this.sound.fx('job');
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const f = this.effects[i];
      f.life -= dt;
      f.mesh.material.opacity = Math.max(0, f.life / 0.17);
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        f.mesh.material.dispose();
        this.effects.splice(i, 1);
      }
    }
    if (this.car) this.updateCamera(dt);
    this.sound.update(
      this.car?.speed || 0,
      !!this.car,
      this.down('KeyW', 'ArrowUp'),
      false,
      this.heat,
      this.time,
    );
  }
}
