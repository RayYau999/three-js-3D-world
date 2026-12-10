// Each 4 m chunk holds 8 × 8 horizontal columns. A byte is the eight
// half-metre vertical cells in one column. Empty chunks take no space.
export const CELL = 0.5;
const magic = 0x31534d54; // TMS1, little endian
const recordSize = 4 + 64;

export class SolidGrid {
  constructor(width) {
    this.width = width;
    this.cells = width / CELL;
    this.side = Math.ceil(this.cells / 8);
    this.chunks = new Map();
  }

  key(x, y, z) {
    return ((y >> 3) * this.side + (z >> 3)) * this.side + (x >> 3);
  }

  // Coordinates here are integer voxel indices, with signed Y.
  addColumn(x, z, bottom, top) {
    const column = (z & 7) * 8 + (x & 7);
    for (let y = bottom; y <= top;) {
      const last = Math.min(top, y | 7);
      const key = this.key(x, y, z);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        chunk = new Uint8Array(64);
        this.chunks.set(key, chunk);
      }
      chunk[column] |= (255 << (y & 7)) & (255 >> (7 - (last & 7)));
      y = last + 1;
    }
  }

  // Intersect a world-space upright cylinder. Work in a local metre frame,
  // independent of which render tiles the camera currently has in memory.
  intersects(x, z, bottom, top, radius = 0) {
    const cx = (x + this.width / 2) / CELL, cz = (z + this.width / 2) / CELL;
    const r = radius / CELL, r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.cells - 1, Math.floor(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r)), z1 = Math.min(this.cells - 1, Math.floor(cz + r));
    const y1 = Math.floor(top / CELL);
    for (let y = Math.floor(bottom / CELL); y <= y1;) {
      const last = Math.min(y1, y | 7);
      const mask = (255 << (y & 7)) & (255 >> (7 - (last & 7)));
      for (let iz = z0; iz <= z1; iz++) {
        const dz = Math.max(iz - cz, 0, cz - iz - 1);
        for (let ix = x0; ix <= x1; ix++) {
          const dx = Math.max(ix - cx, 0, cx - ix - 1);
          if (dx * dx + dz * dz > r2) continue;
          const chunk = this.chunks.get(this.key(ix, y, iz));
          if (chunk && (chunk[(iz & 7) * 8 + (ix & 7)] & mask)) return true;
        }
      }
      y = last + 1;
    }
    return false;
  }

  serialize() {
    const bytes = new Uint8Array(8 + recordSize * this.chunks.size);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, magic, true);
    view.setUint32(4, this.width, true);
    let offset = 8;
    for (const [key, chunk] of this.chunks) {
      view.setInt32(offset, key, true);
      bytes.set(chunk, offset + 4);
      offset += recordSize;
    }
    return bytes;
  }

  static read(buffer, width) {
    const view = new DataView(buffer);
    if (buffer.byteLength < 8 || (buffer.byteLength - 8) % recordSize ||
        view.getUint32(0, true) !== magic || view.getUint32(4, true) !== width) {
      throw new Error('Invalid Tuen Mun wall collision grid');
    }
    const grid = new SolidGrid(width);
    for (let offset = 8; offset < buffer.byteLength; offset += recordSize) {
      grid.chunks.set(view.getInt32(offset, true), new Uint8Array(buffer, offset + 4, 64));
    }
    return grid;
  }
}
