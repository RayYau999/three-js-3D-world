import * as THREE from 'three';
import { Batch, clamp, random, solid, glass, luminous, distance } from './geometry.js';
import { stores } from './art.js';
import { buildRailway } from './railway.js';
import { stations, centerLine } from './skyline.js';

export const STEP = 72,
  EDGE = 216,
  ROAD = 8.8;
export const STREETS = [-216, -144, -72, 0, 72, 144, 216];
export const START = { x: 3.4, z: 46 };
export const GARAGE = { x: 7.45, z: 51.5 };
const avenues = [
  'Quayside Road',
  'Freight Avenue',
  'Ash Street',
  'Marlow Avenue',
  'Lantern Street',
  'Orchard Avenue',
  'Eastern Drive',
];
const streets = [
  'North Parade',
  'Belford Street',
  'Lantern Row',
  'Mercer Street',
  'Bay Street',
  'Foundry Street',
  'South Parade',
];

export function district(p) {
  if (p.x < -90) return 'West Docks';
  if (p.z > 101) return 'Ironworks';
  if (p.z < -91) return 'Civic Center';
  if (p.x > 91) return 'East Gardens';
  return 'Old Quarter';
}
const grid = (x) => clamp(Math.round(x / STEP) * STEP, -EDGE, EDGE);
export function streetName(p) {
  const x = grid(p.x),
    z = grid(p.z);
  return Math.abs(x - p.x) < Math.abs(z - p.z) ? avenues[(x + EDGE) / STEP] : streets[(z + EDGE) / STEP];
}

function roadAccess(p) {
  const gx = grid(p.x),
    gz = grid(p.z),
    vertical = Math.abs(gx - p.x) < Math.abs(gz - p.z);
  const q = vertical ? { x: gx, z: clamp(p.z, -EDGE, EDGE) } : { x: clamp(p.x, -EDGE, EDGE), z: gz };
  return {
    q,
    vertical,
    ends: [Math.floor, Math.ceil].map((round) =>
      vertical
        ? { x: gx, z: clamp(round(q.z / STEP) * STEP, -EDGE, EDGE) }
        : { x: clamp(round(q.x / STEP) * STEP, -EDGE, EDGE), z: gz },
    ),
  };
}
export function roadRoute(from, to) {
  const a = roadAccess(from),
    b = roadAccess(to);
  if (a.vertical === b.vertical && (a.vertical ? a.q.x === b.q.x : a.q.z === b.q.z))
    return [from, a.q, b.q, to];
  let best = Infinity,
    route;
  for (const s of a.ends)
    for (const e of b.ends) {
      const cost = distance(a.q, s) + Math.abs(e.x - s.x) + Math.abs(e.z - s.z) + distance(b.q, e);
      if (cost < best) {
        best = cost;
        route = [from, a.q, s, a.vertical ? { x: e.x, z: s.z } : { x: s.x, z: e.z }, e, b.q, to];
      }
    }
  return route.filter((p, i) => !i || distance(p, route[i - 1]) > 0.05);
}

function facadePoint(f, u, y, out = 0) {
  return [f.x + f.nz * u + f.nx * out, y, f.z - f.nx * u + f.nz * out];
}
function facadePose(f, u, y, out = 0) {
  const [x, , z] = facadePoint(f, u, y, out);
  return { x, y, z, yaw: Math.atan2(f.nx, f.nz) };
}
const HERO_BLADES = { hotel: 'hotel_blade', diner: 'diner_blade', roxy: 'roxy_marquee' };
function panel(b, f, u, y, out, w, h, color, mat, uv) {
  b.quad(
    facadePoint(f, u - w / 2, y - h / 2, out),
    facadePoint(f, u + w / 2, y - h / 2, out),
    facadePoint(f, u + w / 2, y + h / 2, out),
    facadePoint(f, u - w / 2, y + h / 2, out),
    color,
    mat,
    uv,
  );
}
function trim(b, f, u, y, out, w, h, d, color, mat = solid) {
  const p = facadePoint(f, u, y, out);
  b.box(...p, w, h, d, color, mat, Math.atan2(f.nx, f.nz));
}
function sign(b, art, f, key, u, y, out, w, h) {
  panel(b, f, u, y, out, w, h, '#ffffff', art.signs.material, art.signs.items.get(key));
}

const doorGlass = glass.clone();
doorGlass.userData.breakableGlass = 'quad';

function shop(b, art, f, width, index, awning = true) {
  const name = stores[index],
    doors = Math.max(2, Math.floor(width / 3.2));
  const display =
    index === 1 || index === 9 ? 1 : index === 3 || index === 5 || index === 13 ? 2 : index % 2 ? 3 : 0;
  panel(b, f, 0, 1.63, 0.045, width - 0.45, 2.88, '#e1ddda', art.shopglass[display], [0, 0, doors / 4, 1]);
  for (let i = 0; i <= doors; i++)
    trim(b, f, -width / 2 + 0.24 + ((width - 0.48) * i) / doors, 1.65, 0.12, 0.17, 3.0, 0.22, '#363e45');
  trim(b, f, 0, 0.33, 0.15, width, 0.38, 0.35, '#53555b');
  trim(b, f, 0, 3.72, 0.23, width, 0.99, 0.42, '#373c40');
  sign(b, art, f, `shop${index}`, 0, 3.71, 0.455, Math.min(width - 0.25, 13), 0.9);
  const door = -width * 0.25;
  panel(b, f, door, 1.45, 0.16, 1.27, 2.39, '#546063', doorGlass);
  trim(b, f, door + 0.42, 1.37, 0.19, 0.047, 0.45, 0.06, '#d7c6a9');
  if (awning) {
    const n = Math.max(6, Math.round(width / 0.84));
    for (let i = 0; i < n; i++) {
      const u1 = -width / 2 + (i * width) / n,
        u2 = u1 + width / n;
      const col = i % 2 ? '#c2af93' : name[2];
      b.quad(
        facadePoint(f, u1, 2.88, 1.17),
        facadePoint(f, u2, 2.88, 1.17),
        facadePoint(f, u2, 3.23, 0.02),
        facadePoint(f, u1, 3.23, 0.02),
        col,
      );
      panel(b, f, (u1 + u2) / 2, 2.79, 1.17, width / n, 0.18, col);
    }
  }
  if (index === 1 || index === 5 || index === 11) {
    trim(b, f, 0, 4.29, 0.29, width, 0.055, 0.14, index === 11 ? '#ff9bba' : '#83e3d8', luminous);
  }
  if ([0, 3, 5, 11].includes(index)) {
    const u = width * 0.33;
    trim(b, f, u, 1.62, 0.17, 0.81, 1.32, 0.16, '#42464a');
    sign(b, art, f, `poster${index % 3}`, u, 1.62, 0.263, 0.73, 1.21);
  }
}

