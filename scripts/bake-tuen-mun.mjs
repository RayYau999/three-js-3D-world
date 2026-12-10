// Bake the atlas, ground heights, walls and ceilings from the finest included
// mesh, so collision and navigation don't depend on the camera's current LOD.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { Matrix4, Vector3 } from 'three';
import { CELL, SolidGrid } from '../src/solid-grid.js';

const dir = new URL('../public/tuen-mun/', import.meta.url);
const tileset = JSON.parse(readFileSync(new URL('tileset.json', dir)));
const half = tileset.extras.width / 2;
const size = half * 2 + 1;
const noGround = -32768;
const ground = new Int16Array(size * size).fill(noGround);
const top = new Int16Array(size * size).fill(noGround);
const pixels = Buffer.alloc(size * size * 4, 48);
const solids = new SolidGrid(tileset.extras.width);

// Bound the triangle's heights inside a vertical strip, including vertices on
// its boundaries. Intersecting the X and Z spans also covers edge-on facades
// that have zero area in the top-down height raster.
function stripSpan(a, b, c, axis, low, high, out) {
  let min = Infinity, max = -Infinity;
  function edge(p, q) {
    const u = p[axis], v = q[axis], dy = q.y - p.y;
    if (u >= low && u <= high) { min = Math.min(min, p.y); max = Math.max(max, p.y); }
    const lo = Math.min(u, v), hi = Math.max(u, v);
    for (let bound = low; bound <= high; bound += CELL) {
      if (bound > lo && bound < hi) {
        const h = p.y + dy * (bound - u) / (v - u);
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
    }
  }
  edge(a, b); edge(b, c); edge(c, a);
  out[0] = min; out[1] = max;
}

const xSpan = [0, 0], zSpan = [0, 0];
function bakeSolid(a, b, c) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z;
  const cx = c.x - a.x, cy = c.y - a.y, cz = c.z - a.z;
  const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
  if (nx * nx + ny * ny + nz * nz < 1e-14) return;
  // Upward, walkable triangles are already represented by the ground grid.
  // Retain steep faces of either winding, and downward ceilings/underpasses.
  if (ny > 0 && ny * ny > 0.5 * (nx * nx + nz * nz)) return;
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) / CELL));
  const x1 = Math.min(solids.cells - 1, Math.floor(Math.max(a.x, b.x, c.x) / CELL));
  const z0 = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z) / CELL));
  const z1 = Math.min(solids.cells - 1, Math.floor(Math.max(a.z, b.z, c.z) / CELL));
  // Separating axes of the projected triangle. The half-cell support keeps
  // thin or diagonal walls continuous even when they miss every cell centre.
  const axes = [[-bz, bx], [bz - cz, cx - bx], [cz, -cx]].map(([x, z]) => {
    const p = x * a.x + z * a.z, q = x * b.x + z * b.z, r = x * c.x + z * c.z;
    const pad = (Math.abs(x) + Math.abs(z)) * CELL / 2;
    return [x, z, Math.min(p, q, r) - pad, Math.max(p, q, r) + pad];
  });
  for (let z = z0; z <= z1; z++) {
    const pz = (z + 0.5) * CELL;
    stripSpan(a, b, c, 'z', z * CELL, (z + 1) * CELL, zSpan);
    for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) * CELL;
      if (axes.some(([ax, az, lo, hi]) => ax * px + az * pz < lo || ax * px + az * pz > hi)) continue;
      stripSpan(a, b, c, 'x', x * CELL, (x + 1) * CELL, xSpan);
      const low = Math.max(zSpan[0], xSpan[0]), high = Math.min(zSpan[1], xSpan[1]);
      if (low <= high) solids.addColumn(x, z, Math.floor(low / CELL), Math.floor(high / CELL));
    }
  }
}

