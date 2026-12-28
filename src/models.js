import * as THREE from 'three';
import { Batch, TAU, clamp, enamel, glass, solid, luminous } from './geometry.js';

export const cars = {
  coupe: { name: 'Vesper GT', type: 'Sport coupe', top: 34, accel: 10.4 },
  sedan: { name: 'Regent LS', type: 'Town sedan', top: 26, accel: 8.1 },
  taxi: { name: 'Crown Cab', type: 'City taxi', top: 27, accel: 8.5 },
  police: { name: 'Sentinel', type: 'Patrol cruiser', top: 32, accel: 10.1 },
};

function buildWheel(side, sport) {
  const b = new Batch(),
    n = 20;
  const disk = (a, c, r1, r2, color) => b.tube([side * a, 0, 0], [side * c, 0, 0], r1, r2, n, color);
  disk(-0.145, -0.105, 0.393, 0.442, '#292d34');
  disk(-0.105, 0.095, 0.442, 0.442, '#262a30');
  disk(0.095, 0.145, 0.442, 0.394, '#31343b');
  disk(0.145, 0.147, 0.375, 0.371, '#414349');
  disk(0.147, 0.15, 0.362, 0.358, '#292f37');
  disk(0.15, 0.161, 0.305, 0.296, '#a4a6ae');
  disk(0.161, 0.168, 0.27, 0.267, '#333b46');
  for (let i = 0; i < 5; i++) {
    const ang = (i * TAU) / 5,
      pp = (r, a, x) => [side * x, Math.sin(a) * r, Math.cos(a) * r];
    const v = [
      pp(0.077, ang - 0.42, 0.185),
      pp(0.265, ang - 0.11, 0.166),
      pp(0.265, ang + 0.19, 0.166),
      pp(0.083, ang + 0.42, 0.185),
    ];
    if (side > 0) v.reverse();
    b.quad(...v, sport ? '#c2c3ca' : '#929aa6');
    const ly = Math.sin(ang) * 0.073,
      lz = Math.cos(ang) * 0.073;
    b.tube([side * 0.192, ly, lz], [side * 0.203, ly, lz], 0.015, 0.014, 6, '#bdc1c5');
  }
  disk(0.181, 0.196, 0.091, 0.087, '#888e98');
  disk(0.196, 0.198, 0.046, 0.045, '#414853');
  return b.build();
}