function blade(b, art, f, key, u, y, h, w, col) {
  const p = facadePoint(f, u, y, 1.25);
  trim(b, f, u, y + h * 0.37, 0.7, 0.13, 0.14, 1.65, '#3b4349');
  trim(b, f, u, y - h * 0.37, 0.7, 0.13, 0.14, 1.65, '#3b4349');
  trim(b, f, u, y, 1.54, 0.42, h, w, col);
  const tangent = { x: p[0] + f.nx * 0.29, z: p[2] + f.nz * 0.29, nx: f.nz, nz: -f.nx };
  sign(b, art, tangent, key, 0, y, 0.22, w - 0.08, h - 0.12);
  sign(b, art, { ...tangent, nx: -tangent.nx, nz: -tangent.nz }, key, 0, y, 0.22, w - 0.08, h - 0.12);
  trim(b, f, u, y, 1.53 + w / 2, 0.27, h - 0.15, 0.05, key === 'hotel' ? '#9df9dc' : '#ffb297', luminous);
}

function roofBox(b, city, x, y, z, w, h, d, color) {
  b.box(x, y, z, w, h, d, color);
  city.propColliders.push({ position: [x, y, z], w, h, d });
}

function waterTower(b, city, x, y, z, r) {
  const tube = (from, to, bottom, top, sides, color) => {
    b.tube(from, to, bottom, top, sides, color);
    const start = new THREE.Vector3().fromArray(from), end = new THREE.Vector3().fromArray(to);
    const axis = end.clone().sub(start).normalize();
    const sideways = new THREE.Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0)
      .cross(axis).normalize();
    const other = axis.clone().cross(sideways);
    const center = start.clone().lerp(end, 0.5);
    const vertices = [];
    for (const [point, radius] of [[start, bottom], [end, top]]) {
      for (let i = 0; i < sides; i++) {
        const angle = i * Math.PI * 2 / sides;
        const vertex = point.clone().sub(center)
          .addScaledVector(sideways, radius * Math.cos(angle)).addScaledVector(other, radius * Math.sin(angle));
        vertices.push(vertex.x, vertex.y, vertex.z);
      }
    }
    city.propColliders.push({ position: center.toArray(), vertices: new Float32Array(vertices) });
  };
  for (const dx of [-0.65, 0.65])
    for (const dz of [-0.65, 0.65])
      tube(
        [x + dx * r * 1.2, y, z + dz * r * 1.2],
        [x + dx * r, y + 2.6, z + dz * r],
        0.077,
        0.077,
        4,
        '#424347',
      );
  tube(
    [x - r * 0.76, y + 0.25, z - r * 0.76],
    [x + r * 0.65, y + 2.45, z - r * 0.65],
    0.055,
    0.055,
    4,
    '#515057',
  );
  tube([x, y + 2.3, z], [x, y + 5.25, z], r, r, 12, '#705a50');
  for (const a of [2.4, 3.15, 4.0, 5.1])
    b.tube([x, y + a, z], [x, y + a + 0.1, z], r + 0.045, r + 0.045, 12, '#44444a');
  tube([x, y + 5.25, z], [x, y + 6.05, z], r + 0.22, 0.15, 12, '#49505b');
}
function escape(b, city, f, u, h) {
  const yaw = Math.atan2(f.nx, f.nz);
  const box = (along, height, out, w, h, d, roll = 0) => {
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, roll, 'YXZ'));
    city.balconies.push({ position: facadePoint(f, along, height, out), w, h, d, rotation });
  };
  for (let y = 7.6; y < h - 1; y += 3.05) {
    trim(b, f, u, y, 0.68, 3.3, 0.16, 1.25, '#40434b');
    box(u, y, 0.68, 3.3, 0.16, 1.25);
    trim(b, f, u, y + 0.81, 1.28, 3.3, 0.08, 0.08, '#41474c');
    box(u, y + 0.43, 1.28, 3.3, 0.82, 0.08);
    for (let j = 0; j < 7; j++) trim(b, f, u - 1.6 + j * 0.53, y + 0.42, 1.28, 0.045, 0.78, 0.045, '#454950');
    for (const dir of [-1, 1]) trim(b, f, u + dir * 1.61, y + 0.8, 0.66, 0.07, 0.07, 1.24, '#464a50');
    if (y + 3.1 < h) {
      for (const side of [0.32, 1.12])
        b.tube(
          facadePoint(f, u - 1.28, y + 0.06, side),
          facadePoint(f, u + 1.23, y + 3.04, side),
          0.048,
          0.048,
          4,
          '#3d4047',
        );
      for (let j = 0; j < 9; j++)
        trim(b, f, u - 1.23 + (2.46 * j) / 8, y + 0.22 + (2.8 * j) / 8, 0.73, 0.24, 0.055, 0.85, '#44464d');
      const slope = Math.atan2(2.8, 2.46);
      box(u + Math.sin(slope) * 0.04, y + 1.62 - Math.cos(slope) * 0.04, 0.73,
        Math.hypot(2.46, 2.8), 0.08, 0.85, slope);
    }
  }
}

