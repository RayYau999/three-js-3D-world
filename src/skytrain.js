import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Batch, luminous } from './geometry.js';
import { centerLine, PLATFORM, routes, stations } from './skyline.js';
import { STEP } from './physics.js';

const SPACING = 10.45;
const UP = new THREE.Vector3(0, 1, 0);
const bodyPaint = '#d1dedd', trim = '#1e3642', stripe = '#1faeae';
const panes = new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.36, shininess: 100 });
panes.userData.breakableGlass = 'box';
const signs = ['CW', 'CCW'];

function carriageModel(end) {
  const b = new Batch();
  b.box(0, -0.14, 0, 2.94, 0.28, 9.4, '#626b70');
  b.box(0, -0.4, 0, 2.5, 0.31, 8.62, trim);
  b.box(0, 2.69, 0, 2.98, 0.2, 9.4, bodyPaint);
  b.box(0, 2.82, 0, 2.45, 0.12, 9.17, '#9bacae');
  b.box(0, 2.59, 0, 0.37, 0.045, 8.53, '#fff3ce', luminous);
  for (const side of [-1, 1]) {
    const x = side * 1.415;
    b.box(x, 2.46, 0, 0.14, 0.33, 9.36, trim);
    b.box(x, 2.59, 0, 0.155, 0.09, 9.4, stripe, luminous);
    for (const half of [-1, 1]) {
      const z = 2.86 * half;
      b.box(x, 0.47, z, 0.13, 0.95, 3.63, bodyPaint);
      b.box(x + 0.07 * side, 0.38, z, 0.025, 0.27, 3.62, stripe);
      b.box(x, 1.62, z, 0.045, 1.37, 3.58, '#508ea3', panes);
      for (const post of [1.1, 2.84, 4.6]) b.box(x, 1.62, post * half, 0.13, 1.39, 0.14, trim);
      b.box(side * 1.17, 0.43, z, 0.39, 0.2, 2.84, '#367386');
      b.box(side * 1.3, 0.71, z, 0.1, 0.47, 2.84, '#477f8e');
      b.box(side * 0.95, 1.3, 1.23 * half, 0.043, 2.6, 0.043, '#efbf6c');
      b.box(0.98 * side, -0.61, 3.07 * half, 0.36, 0.48, 1.27, '#29353b');
    }
    const front = side * 4.63;
    b.box(0, 0.44, front, 2.93, 0.88, 0.14, bodyPaint);
    b.box(0, 1.57, front, 2.8, 1.36, 0.12, '#4e8591', panes);
    b.box(0, 2.42, front, 2.9, 0.35, 0.14, trim);
    b.box(0, 1.55, front, 0.085, 1.42, 0.15, trim);
    for (const s of [-1, 1]) {
      b.box(s * 1.37, 1.55, front, 0.19, 1.47, 0.16, bodyPaint);
      if (side === end) b.box(s * 0.99, 0.57, front + 0.081 * side, 0.52, 0.123, 0.04,
        end > 0 ? '#fff4c7' : '#ff6648', luminous);
    }
    if (side === end) {
      b.box(0, 0.22, front + 0.08 * side, 2.81, 0.16, 0.05, stripe);
      b.box(0, 2.42, front + 0.08 * side, 1.02, 0.1, 0.03, '#ffca72', luminous);
    } else b.box(0, -0.14, 4.95 * side, 0.45, 0.21, 0.62, trim);
  }
  // All cars face along their direction of travel; the outer platform is always on local +X.
  b.box(-1.415, 0.46, 0, 0.14, 0.93, 2.13, bodyPaint);
  b.box(-1.415, 1.61, 0, 0.07, 1.39, 2.14, '#508ea3', panes);
  b.box(-1.49, 0.38, 0, 0.025, 0.27, 2.13, stripe);
  const root = b.build();
  for (const side of [-1, 1]) {
    const door = new Batch();
    door.box(0, 0.48, 0, 0.09, 0.96, 1.03, stripe);
    door.box(0, 1.55, 0, 0.055, 1.18, 1.02, '#508ea3', panes);
    door.box(0, 2.22, 0, 0.09, 0.18, 1.03, stripe);
    for (const s of [-1, 1]) door.box(0, 1.56, s * 0.49, 0.095, 1.23, 0.068, trim);
    const panel = door.build(root);
    panel.name = `door${side}`;
    panel.position.x = 1.535;
  }
  root.traverse((mesh) => { if (mesh.isMesh) mesh.castShadow = false; });
  return root;
}

