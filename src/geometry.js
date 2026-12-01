import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => mix(a, b, 1 - Math.exp(-rate * dt));
export const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function random(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
export const enamel = new THREE.MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 0.29,
  metalness: 0.47,
  clearcoat: 1,
  clearcoatRoughness: 0.13,
  flatShading: true,
});
export const glass = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.17,
  metalness: 0.64,
  flatShading: true,
});
export const luminous = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const colors = new Map();
function colorValue(value) {
  if (!colors.has(value)) colors.set(value, new THREE.Color(value));
  return colors.get(value);
}

// Static surfaces with the same material share a draw call, including the small city details.
export class Batch {
  constructor() {
    this.parts = new Map();
  }
  face(points, color, material, uv) {
    let p = this.parts.get(material);
    if (!p) {
      p = { pos: [], norm: [], rgb: [], uv: [], idx: [] };
      this.parts.set(material, p);
    }
    const [a, b, c] = points;
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const col = colorValue(color),
      base = p.pos.length / 3;
    const [u0, v0, u1, v1] = uv;
    const tex = [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
    for (let i = 0; i < points.length; i++) {
      p.pos.push(...points[i]);
      p.norm.push(nx / len, ny / len, nz / len);
      p.rgb.push(col.r, col.g, col.b);
      p.uv.push(...tex[i]);
    }
    p.idx.push(base, base + 1, base + 2);
    if (points.length === 4) p.idx.push(base, base + 2, base + 3);
  }
  quad(a, b, c, d, color = '#ffffff', mat = solid, uv = [0, 0, 1, 1]) {
    this.face([a, b, c, d], color, mat, uv);
  }
  tri(a, b, c, color = '#ffffff', mat = solid) {
    this.face([a, b, c], color, mat, [0, 0, 1, 1]);
  }
  box(x, y, z, w, h, d, color, mat = solid, yaw = 0) {
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw);
    const pt = (i, j, k) => [
      x + (i * w * cs) / 2 + (k * d * sn) / 2,
      y + (j * h) / 2,
      z - (i * w * sn) / 2 + (k * d * cs) / 2,
    ];
    const a = pt(-1, -1, 1),
      b = pt(1, -1, 1),
      c = pt(1, 1, 1),
      e = pt(-1, 1, 1);
    const f = pt(-1, -1, -1),
      g = pt(1, -1, -1),
      k = pt(1, 1, -1),
      l = pt(-1, 1, -1);
    this.quad(a, b, c, e, color, mat);
    this.quad(g, f, l, k, color, mat);
    this.quad(b, g, k, c, color, mat);
    this.quad(f, a, e, l, color, mat);
    this.quad(e, c, k, l, color, mat);
    this.quad(f, g, b, a, color, mat);
  }
  tube(a, b, r0, r1, sides, color, mat = solid) {
    const axis = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a)).normalize();
    const side = new THREE.Vector3(axis.y < 0.9 && axis.y > -0.9 ? 0 : 1, Math.abs(axis.y) < 0.9 ? 1 : 0, 0)
      .cross(axis)
      .normalize();
    const other = axis.clone().cross(side);
    const ring = (p, r, i) => {
      const u = Math.cos((i * TAU) / sides) * r,
        v = Math.sin((i * TAU) / sides) * r;
      return [
        p[0] + side.x * u + other.x * v,
        p[1] + side.y * u + other.y * v,
        p[2] + side.z * u + other.z * v,
      ];
    };
    for (let i = 0; i < sides; i++) {
      const s = ring(a, r0, i),
        t = ring(a, r0, i + 1),
        u = ring(b, r1, i + 1),
        v = ring(b, r1, i);
      this.quad(s, t, u, v, color, mat);
      this.tri(a, t, s, color, mat);
      this.tri(b, v, u, color, mat);
    }
  }
  floor(x, y, z, w, d, color, mat = solid, uv) {
    this.quad(
      [x - w / 2, y, z + d / 2],
      [x + w / 2, y, z + d / 2],
      [x + w / 2, y, z - d / 2],
      [x - w / 2, y, z - d / 2],
      color,
      mat,
      uv,
    );
  }
  build(parent) {
    const group = new THREE.Group();
    for (const [mat, data] of this.parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(data.norm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(data.rgb, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
      geo.setIndex(data.idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !mat.transparent && !mat.isMeshBasicMaterial;
      mesh.receiveShadow = !mat.transparent && !mat.isMeshBasicMaterial;
      group.add(mesh);
    }
    this.parts.clear();
    if (parent) parent.add(group);
    return group;
  }
}

export function canvasTexture(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
