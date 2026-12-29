import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { canvasTexture } from './geometry.js';
import { STATION_STAIRS, centerLine, stations } from './skyline.js';

export const PORT_ASSET_KEYS = [
  'roxy_marquee',
  'hotel_blade',
  'diner_blade',
  'garage_bay',
  'roof_hvac',
  'roof_water_tower',
  'roof_billboard',
  'roof_vent',
  'street_bench',
  'street_planter',
  'street_dumpster',
  'street_newsbox',
];

const HERO_TYPES = {
  roxy: 'roxy_marquee',
  hotel: 'hotel_blade',
  diner: 'diner_blade',
  garage: 'garage_bay',
};

// Local GLB coordinates (Y up, +Z forward): center x/y/z, then width/height/depth.
// Separate the supports from elevated parts so gaps stay open under the props.
const PROP_BOXES = {
  roxy_marquee: [[0, 0.95, 1.04, 9.1, 0.58, 2.12], [0, 2.08, 1.59, 5.3, 1.55, 0.24]],
  hotel_blade: [[0, 4.35, 1.08, 0.37, 7.9, 1.69]],
  diner_blade: [[0, 3.01, 1.08, 0.37, 5.09, 1.69], [0, 5.97, 1.08, 0.35, 0.75, 0.75]],
  garage_bay: [[0, 2.14, 0.16, 10.2, 4.28, 0.5], [0, 3.77, 0.41, 9.9, 0.88, 0.19]],
  roof_hvac: [[0, 0.86, 0, 3.44, 1.72, 2.14], [0, 1.78, 0, 2.73, 0.2, 1.16]],
  roof_water_tower: [
    [-0.89, 1.09, -0.89, 0.44, 2.18, 0.44], [0.89, 1.09, -0.89, 0.44, 2.18, 0.44],
    [-0.89, 1.09, 0.89, 0.44, 2.18, 0.44], [0.89, 1.09, 0.89, 0.44, 2.18, 0.44],
    [0, 2.2, 0, 3.75, 0.16, 3.75], [0, 3.44, 0, 3.12, 2.4, 3.12],
    [0, 4.77, 0, 2.9, 0.25, 2.9], [0, 5.04, 0, 2.03, 0.29, 2.03], [0, 5.39, 0, 0.99, 0.41, 0.99],
  ],
  roof_billboard: [
    [-2.55, 1.28, -0.36, 0.24, 2.56, 0.24], [0, 1.28, -0.36, 0.24, 2.56, 0.24],
    [2.55, 1.28, -0.36, 0.24, 2.56, 0.24], [0, 4.2, -0.08, 8.45, 4.46, 0.28],
    [0, 2, 0.58, 8.3, 0.11, 0.98], [0, 2.46, 1.02, 8.3, 0.89, 0.07],
  ],
  roof_vent: [
    [-0.34, 0.46, -0.14, 0.37, 0.92, 0.37], [-0.34, 0.94, -0.14, 0.77, 0.21, 0.77],
    [0.42, 0.48, -0.36, 0.34, 0.96, 0.34], [0.3, 0.14, 0.38, 0.86, 0.28, 0.76],
  ],
  street_bench: [
    [0, 0.49, 0.01, 2.04, 0.1, 0.6], [0, 0.85, -0.31, 2.04, 0.59, 0.13],
    [-0.86, 0.76, 0.01, 0.1, 0.08, 0.72], [0.86, 0.76, 0.01, 0.1, 0.08, 0.72],
  ],
  street_planter: [[0, 0.33, 0, 2.58, 0.66, 0.82]],
  street_dumpster: [[0, 0.76, 0, 2.12, 1.41, 1.14], [0.51, 1.58, 0.09, 0.98, 0.43, 0.8]],
  street_newsbox: [[0, 0.65, 0, 1.94, 1.3, 0.61]],
};

function addPropColliders(city, key, x, y, z, yaw) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const rotation = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
  for (const [localX, localY, localZ, w, h, d] of PROP_BOXES[key]) {
    const position = [x + localX * cos + localZ * sin, y + localY, z - localX * sin + localZ * cos];
    city.propColliders.push({ position, w, h, d, rotation });
  }
}

