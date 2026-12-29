import * as THREE from 'three';
import { Batch, canvasTexture, luminous } from './geometry.js';
import { centerLine, LANE, PLATFORM, routes, stations, STATION_STAIRS } from './skyline.js';

const steel = '#3f535b', concrete = '#9a9992', rim = '#c7c7bb', amber = '#f6be5c';
const glass = new THREE.MeshPhongMaterial({ vertexColors: true, transparent: true, opacity: 0.48,
  side: THREE.DoubleSide, depthWrite: false, shininess: 76 });
const roofGlasses = ['#b8e7ec', '#99ced4'].map((color) => {
  const material = glass.clone();
  material.vertexColors = false;
  material.color.set(color);
  material.userData.breakableGlass = 'box';
  return material;
});
const deck = PLATFORM - 1;
const axis = new THREE.Vector3(0, 1, 0);
const localPoint = (pose, x, y, z) => [pose.x + Math.cos(pose.yaw) * x + Math.sin(pose.yaw) * z, y,
  pose.z + Math.cos(pose.yaw) * z - Math.sin(pose.yaw) * x];

function collider(boxes, pose, x, y, z, w, h, d, pitch = 0) {
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, pose.yaw, 0, 'YXZ'));
  boxes.push({ position: localPoint(pose, x, y, z), w, h, d, rotation });
}

// Sweep adjoining cross-sections instead of overlapping straight pieces on bends.
function span(batch, a, b, x, y, width, height, color, material) {
  const section = (pose) => [
    localPoint(pose, x - width / 2, y, 0), localPoint(pose, x + width / 2, y, 0),
    localPoint(pose, x + width / 2, y - height, 0), localPoint(pose, x - width / 2, y - height, 0),
  ];
  const from = section(a), to = section(b);
  for (let j = 0; j < 4; j++) {
    const next = (j + 1) % 4;
    batch.quad(from[j], to[j], to[next], from[next], color, material);
  }
}

