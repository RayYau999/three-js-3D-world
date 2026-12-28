import * as THREE from 'three';

const barGeometry = new THREE.PlaneGeometry(1, 0.095);
const emptyBar = new THREE.MeshBasicMaterial({ color: 0x141b22, toneMapped: false });
const fullBar = new THREE.MeshBasicMaterial({ color: 0x77edaa, toneMapped: false });
const hostileBar = new THREE.MeshBasicMaterial({ color: 0xff856f, toneMapped: false });

export function createHealthBar(hostile = false) {
  const bar = new THREE.Group();
  const background = new THREE.Mesh(barGeometry, emptyBar);
  const fill = new THREE.Mesh(barGeometry, hostile ? hostileBar : fullBar);
  background.scale.set(1.08, 1.65, 1);
  fill.position.z = 0.012;
  bar.add(background, fill);
  bar.visible = false;
  return bar;
}

export function drawHealthBar(bar, camera, x, y, z, health, maxHealth, range = 35) {
  bar.position.set(x, y, z);
  bar.visible = health > 0 && camera.position.distanceToSquared(bar.position) < range ** 2;
  if (!bar.visible) return;
  const fraction = THREE.MathUtils.clamp(health / maxHealth, 0, 1);
  bar.quaternion.copy(camera.quaternion);
  const fill = bar.children[1];
  fill.position.x = (fraction - 1) / 2;
  fill.scale.x = fraction;
}

const hitBox = new THREE.Box3();
const hitPoint = new THREE.Vector3();
const zones = [
  ['head', 0.82, 1, 0.25, 0.23],
  ['body', 0.43, 0.82, 0.37, 0.27],
  ['legs', 0, 0.43, 0.28, 0.25],
];

export function characterHit(ray, x, feet, z, height, limit, scale = 1) {
  let result = null;
  for (const [zone, low, high, width, depth] of zones) {
    hitBox.min.set(x - width * scale, feet + low * height, z - depth * scale);
    hitBox.max.set(x + width * scale, feet + high * height, z + depth * scale);
    const inside = hitBox.containsPoint(ray.origin);
    if (!inside && !ray.intersectBox(hitBox, hitPoint)) continue;
    const distance = inside ? 0 : ray.origin.distanceTo(hitPoint);
    if (distance >= limit) continue;
    limit = distance;
    result = { zone, distance };
  }
  return result;
}