export async function loadPortAssets(base = '/models/port-sable/') {
  const loader = new GLTFLoader();
  const assets = new Map();
  let pending = [...PORT_ASSET_KEYS];
  const retryDelays = [120, 350, 900];
  for (let round = 0; pending.length && round <= retryDelays.length; round++) {
    if (round) await new Promise((resolve) => setTimeout(resolve, retryDelays[round - 1]));
    const results = await Promise.allSettled(
      pending.map(async (key) => {
        const gltf = await loader.loadAsync(`${base}${key}.glb`);
        return [key, gltf.scene];
      }),
    );
    const failed = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') assets.set(result.value[0], result.value[1]);
      else failed.push(pending[index]);
    });
    if (!failed.length) return assets;
    pending = failed;
    if (round === retryDelays.length)
      console.warn(`Port Sable assets could not be loaded: ${pending.join(', ')}`, results.find((r) => r.status === 'rejected')?.reason);
  }
  return assets;
}

let billboardFace = null;
function billboardFaceMaterial() {
  if (billboardFace) return billboardFace;
  const map = canvasTexture(768, 384, (c, w, h) => {
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#162e46');
    sky.addColorStop(0.42, '#6c5586');
    sky.addColorStop(0.64, '#e98f77');
    sky.addColorStop(1, '#283a55');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffe1b1';
    c.beginPath();
    c.arc(w * 0.79, h * 0.29, h * 0.115, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1b2a3d';
    for (const [bx, bw, bh] of [
      [0, 62, 108],
      [54, 46, 154],
      [96, 72, 78],
      [160, 42, 122],
      [196, 78, 166],
      [266, 52, 92],
      [312, 86, 130],
      [390, 56, 172],
      [440, 76, 104],
      [508, 48, 146],
      [552, 92, 116],
      [638, 64, 148],
      [696, 72, 96],
    ]) {
      c.fillRect(bx, h - bh, bw, bh);
      c.fillStyle = 'rgba(255, 196, 112, 0.72)';
      for (let y = h - bh + 12; y < h - 8; y += 18)
        for (let x = bx + 8; x < bx + bw - 6; x += 16) c.fillRect(x, y, 4, 7);
      c.fillStyle = '#1b2a3d';
    }
    c.fillStyle = 'rgba(11, 22, 35, .42)';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff0d2';
    c.font = '900 98px Impact, "Arial Black", sans-serif';
    c.textBaseline = 'alphabetic';
    c.fillText('NIGHT SHIFT', 42, 142);
    c.fillStyle = '#7ef7e5';
    c.font = '700 34px "Barlow Condensed", "Arial Narrow", sans-serif';
    c.fillText('DUSK FM 98.6  /  LIVE FROM PORT SABLE', 46, 198);
    c.fillStyle = '#e9b85f';
    c.fillRect(44, 226, w - 88, 5);
    c.fillStyle = 'rgba(255, 244, 220, .86)';
    c.font = '600 24px Barlow, Arial, sans-serif';
    c.fillText('CALLSIGN OF THE AFTERDARK', 46, 268);
    c.fillStyle = '#7ef7e5';
    c.fillRect(44, 292, 190, 10);
    c.fillStyle = '#ff9770';
    c.fillRect(44, 312, 118, 10);
    c.strokeStyle = '#e9b85f';
    c.lineWidth = 8;
    c.strokeRect(14, 14, w - 28, h - 28);
  });
  billboardFace = new THREE.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.78,
    roughness: 0.68,
    metalness: 0,
  });
  return billboardFace;
}

function prepareClone(root, key) {
  root.name = `Port Sable / ${key}`;
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const material = mesh.material;
    const glow = /Glow|Marquee|Billboard/.test(material?.name ?? '');
    if (key === 'roof_billboard' && mesh.name === 'BillboardFace') {
      const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
      mesh.geometry = new THREE.PlaneGeometry(7.86, 3.94);
      mesh.material = billboardFaceMaterial();
      mesh.position.set(0, 4.2, box.max.z + 0.006);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }
    mesh.castShadow = !glow;
    mesh.receiveShadow = true;
  });
  return root;
}

function nearStationStairs(x, z, pad = 0) {
  const halfWidth = 2.05 + pad;
  const low = STATION_STAIRS.landing - 0.9;
  const high = STATION_STAIRS.bottom + 0.9;
  return stations.some((station, index) => {
    const pose = centerLine.at(centerLine.stops[index]);
    const dx = x - station.x;
    const dz = z - station.z;
    const across = dx * Math.cos(pose.yaw) - dz * Math.sin(pose.yaw);
    const along = dx * Math.sin(pose.yaw) + dz * Math.cos(pose.yaw);
    return Math.abs(Math.abs(across) - STATION_STAIRS.across) < halfWidth && along > low && along < high;
  });
}