function guideway(scene, city, boxes) {
  const batch = new Batch();
  const mapPath = [];
  for (const part of centerLine.parts) {
    const count = part.turn ? 13 : Math.ceil(part.length / 8);
    const step = part.length / count;
    for (let i = 0; i < count; i++) {
      const distance = part.start + step * i;
      const a = centerLine.at(distance), b = centerLine.at(distance + step);
      mapPath.push(a);
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: centerLine.at(distance + step / 2).yaw };
      span(batch, a, b, 0, deck, 8.1, 0.43, concrete);
      span(batch, a, b, 0, deck - 0.43, 6.3, 0.79, '#68767a');
      span(batch, a, b, 0, deck - 1.22, 4.8, 0.17, steel);
      collider(boxes, mid, 0, deck - 0.24, 0, 8.1, 0.48, step * (part.turn ? 1.22 : 1) + 0.015);
      collider(boxes, mid, 0, deck - 0.94, 0, 6.3, 0.9, step * (part.turn ? 1.17 : 1));
      for (const side of [-1, 1]) {
        const lane = side * LANE;
        span(batch, a, b, lane, deck + 0.035, 2.6, 0.04, '#485155');
        for (const rail of [-0.73, 0.73]) span(batch, a, b, lane + rail, deck + 0.2, 0.115, 0.11, '#aab6b7');
        span(batch, a, b, side * 4, deck + 0.18, 0.12, 0.57, '#727f81');
        span(batch, a, b, side * 4.07, deck - 0.08, 0.04, 0.072, '#6ea79e', luminous);
        span(batch, a, b, side * 3.21, deck - 0.56, 0.13, 0.23, steel);
        const onPlatform = stations.some((station) => Math.hypot(mid.x - station.x, mid.z - station.z) < 23);
        if (!onPlatform) {
          for (const height of [0.57, 0.96]) span(batch, a, b, side * 4, deck + height, 0.055, 0.06, steel);
          for (let j = 0; j < step; j += 2.3) {
            const pose = centerLine.at(distance + j);
            batch.box(...localPoint(pose, side * 4, deck + 0.5, 0), 0.055, 0.94, 0.06, steel, undefined, pose.yaw);
          }
        }
      }
    }
    const ties = Math.round(part.length / 1.25);
    for (let i = 0; i < ties; i++) {
      const pose = centerLine.at(part.start + (i + 0.5) * part.length / ties);
      for (const side of [-1, 1]) batch.box(...localPoint(pose, side * LANE, deck + 0.07, 0),
        2.16, 0.08, 0.23, '#787570', undefined, pose.yaw);
    }
    if (part.turn) continue;
    // Portal piers leave the entire street and its junctions clear for traffic.
    for (let n = 0; n <= part.length; n++) {
      const pose = centerLine.at(part.start + n);
      const along = Math.round(Math.abs(Math.sin(pose.yaw)) > 0.5 ? pose.x : pose.z);
      const block = ((along % 72) + 72) % 72;
      if (![14, 38, 58].includes(block) && n !== 0 && n !== part.length) continue;
      if (n !== 0 && n !== part.length && (n < 12 || n > part.length - 12)) continue;
      const box = (x, y, w, h, d, color, mat) => batch.box(...localPoint(pose, x, y, 0), w, h, d, color, mat, pose.yaw);
      box(0, deck - 1.74, 18.6, 0.78, 1.02, concrete);
      box(0, deck - 2.17, 18.6, 0.12, 1.06, steel);
      for (const side of [-1, 1]) {
        const x = side * 8.75;
        box(x, 6.81, 0.85, 13.62, 1.25, concrete);
        box(x, 0.74, 1.08, 1.48, 1.46, '#5c6c72');
        box(x, 1.46, 1.11, 0.18, 1.49, amber);
        box(x, 10.9, 0.91, 0.24, 1.34, steel);
        batch.tube(localPoint(pose, x, 10.95, 0), localPoint(pose, 5.7 * side, deck - 1.92, 0), 0.47, 0.63, 6, '#7d8988');
        box(4.1 * side, deck - 2.25, 1.52, 0.085, 0.43, '#ffe3b0', luminous);
        const [px, , pz] = localPoint(pose, x, 0, 0);
        city.addPost(px, pz, 0.62);
        collider(boxes, pose, x, 6.81, 0, 0.9, 13.62, 1.25);
      }
      collider(boxes, pose, 0, deck - 1.79, 0, 18.6, 0.88, 1.04);
    }
  }
  city.grappleSurfaces.push(batch.build(scene));
  return mapPath;
}

function board(root, w, h, x, y, z, yaw, paint) {
  const texture = canvasTexture(768, 160, paint);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  panel.position.set(x, y, z);
  panel.rotation.y = yaw;
  root.add(panel);
  return texture;
}