const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
function addAetherCore(scene, city) {
  const CORE_X = 108;
  const CORE_Z = -36;
  const CORE_Y = 2.1;
  const BASE_Y = 0.08;
  const root = new THREE.Group();
  root.position.set(CORE_X, CORE_Y, CORE_Z);
  scene.add(root);

  const preset = {
    primary: 0x00f0ff,
    rimLight: 0x38bdf8,
    fillLight: 0x1d4ed8,
  };

  const crystalInner = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.55, 0),
    new THREE.MeshStandardMaterial({
      color: preset.primary,
      emissive: preset.primary,
      emissiveIntensity: 1.8,
      roughness: 0.26,
      metalness: 0.2,
    }),
  );
  root.add(crystalInner);

  const crystalShellGeo = new THREE.OctahedronGeometry(1.05, 0);
  crystalShellGeo.scale(0.82, 1.28, 0.82);
  const crystalShell = new THREE.Mesh(
    crystalShellGeo,
    new THREE.MeshPhysicalMaterial({
      color: 0xe7fbff,
      metalness: 0.08,
      roughness: 0.1,
      transmission: 0.72,
      transparent: true,
      opacity: 0.92,
      ior: 1.5,
      clearcoat: 1,
      clearcoatRoughness: 0.09,
      flatShading: true,
    }),
  );
  crystalShell.castShadow = true;
  root.add(crystalShell);

  const edgeHighlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(crystalShellGeo),
    new THREE.LineBasicMaterial({ color: preset.primary, transparent: true, opacity: 0.42 }),
  );
  crystalShell.add(edgeHighlight);

  const ringMaterialA = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.28 });
  const ringMaterialB = new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.88, roughness: 0.34 });
  const ringNodeMaterial = new THREE.MeshStandardMaterial({
    color: preset.primary,
    emissive: preset.primary,
    emissiveIntensity: 1.9,
    roughness: 0.25,
    metalness: 0.2,
  });

  function makeRing(radius, tube, radialSegments, nodes, material) {
    const ring = new THREE.Group();
    const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 16, radialSegments), material);
    torus.castShadow = true;
    torus.receiveShadow = true;
    ring.add(torus);
    const clampGeo = new THREE.BoxGeometry(tube * 2.8, tube * 2.4, tube * 2.8);
    const nodeGeo = new THREE.SphereGeometry(tube * 1.1, 12, 12);
    for (let i = 0; i < nodes; i++) {
      const a = (i / nodes) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const y = Math.sin(a) * radius;
      const clamp = new THREE.Mesh(clampGeo, ringMaterialB);
      clamp.position.set(x, y, 0);
      clamp.rotation.z = a;
      ring.add(clamp);
      const node = new THREE.Mesh(nodeGeo, ringNodeMaterial);
      node.position.set(Math.cos(a) * (radius + tube * 1.1), Math.sin(a) * (radius + tube * 1.1), 0);
      ring.add(node);
    }
    return ring;
  }

  const ringInner = makeRing(1.56, 0.04, 72, 4, ringMaterialA);
  const ringMid = makeRing(1.95, 0.052, 84, 6, ringMaterialB);
  const ringOuter = makeRing(2.36, 0.06, 96, 8, ringMaterialA);
  ringInner.rotation.set(0.45, 0.18, 0);
  ringMid.rotation.set(-0.4, 0.58, 0.24);
  ringOuter.rotation.set(0.2, -0.3, 0.35);
  root.add(ringInner, ringMid, ringOuter);

  const base = new THREE.Group();
  base.position.set(CORE_X, BASE_Y, CORE_Z);
  scene.add(base);
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(2.75, 3.05, 0.16, 48),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.23 }),
  );
  pedestal.receiveShadow = true;
  base.add(pedestal);
  const glowRingGeo = new THREE.TorusGeometry(2.55, 0.026, 12, 72);
  glowRingGeo.rotateX(Math.PI / 2);
  const glowRing = new THREE.Mesh(glowRingGeo, ringNodeMaterial);
  glowRing.position.y = 0.09;
  base.add(glowRing);

  const particleCount = 100;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    const r = 1.8 + Math.random() * 3.2;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = CORE_X + r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = (Math.random() - 0.4) * 4.2;
    positions[i * 3 + 2] = CORE_Z + r * Math.sin(phi) * Math.sin(theta);
  }
  const particles = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)),
    new THREE.PointsMaterial({
      color: preset.primary,
      size: 0.07,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  scene.add(particles);

  const coreLight = new THREE.PointLight(preset.primary, 2.4, 10);
  coreLight.position.set(CORE_X, CORE_Y, CORE_Z);
  scene.add(coreLight);

  const rimLight = new THREE.DirectionalLight(preset.rimLight, 1.35);
  rimLight.position.set(102, CORE_Y + 4.2, -42);
  scene.add(rimLight);

  const fillLight = new THREE.PointLight(preset.fillLight, 1.1, 16);
  fillLight.position.set(CORE_X, CORE_Y - 2.8, CORE_Z + 3);
  scene.add(fillLight);

  const beacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.55, 32, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x7be6ff,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  beacon.position.set(CORE_X, 16, CORE_Z);
  scene.add(beacon);

  city.addPost(CORE_X, CORE_Z, 2.55);
  city.core = root;

  return {
    update(dt, time) {
      root.position.y = CORE_Y + Math.sin(time * 1.25) * 0.08;
      crystalShell.rotation.y += dt * 0.46;
      crystalInner.rotation.y -= dt * 0.92;
      crystalInner.rotation.x += dt * 0.51;
      ringInner.rotation.x += dt * 1.15;
      ringInner.rotation.y += dt * 0.75;
      ringMid.rotation.y -= dt * 0.85;
      ringMid.rotation.z += dt * 0.65;
      ringOuter.rotation.x -= dt * 0.45;
      ringOuter.rotation.z -= dt * 0.55;
      particles.rotation.y = time * 0.06;
      coreLight.intensity = 2.25 + Math.sin(time * 2.9) * 0.38;
      beacon.material.opacity = 0.16 + (Math.sin(time * 2.7) + 1) * 0.06;
    },
  };
}

function tree(b, art, city, x, z, rng, scale = 1) {
  if (byStairs(x, z)) {
    // Preserve the seeded layout of the remaining city blocks.
    for (let i = 0; i < 8 * (3 + crownGeometry.attributes.position.count / 3); i++) rng();
    return;
  }
  city.addPost(x, z, 0.19 * scale);
  b.floor(x, 0.205, z, 3.25, 2.65, '#555759');
  b.floor(x, 0.211, z, 2.7, 2.14, '#5e544a');
  b.tube([x, 0.22, z], [x, 3.42 * scale, z], 0.18 * scale, 0.11 * scale, 7, '#645547');
  const greens = ['#526b5b', '#5b705c', '#61785e', '#526e5d', '#677b5e'];
  const verts = crownGeometry.attributes.position;
  for (let i = 0; i < 8; i++) {
    const ang = i * 2.39,
      dx = Math.sin(ang) * (i > 5 ? 0.67 : 1.26) * scale,
      dz = Math.cos(ang) * (i > 5 ? 0.7 : 1.21) * scale,
      cy = (i > 5 ? 5.2 + rng() * 0.6 : 3.85 + rng() * 0.91) * scale;
    b.tube([x, 2.23 * scale, z], [x + dx, cy, z + dz], 0.09, 0.035, 6, '#62584b');
    const rad = (1.1 + rng() * 0.53) * scale,
      angle = rng() * 6.28,
      cs = Math.cos(angle),
      sn = Math.sin(angle);
    const transform = (j) => {
      const ax = verts.getX(j),
        ay = verts.getY(j),
        az = verts.getZ(j),
        r = rad * (1 + 0.11 * Math.sin(ax * 14 + ay * 8 + az * 9));
      return [x + dx + (ax * cs + az * sn) * r, cy + ay * r * 0.9, z + dz + (az * cs - ax * sn) * r];
    };
    for (let j = 0; j < verts.count; j += 3)
      b.tri(transform(j), transform(j + 1), transform(j + 2), greens[Math.floor(rng() * greens.length)]);
  }
  b.floor(x, 0.221, z, 6 * scale, 4.0 * scale, '#272b31', art.shadow);
}

function lamp(b, art, city, x, z, nx, nz) {
  if (byStairs(x, z)) return;
  city.addPost(x, z, 0.2);
  const col = '#525a63',
    tx = x + nx * 1.85,
    tz = z + nz * 1.85;
  b.tube([x, 0.18, z], [x, 0.64, z], 0.3, 0.22, 8, col);
  b.tube([x, 0.64, z], [x, 7.5, z], 0.132, 0.085, 7, col);
  b.tube([x, 7.12, z], [x + nx * 0.65, 7.92, z + nz * 0.65], 0.076, 0.071, 7, col);
  b.tube([x + nx * 0.65, 7.92, z + nz * 0.65], [tx, 7.92, tz], 0.071, 0.065, 7, col);
  b.box(tx, 7.83, tz, nx ? 0.94 : 0.43, 0.2, nz ? 0.94 : 0.43, '#494c54');
  b.box(tx, 7.71, tz, nx ? 0.78 : 0.35, 0.055, nz ? 0.78 : 0.35, '#ffdea2', luminous);
  b.floor(tx, 0.031, tz, 10, 13, '#edab70', art.pool);
  b.floor(tx, 0.034, tz + 2.4, 2.8, 8.6, '#efc389', art.reflections);
}
function signal(b, art, city, x, z, side) {
  city.addPost(x + side * (ROAD + 0.82), z + side * (ROAD + 0.83), 0.17);
  const xx = x + side * (ROAD + 0.82),
    zz = z + side * (ROAD + 0.83),
    end = x + side * 2.9;
  b.tube([xx, 0.16, zz], [xx, 6.32, zz], 0.16, 0.104, 8, '#525b64');
  b.tube([xx, 5.42, zz], [xx - side * 0.8, 6.29, zz], 0.09, 0.075, 6, '#505860');
  b.tube([xx, 6.27, zz], [end, 6.27, zz], 0.095, 0.075, 7, '#58616a');
  for (const nx of [end, xx - side * 0.34]) {
    b.box(nx, 5.61, zz, 0.42, 1.27, 0.34, '#a7814a');
    b.box(nx, 5.61, zz + side * 0.19, 0.35, 1.18, 0.075, '#343c40');
    for (let i = 0; i < 3; i++) {
      const y = 5.96 - i * 0.36;
      b.tube(
        [nx, y, zz + side * 0.226],
        [nx, y, zz + side * 0.26],
        0.129,
        0.129,
        12,
        i === 2 ? '#95ecc9' : i === 0 ? '#874e46' : '#826a41',
        i === 2 ? luminous : solid,
      );
      b.box(nx, y + 0.135, zz + side * 0.29, 0.3, 0.055, 0.23, '#4e5053');
    }
  }
  sign(b, art, { x: xx - side * 0.9, z: zz, nx: 0, nz: side }, 'street', 0, 4.45, 0.08, 1.94, 0.39);
}
function streetFurniture(b, city, f, w, rng) {
  const u = w * 0.3;
  if (rng() < 0.45) {
    // Cast-iron hydrant and side caps.
    const p = facadePoint(f, u, 0, 3.05),
      [x, , z] = p;
    const fixture = new Batch();
    fixture.tube([0, 0.18, 0], [0, 0.96, 0], 0.18, 0.16, 8, '#b55f45');
    fixture.tube([-0.25, 0.68, 0], [0.25, 0.68, 0], 0.105, 0.105, 8, '#ae654f');
    const root = fixture.build(city.fixtures);
    root.position.set(x, 0, z);
    const crown = new Batch();
    crown.tube([0, 0.94, 0], [0, 1.11, 0], 0.21, 0.09, 8, '#bf7052');
    const cap = crown.build(root).children[0];
    for (const mesh of [root.children[0], cap]) mesh.userData.hydrant = city.hydrants.length;
    city.hydrants.push({ root, cap });
  } else if (rng() < 0.48) {
    trim(b, f, u, 0.84, 2.7, 0.085, 1.32, 0.085, '#697078');
    trim(b, f, u, 1.55, 2.7, 0.27, 0.39, 0.19, '#58636b');
  } else {
    trim(b, f, u, 0.73, 1.38, 0.67, 1.08, 0.57, '#375666');
    trim(b, f, u, 1.32, 1.38, 0.75, 0.1, 0.65, '#587780');
    panel(b, f, u, 0.87, 1.68, 0.46, 0.39, '#b9af91');
  }
}

function building(b, art, city, x, z, w, d, h, style, faces, store, rng, features = {}, assets = null) {
  const base = 4.34,
    top = base + h * 3.04,
    mat = art.facades[style];
  const walls = [
    { nx: 0, nz: 1, length: w, x, z: z + d / 2 },
    { nx: 1, nz: 0, length: d, x: x + w / 2, z },
    { nx: 0, nz: -1, length: w, x, z: z - d / 2 },
    { nx: -1, nz: 0, length: d, x: x - w / 2, z },
  ];
  city.addBlock(x, z, w, d, top);
  b.box(x, 2.18, z, w, 4.34, d, ['#675854', '#767274', '#58606b', '#7b695d', '#525d69'][style]);
  const u0 = Math.floor(rng() * 4) / 4,
    v0 = Math.floor(rng() * 5) / 5;
  for (const face of walls) {
    const shade = face.nx > 0 ? '#d9d3d4' : face.nz < 0 ? '#d0d1d6' : '#f3eded';
    panel(b, face, 0, (top + base) / 2, 0, face.length, top - base, shade, mat, [
      u0,
      v0,
      u0 + Math.max(3, Math.round(face.length / 3.05)) / 4,
      v0 + h / 5,
    ]);
  }
  const ledge = ['#84706a', '#999496', '#737883', '#978679', '#687681'][style];
  b.box(x, base, z, w + 0.31, 0.25, d + 0.31, ledge);
  b.box(x, top + 0.06, z, w + 0.5, 0.29, d + 0.5, ledge);
  b.box(x, top + 0.28, z, w + 0.2, 0.17, d + 0.2, '#666870');
  b.floor(x, top + 0.38, z, w, d, '#62616a');
  if (h >= 6) {
    b.box(x, top - 3.08, z, w + 0.23, 0.17, d + 0.23, ledge);
    if (style === 4) {
      for (let j = 3; j < h; j += 3) b.box(x, base + j * 3.04, z, w + 0.17, 0.16, d + 0.17, '#5b6876');
    }
  }
  let tower = false;
  if (h >= 3) {
    tower = rng() < 0.56;
    if (tower) waterTower(b, city, x - w * 0.2, top + 0.36, z - d * 0.14, 1.22 + rng() * 0.69);
  }
  city.roofs.push({ x, z, w, d, top, h, front: walls[faces[0]], tower });
  roofBox(b, city, x + w * 0.16, top + 0.94, z + d * 0.19, 2.95, 1.12, 2.1, '#646771');
  for (let j = 0; j < 5; j++)
    roofBox(b, city, x + w * 0.16 - 1 + j * 0.5, top + 1.55, z + d * 0.19, 0.15, 0.13, 1.9, '#92908f');
  for (let k = 0; k < faces.length; k++) {
    const face = walls[faces[k]],
      w = face.length;
    if (style === 1 || style === 4) {
      const bays = Math.max(3, Math.round(w / 3.05));
      for (let j = 0; j <= bays; j += style === 4 ? 1 : 2)
        trim(
          b,
          face,
          -w / 2 + (j * w) / bays,
          (base + top) / 2,
          0.055,
          style === 4 ? 0.15 : 0.28,
          top - base,
          0.13,
          style === 4 ? '#76838e' : '#8c8584',
        );
      if (style === 1) trim(b, face, 0, base + 3.06, 0.08, w, 0.17, 0.22, ledge);
    }
    const heroGarage = k === 0 && features.garage && assets?.has('garage_bay');
    if (!heroGarage)
      shop(
        b,
        art,
        face,
        w - 0.22,
        k ? (store + 3) % stores.length : store,
        features.cinema ? false : rng() < 0.53,
      );
    if (k === 0) {
      const bladeKey = features.blade && HERO_BLADES[features.blade],
        heroBlade = !!(bladeKey && assets?.has(bladeKey));
      if (heroBlade) {
        city.heroes.push({
          type: features.blade,
          ...facadePose(
            face,
            features.blade === 'roxy' ? 0 : w * 0.24,
            features.blade === 'hotel' ? 6.05 : features.blade === 'roxy' ? 4.55 : 4.85,
            features.blade === 'roxy' ? 0.02 : 0.04,
          ),
        });
      }
      if (features.blade && !heroBlade)
        blade(
          b,
          art,
          face,
          features.blade,
          w * 0.24,
          features.blade === 'hotel' ? 10.1 : 7.6,
          features.blade === 'hotel' ? 8.1 : 5.7,
          1.64,
          features.blade === 'hotel' ? '#316262' : '#795552',
        );
      if (features.blade) {
        const p = facadePoint(face, w * 0.22, 0, 3.8),
          tint = features.blade === 'hotel' ? '#7cc5b9' : '#e4a77d';
        b.floor(p[0], 0.025, p[2], 8.3, 9.7, tint, art.pool);
        b.floor(p[0], 0.032, p[2] + 2.0, 2.9, 10, tint, art.reflections);
        if (!heroBlade) {
          const stand = facadePoint(face, -w * 0.31, 0, 1.64),
            sf = { x: stand[0], z: stand[2], nx: 0, nz: 1 };
          b.box(sf.x, 0.81, sf.z, 0.78, 1.14, 0.16, '#7c6756');
          sign(b, art, sf, 'poster1', 0, 0.82, 0.086, 0.68, 1.02);
          for (const s of [-1, 1]) {
            b.tube(
              [sf.x + s * 0.35, 0.14, sf.z - 0.34],
              [sf.x + s * 0.35, 1.39, sf.z],
              0.045,
              0.04,
              4,
              '#7e6a56',
            );
          }
        }
      }
      if (features.cinema) {
        trim(b, face, 0, 3.15, 1.36, w - 0.3, 0.95, 2.7, '#7a4947');
        sign(b, art, face, 'marquee', 0, 3.2, 2.72, w - 0.57, 0.78);
        for (let l = 0; l < 25; l++)
          trim(
            b,
            face,
            -w / 2 + 0.37 + ((w - 0.74) * l) / 24,
            2.73,
            2.7,
            0.09,
            0.08,
            0.09,
            '#ffdb98',
            luminous,
          );
      }
      if (features.garage) {
        if (heroGarage) {
          city.heroes.push({ type: 'garage', ...facadePose(face, 2.45, 0.13, 0.0) });
          // The station pier obscures the main sign from the intersection.
          const corner = walls[0], nearCorner = -corner.length / 2 + 2.1;
          trim(b, corner, nearCorner, 4.24, 0.22, 3.65, 0.76, 0.17, '#2c4652');
          sign(b, art, corner, 'works', nearCorner, 4.24, 0.31, 3.55, 0.72);
          city.propColliders.push({ position: facadePoint(corner, nearCorner, 4.24, 0.15), w: 3.65, h: 0.76, d: 0.32 });
        } else {
          trim(b, face, 0, 1.77, 0.29, 6.1, 3.2, 0.35, '#454e56');
          sign(b, art, face, 'works', 0, 1.76, 0.483, 5.75, 2.95);
          for (const s of [-1, 1]) {
            trim(b, face, s * 3.18, 0.71, 0.55, 0.18, 1.1, 0.18, '#bca075');
            trim(b, face, s * 3.18, 0.83, 0.55, 0.19, 0.15, 0.19, '#55565a');
          }
        }
      }
      if (h >= 3 && (features.blade || rng() < 0.35)) escape(b, city, face, -w * 0.23, Math.min(top, 23));
      streetFurniture(b, city, face, w, rng);
    }
  }
  if (features.board) {
    const y = top + 3.1;
    for (const dx of [-4, 4]) roofBox(b, city, x + dx, top + 1.6, z, 0.19, 3.2, 0.19, '#4a4b51');
    roofBox(b, city, x, y, z, 11.3, 4.9, 0.27, '#49474c');
    sign(b, art, { x, z, nx: 0, nz: 1 }, 'billboard', 0, y, 0.15, 11.14, 4.74);
  }
}

function drawRoads(b, art) {
  const size = EDGE * 2 + ROAD * 2 + 8;
  b.floor(0, 0, 0, size, size, '#dbdce3', art.road, [0, 0, size / 9, size / 9]);
  for (const k of STREETS) {
    for (let j = 0; j < STREETS.length - 1; j++) {
      const a = STREETS[j],
        mid = a + STEP / 2,
        len = STEP - ROAD * 2 - 4;
      for (const side of [-0.13, 0.13]) {
        b.floor(k + side, 0.015, mid, 0.13, len, '#c6a167');
        b.floor(mid, 0.015, k + side, len, 0.13, '#c6a167');
      }
      for (let u = 14; u < STEP - 12; u += 9) {
        for (const off of [-5.59, 5.59]) {
          b.floor(k + off, 0.017, a + u, 0.105, 3.15, '#b9b6ac');
          b.floor(a + u, 0.017, k + off, 3.15, 0.105, '#b9b6ac');
        }
      }
      for (const s of [-1, 1]) {
        b.floor(k + s * 4.3, 0.018, a + STEP / 2 + s * 24.1, 7.95, 0.28, '#ccc6b8');
        b.floor(a + STEP / 2 + s * 24.1, 0.018, k - s * 4.3, 0.28, 7.95, '#ccc6b8');
        for (let l = -7.65; l < 8; l += 1.38) {
          b.floor(k + l, 0.018, mid + s * (STEP / 2 - 9.93), 0.64, 2.13, '#c8c4ba');
          b.floor(mid + s * (STEP / 2 - 9.93), 0.018, k + l, 2.13, 0.64, '#c8c4ba');
        }
      }
      b.tube([k - 2.0, 0.014, mid + 4], [k - 2.0, 0.026, mid + 4], 0.45, 0.45, 14, '#424953');
      for (let l = -0.28; l < 0.35; l += 0.1) b.floor(k - 2 + l, 0.029, mid + 4, 0.032, 0.54, '#666a6e');
      for (const s of [-1, 1]) {
        b.floor(k + s * 8.46, 0.025, mid + 9, 0.51, 1.17, '#3d454d');
        for (let l = 0; l < 8; l++) b.floor(k + s * 8.46, 0.03, mid + 8.54 + l * 0.13, 0.47, 0.04, '#7d7e7c');
      }
    }
  }
}

function park(b, art, city, x, z, rng) {
  b.floor(x, 0.19, z, 46, 46, '#637259');
  b.floor(x, 0.2, z, 4.1, 46, '#a6a092');
  b.floor(x, 0.205, z, 46, 4.1, '#a6a092');
  for (const dx of [-14, 14]) for (const dz of [-14, 14]) tree(b, art, city, x + dx, z + dz, rng, 1.4);
  for (const dx of [-7, 7]) {
    b.box(x + dx, 0.65, z + 4, 2.7, 0.18, 0.69, '#82715b');
    b.box(x + dx, 1.01, z + 4.27, 2.7, 0.62, 0.12, '#8e775d');
    for (const off of [-0.91, 0.91]) b.box(x + dx + off, 0.39, z + 4, 0.11, 0.44, 0.55, '#484f53');
  }
  city.parks.push({ x, z, w: 46, d: 46 });
}

function docks(b, art, city, x, z, rng) {
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 2; i++) {
      const xx = x - 13 + i * 22,
        zz = z - 15 + j * 14,
        high = rng() < 0.6 ? 5.0 : 2.5,
        col = ['#8c5c50', '#556f77', '#6e7966', '#9a7957'][Math.floor(rng() * 4)];
      b.box(xx, 0.19 + high / 2, zz, 13.2, high, 4.9, col);
      city.addBlock(xx, zz, 13.2, 4.9, high);
      for (let k = 0; k < 23; k++)
        b.box(xx - 6.35 + k * 0.58, 0.2 + high / 2, zz, 0.09, high - 0.12, 5.02, col);
    }
}

