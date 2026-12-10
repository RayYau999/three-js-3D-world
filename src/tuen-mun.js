import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer/three';
import { clamp } from './geometry.js';
import { createTerrain } from './terrain.js';
import { SolidGrid } from './solid-grid.js';

const base = `${import.meta.env.BASE_URL}tuen-mun/`;
const width = 1000;

async function resource(name) {
  const response = await fetch(base + name);
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`);
  return response;
}

function nearestStreet(roads, p) {
  let name = '', nearest = Infinity;
  for (const road of roads) {
    for (let i = 1; i < road.line.length; i++) {
      const [x, z] = road.line[i - 1], [xx, zz] = road.line[i];
      const dx = xx - x, dz = zz - z;
      const u = clamp(((p.x - x) * dx + (p.z - z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = (p.x - x - u * dx) ** 2 + (p.z - z - u * dz) ** 2;
      if (d < nearest) {
        nearest = d;
        name = road.name;
      }
    }
  }
  return { distance: Math.sqrt(nearest), name: name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) };
}

function tileLayer(scene, camera, renderer) {
  const tiles = new TilesRenderer(base + 'tileset.json');
  tiles.setCamera(camera);
  // Use the higher-resolution children earlier. Keep parent tiles available so
  // a wall doesn't disappear during a fast camera turn while its detail loads.
  tiles.errorTarget = 18;
  if (matchMedia('(pointer: fine)').matches && navigator.deviceMemory >= 8) {
    tiles.lruCache.minBytesSize = 512 * 1024 ** 2;
    tiles.lruCache.maxBytesSize = 768 * 1024 ** 2;
  }
  const anisotropy = clamp(renderer.capabilities.getMaxAnisotropy(), 1, 8);
  tiles.downloadQueue.maxJobsPerOrigin = 6;
  tiles.parseQueue.maxJobs = 2;
  const half = width / 2;
  const planes = [[1,0,0], [-1,0,0], [0,0,1], [0,0,-1]].map((v) => new THREE.Plane(new THREE.Vector3(...v), half));
  renderer.localClippingEnabled = true;
  tiles.group.matrixAutoUpdate = false;
  tiles.addEventListener('load-root-tileset', ({ tileset }) => {
    // Cancel ECEF in double precision, then east -> +X, up -> +Y, north -> -Z.
    tiles.group.matrix.makeRotationX(-Math.PI / 2).multiply(new THREE.Matrix4().fromArray(tileset.root.transform).invert());
    tiles.group.updateMatrixWorld(true);
  });
  tiles.addEventListener('load-model', ({ scene: model }) => {
    model.traverse((object) => {
      if (!object.isMesh) return;
      for (const material of [].concat(object.material)) {
        material.clippingPlanes = planes;
        material.toneMapped = false; // lighting is already baked into the aerial imagery
        material.side = THREE.DoubleSide;
        const map = material.map;
        if (map) {
          map.generateMipmaps = true;
          map.minFilter = THREE.LinearMipmapLinearFilter;
          map.anisotropy = anisotropy;
          map.needsUpdate = true;
        }
      }
    });
  });
  scene.add(tiles.group);
  return tiles;
}

export async function createTuenMun(scene, camera, renderer) {
  const [buffer, wallBuffer, roads, atlas] = await Promise.all([
    resource('ground.i16').then((r) => r.arrayBuffer()),
    resource('walls.bin').then((r) => r.arrayBuffer()),
    resource('roads.json').then((r) => r.json()),
    new THREE.ImageLoader().loadAsync(base + 'atlas.jpg'),
  ]);
  const terrain = createTerrain(new Int16Array(buffer), width, 1.0, SolidGrid.read(wallBuffer, width));
  const start = { ...terrain.startAt({ x: 53, z: 53 }), h: -0.26 }; // northbound on Tuen Hi Road
  const garage = terrain.snapWaypoint({ x: 56, z: 67 });
  const stops = [[44, 148], [-105, 198], [-174, 85], [240, 125], [-185, -175], [-50, 187]]
    .map(([x, z]) => terrain.snapWaypoint({ x, z }));
  // Street names and surface speed limits can share a lookup while an actor is
  // in the same one-metre cell, including when a parked car is idling.
  let lastX, lastZ, street;
  const streetAt = (x, z) => {
    x = Math.round(x);
    z = Math.round(z);
    if (x !== lastX || z !== lastZ) {
      street = nearestStreet(roads, { x, z });
      lastX = x;
      lastZ = z;
    }
    return street;
  };
  const streetName = (p) => streetAt(p.x, p.z).name || 'Town Centre';
  const contracts = ['Town Centre Courier', 'Last Fare', 'Closing Time'].map((name, i) => {
    const pickup = stops[i * 2], drop = stops[i * 2 + 1];
    const actions = [
      ['Collect the parcel', 'Deliver the parcel'],
      ['Meet the passenger', 'Drop off the passenger'],
      ['Collect the case', 'Deliver the case'],
    ];
    return {
      name, pickup, drop, reward: [650, 850, 950][i],
      first: `${actions[i][0]} near ${streetName(pickup)}.`,
      last: `${actions[i][1]} near ${streetName(drop)}.`,
    };
  });
  return {
    ...terrain, name: 'Tuen Mun', combat: false, start, garage, contracts, atlas, tiles: tileLayer(scene, camera, renderer),
    district: () => 'Tuen Mun Town Centre', streetName,
    sidewalk: (x, z) => streetAt(x, z).distance > 10,
    sight: (a, b) => terrain.clear(a, b, 0.32),
  };
}