function makeStation(scene, city, boxes, roofPanes, displays, station, index) {
  const pose = centerLine.at(centerLine.stops[index]);
  const root = new THREE.Group();
  root.position.set(station.x, 0, station.z);
  root.quaternion.setFromAxisAngle(axis, pose.yaw);
  root.name = `Skyline / ${station.name}`;
  scene.add(root);
  city.grappleSurfaces.push(root);
  const b = new Batch();
  const height = PLATFORM;
  const { color } = station;
  const label = (ctx) => {
    ctx.fillStyle = '#182d37'; ctx.fillRect(0, 0, 768, 160);
    ctx.fillStyle = color; ctx.fillRect(0, 0, 122, 160); ctx.fillRect(122, 148, 646, 12);
    ctx.fillStyle = '#14252c'; ctx.font = 'bold 76px Arial'; ctx.fillText(`0${index + 1}`, 16, 107);
    ctx.fillStyle = '#fff8df'; ctx.font = 'bold 67px Arial'; ctx.fillText(station.name, 150, 104, 597);
  };
  for (const side of [1, -1]) {
    const x = (offset) => side * offset;
    const slab = (offset, y, z, w, h, d, tint) => {
      b.box(x(offset), y, z, w, h, d, tint);
      collider(boxes, pose, x(offset), y, z, w, h, d);
    };
    slab(5.72, height - 0.48, 0, 4.58, 0.96, 38, '#a8aaa1');
    b.box(x(6.04), height - 1.42, 0, 3.9, 0.94, 38, steel);
    b.box(x(5.7), height - 1.91, 0, 0.15, 0.06, 37, '#fff1cb', luminous);
    for (const end of [-1, 1]) {
      b.box(x(6.05), height - 2.31, end * 17.62, 3.78, 0.82, 0.17, steel);
      board(root, 3.71, 0.77, x(6.05), height - 2.31, end * 17.72, end === 1 ? 0 : Math.PI, label);
    }
    b.box(x(8.05), height - 0.57, 0, 0.14, 0.63, 38, color);
    b.box(x(3.83), height + 0.014, 0, 0.23, 0.028, 37.9, '#ffcf64', luminous);
    for (let j = -17; j <= 17; j++) b.box(x(3.57), height + 0.018, j, 0.12, 0.03, 0.5, '#454748');
    for (const door of [-10.45, 0, 10.45]) {
      for (const edge of [-1, 1]) b.box(x(4.24), height + 0.02, door + edge, 1.16, 0.025, 0.11, color, luminous);
    }
    // Elevated side canopies keep the running tracks clear for roof riders.
    for (const z of [-17, -9, -1, 7, 15]) {
      b.box(x(7.47), height + 1.85, z, 0.17, 3.7, 0.2, steel);
      b.tube([x(7.48), height + 2.2, z], [x(5.7), height + 3.68, z], 0.10, 0.08, 6, steel);
      b.box(x(5.92), height + 3.7, z, 5.05, 0.16, 0.17, steel);
      if (index === 3 && z < 15 && z > -17) {
        for (const end of [0, 1]) b.tube([x(7.72), height + 3.48 - end * 2.39, z],
          [x(7.72), height + 1.09 + end * 2.39, z + 8], 0.075, 0.075, 5, '#924736');
      }
    }
    const roof = index === 3 ? '#7e534b' : index === 4 ? '#4d6786' : '#dae0d5';
    const roofY = height + 3.84;
    if (index !== 0) slab(6.9, roofY, 0, 3, 0.18, 37, roof);
    if (index === 4) {
      for (let z = -18; z <= 18; z += 0.6) b.box(x(6.9), height + 3.95, z, 3.0, 0.08, 0.115, '#384d62');
    }
    b.box(x(3.47), height + 3.84, 0, 0.16, 0.27, 37.2, color);
    b.box(x(5.55), height + 3.68, 0, 0.08, 0.08, 36.6, '#fff2cf', luminous);
    const frame = [-18.5];
    for (let z = -18; z <= 18; z += 3) {
      frame.push(z);
      slab(4.45, height + 3.91, z, 1.95, 0.06, 0.08, steel);
      if (index === 0) slab(6.9, height + 3.95, z, 3, 0.06, 0.08, steel);
    }
    frame.push(18.5);
    for (const [offset, width, thickness, material] of [[4.42, 1.96, 0.13, roofGlasses[0]],
      ...(index === 0 ? [[6.9, 3, 0.18, roofGlasses[1]]] : [])]) {
      for (let i = 1; i < frame.length; i++) {
        const z = (frame[i - 1] + frame[i]) / 2;
        const length = frame[i] - frame[i - 1] - 0.08;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, length), material);
        mesh.name = `Station canopy glass ${roofPanes.length + 1}`;
        mesh.position.set(x(offset), roofY, z);
        mesh.userData.roofPane = roofPanes.length;
        root.add(mesh);
        collider(boxes, pose, x(offset), roofY, z, width, thickness, length);
        boxes.at(-1).roofPane = roofPanes.length;
        roofPanes.push({ mesh, collider: null });
      }
    }
    for (const z of [-6, 6]) {
      b.box(x(7.01), height + 0.46, z, 0.59, 0.13, 2.8, '#996349');
      b.box(x(7.28), height + 0.72, z, 0.1, 0.54, 2.8, '#b07c54');
      for (const foot of [-1, 1]) b.box(x(7), height + 0.21, z + foot, 0.46, 0.42, 0.12, steel);
      if (index === 1) {
        b.box(x(7.28), height + 0.35, z + 1.96, 0.78, 0.7, 0.92, '#676555');
        b.box(x(7.28), height + 0.96, z + 1.96, 0.9, 0.59, 1.1, '#679268');
      }
    }
    for (const z of [-10, 0, 15]) {
      b.box(x(7.4), height + 2.05, z, 0.12, 0.88, 4.12, steel);
      for (const end of [-1, 1]) b.box(x(7.4), height + 3.1, z + end * 1.5, 0.055, 1.28, 0.055, steel);
      board(root, 4.1, 0.86, x(7.33), height + 2.05, z, -side * Math.PI / 2, label);
    }
    b.box(x(6.93), height + 0.86, 10, 0.66, 1.72, 1.02, steel);
    b.box(x(6.585), height + 1.21, 10, 0.05, 0.44, 0.79, '#74c9d7', luminous);
    b.box(x(6.55), height + 0.76, 10, 0.15, 0.07, 0.52, rim);
    b.box(x(7.21), height + 0.46, 2.94, 0.64, 0.92, 0.6, '#536465');
    b.box(x(7.21), height + 0.93, 2.94, 0.69, 0.08, 0.65, '#26343c');
    const route = routes.find((r) => r.side === side);
    const paint = (ctx, eta = 0) => {
      ctx.fillStyle = '#12242e'; ctx.fillRect(0, 0, 768, 160);
      ctx.fillStyle = '#8bede4'; ctx.font = 'bold 37px Arial';
      ctx.fillText(`SKYLINE   /   ${side === 1 ? 'CLOCKWISE' : 'COUNTERCLOCKWISE'}`, 22, 51);
      ctx.fillStyle = '#ffcc79'; ctx.font = 'bold 54px monospace';
      ctx.fillText(`${stations[(index + side + 5) % 5].name}   ${eta ? `${eta}s` : 'NOW'}`, 22, 123, 720);
    };
    b.box(x(5.65), height + 2.93, 3.5, 3.45, 0.79, 0.15, steel);
    for (const end of [-1, 1]) b.box(x(5.65 + end * 1.28), height + 3.54, 3.5, 0.045, 0.45, 0.045, steel);
    const texture = board(root, 3.41, 0.72, x(5.65), height + 2.93, 3.59, 0, paint);
    const back = root.children.at(-1).clone();
    back.rotation.y = Math.PI;
    back.position.z = 3.41;
    root.add(back);
    displays.push({ route, index, texture, paint });

    // Visual treads share one walkable slope, avoiding capsule snags at the risers.
    const { across, bottom, top, landing, street } = STATION_STAIRS;
    const run = bottom - top, rise = height - street, steps = 80;
    const length = Math.hypot(run, rise), pitch = Math.atan2(rise, run);
    const stairX = x(across);
    for (let j = 0; j < steps; j++) {
      const t = (j + 0.5) / steps;
      b.box(stairX, street + t * rise - 0.18, bottom - t * run, 2.64, 0.37, run / steps + 0.01, j % 10 ? '#939ba0' : rim);
    }
    const midStair = (bottom + top) / 2;
    collider(boxes, pose, stairX, street + rise / 2 - Math.cos(pitch) * 0.16, midStair - Math.sin(pitch) * 0.16,
      2.64, 0.32, length, pitch);
    for (const rail of [-1, 1]) {
      for (const level of [-0.22, 0.94]) b.tube([stairX + rail * 1.31, street + level, bottom],
        [stairX + rail * 1.31, height + level, top], level < 0 ? 0.19 : 0.05, level < 0 ? 0.19 : 0.05, 6, steel);
      for (let j = 0; j <= 13; j++) b.box(stairX + rail * 1.31, 0.57 + rise * j / 13, bottom - run * j / 13, 0.055, 1.02, 0.055, steel);
      collider(boxes, pose, stairX + rail * 1.31, street + rise / 2 + 0.47, midStair, 0.075, 0.85, length, pitch);
    }
    slab(9.56, height - 0.2, landing, 3.22, 0.4, 4, concrete);
    // A backstop catches the player even when sprinting off the top step.
    slab(9.56, height + 1.15, -15.92, 3.2, 2.3, 0.14, steel);
    slab(11.08, height + 0.53, -14, 0.12, 1.06, 3.95, steel);
    board(root, 3.08, 0.65, x(9.56), height + 1.72, -15.83, 0, label);
    b.box(x(9.56), height + 2.25, -15.82, 3.2, 0.09, 0.12, '#ffdfad', luminous);
    b.box(stairX, 4.08, 1, 0.59, 8.16, 0.64, '#767c7d');
    b.box(stairX, 2.94, 14, 3.18, 0.71, 0.15, steel);
    for (const end of [-1, 1]) b.box(stairX + end * 1.45, 1.56, 14, 0.14, 3.12, 0.14, steel);
    board(root, 3.15, 0.68, stairX, 2.94, 14.08, 0, label);
    // Connect to real rooftops at concourse height, not to solid walls.
    const lateral = new THREE.Vector3(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw));
    const forward = new THREE.Vector3(-lateral.z, 0, lateral.x);
    let bridge = null;
    for (const block of city.blocks) {
      if (Math.abs(block.h - height) > 0.1) continue;
      const diff = new THREE.Vector3(block.x - pose.x, 0, block.z - pose.z);
      const gap = diff.dot(lateral) * side - (Math.abs(lateral.x) * block.w + Math.abs(lateral.z) * block.d) / 2;
      const z = diff.dot(forward);
      if (gap < 11 || gap > 16 || Math.abs(z) > 15 || z < -7) continue;
      bridge = z;
      slab((gap + 8) / 2, height - 0.18, z, gap - 7.92, 0.36, 3.15, concrete);
      for (const end of [-1, 1]) {
        b.box(x((gap + 8) / 2), height + 0.46, z + end * 1.55, gap - 8, 0.92, 0.08, '#a6d8e7', glass);
        b.box(x((gap + 8) / 2), height + 0.95, z + end * 1.55, gap - 8, 0.08, 0.1, steel);
        collider(boxes, pose, x((gap + 8) / 2), height + 0.48, z + end * 1.55, gap - 8, 0.96, 0.09);
      }
      break;
    }
    for (let z = -18; z <= 18; z += 2) {
      if (Math.abs(z - landing) <= 2 || (bridge !== null && Math.abs(z - bridge) < 2.5)) continue;
      b.box(x(7.94), height + 0.49, z, 0.05, 0.98, 2, '#a9dade', glass);
      b.box(x(7.94), height + 1.01, z, 0.085, 0.07, 2, steel);
      collider(boxes, pose, x(7.94), height + 0.51, z, 0.085, 1.02, 2);
    }
  }
  b.build(root);
}

export function buildRailway(scene, city) {
  const boxes = [], roofPanes = [], displays = [];
  const path = guideway(scene, city, boxes);
  stations.forEach((station, i) => makeStation(scene, city, boxes, roofPanes, displays, station, i));
  return { boxes, roofPanes, path, updateBoards(clock) {
    for (const display of displays) {
      const eta = Math.ceil(display.route.arrival(clock, display.index));
      if (display.eta === eta) continue;
      display.eta = eta;
      display.paint(display.texture.image.getContext('2d'), eta);
      display.texture.needsUpdate = true;
    }
  } };
}