function buildCar(type, paint, art, wheels) {
  const b = new Batch(),
    sport = type === 'coupe',
    patrol = type === 'police',
    cab = type === 'taxi';
  const trim = '#292e37',
    chrome = '#b7b9bf',
    wheelZ = 1.49,
    half = sport ? 1.115 : 1.07;
  const width = (z) => half - Math.max(0, Math.abs(z) - 1.77) ** 1.5 * 0.24;
  const belt = (z) =>
    sport
      ? 1.035 - Math.max(0, -z - 1.6) * 0.18 - Math.max(0, z - 2.0) * 0.1
      : 1.1 - Math.max(0, Math.abs(z) - 1.78) * 0.08;
  const stations = [-2.48, -2.36, -2.15, -0.82, -0.4, 0.4, 0.82, 2.16, 2.38, 2.48];
  for (const zc of [-wheelZ, wheelZ])
    for (let i = 0; i <= 12; i++) stations.push(zc + Math.cos((i * Math.PI) / 12) * 0.54);
  stations.sort((a, c) => a - c);
  const rings = stations.map((z) => {
    const dz = Math.min(Math.abs(z - wheelZ), Math.abs(z + wheelZ));
    const low = dz <= 0.54001 ? 0.442 + Math.sqrt(Math.max(0, 0.54 ** 2 - dz * dz)) : 0.33,
      top = belt(z),
      w = width(z),
      shoulder = Math.max(low + 0.018, top - 0.104);
    return [
      [-w * 0.972, low, z],
      [w * 0.972, low, z],
      [w, shoulder, z],
      [w * 0.964, top, z],
      [w * 0.83, top + 0.033, z],
      [-w * 0.83, top + 0.033, z],
      [-w * 0.964, top, z],
      [-w, shoulder, z],
    ];
  });
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      b.quad(
        rings[i][j],
        rings[i][k],
        rings[i + 1][k],
        rings[i + 1][j],
        j === 0 ? '#323540' : paint,
        j === 0 ? solid : enamel,
      );
    }
  for (const [idx, rev] of [
    [0, true],
    [rings.length - 1, false],
  ]) {
    const ring = rings[idx],
      center = [0, 0.67, stations[idx]];
    for (let j = 0; j < ring.length; j++) {
      let a = ring[j],
        c = ring[(j + 1) % ring.length];
      if (rev) [a, c] = [c, a];
      b.tri(center, a, c, paint, enamel);
    }
  }
  b.box(0, 0.49, 0, 1.82, 0.33, 4.41, '#292d34');
  const roofY = sport ? 1.535 : 1.76,
    front = sport ? -1.23 : -1.39,
    ft = sport ? -0.4 : -0.85,
    back = sport ? 1.47 : 1.6,
    bt = sport ? 0.422 : 0.94;
  const baseY = belt(0) + 0.022,
    wb = half * 0.878,
    wt = half * 0.734;
  const fl = [-wb, baseY, front],
    fr = [wb, baseY, front],
    rl = [-wb, baseY, back],
    rr = [wb, baseY, back];
  const ftl = [-wt, roofY, ft],
    ftr = [wt, roofY, ft],
    rtl = [-wt, roofY, bt],
    rtr = [wt, roofY, bt];
  b.quad(fr, fl, ftl, ftr, '#dbe7ee', art.autoGlass);
  b.quad(rl, rr, rtr, rtl, '#cfdae5', art.autoGlass);
  b.quad(fl, rl, rtl, ftl, '#adbcc9', art.autoGlass);
  b.quad(rr, fr, ftr, rtr, '#bfcdd9', art.autoGlass);
  const roofColor = patrol ? '#d8dcdd' : paint,
    topRing = [rtl, rtr, ftr, ftl],
    inset = topRing.map(([x, y, z]) => [x * 0.948, y + 0.03, z * 0.958]);
  b.quad(...inset, roofColor, enamel);
  for (let j = 0; j < 4; j++)
    b.quad(topRing[j], topRing[(j + 1) % 4], inset[(j + 1) % 4], inset[j], roofColor, enamel);
  const bar = (a, c, r, col, mat = solid) => b.tube(a, c, r, r, 5, col, mat);
  for (const s of [-1, 1]) {
    const at = (x, y, z) => [x * s, y, z];
    bar(at(wb, baseY, front), at(wt, roofY, ft), 0.035, paint, enamel);
    bar(at(wt, roofY, ft), at(wt, roofY, bt), 0.031, paint, enamel);
    bar(at(wb, baseY, front), at(wb, baseY, back), 0.021, '#a3abb4');
    bar(at(wb, baseY, back - 0.025), at(wt, roofY, bt - 0.014), sport ? 0.059 : 0.06, paint, enamel);
    bar(at(wb, baseY, 0.34), at(wt, roofY, 0.26), 0.046, trim);
    if (!sport) bar(at(wb, baseY, 1.14), at(wt, roofY, 0.86), 0.035, trim);
    b.box(s * half, 0.505, 0, 0.052, 0.09, 1.8, trim);
    b.box(s * half, 0.551, 0, 0.058, 0.021, 1.78, chrome);
    for (const zc of [-wheelZ, wheelZ]) {
      for (let j = 0; j < 14; j++) {
        const a = (j * Math.PI) / 14,
          c = ((j + 1) * Math.PI) / 14;
        const pt = (t, r) => [
          s * (width(zc + r * Math.cos(t)) * 0.989 + 0.009),
          0.442 + Math.sin(t) * r,
          zc + Math.cos(t) * r,
        ];
        const lip = [pt(a, 0.512), pt(c, 0.512), pt(c, 0.545), pt(a, 0.545)];
        if (s < 0) lip.reverse();
        b.quad(...lip, trim);
      }
    }
    const seam = (a, c) => bar(at(half + 0.003, a[0], a[1]), at(half + 0.003, c[0], c[1]), 0.008, '#453a40');
    seam([0.888, 0.76], [0.6, 0.69]);
    seam([0.6, 0.69], [0.551, 0.55]);
    seam([0.551, 0.55], [0.551, -0.8]);
    seam([0.551, -0.8], [0.86, -0.9]);
    if (sport) {
      for (let j = 0; j < 3; j++)
        b.box(s * (half + 0.003), 0.759 + j * 0.05, 0.87, 0.014, 0.017, 0.19, '#48333b');
    }
    b.box(s * (half + 0.014), 0.912, 0.5, 0.035, 0.05, 0.25, trim);
    b.box(s * (half + 0.035), 0.92, 0.5, 0.023, 0.022, 0.18, chrome);
    bar(at(half * 0.86, 1.098, front + 0.23), at(half + 0.077, 1.135, front + 0.16), 0.036, trim);
    b.box(s * (half + 0.1), 1.16, front + 0.13, 0.19, 0.137, 0.24, paint, enamel);
    b.box(s * (half + 0.1), 1.16, front + 0.259, 0.143, 0.081, 0.013, '#8796a7', glass);
    if (!sport) b.box(s * (half + 0.019), 0.914, 1.01, 0.04, 0.04, 0.2, trim);
    if (patrol) {
      const x = s * (half + 0.005);
      const verts = [
        [x, 0.59, -0.76],
        [x, 0.59, 0.79],
        [x, 0.98, 0.79],
        [x, 0.98, -0.76],
      ];
      if (s > 0) verts.reverse();
      b.quad(...verts, '#ffffff', art.signs.material, art.signs.items.get('police'));
    }
    if (cab)
      for (let k = 0; k < 12; k++)
        b.box(s * (half + 0.004), 0.82 + (k % 2) * 0.07, -0.8 + k * 0.14, 0.021, 0.065, 0.142, '#393733');
  }
  bar(fl, fr, 0.028, trim);
  bar(ftl, ftr, 0.034, paint, enamel);
  bar(rl, rr, 0.033, trim);
  bar(rtl, rtr, 0.035, paint, enamel);
  // Fine rear-window heating lines follow the actual slope of the glass.
  for (let j = 1; j <= 8; j++) {
    const t = j / 9,
      z = back + (bt - back) * t + 0.005,
      y = baseY + (roofY - baseY) * t + 0.004,
      w = wb + (wt - wb) * t;
    bar([-w + 0.036, y, z], [w - 0.036, y, z], 0.0032, '#777c83');
  }
  const rear = 2.49,
    nose = -2.49;
  b.box(0, 0.48, rear, 1.97, 0.176, 0.105, trim);
  b.box(0, 0.562, rear + 0.049, 1.88, 0.018, 0.018, '#868791');
  b.box(0, 0.379, rear - 0.025, 1.85, 0.092, 0.134, paint, enamel);
  b.box(0, 0.334, rear - 0.031, 1.67, 0.035, 0.15, '#343740');
  b.box(0, 0.804, rear, 1.94, 0.274, 0.021, '#30313a');
  for (const s of [-1, 1]) {
    b.box(s * 0.68, 0.81, rear + 0.023, 0.61, 0.205, 0.023, '#4d3039');
    const uv = art.signs.items.get('tail-lens'),
      lens = [s * 0.68 - 0.29, s * 0.68 + 0.29];
    b.quad(
      [lens[0], 0.72, rear + 0.039],
      [lens[1], 0.72, rear + 0.039],
      [lens[1], 0.898, rear + 0.039],
      [lens[0], 0.898, rear + 0.039],
      '#ffffff',
      art.signs.material,
      s > 0 ? uv : [uv[2], uv[1], uv[0], uv[3]],
    );
    b.tube([s * 0.75, 0.332, 2.36], [s * 0.75, 0.332, 2.56], 0.061, 0.065, 12, '#8e949d');
    b.tube([s * 0.75, 0.332, 2.56], [s * 0.75, 0.332, 2.564], 0.049, 0.048, 10, trim);
    b.box(s * 0.71, 0.731, nose, 0.52, 0.153, 0.045, '#ffe9b6', luminous);
    b.box(s * 0.94, 0.645, nose + 0.014, 0.16, 0.074, 0.037, '#ffb568', luminous);
    b.box(s * 0.69, belt(-2.01) + 0.032, -2.0, 0.41, 0.018, 0.34, paint, enamel);
  }
  b.box(0, 0.48, nose, 1.98, 0.202, 0.143, trim);
  b.box(0, 0.7, nose, 0.7, 0.149, 0.032, trim);
  for (let j = 0; j < 3; j++) b.box(0, 0.651 + j * 0.043, nose - 0.027, 0.65, 0.012, 0.014, '#707781');
  b.quad(
    [-0.28, 0.683, rear + 0.044],
    [0.28, 0.683, rear + 0.044],
    [0.28, 0.867, rear + 0.044],
    [-0.28, 0.867, rear + 0.044],
    '#ffffff',
    art.signs.material,
    art.signs.items.get('plate'),
  );
  if (sport) {
    b.quad(
      [0.45, 0.926, rear + 0.004],
      [0.86, 0.926, rear + 0.004],
      [0.86, 0.976, rear + 0.004],
      [0.45, 0.976, rear + 0.004],
      '#ffffff',
      art.signs.material,
      art.signs.items.get('vesper'),
    );
    for (const s of [-1, 1]) b.box(s * 0.74, 1.077, 2.01, 0.095, 0.16, 0.26, trim);
    b.box(0, 1.159, 2.05, 1.99, 0.057, 0.24, paint, enamel);
    b.box(0, 1.154, 2.175, 1.94, 0.035, 0.017, '#542d36');
    for (const s of [-1, 1])
      bar([s * 0.94, belt(1.47) + 0.035, 1.47], [s * 0.88, belt(2.37) + 0.034, 2.33], 0.008, '#73363f');
    for (let k = 0; k < 5; k++)
      b.box(0, belt(-1.28) + 0.039, -1.23 - k * 0.047, 0.67, 0.012, 0.019, '#493039');
  }
  if (cab) {
    b.box(0, roofY + 0.125, 0.1, 0.76, 0.25, 0.35, '#c7a86c');
    for (const s of [-1, 1]) {
      const v = [
        [-0.36, roofY + 0.025, 0.1 + s * 0.181],
        [0.36, roofY + 0.025, 0.1 + s * 0.181],
        [0.36, roofY + 0.23, 0.1 + s * 0.181],
        [-0.36, roofY + 0.23, 0.1 + s * 0.181],
      ];
      if (s < 0) v.reverse();
      b.quad(...v, '#ffffff', art.signs.material, art.signs.items.get('taxi'));
    }
  }
  if (patrol) {
    b.box(0, roofY + 0.089, 0, 1.34, 0.14, 0.33, trim);
    b.box(-0.34, roofY + 0.2, 0, 0.58, 0.13, 0.31, '#ff6460', luminous);
    b.box(0.34, roofY + 0.2, 0, 0.58, 0.13, 0.31, '#719fff', luminous);
  }
  const group = new THREE.Group(),
    body = b.build(group);
  body.name = 'body';
  for (const side of [-1, 1])
    for (const z of [-wheelZ, wheelZ]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (half - 0.119), 0.442, z);
      pivot.name = z < 0 ? 'frontWheel' : 'backWheel';
      pivot.add(wheels[side === 1 ? 1 : 0].clone(true));
      group.add(pivot);
    }
  const decals = new Batch();
  decals.floor(0, 0.043, 0, 3.84, 6.42, '#0b111a', art.shadow);
  for (const s of [-1, 1]) {
    for (const z of [-wheelZ, wheelZ])
      decals.floor(s * (half - 0.09), 0.047, z, 0.74, 1.22, '#111720', art.shadow);
    decals.floor(s * 0.78, 0.046, 2.54, 1.46, 2.08, '#a23c39', art.pool);
    decals.floor(s * 0.73, 0.044, -6.4, 3.78, 8.2, '#eadcb1', art.headlight);
  }
  const ground = decals.build(group);
  ground.name = 'ground';
  return group;
}