const STREET_PROPS = [
  {
    key: 'street_bench',
    w: 0.72,
    d: 2.1,
    near: 1.08,
    max: 12,
    spacing: 10,
    offsets: [57.0, 23.2, 49.4, 33.0, 16.2, 42.2],
  },
  {
    key: 'street_planter',
    w: 0.84,
    d: 2.58,
    near: 1.12,
    max: 10,
    spacing: 11,
    offsets: [56.4, 27.4, 53.2, 39.6, 18.4, 47.0],
  },
  {
    key: 'street_newsbox',
    w: 0.66,
    d: 2.1,
    near: 1.05,
    max: 6,
    spacing: 15,
    offsets: [55.8, 31.2, 50.2, 20.0, 43.0, 37.5],
  },
  {
    key: 'street_dumpster',
    w: 1.16,
    d: 2.12,
    near: 1.24,
    max: 4,
    spacing: 22,
    offsets: [57.3, 22.0, 41.5, 52.6, 30.0],
  },
];

const SIDEWALK_ORDER = [
  [3, 3],
  [2, 3],
  [3, 2],
  [2, 2],
  [3, 1],
  [2, 1],
  [3, 4],
  [2, 4],
  [4, 3],
  [1, 3],
  [4, 2],
  [1, 2],
];

function sidewalkOrder() {
  const seen = new Set();
  const order = [];
  for (const [ix, iz] of SIDEWALK_ORDER) {
    seen.add(`${ix},${iz}`);
    order.push([ix, iz]);
  }
  for (let iz = 0; iz < 6; iz++)
    for (let ix = 0; ix < 6; ix++) {
      if (seen.has(`${ix},${iz}`)) continue;
      seen.add(`${ix},${iz}`);
      order.push([ix, iz]);
    }
  return order;
}

function footprintClear(city, x, z, hw, hd) {
  const r = 0.32;
  const ox = Math.max(0, hw - r * 0.45);
  const oz = Math.max(0, hd - r * 0.45);
  for (const sx of [-1, 0, 1])
    for (const sz of [-1, 0, 1]) {
      if (city.blocked(x + sx * ox, z + sz * oz, r)) return false;
    }
  for (const sx of [-1, 0, 1])
    for (const sz of [-1, 0, 1]) {
      if (nearStationStairs(x + sx * (hw + 0.12), z + sz * (hd + 0.12))) return false;
    }
  return true;
}

function overlaps(a, b, pad = 0.36) {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
}

function placeStreetProps(city, add, assets) {
  const placed = [];
  const order = sidewalkOrder();
  for (const spec of STREET_PROPS) {
    if (!assets.has(spec.key)) continue;
    let count = 0;
    for (const [ix, iz] of order) {
      if (count >= spec.max) break;
      // Side order: west, east, south, north; each side faces its street.
      for (let side = 0; side < 4 && count < spec.max; side++) {
        const gx = -216 + ix * 72;
        const gz = -216 + iz * 72;
        let made = false;
        for (const u of spec.offsets) {
          if (made || count >= spec.max) break;
          let x, z, yaw, w, d;
          if (side === 0) {
            x = gx + 12.6 - spec.near;
            z = gz + u;
            yaw = -Math.PI / 2;
            w = spec.w;
            d = spec.d;
          } else if (side === 1) {
            x = gx + 59.4 + spec.near;
            z = gz + u;
            yaw = Math.PI / 2;
            w = spec.w;
            d = spec.d;
          } else if (side === 2) {
            x = gx + u;
            z = gz + 12.6 - spec.near;
            yaw = Math.PI;
            w = spec.d;
            d = spec.w;
          } else {
            x = gx + u;
            z = gz + 59.4 + spec.near;
            yaw = 0;
            w = spec.d;
            d = spec.w;
          }
          const rect = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
          if (placed.some((o) => overlaps(rect, o, 0.42))) continue;
          if (!footprintClear(city, x, z, w / 2, d / 2)) continue;
          add(spec.key, x, 0.133, z, yaw);
          city.addObstacle(x, z, w, d);
          placed.push({ ...rect, key: spec.key, x, z });
          count++;
          made = true;
        }
      }
    }
  }
  return placed;
}

