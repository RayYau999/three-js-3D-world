import assert from 'node:assert/strict';
import test from 'node:test';
import { SolidGrid } from '../src/solid-grid.js';
import { createTerrain } from '../src/terrain.js';

// Flat ground exists on both sides: a height/slope check alone would miss
// this wall entirely. The adjacent overhead deck must still be passable.
test('baked walls block bodies, camera and routes without sealing an underpass', () => {
  const width = 80, baked = new SolidGrid(width);
  for (let z = 60; z < 100; z++) baked.addColumn(80, z, -1, 8);
  for (let x = 100; x < 111; x++) baked.addColumn(x, 80, 8, 8);
  const solids = SolidGrid.read(baked.serialize().buffer, width);
  const terrain = createTerrain(new Int16Array((width + 1) ** 2), width, -1, solids);

  assert.ok(terrain.blocked(-0.2, 0, 0.31));
  assert.ok(terrain.blocked(-0.95, 0, 1.03));
  assert.ok(terrain.occludes(0.25, 2, 0));
  assert.ok(solids.intersects(0.25, 0, -0.25, -0.25));
  assert.equal(terrain.blocked(12, 0, 1.03), false);
  assert.ok(terrain.verticalBlocked(12, 0, 3.95, 4.1));
  assert.equal(terrain.verticalBlocked(12, 0, 1.8, 2), false);

  const start = terrain.startAt({ x: -10, z: 0 }), end = { x: 10, z: 0 };
  assert.equal(terrain.clear(start, end), false);
  const route = terrain.roadRoute(start, end);
  assert.ok(route.some((p) => Math.abs(p.z) > 10));
  assert.ok(route.slice(1).every((p, i) => terrain.clear(route[i], p)));
});
