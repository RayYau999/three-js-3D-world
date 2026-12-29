import * as THREE from 'three';
import { canvasTexture, random } from './geometry.js';

const MAX_HOLES = 180;
const MAX_WINDOWS = 160;
const MAX_PARTICLES = 24;
const FORWARD = new THREE.Vector3(0, 0, 1);
const vector = (array) => Array.isArray(array) && array.length === 3 && array.every(Number.isFinite);
const goodId = (id, count) => Number.isInteger(id) && id >= 0 && id < count;

function holeTexture() {
  return canvasTexture(64, 64, (c) => {
    const rng = random(825);
    for (const [radius, color] of [[28, '#18161855'], [23, '#b1a18bbb'], [16, '#474047'], [11, '#110e12']]) {
      c.fillStyle = color;
      c.beginPath();
      for (let i = 0; i < 18; i++) {
        const angle = i * Math.PI / 9;
        const edge = radius * (0.77 + rng() * 0.22);
        c.lineTo(32 + Math.cos(angle) * edge, 32 + Math.sin(angle) * edge);
      }
      c.closePath();
      c.fill();
    }
  });
}

function brokenTexture() {
  return canvasTexture(128, 128, (c) => {
    const gradient = c.createLinearGradient(0, 0, 0, 128);
    gradient.addColorStop(0, '#171922');
    gradient.addColorStop(1, '#252732');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 128, 128);
    const rng = random(78);
    c.lineWidth = 1.2;
    for (const [x, y, dx, dy] of [[0, 0, 1, 0], [128, 0, 0, 1], [128, 128, -1, 0], [0, 128, 0, -1]]) {
      for (let at = 0; at < 128; at += 9 + rng() * 12) {
        const length = 4 + rng() * 21;
        c.fillStyle = rng() < 0.6 ? '#8194a1' : '#425662';
        c.strokeStyle = '#b9c9d2';
        c.beginPath();
        c.moveTo(x + at * dx, y + at * dy);
        c.lineTo(x + (at + 8 + rng() * 8) * dx, y + (at + 8 + rng() * 8) * dy);
        c.lineTo(x + (at + 5) * dx - length * dy, y + (at + 5) * dy + length * dx);
        c.closePath();
        c.fill();
        c.stroke();
      }
    }
  });
}

function facadePane(hit) {
  const { object, face, uv } = hit;
  const { windowCell, shopWindows } = object.material.userData;
  if (!uv || (!windowCell && !shopWindows)) return null;
  const { position, uv: coordinates } = object.geometry.attributes;
  const start = face.a;
  const u0 = coordinates.getX(start), v0 = coordinates.getY(start);
  const uSpan = coordinates.getX(start + 1) - u0, vSpan = coordinates.getY(start + 3) - v0;
  if (uSpan <= 0 || vSpan <= 0) return null;
  const u = uv.x * 4, v = uv.y * 5;
  const column = Math.floor(u), row = Math.floor(v);
  const [left, bottom, right, top] = windowCell ?? [0.04, 0.03, 0.96, 0.97];
  if (u - column < left || u - column > right) return null;
  if (windowCell && (v - row < bottom || v - row > top)) return null;
  const corner = new THREE.Vector3().fromBufferAttribute(position, start).applyMatrix4(object.matrixWorld);
  const across = new THREE.Vector3().fromBufferAttribute(position, start + 1).applyMatrix4(object.matrixWorld).sub(corner);
  const up = new THREE.Vector3().fromBufferAttribute(position, start + 3).applyMatrix4(object.matrixWorld).sub(corner);
  const x = ((column + left) / 4 - u0) / uSpan;
  const width = (right - left) / (4 * uSpan);
  const y = windowCell ? ((row + bottom) / 5 - v0) / vSpan : bottom;
  const height = windowCell ? (top - bottom) / (5 * vSpan) : top - bottom;
  const center = corner.addScaledVector(across, x + width / 2).addScaledVector(up, y + height / 2);
  return { center: center.toArray().map((n) => +n.toFixed(3)), normal: hit.worldNormal.toArray(),
    width: across.length() * width, height: up.length() * height };
}