function warehouse(b, art, city, x, z) {
  const color = '#777c7d',
    xx = x - 4,
    zz = z + 5,
    w = 35,
    d = 22;
  city.addBlock(xx, zz, w, d, 7.1);
  b.box(xx, 3.58, zz, w, 7.0, d, color);
  for (let i = 0; i < 4; i++) {
    const a = xx - w / 2 + (i * w) / 4,
      e = a + w / 4,
      front = zz + d / 2,
      back = zz - d / 2;
    b.quad([a, 7.05, front], [e, 9.12, front], [e, 9.12, back], [a, 7.05, back], '#75848b');
    b.tri([a, 7.05, front], [e, 7.05, front], [e, 9.12, front], '#656a70');
    b.quad([e, 7.05, front], [e, 7.05, back], [e, 9.12, back], [e, 9.12, front], '#7a8e97', doorGlass);
  }
  const f = { x: xx, z: zz - d / 2, nx: 0, nz: -1 };
  for (let i = 0; i < 4; i++) {
    const u = -12 + i * 8;
    trim(b, f, u, 2.1, 0.08, 5.55, 3.9, 0.17, '#48555b');
    for (let j = 0; j < 7; j++) trim(b, f, u, 0.74 + j * 0.48, 0.18, 5.25, 0.04, 0.05, '#657077');
  }
  sign(b, art, f, 'shop10', 0, 5.89, 0.12, 11.5, 1.39);
  for (let j = 0; j < 3; j++) {
    const px = x + 12 + j * 2.7;
    b.tube([px, 0.16, z + 19], [px, 14 - j * 2, z + 19], 0.62, 0.45, 10, '#8a6d61');
    b.tube([px, 12.5 - j * 2, z + 19], [px, 13 - j * 2, z + 19], 0.49, 0.48, 10, '#b7a598');
  }
  city.addBlock(x + 15, z - 16, 9, 10, 5.6);
  b.box(x + 15, 2.87, z - 16, 9, 5.44, 10, '#81736e');
  panel(
    b,
    { x: x + 15, z: z - 11, nx: 0, nz: 1 },
    0,
    3.12,
    0.02,
    8.85,
    4.9,
    '#ddd7d2',
    art.facades[0],
    [0, 0, 0.75, 0.32],
  );
  b.box(x + 15, 5.71, z - 16, 9.38, 0.22, 10.38, '#776f70');
}