function makeCar(world, scene, surfaces, template, train, index) {
  const root = template.clone(true);
  root.name = `SkyTrain ${train.id} / ${index + 1}`;
  let windows = 0;
  root.traverse((mesh) => {
    if (mesh.material !== panes) return;
    mesh.userData.trainWindow = `${root.name} glass ${++windows}`;
    mesh.name = mesh.userData.trainWindow;
  });
  scene.add(root);
  surfaces.moving.add(root);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const box = (x, y, z, w, h, d) => world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
    .setTranslation(x, y, z).setFriction(0), body);
  box(0, -0.25, 0, 2.96, 0.5, 9.4);
  box(0, 2.73, 0, 2.98, 0.28, 9.4);
  box(-1.415, 1.3, 0, 0.14, 2.6, 9.4);
  let nose;
  for (const side of [-1, 1]) {
    const wall = box(0, 1.3, side * 4.63, 2.92, 2.6, 0.14);
    if (side === 1) nose = wall;
    box(1.415, 1.3, side * 2.86, 0.14, 2.6, 3.64);
  }
  const gate = box(1.495, 1.3, 0, 0.12, 2.6, 2.1);
  const doors = [root.getObjectByName('door-1'), root.getObjectByName('door1')];
  const pose = {};
  const car = { train, index, root, body, gate, nose, doors, pose, open: false, roofY: PLATFORM + 2.87,
    // Provide the point velocity for the *next* step, including rotation around a bend.
    carry(point, velocity) {
      const x = point.x - car.oldX, z = point.z - car.oldZ;
      velocity.set(pose.x - car.oldX + x * (car.cosTurn - 1) + z * car.sinTurn, 0,
        pose.z - car.oldZ + z * (car.cosTurn - 1) - x * car.sinTurn).divideScalar(STEP);
    },
  };
  body.userData = { trainCar: car };
  return car;
}

function updateCar(car, snap) {
  const { train, root, body, pose } = car;
  const { side, track } = train.route;
  const oldYaw = pose.yaw;
  car.oldX = root.position.x;
  car.oldZ = root.position.z;
  track.at(train.distance + (1 - car.index) * side * SPACING, pose);
  if (side < 0) pose.yaw += Math.PI;
  const turn = snap ? 0 : pose.yaw - oldYaw;
  car.cosTurn = Math.cos(turn);
  car.sinTurn = Math.sin(turn);
  root.position.set(pose.x, PLATFORM, pose.z);
  root.quaternion.setFromAxisAngle(UP, pose.yaw);
  if (snap) {
    body.setTranslation(root.position, true);
    body.setRotation(root.quaternion, true);
  } else {
    body.setNextKinematicTranslation(root.position);
    body.setNextKinematicRotation(root.quaternion);
  }
  const gap = 0.523 + train.open * 1.03;
  car.doors[0].position.z = -gap;
  car.doors[1].position.z = gap;
  const open = train.open > 0.8;
  if (open !== car.open) car.gate.setEnabled(!open);
  car.open = open;
}

const local = new THREE.Vector3();
const destination = new THREE.Vector3();
const clearance = new RAPIER.Capsule(0.6, 0.42);
const identity = { x: 0, y: 0, z: 0, w: 1 };
const carPoint = (car, point) => {
  const dx = point.x - car.pose.x, dz = point.z - car.pose.z;
  const sin = Math.sin(car.pose.yaw), cos = Math.cos(car.pose.yaw);
  return local.set(cos * dx - sin * dz, point.y - PLATFORM, sin * dx + cos * dz);
};