const people = [
  ['#ad4e34', '#293c4b', '#b47e60', '#3c3338'],
  ['#405b70', '#53555e', '#bd896c', '#41343a'],
  ['#ad9773', '#414755', '#855b4b', '#352e32'],
  ['#777891', '#363e4b', '#ce9c7d', '#705345'],
  ['#4f7567', '#56565b', '#b47d5d', '#3a3234'],
  ['#9b615b', '#454b57', '#d0a07e', '#51403a'],
  ['#37516c', '#293b50', '#ad7c60', '#37323a'],
  ['#7d8870', '#373838', '#9ea477', '#37342e'],
  ['#8e5946', '#363c43', '#8b998a', '#342e36'],
  ['#564358', '#322d3b', '#b49a77', '#442e32'],
  ['#572d32', '#252d35', '#bd775b', '#39232c'],
  ['#49677a', '#273540', '#91a4ab', '#2f3941'],
  ['#95652e', '#38313b', '#bea076', '#413226'],
  ['#6d3c71', '#352d45', '#ad87a6', '#38273d'],
];
function bodySection(b, y0, y1, w0, w1, d0, d1, color) {
  const ring = (w, d, y) => [
    [-w * 0.72, y, d],
    [w * 0.72, y, d],
    [w, y, d * 0.58],
    [w, y, -d * 0.62],
    [w * 0.66, y, -d],
    [-w * 0.66, y, -d],
    [-w, y, -d * 0.62],
    [-w, y, d * 0.58],
  ];
  const lower = ring(w0, d0, y0),
    upper = ring(w1, d1, y1);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    b.quad(lower[i], lower[j], upper[j], upper[i], color);
    b.tri([0, y1, 0], upper[i], upper[j], color);
  }
}
function buildPerson(index) {
  const [coat, pants, skin, hair] = people[index],
    root = new THREE.Group(),
    torso = new Batch();
  bodySection(torso, 0.85, 1.04, 0.205, 0.2, 0.145, 0.15, pants);
  bodySection(torso, 0.99, 1.37, 0.205, 0.268, 0.147, 0.159, coat);
  bodySection(torso, 1.37, 1.49, 0.268, 0.163, 0.159, 0.124, coat);
  bodySection(torso, 0.975, 1.038, 0.206, 0.209, 0.151, 0.152, '#424149');
  torso.box(0, 1.47, 0, 0.16, 0.16, 0.158, skin);
  bodySection(torso, 1.5, 1.56, 0.101, 0.148, 0.096, 0.128, skin);
  bodySection(torso, 1.56, 1.736, 0.148, 0.145, 0.128, 0.127, skin);
  bodySection(torso, 1.718, 1.8, 0.15, 0.13, 0.132, 0.115, hair);
  torso.box(0, 1.675, 0.071, 0.285, 0.13, 0.14, hair);
  torso.box(0, 1.613, -0.129, 0.066, 0.059, 0.053, skin);
  for (const s of [-1, 1]) {
    torso.box(s * 0.144, 1.622, 0.01, 0.036, 0.065, 0.055, skin);
    torso.box(s * 0.074, 1.656, -0.129, 0.035, 0.015, 0.013, '#494047');
  }
  if (index === 0) {
    for (let j = 0; j < 3; j++) {
      const x = -0.145 + j * 0.087;
      torso.quad(
        [x, 1.28, 0.162],
        [x + 0.04, 1.28, 0.162],
        [x + 0.104, 1.369, 0.162],
        [x + 0.064, 1.369, 0.162],
        '#d1c1a8',
      );
    }
    bodySection(torso, 1.43, 1.497, 0.155, 0.115, 0.122, 0.102, '#6d453c');
    torso.box(0, 1.248, -0.161, 0.014, 0.369, 0.012, '#b4a58c');
    for (const s of [-1, 1]) {
      torso.box(s * 0.152, 1.108, -0.126, 0.092, 0.028, 0.05, '#754638');
      torso.box(s * 0.09, 0.94, 0.151, 0.117, 0.07, 0.012, '#334753');
    }
  }
  if (index === 6) {
    torso.box(0, 1.79, 0, 0.33, 0.1, 0.29, '#374653');
    torso.box(0, 1.76, -0.132, 0.27, 0.028, 0.16, '#273445');
    torso.box(-0.113, 1.32, -0.157, 0.054, 0.064, 0.012, '#d8b274');
  }
  if (index >= 7) {
    const blood = '#8f1726';
    torso.box(0, 1.56, -0.13, 0.17, 0.071, 0.024, blood);
    torso.box(-0.056, 1.51, -0.122, 0.034, 0.099, 0.021, '#bb2832');
    for (const s of [-1, 1]) {
      torso.box(s * 0.073, 1.66, -0.134, 0.052, 0.03, 0.02, '#ffac51', luminous);
      torso.box(s * 0.14, 1.33, -0.137, 0.11, 0.17, 0.05, blood);
      torso.box(s * 0.117, 1.21, -0.147, 0.044, 0.2, 0.021, '#76232a');
      torso.box(s * 0.11, 1.27, 0.14, 0.088, 0.21, 0.035, blood);
      if (index >= 9) {
        torso.box(s * 0.26, 1.44, 0, 0.22, 0.18, 0.39, '#323941');
        torso.tube([s * 0.26, 1.5, 0], [s * 0.36, 1.73, 0], 0.064, 0.005, 6, '#d7c5a3');
      }
    }
    if (index === 10) {
      torso.box(0, 1.77, 0, 0.37, 0.095, 0.34, '#372c30');
      torso.box(0, 1.77, -0.18, 0.26, 0.035, 0.025, '#ff6036', luminous);
      torso.box(0, 1.485, 0, 0.27, 0.1, 0.27, '#ff7246', luminous);
    }
  }
  const core = torso.build(root);
  core.name = 'torso';
  for (const s of [-1, 1]) {
    const leg = new Batch();
    leg.tube([0, -0.035, 0], [s * 0.012, -0.44, -0.026], 0.123, 0.099, 7, pants);
    leg.tube([s * 0.012, -0.422, -0.026], [s * 0.016, -0.807, 0.017], 0.101, 0.073, 7, pants);
    leg.box(s * 0.016, -0.821, -0.043, 0.171, 0.118, 0.307, '#44444a');
    leg.box(s * 0.016, -0.872, -0.044, 0.175, 0.028, 0.311, '#96938a');
    leg.box(s * 0.016, -0.78, -0.122, 0.132, 0.029, 0.099, '#6b6a69');
    const l = leg.build(root);
    l.position.set(s * 0.109, 0.897, 0);
    l.name = s < 0 ? 'legL' : 'legR';
    const arm = new Batch();
    arm.tube([0, 0.013, 0], [s * 0.06, -0.258, 0.033], 0.102, 0.081, 7, coat);
    arm.tube([s * 0.06, -0.255, 0.033], [s * 0.033, -0.472, -0.065], 0.083, 0.062, 7, coat);
    arm.tube(
      [s * 0.034, -0.456, -0.057],
      [s * 0.031, -0.488, -0.071],
      0.068,
      0.06,
      7,
      index === 0 ? '#6e463c' : coat,
    );
    arm.tube([s * 0.029, -0.478, -0.069], [s * 0.018, -0.565, -0.086], 0.053, 0.046, 7, skin);
    arm.box(s * 0.002, -0.516, -0.11, 0.041, 0.079, 0.045, skin);
    if (index >= 7) arm.box(s * 0.02, -0.51, -0.08, 0.12, 0.14, 0.11, '#851c22');
    const a = arm.build(root);
    a.position.set(s * 0.238, 1.382, 0);
    a.name = s < 0 ? 'armL' : 'armR';
    if (index === 0 && s === 1) {
      const device = new Batch();
      device.box(0.028, -0.57, -0.083, 0.089, 0.143, 0.092, '#384854');
      device.box(0.027, -0.636, -0.098, 0.124, 0.169, 0.125, '#495f6b');
      device.box(0.028, -0.724, -0.1, 0.119, 0.042, 0.118, '#88f2dd', luminous);
      device.box(0.09, -0.625, -0.1, 0.013, 0.072, 0.036, '#80e7ce', luminous);
      const tool = device.build(a);
      tool.name = 'emitter';
      tool.visible = false;
    }
  }
  return root;
}