function surroundings(b, art, rng) {
  const waterX = -EDGE - 94;
  b.floor(waterX, -0.54, 0, 165, 900, '#5f7c88');
  for (let i = 0; i < 450; i++)
    b.floor(
      waterX - 74 + rng() * 148,
      -0.53,
      -350 + rng() * 700,
      1 + rng() * 7,
      0.08 + rng() * 0.2,
      '#80909d',
    );
  for (const z of [-150, -72, 25, 142]) {
    const x = -EDGE - 24;
    b.box(x, 0, z, 31, 1, 16, '#6c6868');
    for (const dz of [-4, 4]) b.tube([x, -0.4, z + dz], [x, 16, z + dz], 0.42, 0.36, 5, '#9b775e');
    b.box(x - 5, 16.5, z, 15.2, 1.2, 9.3, '#9b775e');
    b.tube([x, 16.8, z], [x - 18, 30, z], 0.31, 0.23, 5, '#a48368');
    b.tube([x + 4, 22, z], [x - 18, 30, z], 0.13, 0.13, 5, '#746658');
    b.box(x - 17.9, 23, z, 0.07, 14, 0.07, '#62616a');
  }
  // The viaduct and its arch trusses frame the northern waterfront.
  for (let x = -350; x < 240; x += 32) {
    b.box(x, 8.4, -248, 32.2, 1.35, 9, '#616674');
    b.box(x, 3.45, -248, 2, 8.6, 6, '#77747a');
    for (const z of [-252, -244]) {
      b.tube([x - 16, 9, z], [x, 15, z], 0.22, 0.22, 4, '#686c79');
      b.tube([x, 15, z], [x + 16, 9, z], 0.22, 0.22, 4, '#686c79');
      b.box(x, 9.25, z, 32, 0.32, 0.32, '#696b79');
    }
  }
  for (let i = 0; i < 136; i++) {
    const side = i % 4,
      p = -335 + rng() * 670,
      q = 251 + rng() * 115,
      x = side < 2 ? p : side === 2 ? -q : q,
      z = side >= 2 ? p : side === 0 ? -q : q;
    const w = 10 + rng() * 23,
      d = 10 + rng() * 16,
      h = 15 + Math.pow(rng(), 1.7) * 69;
    if (side === 0 && Math.abs(x) < 20) continue;
    b.box(x, h / 2, z, w, h, d, '#707485');
    const f = { x, z: z + d / 2, nx: 0, nz: 1 };
    panel(b, f, 0, h / 2, 0.01, w, h, '#c7c8d2', art.facades[4], [0, 0, w / 13, h / 17]);
    if (h > 55) {
      b.box(x, h + 3, z, w * 0.7, 6, d * 0.75, '#757686');
      b.tube([x, h + 5, z], [x, h + 19, z], 0.24, 0.05, 5, '#707382');
    }
  }
  const tz = -232,
    tx = -2;
  for (const [w, y, h] of [
    [15, 0, 24],
    [11, 24, 17],
    [8.8, 41, 9],
  ]) {
    b.box(tx, y + h / 2, tz, w, h, w * 0.85, '#827c83');
    const f = { x: tx, z: tz + w * 0.425, nx: 0, nz: 1 };
    panel(b, f, 0, y + h / 2, 0.011, w - 0.5, h, '#e1d7cd', art.facades[1], [0, 0, 1, h / 16]);
    for (const s of [-1, 1]) trim(b, f, s * w * 0.42, y + h / 2, 0.2, 0.63, h + 0.66, 0.59, '#a69b93');
    b.box(tx, y + h, tz, w + 0.76, 0.5, w * 0.85 + 0.76, '#ad9e96');
  }
  sign(b, art, { x: tx, z: tz + 3.74, nx: 0, nz: 1 }, 'clockface', 0, 45.89, 0.07, 5.8, 5.8);
  b.tube([tx, 50.2, tz], [tx, 56, tz], 4.8, 2.9, 4, '#74818a');
  b.tube([tx, 55.8, tz], [tx, 64, tz], 2.42, 0.16, 6, '#888c95');
  b.tube([tx, 64, tz], [tx, 70, tz], 0.15, 0.048, 6, '#8c8d92');
}

