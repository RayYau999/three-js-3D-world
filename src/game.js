import * as THREE from 'three';
import { angleDelta, clamp, damp, distance, mix, random, TAU } from './geometry.js';
import RAPIER from '@dimforge/rapier3d-compat';
import { START, GARAGE, STEP, STREETS, EDGE, ROAD, roadRoute } from './city.js';
import { cars, posePerson } from './models.js';
import { createMovement, GRAVITY, ROPE_HEIGHT, STEP as PHYS_STEP } from './physics.js';
import { createCombat, createRifle } from './combat.js';
import { createHealthBar, drawHealthBar } from './targets.js';
import { createDuel } from './duel.js';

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
    this.vehicleRay = new THREE.Ray();
    this.vehicleHitPoint = vec();
    this.vehicleInverse = new THREE.Matrix4();
    this.vehicleBounds = new THREE.Box3(vec(-1.04, 0.18, -2.46), vec(1.04, 1.52, 2.46));
    this.carBodyPosition = vec();
    this.carBodyRotation = new THREE.Quaternion();
    this.carBodyTurn = new THREE.Quaternion();
    this.time = 0;
    this.paused = false;
    this.menu = '';
    this.playMode = 'single';
    this.duel = null;
    this.health = 100;
    this.heat = 0;
    this.crimeScore = 0;
    this.escape = 0;
    this.searching = false;
    this.spawnDelay = 0;
    this.lastSeen = { ...START };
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
    this.attackWait = 0;
    this.attackAnim = 0;
    this.camYaw = 0;
    this.camPitch = 0;
    this.pitch = 0.04;
    this.camMode = 0;
    this.orbitTime = 0;
    this.dragging = false;
    this.camLook = vec();
    this.cameraSettled = false;

    // first-person physics character state (merged from the grapple lab)
    this.GROUND = 0.14;
    this.SPAWN = vec(START.x, this.GROUND + 1.07, START.z);
    this.firing = false;
    this.hookHeld = false;
    this.hookRequested = false;
    this.shotRequested = false;
    this.eyeHeight = 0.69;
    this.footSpeed = 0;
    this.footGrounded = true;
    this.aimTarget = null;
    this.physAcc = 0;
    this.tmp = vec();
    this.forward = vec();
    this.right = vec();
    this.viewDir = vec();
    this.chest = vec();
    this.target = vec();
    this.tip = vec();
    this.physicsInput = { move: vec(), view: vec(), slide: false, sprint: false, reel: false, feed: false };

    // Rapier world built from the existing Port Sable city blocks
    const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    world.timestep = PHYS_STEP;
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(420, 0.5, 420).setTranslation(0, this.GROUND - 0.5, 0).setFriction(0),
    );
    for (const b of city.blocks) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x, b.h / 2, b.z).setFriction(0),
      );
    }
    const edge = EDGE + ROAD + 1.6;
    for (const [x, z, w, d] of [
      [0, -edge, edge * 2, 2],
      [0, edge, edge * 2, 2],
      [-edge, 0, 2, edge * 2],
      [edge, 0, 2, edge * 2],
    ]) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 70, d / 2).setTranslation(x, 69, z));
    }
    this.physicsWorld = world;
    this.movement = createMovement(world, this.SPAWN);
    this.rifle = createRifle();
    this.pendingDamage = 0;
    this.combat = createCombat(scene, world, this.movement, {
      onHurt: (amount) => {
        this.pendingDamage += amount;
      },
      onShot: () => {
        this.sound.fx('shot');
        this.panicNearby(20);
      },
      onReload: () => this.sound.fx('reload'),
      onEmpty: () => this.sound.fx('empty'),
      getPeople: () => this.people,
      onPersonHit: (person, damage, direction, zone) => this.shootPerson(person, damage, direction, zone),
      findVehicleHit: (ray, range) => this.findVehicleHit(ray, range),
      onVehicleHit: (vehicle) => this.shootVehicle(vehicle),
    });

    // grapple cable + surface indicator
    this.ropePoints = new Float32Array(25 * 3);
    this.ropeGeometry = new THREE.BufferGeometry();
    this.ropeAttribute = new THREE.BufferAttribute(this.ropePoints, 3).setUsage(THREE.DynamicDrawUsage);
    this.ropeGeometry.setAttribute('position', this.ropeAttribute);
    this.cable = new THREE.Line(this.ropeGeometry, new THREE.LineBasicMaterial({ color: 0xffd18e }));
    this.cable.frustumCulled = false;
    this.cable.visible = false;
    scene.add(this.cable);
    this.surfaceIndicator = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.22, 16),
      new THREE.MeshBasicMaterial({ color: 0x64ffd9, side: THREE.DoubleSide, toneMapped: false }),
    );
    this.surfaceIndicator.visible = false;
    scene.add(this.surfaceIndicator);
    this.indicatorForward = vec(0, 0, 1);

    this.player = { x: START.x, z: START.z, h: 0 };
    this.ownCar = this.addCar('coupe', '#a62b38', START.x + 3.6, START.z - 2.6, 0, 'parked');
    this.ownCar.owned = true;
    this.car = null;
    this.populate();
    this.makeMarker();
    this.updateMarker();
    this.updateCamera(1, true);
    this.setRoute();
  }
  get pos() {
    return this.car || this.player;
  }
  get footPlayer() {
    return this.duel?.player ?? this.movement;
  }
  get weapon() {
    return this.duel ?? this.combat;
  }
  startDuel(role, slot, send) {
    this.soloPose = { car: this.car, pos: this.movement.current.clone(), yaw: this.camYaw, pitch: this.pitch,
      eyeHeight: this.eyeHeight, player: { ...this.player } };
    this.car = null;
    this.combat.reset(false);
    this.combat.setActive(false);
    for (const v of this.vehicles) v.physicsBody.setEnabled(false);
    for (const { model, bar } of [...this.people, ...this.vehicles]) model.root.visible = bar.visible = false;
    for (const { mesh } of this.effects) mesh.visible = false;
    this.marker.visible = false;
    this.duel = createDuel({ role, slot, scene: this.scene, world: this.physicsWorld, movement: this.movement,
      spawn: this.SPAWN, send, onShot: (mine) => { if (mine) this.sound.fx('shot'); },
      onHurt: () => this.onDamage?.(),
    });
    this.camYaw = this.duel.yaw;
    const { x, z } = this.duel.localStart;
    Object.assign(this.player, { x, z, h: this.camYaw });
    this.pitch = 0;
    this.eyeHeight = 0.69;
    this.clearFootControls();
    this.updateCamera(1, true);
  }
  stopDuel() {
    if (!this.duel) return;
    this.duel.dispose();
    this.duel = null;
    const solo = this.soloPose;
    this.soloPose = null;
    this.car = solo.car;
    this.player = solo.player;
    this.camYaw = solo.yaw;
    this.pitch = solo.pitch;
    this.eyeHeight = solo.eyeHeight;
    this.movement.reset(solo.pos);
    this.clearFootControls();
    this.combat.setActive(true);
    for (const v of this.vehicles) v.physicsBody.setEnabled(true);
    this.resetCarBodies();
    this.marker.visible = true;
    for (const { mesh } of this.effects) mesh.visible = true;
    this.updateCamera(1, true);
  }
  clearFootControls() {
    this.keys.clear();
    this.physAcc = 0;
    this.hookHeld = this.hookRequested = this.firing = this.shotRequested = false;
    this.attackWait = 0;
    this.aimTarget = null;
    this.cable.visible = this.surfaceIndicator.visible = false;
  }
  peerAction(action) {
    this.duel.send({ type: 'action', action, yaw: this.camYaw, pitch: this.pitch });
  }
  get job() {
    return contracts[this.completed % contracts.length];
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
        bar: createHealthBar(),
        spawn: { x, z, h },
        wreckTime: 0,
        hitWait: 0,
        ai: [],
        policeRoute: [],
        repath: 0,
      };
    const world = this.physicsWorld;
    v.physicsBody = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const coupe = type === 'coupe';
    const hood = coupe ? 1.06 : 1.13;
    const roof = coupe ? 1.54 : 1.76;
    v.colliders = [
      world.createCollider(RAPIER.ColliderDesc.cuboid(1.02, (hood - 0.18) / 2, 2.43)
        .setTranslation(0, (hood + 0.18) / 2, 0).setFriction(0), v.physicsBody),
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.82, (roof - hood) / 2, coupe ? 0.87 : 1.14)
        .setTranslation(0, (roof + hood) / 2, 0.06).setFriction(0), v.physicsBody),
    ];
    this.placeCarBody(v);
    this.updateCarModel(v, 0);
    this.scene.add(model.root, v.bar);
    this.vehicles.push(v);
    return v;
  }
  carBodyPose(v) {
    this.carBodyPosition.set(v.x, this.city.sidewalk(v.x, v.z) ? 0.139 : 0, v.z);
    this.carBodyRotation.set(0, Math.sin(-v.h / 2), 0, Math.cos(v.h / 2));
  }
  placeCarBody(v) {
    this.carBodyPose(v);
    v.physicsBody.setTranslation(this.carBodyPosition, true);
    v.physicsBody.setRotation(this.carBodyRotation, true);
  }
  resetCarBodies() {
    for (const v of this.vehicles) this.placeCarBody(v);
    this.physicsWorld.propagateModifiedBodyPositionsToColliders();
  }
  stepCarBodies(stepsLeft) {
    const fraction = 1 / stepsLeft;
    for (const v of this.vehicles) {
      this.carBodyPose(v);
      const body = v.physicsBody;
      if (stepsLeft > 1) {
        const from = body.translation();
        this.carBodyPosition.set(mix(from.x, this.carBodyPosition.x, fraction),
          mix(from.y, this.carBodyPosition.y, fraction), mix(from.z, this.carBodyPosition.z, fraction));
        const turn = body.rotation();
        this.carBodyRotation.copy(this.carBodyTurn.set(turn.x, turn.y, turn.z, turn.w)
          .slerp(this.carBodyRotation, fraction));
      }
      body.setNextKinematicTranslation(this.carBodyPosition);
      body.setNextKinematicRotation(this.carBodyRotation);
    }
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
  addPerson(index, x, z, officer = false, hostile = false) {
    const model = this.models.person(index),
      p = {
        x,
        z,
        h: 0,
        model,
        officer,
        hostile,
        phase: this.rng() * 6,
        pace: 0.83 + this.rng() * 0.49,
        panic: 0,
        stun: 0,
        hitWait: 0,
        swing: 0,
        points: [],
        next: 0,
        hp: officer || hostile ? 100 : 70,
        maxHp: officer || hostile ? 100 : 70,
        bar: createHealthBar(hostile || officer),
        downTime: 0,
        alerted: false,
      };
    model.root.position.set(x, 0.14, z);
    this.scene.add(model.root, p.bar);
    this.people.push(p);
    return p;
  }
  walker(ix, iz, side, t, index, hostile = false) {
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
      p = this.addPerson(index, mix(start.x, end.x, t), mix(start.z, end.z, t), false, hostile);
    p.points = points;
    p.next = (side + 1) % 4;
    return p;
  }
  populate() {
    const r = this.rng;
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
    for (const [ix, iz, side] of [[3, 3, 0], [2, 3, 2], [3, 2, 0], [3, 1, 0], [1, 3, 1],
      [4, 3, 0], [4, 4, 1], [4, 1, 2], [2, 4, 1], [1, 1, 3]]) {
      this.walker(ix, iz, side, 0.4 + r() * 0.2, 0, true);
    }
    this.pedestrianSpawns = this.people.flatMap((p) => p.points.map((point, index) => ({
      point, points: p.points, next: (index + 1) % p.points.length,
    }))).filter(({ point }) => !this.city.blocked(point.x, point.z, 0.4));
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
    this.marker.position.set(this.objective.x, 0, this.objective.z);
    this.routeTime = 0;
  }
  setRoute() {
    const { x, z } = this.pos;
    this.route = roadRoute({ x, z }, this.waypoint || this.objective);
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
    if (this.movement.current.y > this.GROUND + 2.4) return null;
    let best = null,
      min = 4.05;
    for (const c of this.vehicles) {
      if (c.hp <= 0) continue;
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
    if (!this.city.blocked(p.x + dx, p.z, 0.31)) p.x += dx;
    if (!this.city.blocked(p.x, p.z + dz, 0.31)) p.z += dz;
  }
  interact() {
    if (this.duel) return;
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
            !this.city.blocked(p.x, p.z, 0.35) && !this.vehicles.some((v) => v !== c && distance(v, p) < 1.5),
        );
      if (!open) {
        this.notify('Door blocked', 'Move the vehicle into the clear.');
        return;
      }
      this.player.x = open.x;
      this.player.z = open.z;
      this.player.h = c.h;
      c.mode = 'parked';
      c.speed = c.vx = c.vz = 0;
      this.car = null;
      this.camYaw = c.h;
      this.pitch = 0.03;
      this.eyeHeight = 0.69;
      this.physAcc = 0;
      this.hookHeld = false;
      this.firing = false;
      this.movement.release();
      this.movement.reset(vec(open.x, this.GROUND + 1.07, open.z));
      this.resetCarBodies();
      this.orbitTime = 0;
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
      c.vx = Math.sin(c.h) * c.speed;
      c.vz = -Math.cos(c.h) * c.speed;
      this.camYaw = c.h + 0.12;
      this.orbitTime = 0;
      this.hookHeld = false;
      this.firing = false;
      this.movement.release();
      this.cable.visible = false;
      this.surfaceIndicator.visible = false;
      if (document.pointerLockElement) {
        this.ignoreLockLoss = true;
        document.exitPointerLock?.();
      }
    }
    this.routeTime = 0;
    this.sound.fx('door');
  }
  crime(weight, label) {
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
      this.removeCar(v);
    }
    for (const p of this.people.filter((p) => p.officer)) {
      this.scene.remove(p.model.root, p.bar);
      this.people.splice(this.people.indexOf(p), 1);
    }
  }
  heatUpdate(dt) {
    if (!this.heat) return;
    const patrols = this.vehicles.filter((c) => c.mode === 'police' && c.hp > 0);
    const count = Math.min(3, this.heat + 1);
    this.spawnDelay -= dt;
    if (patrols.length < count && this.spawnDelay <= 0) {
      this.spawnPolice();
      this.spawnDelay = 4.5;
    }
    const spotted = [...patrols, ...this.people.filter((p) => p.officer && p.hp > 0 && !p.stun)].some(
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
    Object.assign(c, {
      x: START.x + 3.6,
      z: START.z - 2.6,
      h: 0,
      hp: 100,
      wreckTime: 0,
      vx: 0,
      vz: 0,
      speed: 0,
      steer: 0,
      mode: 'parked',
    });
    this.car = null;
    this.health = 100;
    this.heat = this.crimeScore = 0;
    this.searching = false;
    this.player.x = START.x;
    this.player.z = START.z;
    this.player.h = 0;
    this.waypoint = null;
    this.keys.clear();
    this.camYaw = 0;
    this.pitch = 0.04;
    this.eyeHeight = 0.69;
    this.physAcc = 0;
    this.camPitch = 0;
    this.camMode = 0;
    this.orbitTime = 0;
    this.cameraSettled = false;
    this.hookHeld = false;
    this.firing = false;
    this.hookRequested = false;
    this.shotRequested = false;
    this.pendingDamage = 0;
    this.movement.release();
    this.movement.reset(this.SPAWN);
    this.resetCarBodies();
    this.combat.reset(true);
    this.cable.visible = false;
    this.surfaceIndicator.visible = false;
    if (document.pointerLockElement) {
      this.ignoreLockLoss = true;
      document.exitPointerLock?.();
    }
    this.setRoute();
    this.updateCarModel(c, 0);
    c.model.body.rotation.set(0, 0, 0);
    this.updateCamera(1, true);
    this.notify(reason, 'Marlow Avenue  ·  Old Quarter');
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
      this.explodeVehicle(v);
      this.money = Math.max(0, this.money - 125);
      this.save();
      this.restart('Vehicle wrecked');
    }
  }
  removeCar(v) {
    this.physicsWorld.removeRigidBody(v.physicsBody);
    this.scene.remove(v.model.root, v.bar);
    for (const beacon of v.model.beacons) beacon.material.dispose();
    this.vehicles.splice(this.vehicles.indexOf(v), 1);
  }
  findVehicleHit(ray, range) {
    let result = null;
    for (const vehicle of this.vehicles) {
      const { root } = vehicle.model;
      if (Math.abs(vehicle.x - ray.origin.x) > range + 3 || Math.abs(vehicle.z - ray.origin.z) > range + 3) continue;
      root.updateMatrixWorld();
      this.vehicleInverse.copy(root.matrixWorld).invert();
      this.vehicleRay.copy(ray).applyMatrix4(this.vehicleInverse);
      if (!this.vehicleRay.intersectBox(this.vehicleBounds, this.vehicleHitPoint)) continue;
      const distance = this.vehicleRay.origin.distanceTo(this.vehicleHitPoint);
      if (distance >= range) continue;
      range = distance;
      result = { vehicle, distance };
    }
    return result;
  }
  shootVehicle(vehicle) {
    if (vehicle.hp <= 0) return;
    vehicle.hp = Math.max(0, vehicle.hp - 14);
    if (vehicle.hp === 0) this.explodeVehicle(vehicle);
    else this.sound.fx('impact');
  }
  explodeVehicle(vehicle) {
    vehicle.wreckTime = 18;
    vehicle.speed = vehicle.vx = vehicle.vz = vehicle.steer = 0;
    vehicle.model.body.rotation.z = 0.12;
    for (const [color, radius, life, rise] of [[0xffce73, 4.5, 0.42, 3], [0xf35422, 3.2, 0.67, 2], [0x303038, 3.8, 1.3, 2.7]]) {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({
        color, transparent: true, depthWrite: false, toneMapped: false,
      }));
      mesh.position.copy(vehicle.model.root.position).y += 0.8;
      mesh.scale.setScalar(0.65);
      this.scene.add(mesh);
      this.effects.push({ mesh, life, duration: life, radius, rise });
    }
    this.sound.fx('explosion');
    this.panicNearby(26, vehicle);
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
  footPhysics(dt) {
    const m = this.footPlayer;
    const { duel } = this;
    const forwardInput = Number(this.down('KeyW', 'ArrowUp')) - Number(this.down('KeyS', 'ArrowDown'));
    const strafe = Number(this.down('KeyD', 'ArrowRight')) - Number(this.down('KeyA', 'ArrowLeft'));
    const yaw = this.camYaw;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    this.forward.set(Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, Math.sin(yaw));
    this.viewDir.copy(this.forward).multiplyScalar(cp).y = sp;
    this.physicsInput.move
      .copy(this.forward)
      .multiplyScalar(forwardInput)
      .addScaledVector(this.right, strafe);
    if (this.physicsInput.move.lengthSq() > 1) this.physicsInput.move.normalize();
    this.physicsInput.view.copy(this.viewDir);
    this.physicsInput.slide = this.down('ControlLeft', 'KeyC');
    this.physicsInput.sprint = this.down('ShiftLeft', 'ShiftRight');
    this.physicsInput.reel = this.down('KeyE');
    this.physicsInput.feed = this.down('KeyX');

    const firing = !this.paused && (this.firing || this.shotRequested);
    const hookHeld = !this.paused && this.hookHeld;
    if (duel && !duel.host) {
      const { slide, sprint, reel, feed } = this.physicsInput;
      duel.send({ type: 'input', yaw, pitch: this.pitch, forward: forwardInput, strafe, slide, sprint, reel, feed, firing, hookHeld });
      if (hookHeld && this.hookRequested) this.peerAction('hook');
    } else {
      if (hookHeld && this.hookRequested) m.fireHook(this.aimedGrapple());
      if (!hookHeld && (m.rope || m.hook)) m.release();
      this.physAcc = Math.min(this.physAcc + dt, 0.1);
      for (let steps = Math.floor(this.physAcc / PHYS_STEP); steps > 0; steps--) {
        if (duel) duel.hostStep(this.physicsInput, this.eyeHeight, this.right, yaw, firing);
        else {
          this.stepCarBodies(steps);
          m.step(this.physicsInput);
        }
        this.physAcc -= PHYS_STEP;
      }
    }
    this.hookRequested = false;
    this.shotRequested = false;
    duel?.draw(dt);

    const cur = m.current;
    this.player.x = cur.x;
    this.player.z = cur.z;
    this.player.h = yaw;
    const slideEye = m.crouched ? 0.40 : 0.69;
    this.eyeHeight = damp(this.eyeHeight, slideEye, 14, dt);
    this.tmp.copy(cur);
    this.tmp.y += this.eyeHeight;
    if (!duel) this.combat.step(dt, this.tmp, this.viewDir, this.right, firing);
    if (this.pendingDamage > 0) {
      const amount = this.pendingDamage;
      this.pendingDamage = 0;
      this.damage(amount);
    }
    this.footSpeed = m.velocity.length();
    this.footGrounded = m.grounded;
    const runSpeed = Math.hypot(m.velocity.x, m.velocity.z);
    this.rifle.pose(
      dt,
      runSpeed,
      m.grounded,
      m.crouched && m.grounded,
      this.weapon.kick,
      this.weapon.muzzleFlash,
      this.weapon.reloading ? this.weapon.reloadProgress : 0,
    );
    if (!duel) {
      const trafficHit = this.vehicles.find((c) => Math.abs(c.speed) > 4 && c.hitWait <= 0 &&
        distance(c, this.player) <= 4.2 && c.colliders.some((collider) => m.touchesSide(collider)));
      if (trafficHit) {
        trafficHit.hitWait = 1.2;
        trafficHit.speed *= 0.5;
        this.damage(8);
      }
    }
    this.aimTarget = this.aimedGrapple();
    this.drawCable();
    this.drawSurfaceIndicator();
    if (!duel && cur.y < -25) m.reset(this.SPAWN);
  }
  aimedGrapple() {
    const m = this.footPlayer;
    this.tmp.copy(m.current);
    this.tmp.y += this.eyeHeight;
    this.chest.copy(m.current);
    this.chest.y += ROPE_HEIGHT;
    return this.movement.surfaceTarget(this.tmp, this.viewDir, this.chest);
  }
  drawCable() {
    const { rope, hook } = this.footPlayer;
    this.cable.visible = Boolean(rope || hook);
    if (!this.cable.visible) return;
    this.tmp.copy(this.footPlayer.current);
    this.tmp.y += this.eyeHeight;
    this.tmp.addScaledVector(this.right, -0.29).addScaledVector(this.viewDir, 0.32);
    this.tmp.y -= 0.22;
    const anchor = rope
      ? rope.anchor.position
      : this.tip.lerpVectors(hook.origin, hook.anchor.position, hook.progress);
    const distance = this.tmp.distanceTo(anchor);
    const sag = rope ? Math.min(8, Math.sqrt(Math.max(0, rope.length ** 2 - distance ** 2)) * 0.45) : 0;
    for (let index = 0; index < this.ropeAttribute.count; index++) {
      const fraction = index / (this.ropeAttribute.count - 1);
      this.target.lerpVectors(this.tmp, anchor, fraction);
      this.target.y -= 4 * sag * fraction * (1 - fraction);
      this.ropeAttribute.setXYZ(index, this.target.x, this.target.y, this.target.z);
    }
    this.ropeAttribute.needsUpdate = true;
    this.cable.material.color.setHex(!rope || rope.tension > 0.015 ? 0xffd18e : 0x68b8b7);
  }
  drawSurfaceIndicator() {
    const { rope, hook } = this.footPlayer;
    const grapple = rope ?? hook;
    const surface = grapple ? grapple.anchor : this.aimTarget;
    this.surfaceIndicator.visible = Boolean(surface?.surfaceNormal);
    if (!this.surfaceIndicator.visible) return;
    this.surfaceIndicator.position.copy(surface.position);
    this.surfaceIndicator.quaternion.setFromUnitVectors(this.indicatorForward, surface.surfaceNormal);
    this.surfaceIndicator.material.color.setHex(grapple ? 0xffd18e : 0x64ffd9);
  }
  updateFootCamera(dt, snap = false) {
    const m = this.footPlayer;
    const cur = m.current;
    const yaw = this.camYaw;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    this.forward.set(Math.sin(yaw), 0, -Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, Math.sin(yaw));
    this.viewDir.set(Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp);
    const speed = m.velocity.length();
    this.camera.position.set(cur.x, cur.y + this.eyeHeight, cur.z);
    this.camLook.copy(this.camera.position).add(this.viewDir);
    this.camera.lookAt(this.camLook);
    const fov = damp(this.camera.fov, 69 + Math.min(speed * 0.32, 13), 5, dt);
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }
  look(dx, dy, sensitivity = 0.0026) {
    if (this.car !== null) return;
    this.camYaw = (this.camYaw + dx * sensitivity) % (Math.PI * 2);
    this.pitch = clamp(this.pitch - dy * sensitivity, -1.45, 1.45);
  }
  opponent(pulse) {
    const p = this.player,
      range = pulse ? 18 : 2.45,
      facing = pulse ? this.camYaw : p.h;
    let target = null,
      score = Infinity;
    for (const npc of this.people) {
      const d = distance(p, npc);
      if (d > range || npc.stun > 0) continue;
      const a = Math.abs(angleDelta(facing, Math.atan2(npc.x - p.x, p.z - npc.z)));
      if ((d < 1.6 || a < (pulse ? 0.83 : 1.55)) && d + a * 3 < score && this.city.sight(p, npc)) {
        score = d + a * 3;
        target = npc;
      }
    }
    return target;
  }
  panicNearby(radius, source = this.player) {
    for (const p of this.people) {
      if (p.hp > 0 && !p.hostile && distance(p, source) < radius) p.panic = Math.max(p.panic, 3.5 + this.rng() * 2);
    }
  }
  shootPerson(person, damage, direction, zone) {
    if (!person || person.hp <= 0) return;
    person.hp = Math.max(0, person.hp - damage);
    person.panic = 8;
    person.hitWait = Math.max(person.hitWait, 1.5);
    person.stun = Math.max(person.stun, 0.25);
    this.stepPerson(person, direction.x * 0.45, direction.z * 0.45);
    this.sound.fx('impact');
    if (person.hp === 0) person.downTime = 5;
    if (person.hostile) return;
    if (!person.alerted) {
      person.alerted = true;
      if (person.officer) this.crime(1.25, 'Officer engaged');
      else this.crime(0.65, zone === 'head' ? 'Pedestrian shot' : 'Shots fired');
    }
    if (person.hp <= 0) {
      if (person.officer) {
        this.crime(1.5, 'Officer down');
      } else if (person.alerted) {
        this.crime(0.6, 'Pedestrian down');
      }
    }
    this.panicNearby(24);
  }
  attack() {
    if (this.attackWait > 0 || this.paused) return;
    if (this.car) {
      this.sound.fx('horn');
      this.attackWait = 0.5;
      for (const p of this.people) if (!p.officer && distance(p, this.car) < 11) p.panic = 2.5;
      return;
    }
    this.shotRequested = true;
    this.attackWait = 0.16;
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
    if (!this.car && this.movement.current.y - this.movement.height / 2 < this.GROUND + 0.36) {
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
      v.policeRoute = roadRoute(v, destination).slice(1);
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
      if (p.hp === 0) {
        p.downTime -= dt;
        if (p.downTime <= 0) {
          const spawns = this.pedestrianSpawns.filter(({ point }) => distance(p, point) > 24 &&
            !this.vehicles.some((v) => distance(v, point) < 2.6));
          const spawn = spawns[Math.floor(this.rng() * spawns.length)];
          if (spawn) {
            const { x, z } = spawn.point;
            Object.assign(p, { x, z, points: spawn.points, next: spawn.next, hp: p.maxHp,
              alerted: false, panic: 0, stun: 0, swing: 0, hitWait: 0 });
            this.placePerson(p);
            p.model.root.rotation.z = 0;
          }
        }
        if (p.hp === 0) {
          p.model.root.visible = distance(p, this.pos) < 102;
          this.placePerson(p);
          p.model.root.rotation.z = damp(p.model.root.rotation.z, Math.PI / 2, 15, dt);
          continue;
        }
      }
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
      if (this.car && near < 3.25 && Math.abs(this.car.speed) > 3.0 && p.hitWait <= 0) {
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
      else if (p.officer || (p.hostile && near < 14 && this.city.sight(p, this.pos))) {
        target = p.officer ? this.lastSeen : this.pos;
        pace = distance(p, target) < 1.35 ? 0 : 4.42;
        if (!this.city.sight(p, target)) {
          const route = roadRoute(p, target);
          target = route.slice(1).find((q) => distance(q, p) > 1.2) || target;
        }
        if (near < (this.car ? 2.6 : 1.73) && p.hitWait <= 0 &&
          (this.car || this.movement.current.y < this.GROUND + 2.4)) {
          p.hitWait = 1.4;
          p.swing = 0.32;
          this.damage(this.car ? 4 : p.hostile ? 7 : 9);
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
      this.placePerson(p);
      posePerson(p.model, p.phase, pace, p.swing > 0 ? 0.92 : 0, p.stun > 0.5);
    }
  }
  placePerson(p) {
    p.model.root.position.set(p.x, this.city.sidewalk(p.x, p.z) ? 0.138 : 0, p.z);
    p.model.root.rotation.y = -p.h;
  }
  drawTargetBars() {
    for (const p of this.people) {
      drawHealthBar(p.bar, this.camera, p.x, p.model.root.position.y + 2.05, p.z, p.hp, p.maxHp, 23);
    }
    for (const c of this.vehicles) {
      drawHealthBar(c.bar, this.camera, c.x, c.model.root.position.y + 2.05, c.z, c === this.car ? 0 : c.hp, 100, 25);
    }
    this.combat.draw(this.camera, !this.car);
  }
  updateCarModel(v, dt) {
    v.model.root.position.set(v.x, this.city.sidewalk(v.x, v.z) ? 0.139 : 0, v.z);
    v.model.root.rotation.y = -v.h;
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
    if (this.car === null) {
      this.look(dx, dy, 0.004);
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
    if (!this.car) {
      this.updateFootCamera(dt, snap);
      return;
    }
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
    const behind =
      (driving ? [7.85, 10.2, 5.75][this.camMode] + Math.min(1.35, vel * 0.04) : 4.4) +
      narrow * (driving ? 5.4 : 1.55);
    const elevation = (driving ? [3.09, 4.9, 2.29][this.camMode] : 2.63) + this.camPitch + narrow * 0.87;
    const lead = driving ? (this.orbitTime ? 0.62 : 4.15) : 0.69;
    const base = (this.city.sidewalk(p.x, p.z) ? 0.14 : 0) + (!driving ? this.stepHeight * 0.58 : 0);
    const aim =
      driving && !this.orbitTime && !this.dragging
        ? this.camYaw + angleDelta(this.camYaw, p.h) * clamp((this.camera.aspect - 0.54) / 0.55, 0, 1)
        : this.camYaw;
    const look = vec(p.x + Math.sin(aim) * lead, base + (driving ? 1.58 : 1.18), p.z - Math.cos(aim) * lead);
    const eye = vec(
      p.x - Math.sin(this.camYaw) * behind,
      base + elevation,
      p.z + Math.cos(this.camYaw) * behind,
    );
    const anchor = vec(p.x, base + (driving ? 1.3 : 1.5), p.z);
    const delta = eye.clone().sub(anchor),
      len = delta.length();
    for (let d = 0.55; d < len; d += 0.42) {
      const t = d / len;
      if (this.city.blocked(anchor.x + delta.x * t, anchor.z + delta.z * t, 0.19)) {
        eye.copy(anchor).addScaledVector(delta, Math.max(0.075, (d - 0.36) / len));
        break;
      }
    }
    if (snap || !this.cameraSettled) {
      this.camera.position.copy(eye);
      this.camLook.copy(look);
      this.cameraSettled = true;
    } else {
      this.camera.position.lerp(eye, 1 - Math.exp(-dt * 11));
      this.camLook.lerp(look, 1 - Math.exp(-dt * 11));
    }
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
    if (this.duel) {
      const action = { Space: 'jump', KeyX: 'slack', KeyR: 'reload', Attack: 'shot', KeyJ: 'shot' }[code];
      if (!action) return;
      if (!this.duel.host) this.peerAction(action);
      else if (action === 'jump') this.movement.queueJump();
      else if (action === 'slack') this.movement.slacken();
      else if (action === 'reload') this.duel.reload();
      else this.attack();
      return;
    }
    if (code === 'KeyF') this.interact();
    if (code === 'KeyC' && this.car) this.changeCamera();
    if (code === 'KeyH' && this.car) this.attack();
    if (code === 'KeyR') {
      if (this.car) {
        this.sound.radio = !this.sound.radio;
        this.save();
        this.notify(
          this.sound.radio ? 'Dusk FM  ·  98.6' : 'Radio off',
          this.sound.radio ? 'Port Sable after-hours radio' : '',
        );
      } else {
        this.combat.reload();
      }
    }
    if (code === 'Space' && !this.car) this.movement.queueJump();
    if (code === 'KeyX' && !this.car) this.movement.slacken();
    if (code === 'Attack' || code === 'KeyJ') this.attack();
  }
  update(dt) {
    if (this.duel) {
      this.attackWait = Math.max(0, this.attackWait - dt);
      this.footPhysics(dt);
      this.updateCamera(dt);
      this.duel.drawBars(this.camera);
      this.sound.update(0, false, false, this.paused, 0, this.time);
      return;
    }
    if (this.paused) {
      this.sound.update(0, false, false, true, 0, this.time);
      return;
    }
    this.time += dt;
    this.attackWait = Math.max(0, this.attackWait - dt);
    this.attackAnim = Math.max(0, this.attackAnim - dt);
    this.routeTime -= dt;
    if (this.car) this.drive(dt);
    for (const c of [...this.vehicles]) {
      c.hitWait = Math.max(0, c.hitWait - dt);
      if (c.hp <= 0) {
        c.wreckTime -= dt;
        if (c.wreckTime <= 0 && c.mode === 'police') {
          this.removeCar(c);
          continue;
        }
        if (c.wreckTime <= 0 && distance(c.spawn, this.pos) > 7 &&
          !this.vehicles.some((v) => v !== c && distance(v, c.spawn) < 3.8)) {
          Object.assign(c, c.spawn, { mode: 'parked', hp: 100 });
          c.model.body.rotation.set(0, 0, 0);
          this.placeCarBody(c);
        }
      } else {
        if (c.mode === 'traffic') this.trafficUpdate(c, dt);
        if (c.mode === 'police') this.policeUpdate(c, dt);
      }
      c.model.root.visible = distance(c, this.pos) < 133;
      if (c.model.root.visible) this.updateCarModel(c, dt);
    }
    if (!this.car) this.footPhysics(dt);
    this.city.update?.(dt, this.time);
    this.peopleUpdate(dt);
    this.heatUpdate(dt);
    this.jobUpdate();
    if (this.routeTime <= 0) this.setRoute();
    this.marker.children[0].material.opacity = 0.62 + Math.sin(this.time * 2.9) * 0.19;
    if (
      !this.heat &&
      this.car &&
      Math.abs(this.car.speed) < 0.35 &&
      distance(this.car, GARAGE) < 4.0 &&
      (this.health < 100 || this.car.hp < 100)
    ) {
      this.car.hp = this.health = 100;
      this.notify('Service complete', 'Mercury Motor Works  ·  Vehicle and health restored');
      this.sound.fx('job');
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const f = this.effects[i];
      f.life -= dt;
      const progress = 1 - Math.max(0, f.life / f.duration);
      f.mesh.material.opacity = 1 - progress;
      f.mesh.scale.setScalar(mix(0.65, f.radius, progress ** 0.45));
      f.mesh.position.y += f.rise * dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        f.mesh.material.dispose();
        this.effects.splice(i, 1);
      }
    }
    this.updateCamera(dt);
    this.drawTargetBars();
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