export function createImpacts(scene, city, surfaces, sound) {
  const hole = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false });
  const shatter = new THREE.MeshBasicMaterial({ map: brokenTexture(), transparent: true, depthWrite: false });
  const droplet = canvasTexture(24, 24, (c) => {
    c.fillStyle = '#fff';
    c.beginPath();
    c.ellipse(12, 12, 5, 10, 0.3, 0, Math.PI * 2);
    c.fill();
  });
  const plane = new THREE.PlaneGeometry();
  const decals = [];
  const windows = new Map();
  const glass = new Map();
  const brokenTrainWindows = new Map();
  const particles = [];
  const roofPanes = city.railway?.roofPanes ?? [];
  const brokenRoofPanes = new Set();
  const brokenHydrants = new Set();
  const hydrantHits = new Map();

  function decal(material, center, normal, width, height, parent = scene) {
    const mesh = new THREE.Mesh(plane, material);
    mesh.userData.impactEffect = true;
    mesh.position.copy(center).addScaledVector(normal, 0.018);
    mesh.quaternion.setFromUnitVectors(FORWARD, normal);
    mesh.scale.set(width, height, 1);
    mesh.renderOrder = material === hole ? 5 : 4;
    scene.add(mesh);
    if (parent !== scene) parent.attach(mesh);
    return mesh;
  }

  function spray(origin, water) {
    if (particles.length >= MAX_PARTICLES) removeParticles(particles.shift());
    const count = water ? 65 : 17;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const view = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: water ? 0x96e5ff : 0xd6f4ff, size: water ? 0.19 : 0.105,
      map: droplet, transparent: true, opacity: 0.84, depthWrite: false,
    }));
    view.frustumCulled = false;
    view.position.copy(origin);
    scene.add(view);
    const drops = Array.from({ length: count }, () => {
      const angle = Math.random() * Math.PI * 2;
      const spread = Math.random() * (water ? 2.4 : 5.5);
      return { x: Math.sin(angle) * spread, z: Math.cos(angle) * spread,
        y: water ? 8.8 + 2.8 * Math.random() : 1 + Math.random() * 3, delay: water ? Math.random() * 1.6 : 0 };
    });
    particles.push({ view, water, drops, age: 0 });
  }

  function removeParticles({ view }) {
    view.removeFromParent();
    view.geometry.dispose();
    view.material.dispose();
  }

  function breakHydrant(id, animate) {
    if (!goodId(id, city.hydrants.length) || brokenHydrants.has(id)) return;
    brokenHydrants.add(id);
    const { root, cap } = city.hydrants[id];
    cap.visible = false;
    if (animate) {
      root.updateWorldMatrix(true, false);
      const nozzle = root.getWorldPosition(new THREE.Vector3());
      nozzle.y += 0.96;
      spray(nozzle, true);
      sound.fx('hydrant');
    }
  }

  function breakFacade(pane, animate) {
    const { center, normal, width, height } = pane ?? {};
    if (!vector(center) || !vector(normal) || !Number.isFinite(width) || width <= 0 || width > 20 ||
      !Number.isFinite(height) || height <= 0 || height > 10) return false;
    const key = `${center.join(',')}/${normal.map((n) => Math.round(n)).join(',')}`;
    if (windows.has(key) || windows.size >= MAX_WINDOWS) return false;
    const position = new THREE.Vector3().fromArray(center);
    const mesh = decal(shatter, position, new THREE.Vector3().fromArray(normal).normalize(), width, height);
    windows.set(key, { mesh, pane });
    if (animate) {
      spray(position, false);
      sound.fx('glass');
    }
    return true;
  }

  function breakGeometry(hit) {
    const { object, faceIndex, point } = hit;
    const stride = object.material.userData.breakableGlass === 'box' ? 36 : 6;
    const start = Math.floor(faceIndex * 3 / stride) * stride;
    const name = object.userData.trainWindow;
    if (name) return breakTrainWindow([name, start], point) ? { trainWindow: [name, start] } : null;
    removeGlassFaces(object, start, stride, point);
    return null;
  }

  function removeGlassFaces(object, start, stride, point) {
    const original = object.geometry;
    if (!original.index || start + stride > original.index.count) return false;
    if (!glass.has(object)) {
      glass.set(object, original);
      object.geometry = original.clone();
    }
    object.geometry.index.array.fill(0, start, start + stride);
    object.geometry.index.needsUpdate = true;
    if (point) {
      spray(point, false);
      sound.fx('glass');
    }
    return true;
  }

  function breakTrainWindow(entry, point) {
    if (!Array.isArray(entry) || entry.length !== 2) return false;
    const [name, start] = entry;
    if (typeof name !== 'string' || !Number.isInteger(start) || start < 0 || start % 36 !== 0) return false;
    const key = `${name}:${start}`;
    if (brokenTrainWindows.has(key)) return false;
    const mesh = scene.getObjectByName(name);
    if (!mesh?.userData.trainWindow || !removeGlassFaces(mesh, start, 36, point)) return false;
    brokenTrainWindows.set(key, entry);
    return true;
  }

  function breakRoofPane(id, point) {
    if (!goodId(id, roofPanes.length) || brokenRoofPanes.has(id)) return false;
    brokenRoofPanes.add(id);
    const { mesh, collider } = roofPanes[id];
    mesh.visible = false;
    collider?.setEnabled(false);
    if (point) {
      spray(point, false);
      sound.fx('glass');
    }
    return true;
  }

  function hitSurface(hit, authority = true) {
    if (!hit || hit.root?.userData.noBulletMark) return null;
    const roofPane = hit.object.userData.roofPane;
    if (roofPane !== undefined) return authority && breakRoofPane(roofPane, hit.point) ? { roofPane } : null;
    if (hit.object.material.userData.breakableGlass) return breakGeometry(hit);
    const pane = facadePane(hit);
    if (pane && authority && breakFacade(pane, true)) return { pane };
    const hydrant = hit.object.userData.hydrant;
    if (authority && goodId(hydrant, city.hydrants.length) && !brokenHydrants.has(hydrant)) {
      const hits = (hydrantHits.get(hydrant) ?? 0) + 1;
      hydrantHits.set(hydrant, hits);
      if (hits >= 3) {
        breakHydrant(hydrant, true);
        return { hydrant };
      }
    }
    if (decals.length >= MAX_HOLES) decals.shift().removeFromParent();
    const mark = decal(hole, hit.point, hit.worldNormal, 0.19, 0.19, hit.object);
    mark.rotateZ(Math.random() * Math.PI * 2);
    decals.push(mark);
    return null;
  }

  return {
    trace: surfaces.shoot,
    hit: hitSurface,
    receive(from, end, effect) {
      if (effect?.pane) breakFacade(effect.pane, true);
      else if (effect?.hydrant !== undefined) breakHydrant(effect.hydrant, true);
      else if (effect?.roofPane !== undefined) breakRoofPane(effect.roofPane, vector(end) ? new THREE.Vector3().fromArray(end) : null);
      else if (effect?.trainWindow) breakTrainWindow(effect.trainWindow, vector(end) ? new THREE.Vector3().fromArray(end) : null);
      else if (vector(from) && vector(end)) {
        const origin = new THREE.Vector3().fromArray(from);
        const travel = new THREE.Vector3().fromArray(end).sub(origin);
        const length = travel.length();
        if (length > 0 && length <= 160) hitSurface(surfaces.shoot(origin, travel.normalize(), length + 0.35), false);
      }
    },
    snapshot() {
      return { hydrants: [...brokenHydrants], windows: [...windows.values()].map(({ pane }) => pane),
        roofPanes: [...brokenRoofPanes], trainWindows: [...brokenTrainWindows.values()] };
    },
    sync(state) {
      if (!Array.isArray(state?.hydrants) || state.hydrants.length > city.hydrants.length ||
        !Array.isArray(state.windows) || state.windows.length > MAX_WINDOWS ||
        (state.roofPanes !== undefined && (!Array.isArray(state.roofPanes) || state.roofPanes.length > roofPanes.length))) return;
      for (const id of state.hydrants) breakHydrant(id, false);
      for (const pane of state.windows) breakFacade(pane, false);
      for (const id of state.roofPanes ?? []) breakRoofPane(id, null);
      if (Array.isArray(state.trainWindows) && state.trainWindows.length <= 160) {
        for (const entry of state.trainWindows) breakTrainWindow(entry, null);
      }
    },
    update(dt) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const item = particles[i];
        const { view, drops, water } = item;
        item.age += dt;
        if (item.age >= (water ? 8 : 0.85)) {
          removeParticles(item);
          particles.splice(i, 1);
          continue;
        }
        const attribute = view.geometry.attributes.position;
        for (let j = 0; j < drops.length; j++) {
          const drop = drops[j];
          const now = Math.max(0, item.age - drop.delay);
          const t = water ? now % 1.6 : now;
          attribute.setXYZ(j, drop.x * t, drop.y * t - (water ? 7.3 : 6.9) * t * t, drop.z * t);
        }
        attribute.needsUpdate = true;
        view.material.opacity = water ? Math.min(0.84, (8 - item.age) * 0.5) : 0.84 * (1 - item.age / 0.85);
      }
    },
    reset() {
      for (const mesh of decals) mesh.removeFromParent();
      for (const { mesh } of windows.values()) mesh.removeFromParent();
      for (const [object, original] of glass) {
        object.geometry.dispose();
        object.geometry = original;
      }
      for (const id of brokenHydrants) city.hydrants[id].cap.visible = true;
      for (const id of brokenRoofPanes) {
        const { mesh, collider } = roofPanes[id];
        mesh.visible = true;
        collider?.setEnabled(true);
      }
      for (const item of particles) removeParticles(item);
      decals.length = particles.length = 0;
      windows.clear(); glass.clear(); brokenHydrants.clear(); hydrantHits.clear();
      brokenRoofPanes.clear();
      brokenTrainWindows.clear();
    },
  };
}