function byStairs(x, z) {
  return stations.some((station) => {
    const vertical = Math.abs(Math.cos(centerLine.parts[station.edge * 2].yaw)) > 0.5;
    const dx = Math.abs(x - station.x), dz = Math.abs(z - station.z);
    return Math.abs((vertical ? dx : dz) - 9.79) < 1.95 && (vertical ? dz : dx) < 17;
  });
}

export function createCity(scene, art, assets = null) {
  const rng = random(8051),
    city = { blocks: [], parks: [], balconies: [], propColliders: [], hydrants: [], fixtures: new THREE.Group(), buckets: new Map(), grappleSurfaces: [], heroes: [], roofs: [] };
  city.grappleSurfaces.push(city.fixtures);
  scene.add(city.fixtures);
  const posts = new Map();
  const cellKey = (x, z) => `${Math.floor(x / STEP)},${Math.floor(z / STEP)}`;
  const addObstacle = (x, z, w, d, h) => {
    const rect = { x, z, w, d, h, x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
    const key = cellKey(x, z);
    if (!city.buckets.has(key)) city.buckets.set(key, []);
    city.buckets.get(key).push(rect);
    return rect;
  };
  city.addObstacle = (x, z, w, d) => addObstacle(x, z, w, d, 0);
  city.addBlock = (x, z, w, d, h) => {
    city.blocks.push(addObstacle(x, z, w, d, h));
  };
  city.addPost = (x, z, radius) => {
    const key = cellKey(x, z);
    if (!posts.has(key)) posts.set(key, []);
    posts.get(key).push({ x, z, radius });
  };
  city.blocked = (x, z, r = 0.37, includePosts = true) => {
    if (Math.abs(x) > EDGE + ROAD + 1 - r || Math.abs(z) > EDGE + ROAD + 1 - r) return true;
    const key = cellKey(x, z),
      blocks = city.buckets.get(key);
    if (blocks?.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r)) return true;
    return (
      includePosts && !!posts.get(key)?.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (p.radius + r) ** 2)
    );
  };
  city.sidewalk = (x, z) => Math.abs(x - grid(x)) > ROAD && Math.abs(z - grid(z)) > ROAD;
  city.sight = (a, b) => {
    const d = distance(a, b),
      steps = Math.ceil(d / 2);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (city.blocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.05, false)) return false;
    }
    return true;
  };
  const roads = new Batch();
  drawRoads(roads, art);
  city.grappleSurfaces.push(roads.build(scene));
  for (let ix = 0; ix < 6; ix++)
    for (let iz = 0; iz < 6; iz++) {
      const b = new Batch(),
        gx = STREETS[ix],
        gz = STREETS[iz],
        cx = gx + 36,
        cz = gz + 36,
        size = STEP - 2 * ROAD;
      b.box(cx, 0.064, cz, size, 0.127, size, '#929095');
      b.floor(cx, 0.133, cz, size - 0.3, size - 0.3, '#d9d6d3', art.paving, [0, 0, size / 5.6, size / 5.6]);
      const isPark = (ix === 4 && iz === 2) || (ix === 1 && iz === 4) || (ix === 5 && iz === 3);
      if (isPark) park(b, art, city, cx, cz, rng);
      else if (ix === 0 && (iz === 1 || iz === 3 || iz === 4)) docks(b, art, city, cx, cz, rng);
      else if (iz === 5 && (ix === 1 || ix === 3 || ix === 4)) warehouse(b, art, city, cx, cz);
      else {
        const rows = ix === 0 || iz === 5 ? 2 : 3,
          zStart = gz + 12.6,
          highStreet = iz === 3 && (ix === 2 || ix === 3);
        const lengths = Array.from({ length: rows }, () => (highStreet ? 1 : 0.73 + rng() * 0.58)),
          sum = lengths.reduce((a, v) => a + v, 0);
        for (let col = 0; col < 2; col++)
          for (let row = 0; row < rows; row++) {
            const depth = highStreet ? 22.95 : 15 + rng() * 7.45,
              setback = highStreet ? 0 : rng() * 1.6;
            const x = gx + (col ? 59.4 - depth / 2 - setback : 12.6 + depth / 2 + setback),
              span = (46.8 * lengths[row]) / sum;
            const z = zStart + (lengths.slice(0, row).reduce((a, v) => a + v, 0) * 46.8) / sum + span / 2;
            const streetFace = col ? 1 : 3,
              faces = [streetFace];
            if (row === 0) faces.push(2);
            if (row === rows - 1) faces.push(0);
            const central = ix >= 2 && ix <= 3 && iz >= 1 && iz <= 3;
            let h = 1 + Math.floor(rng() * (central ? 7 : 4));
            let style = Math.floor(rng() * 4),
              store = Math.floor(rng() * stores.length),
              features = {};
            if (iz === 1 && ix > 1 && ix < 5 && rng() < 0.52) {
              h += 6;
              style = 4;
            }
            if (ix === 2 && iz === 3 && col === 1) {
              h = [5, 3, 4][row];
              style = [0, 3, 1][row];
              store = [8, 0, 12][row];
              features = row === 0 ? { blade: 'hotel' } : row === 1 ? { cinema: true } : {};
            }
            if (ix === 3 && iz === 3 && col === 0) {
              h = [2, 4, 3][row];
              style = [1, 0, 2][row];
              store = [1, 3, 7][row];
              features = row === 0 ? { blade: 'diner' } : row === 2 ? { garage: true } : {};
            }
            if (ix === 3 && iz === 2 && col === 0 && row === 2) {
              features = { board: true };
              h = 3;
              store = 5;
              style = 3;
            }
            if (ix === 2 && iz === 2 && col === 1 && row === 2) {
              features = { blade: 'roxy' };
              h = 4;
              style = 1;
            }
            if (ix === 2 && iz === 1 && col === 1 && row === 1) {
              h = 17;
              style = 4;
            }
            building(
              b,
              art,
              city,
              x,
              z,
              depth,
              span - (highStreet ? 0.38 : 0.63 + rng() * 2.2),
              h,
              style,
              faces,
              store,
              rng,
              features,
              assets,
            );
          }
      }
      for (const side of [-1, 1]) {
        const x = cx + side * (size / 2 - 0.65);
        lamp(b, art, city, x, cz + side * 14, side, 0);
        if (rng() < 0.75 || (ix === 3 && iz === 3))
          tree(b, art, city, x - side * 0.55, cz - side * 8, rng, 0.89 + rng() * 0.21);
        if ((ix + iz) % 2 === 0) lamp(b, art, city, cx + side * 12, cz + side * (size / 2 - 0.62), 0, side);
      }
      signal(b, art, city, gx, gz, 1);
      if ((ix + iz) % 3 !== 0 || (ix === 3 && iz === 3)) signal(b, art, city, gx, gz, -1);
      if ((ix + iz) % 3 === 1) {
        const z = gz + 17;
        for (let l = 0; l < 2; l++)
          for (let j = 0; j < 8; j++) {
            const p = j / 8,
              q = (j + 1) / 8;
            b.tube(
              [gx - 13 + 26 * p, 11.5 - 2.1 * Math.sin(p * Math.PI) + l * 0.28, z + p * 2],
              [gx - 13 + 26 * q, 11.5 - 2.1 * Math.sin(q * Math.PI) + l * 0.28, z + q * 2],
              0.028,
              0.028,
              4,
              '#505463',
            );
          }
      }
      city.grappleSurfaces.push(b.build(scene));
    }
  const edge = new Batch();
  surroundings(edge, art, rng);
  edge.build(scene);
  for (const axis of [0, 1])
    for (const side of [-1, 1]) {
      const k = side * (EDGE + ROAD + 1.55);
      edge.box(
        axis ? 0 : k,
        0.49,
        axis ? k : 0,
        axis ? EDGE * 2 + 20 : 0.54,
        0.98,
        axis ? 0.54 : EDGE * 2 + 20,
        '#8b8584',
      );
      for (let n = -EDGE; n <= EDGE; n += 12)
        edge.box(axis ? n : k, 0.98, axis ? k : n, 0.68, 0.18, 0.68, '#b1a59a');
    }
  city.grappleSurfaces.push(edge.build(scene));
  city.railway = buildRailway(scene, city);
  const aetherCore = addAetherCore(scene, city);
  city.update = (dt, time) => aetherCore.update(dt, time);
  return city;
}