function placeRoofProps(city, add, assets) {
  const placed = [];
  for (const [index, roof] of (city.roofs ?? []).entries()) {
    const y = roof.top + 0.38;
    if (assets.has('roof_hvac') && roof.h >= 2 && roof.w >= 13 && roof.d >= 12 && index % 4 === 0) {
      add('roof_hvac', roof.x + roof.w / 2 - 2.48, y, roof.z - roof.d / 2 + 1.95, index % 8 === 0 ? 0 : Math.PI);
      placed.push({ key: 'roof_hvac', x: roof.x, z: roof.z, top: roof.top });
    }
    if (assets.has('roof_water_tower') && !roof.tower && roof.h >= 3 && roof.w >= 14 && roof.d >= 14 && index % 6 === 1) {
      add('roof_water_tower', roof.x - roof.w / 2 + 2.4, y, roof.z - roof.d / 2 + 2.4, (index * 0.7) % (Math.PI * 2));
      placed.push({ key: 'roof_water_tower', x: roof.x, z: roof.z, top: roof.top });
    }
    if (assets.has('roof_vent') && roof.w >= 12 && roof.d >= 12 && index % 2 === 0) {
      add('roof_vent', roof.x - roof.w / 2 + 1.08, y, roof.z + roof.d / 2 - 1.08, (index * 1.37) % (Math.PI * 2));
      placed.push({ key: 'roof_vent', x: roof.x, z: roof.z, top: roof.top });
    }
    if (
      assets.has('roof_billboard') &&
      roof.front &&
      roof.front.length >= 11.5 &&
      roof.h >= 3 &&
      index % 7 === 2
    ) {
      const f = roof.front;
      const yaw = Math.atan2(f.nx, f.nz);
      const px = f.x - f.nx * 1.55, pz = f.z - f.nz * 1.55;
      add('roof_billboard', px, y, pz, yaw);
      placed.push({ key: 'roof_billboard', x: roof.x, z: roof.z, top: roof.top, px, py: y, pz, yaw });
    }
  }
  return placed;
}

function addInstances(scene, key, template, placements) {
  template.updateMatrixWorld(true);
  const meshes = [];
  template.traverse((mesh) => {
    if (mesh.isMesh) meshes.push(mesh);
  });
  const root = new THREE.Group();
  root.name = `Port Sable / ${key}`;
  scene.add(root);
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const placement = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const mesh of meshes) {
    const instanced = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
    instanced.name = mesh.name;
    instanced.castShadow = mesh.castShadow;
    instanced.receiveShadow = mesh.receiveShadow;
    placements.forEach((p, index) => {
      position.set(p.x, p.y, p.z);
      rotation.setFromAxisAngle(yAxis, p.yaw ?? 0);
      placement.compose(position, rotation, scale);
      placement.multiply(mesh.matrixWorld);
      instanced.setMatrixAt(index, placement);
    });
    instanced.instanceMatrix.needsUpdate = true;
    instanced.computeBoundingSphere();
    root.add(instanced);
  }
  return root;
}

export function placePortAssets(scene, city, assets) {
  const summary = { heroes: [], roof: [], street: [], total: 0, drawCalls: 0 };
  if (!assets?.size) {
    city.portAssets = summary;
    return summary;
  }
  const addHero = (key, x, y, z, yaw = 0) => {
    const source = assets.get(key);
    if (!source) return;
    const root = prepareClone(source.clone(true), key);
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    scene.add(root);
    city.grappleSurfaces.push(root);
    addPropColliders(city, key, x, y, z, yaw);
    summary.total++;
    summary.drawCalls += root.children.filter((child) => child.isMesh).length;
  };
  for (const hero of city.heroes ?? []) {
    const key = HERO_TYPES[hero.type];
    if (!key || !assets.has(key)) continue;
    addHero(key, hero.x, hero.y, hero.z, hero.yaw);
    summary.heroes.push({ key, ...hero });
  }
  const batches = new Map();
  const queue = (key, x, y, z, yaw = 0) => {
    if (!assets.has(key)) return;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push({ x, y, z, yaw });
    addPropColliders(city, key, x, y, z, yaw);
    summary.total++;
  };
  summary.roof = placeRoofProps(city, queue, assets);
  summary.street = placeStreetProps(city, queue, assets);
  for (const [key, placements] of batches) {
    const template = prepareClone(assets.get(key).clone(true), key);
    const root = addInstances(scene, key, template, placements);
    city.grappleSurfaces.push(root);
    summary.drawCalls += root.children.length;
  }
  city.portAssets = summary;
  return summary;
}