function rasterize(a, b, c, tex) {
  const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
  const area = bx * cz - bz * cx;
  if (area >= -1e-8) return; // back faces and vertical walls aren't ground
  const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x)));
  const x1 = Math.min(size - 1, Math.floor(Math.max(a.x, b.x, c.x)));
  const z0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z)));
  const z1 = Math.min(size - 1, Math.floor(Math.max(a.z, b.z, c.z)));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const u = ((x - a.x) * cz - (z - a.z) * cx) / area;
      const v = (bx * (z - a.z) - bz * (x - a.x)) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const i = z * size + x;
      const h = Math.round(100 * (a.y + u * (b.y - a.y) + v * (c.y - a.y)));
      if (ground[i] === noGround || h < ground[i]) ground[i] = h;
      if (h <= top[i]) continue;
      top[i] = h;
      const s = a.u + u * (b.u - a.u) + v * (c.u - a.u);
      const t = a.v + u * (b.v - a.v) + v * (c.v - a.v);
      const tx = Math.min(tex.width - 1, Math.max(0, Math.floor(s * tex.width)));
      const ty = Math.min(tex.height - 1, Math.max(0, Math.floor(t * tex.height)));
      const j = 4 * (ty * tex.width + tx);
      pixels[i * 4] = tex.data[j];
      pixels[i * 4 + 1] = tex.data[j + 1];
      pixels[i * 4 + 2] = tex.data[j + 2];
      pixels[i * 4 + 3] = 255;
    }
  }
}

function bakeTile(uri, transform) {
  const file = readFileSync(new URL(uri, dir));
  let glb = 28;
  for (const offset of [12, 16, 20, 24]) glb += file.readUInt32LE(offset);
  const jsonEnd = glb + 20 + file.readUInt32LE(glb + 12);
  const gltf = JSON.parse(file.toString('utf8', glb + 20, jsonEnd));
  const bin = jsonEnd + 8;
  function attribute(index, itemSize) {
    const acc = gltf.accessors[index], view = gltf.bufferViews[acc.bufferView];
    const Type = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[acc.componentType];
    if (!Type || (view.byteStride && view.byteStride !== itemSize * Type.BYTES_PER_ELEMENT)) {
      throw new Error(`Unsupported vertex format in ${uri}`);
    }
    const offset = file.byteOffset + bin + (view.byteOffset || 0) + (acc.byteOffset || 0);
    return new Type(file.buffer, offset, acc.count * itemSize);
  }
  const textures = gltf.images.map((image) => {
    const view = gltf.bufferViews[image.bufferView], start = bin + (view.byteOffset || 0);
    const bytes = file.subarray(start, start + view.byteLength);
    if (image.mimeType === 'image/png') return PNG.sync.read(bytes);
    if (image.mimeType === 'image/jpeg') return jpeg.decode(bytes, { useTArray: true });
    throw new Error(`Unexpected texture in ${uri}`);
  });
  for (const node of gltf.nodes) {
    if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`Unexpected node transform in ${uri}`);
    for (const p of gltf.meshes[node.mesh].primitives) {
      const pos = attribute(p.attributes.POSITION, 3), uv = attribute(p.attributes.TEXCOORD_0, 2);
      const indices = attribute(p.indices, 1);
      const texture = gltf.materials[p.material].pbrMetallicRoughness.baseColorTexture.index;
      const tex = textures[gltf.textures[texture].source];
      const vertices = [];
      const v = new Vector3();
      for (let i = 0; i < pos.length / 3; i++) {
        v.fromArray(pos, i * 3).applyMatrix4(transform);
        vertices.push({ x: half + v.x, z: half - v.y, y: v.z, u: uv[2*i], v: uv[2*i+1] });
      }
      for (let i = 0; i < indices.length; i += 3) {
        const a = vertices[indices[i]], b = vertices[indices[i + 1]], c = vertices[indices[i + 2]];
        bakeSolid(a, b, c);
        rasterize(a, b, c, tex);
      }
    }
  }
}

function visit(tile, parent) {
  const local = tile.transform ? parent.clone().multiply(new Matrix4().fromArray(tile.transform)) : parent;
  if (tile.children?.length) tile.children.forEach((c) => visit(c, local));
  else bakeTile(tile.content.uri, local);
}
// Sheet transforms are already relative to the root's ENU frame.
tileset.root.children.forEach((sheet) => visit(sheet, new Matrix4()));
const valid = ground.reduce((n, h) => n + (h !== noGround), 0);
if (valid < ground.length * 0.9) throw new Error('Insufficient terrain coverage; check tile axes and download.');
function output(name, data) {
  const temp = new URL(`${name}.${process.pid}.part`, dir);
  writeFileSync(temp, data);
  renameSync(temp, new URL(name, dir));
}
output('ground.i16', Buffer.from(ground.buffer));
output('walls.bin', solids.serialize());
output('atlas.jpg', jpeg.encode({ data: pixels, width: size, height: size }, 88).data);
console.log(`Baked ${size} × ${size} terrain samples; ${(100 * valid / ground.length).toFixed(2)}% coverage.`);
