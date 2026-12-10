import { clamp, distance } from './geometry.js';

const missing = -32768;

export function createTerrain(samples, width, waterLevel = -Infinity, solids = null) {
  const stride = width + 1, edge = width / 2;
  if (samples.length !== stride * stride) throw new Error('Incomplete Tuen Mun ground grid');

  function groundHeight(x, z) {
    const col = x + edge, row = z + edge;
    if (col < 0 || row < 0 || col >= width || row >= width) return NaN;
    const i = Math.floor(row) * stride + Math.floor(col);
    const a = samples[i], b = samples[i + 1], c = samples[i + stride], d = samples[i + stride + 1];
    if (a === missing || b === missing || c === missing || d === missing) return NaN;
    const u = col % 1, v = row % 1;
    return ((a + u * (b - a)) * (1 - v) + (c + u * (d - c)) * v) / 100;
  }

  function blocked(x, z, radius = 0.37, lift = 0) {
    if (Math.abs(x) + radius >= edge || Math.abs(z) + radius >= edge) return true;
    const h = groundHeight(x, z), r = Math.max(0.65, radius), step = 0.34 + 0.62 * r;
    if (h <= waterLevel) return true;
    // Missing samples, cliffs and the edges of roofs aren't walkable. Compare
    // in the positive sense so a NaN at the map boundary also blocks movement.
    const level = (
      Math.abs(groundHeight(x - r, z) - h) <= step && Math.abs(groundHeight(x + r, z) - h) <= step &&
      Math.abs(groundHeight(x, z - r) - h) <= step && Math.abs(groundHeight(x, z + r) - h) <= step
    );
    return !level || !!solids?.intersects(x, z, h + lift + 0.46, h + lift + 1.8, radius);
  }

  function occludes(x, y, z) {
    return y <= groundHeight(x, z) || !!solids?.intersects(x, z, y, y);
  }

  function verticalBlocked(x, z, from, to) {
    const h = groundHeight(x, z);
    return !!solids?.intersects(x, z, h + from, h + to, 0.31);
  }

  function clear(a, b, radius = 1.15) {
    const steps = Math.max(1, Math.ceil(distance(a, b)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (blocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, radius)) return false;
    }
    return true;
  }

  // Build a coarse graph on the actual mesh surface, then cache the reverse
  // search for each destination. A moving car can reuse it on every HUD update.
  const spacing = 5, side = width / spacing + 1, count = side * side;
  const point = (i) => ({ x: (i % side) * spacing - edge, z: Math.floor(i / side) * spacing - edge });
  const index = (p) => Math.round((clamp(p.z, -edge, edge) + edge) / spacing) * side +
    Math.round((clamp(p.x, -edge, edge) + edge) / spacing);
  const offsets = [1, side + 1, side, side - 1, -1, -side - 1, -side, 1 - side];
  const links = new Uint8Array(count);
  for (let i = side + 1; i < count - side - 1; i++) {
    const a = point(i);
    if (blocked(a.x, a.z, 1.15)) continue;
    for (let k = 0; k < 4; k++) {
      const j = i + offsets[k];
      if (clear(a, point(j))) {
        links[i] |= 1 << k;
        links[j] |= 1 << (k + 4);
      }
    }
  }
  const queue = new Int32Array(count);
  function search(root) {
    const next = new Int32Array(count).fill(-1);
    queue[0] = next[root] = root;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      for (let k = 0; k < offsets.length; k++) {
        const j = i + offsets[k];
        if ((links[i] & (1 << k)) && next[j] === -1) {
          next[j] = i;
          queue[tail++] = j;
        }
      }
    }
    return next;
  }

  let reachable, goal = -1, next;
  function nearest(p) {
    const i = index(p);
    if (links[i] && (!reachable || reachable[i] !== -1)) return i;
    let best = -1, min = Infinity;
    for (let j = 0; j < count; j++) {
      if (!links[j] || (reachable && reachable[j] === -1)) continue;
      const q = point(j), d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2;
      if (d < min) {
        min = d;
        best = j;
      }
    }
    if (best === -1) throw new Error('No traversable terrain');
    return best;
  }
  function snapWaypoint(p) {
    const q = point(nearest(p));
    return distance(q, p) < spacing && clear(q, p) ? p : q;
  }
  function roadRoute(from, to) {
    const end = nearest(to);
    if (goal !== end) {
      next = search(end);
      goal = end;
    }
    let i = nearest(from), previousStep = 0;
    const route = [from, point(i)];
    while (i !== end && next[i] !== -1) {
      const j = next[i], step = j - i;
      if (step === previousStep) route.pop();
      route.push(point(j));
      previousStep = step;
      i = j;
    }
    return [...route, to];
  }
  function startAt(p) {
    const i = nearest(p);
    reachable = search(i);
    return snapWaypoint(p);
  }
  return { edge, groundHeight, blocked, occludes, verticalBlocked, clear, snapWaypoint, roadRoute, startAt };
}