export function createSkyTrain(scene, city, world, surfaces, onChime) {
  const templates = [1, 0, -1].map(carriageModel);
  const trains = [];
  const impactUntil = new WeakMap();
  let clock = 0;
  let remoteTime = null;
  let boardTime = -1;
  for (const route of routes) {
    for (let i = 0; i < 2; i++) {
      const train = { route, id: trains.length, offset: i * route.cycle / 2 + route.offset };
      train.cars = templates.map((template, index) => makeCar(world, scene, surfaces, template, train, index));
      trains.push(train);
    }
  }

  function advance(time, snap = false) {
    clock = time;
    for (const train of trains) {
      const previous = train.station;
      train.route.service(clock + train.offset, train);
      for (const car of train.cars) updateCar(car, snap);
      if (previous === null && train.station !== null) onChime?.(stations[train.station]);
    }
    if (Math.abs(clock - boardTime) > 0.2) {
      boardTime = clock;
      city.railway.updateBoards(clock);
    }
  }
  advance(0, true);

  function atDoor(position) {
    if (Math.abs(position.y - PLATFORM - 1) > 0.65) return null;
    for (const train of trains) {
      if (train.open <= 0.8) continue;
      for (const car of train.cars) {
        const p = carPoint(car, position);
        if (Math.abs(p.z) < 1.85 && p.x >= -1.43 && p.x < 3.7) return { car, inside: p.x < 1.5 };
      }
    }
    return null;
  }

  function transfer(motion, car, inside) {
    const { x, z, yaw } = car.pose;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    for (const offset of [0, -1.4, 1.4, -2.9, 2.9]) {
      const across = inside ? 3.06 : 0;
      destination.set(x + across * cos + offset * sin, PLATFORM + 1.05, z - across * sin + offset * cos);
      if (world.intersectionWithShape(destination, identity, clearance, undefined, undefined, undefined, undefined,
        (collider) => !motion.ownsCollider(collider))) continue;
      motion.reset(destination);
      return true;
    }
    return false;
  }

  function ride(position) {
    if (position.y < PLATFORM - 0.1 || position.y > PLATFORM + 5) return null;
    for (const train of trains) for (const car of train.cars) {
      const p = carPoint(car, position);
      if (Math.abs(p.x) < 1.5 && Math.abs(p.z) < 4.7) return train;
    }
    return null;
  }

  function checkPlayer(motion, boundary, hurt) {
    const position = motion.current;
    if (position.y < PLATFORM - 1.6 || position.y > PLATFORM + 4.3) return;
    for (const train of trains) for (const car of train.cars) {
      const p = carPoint(car, position);
      if (Math.abs(p.z) > 5.3 || Math.abs(p.x) > 2.05) continue;
      if (boundary && Math.abs(p.x) < 1.52 && Math.abs(p.z) < 4.7 && p.y > 0.5) {
        // A moving train must never carry a survivor through the defense boundary.
        if (train.station !== null && p.y < 2.6) transfer(motion, car, true);
        else if (!boundary.contains(position, 1.5)) motion.reset(destination.set(boundary.objective.x, 1.21, boundary.objective.z));
        return;
      }
      if (train.station !== null && !car.open && Math.abs(p.z) < 1.3 && Math.abs(p.x - 1.5) < 0.44 && p.y > 0 && p.y < 2.6) {
        transfer(motion, car, p.x >= 1.5);
        return;
      }
      if (car.index !== 0 || train.speed < 6 || p.y > 3.25 || p.z < 4.65 ||
        (impactUntil.get(motion) ?? 0) > clock || !motion.touchesSide(car.nose)) continue;
      const side = p.x < 0 ? -1 : 1;
      const yaw = car.pose.yaw;
      motion.release();
      motion.push(destination.set(side * Math.cos(yaw) * 14, 9, -side * Math.sin(yaw) * 14));
      impactUntil.set(motion, clock + 1.5);
      hurt(Math.round(train.speed * 1.85));
      return;
    }
  }

  function arrival(index, route) {
    return Math.ceil(route.arrival(clock, index));
  }

  function hint(position, boundary) {
    const door = atDoor(position);
    if (door) return boundary ? 'Defense active · stay on the platform' :
      `F · ${door.inside ? 'Exit at ' + stations[door.car.train.station].name : 'Board → ' + stations[door.car.train.next].name}`;
    const onboard = ride(position);
    if (onboard) return onboard.station === null ? `SkyTrain · ${stations[onboard.next].name} in ${Math.ceil(onboard.eta)}s` :
      `${stations[onboard.station].name} · ${onboard.open > 0.8 ? 'Walk to the doors to exit' : onboard.departure > 4 ? 'Doors opening' : 'Doors closing'}`;
    if (Math.abs(position.y - PLATFORM - 1) > 1.6) return '';
    for (let i = 0; i < stations.length; i++) {
      const { x, z, yaw } = centerLine.at(centerLine.stops[i]);
      const dx = position.x - x, dz = position.z - z;
      const lateral = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      if (Math.abs(lateral) > 11.2 || Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) > 19) continue;
      const index = lateral > 0 ? 0 : 1;
      const eta = arrival(i, routes[index]);
      return `${stations[i].name} · ${signs[index]} · ${eta ? `Train in ${eta}s` : 'Train at platform'}`;
    }
    return '';
  }

  return {
    trains, arrival, atDoor, ride, hint, checkPlayer,
    get clock() { return clock; },
    step() { advance(clock + STEP); },
    skip(dt) { advance(clock + dt, true); },
    sync(time) {
      if (remoteTime === null || Math.abs(time - clock) > 0.5) advance(time, true);
      remoteTime = time;
    },
    drawRemote(blend) {
      if (remoteTime !== null) advance(clock + (remoteTime - clock) * blend, true);
    },
    interact(motion, boundary) {
      const door = atDoor(motion.current);
      if (!door || boundary) return false;
      return transfer(motion, door.car, door.inside);
    },
  };
}