export function modelFactory(art) {
  const cache = new Map(),
    templates = people.map((_, i) => buildPerson(i));
  const wheels = [buildWheel(-1, true), buildWheel(1, true)];
  return {
    car(type, paint) {
      const key = type + paint;
      if (!cache.has(key)) cache.set(key, buildCar(type, paint, art, wheels));
      const root = cache.get(key).clone(true),
        beacons = [];
      if (type === 'police')
        for (const s of [-1, 1]) {
          const material = new THREE.SpriteMaterial({
            map: art.pool.map,
            color: s < 0 ? 0xff403b : 0x528cff,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          });
          const lamp = new THREE.Sprite(material);
          lamp.position.set(s * 0.39, 1.97, 0);
          lamp.scale.set(2.15, 1.33, 1);
          root.add(lamp);
          beacons.push(lamp);
        }
      return {
        root,
        beacons,
        body: root.getObjectByName('body'),
        wheels: root.children.filter((p) => p.name.endsWith('Wheel')),
      };
    },
    person(i) {
      const root = templates[i].clone(true);
      return {
        root,
        emitter: root.getObjectByName('emitter'),
        torso: root.getObjectByName('torso'),
        legs: [root.getObjectByName('legL'), root.getObjectByName('legR')],
        arms: [root.getObjectByName('armL'), root.getObjectByName('armR')],
      };
    },
  };
}

export function posePerson(person, phase, pace, punch = 0, stunned = false) {
  const a = Math.sin(phase) * clamp(pace * 0.17, 0, 0.87);
  person.legs[0].rotation.x = a;
  person.legs[1].rotation.x = -a;
  person.arms[0].rotation.x = -a * 0.78;
  person.arms[1].rotation.x = a * 0.78 + punch * 1.52;
  person.torso.position.y = Math.abs(Math.sin(phase)) * 0.027 * Math.min(1, pace);
  person.root.rotation.z += ((stunned ? 0.89 : 0) - person.root.rotation.z) * 0.18;
}
