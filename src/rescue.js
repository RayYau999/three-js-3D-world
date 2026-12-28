import * as THREE from 'three';
import { Batch, glass, luminous } from './geometry.js';

export function rescueHelicopter(scene, point) {
  const root = new THREE.Group();
  const hull = new Batch();
  const paint = '#d6dacf', stripe = '#d45a28', trim = '#26333c';
  hull.tube([0, 1.64, -1.88], [0, 1.64, 1.73], 1.14, 1.07, 10, paint);
  hull.tube([0, 1.64, -1.88], [0, 1.44, -2.77], 1.15, 0.66, 10, '#284351', glass);
  hull.tube([0, 1.62, 1.7], [0, 2.26, 7.05], 0.63, 0.14, 8, paint);
  hull.box(0, 2.73, 6.76, 0.18, 1.37, 0.75, stripe);
  hull.box(0, 2.34, 5.82, 2.2, 0.15, 0.56, trim);
  hull.box(0, 3.44, 6.85, 0.17, 0.11, 0.19, '#ff6544', luminous);
  hull.box(0, 2.73, 0.12, 1.19, 0.49, 2.46, trim);
  hull.tube([0, 2.8, 0], [0, 3.5, 0], 0.12, 0.1, 8, trim);
  for (const s of [-1, 1]) {
    hull.box(s * 1.06, 1.76, 0.26, 0.14, 1.33, 1.48, trim);
    hull.box(s * 1.15, 1.95, 0.26, 0.04, 0.61, 1.23, '#365463', glass);
    hull.box(s * 1.12, 1.19, 0, 0.12, 0.26, 3.82, stripe);
    hull.box(s * 1.07, 1.93, -1.29, 0.12, 0.72, 0.93, '#334654', glass);
    hull.tube([s * 1.15, 0.15, -2.1], [s * 1.15, 0.15, 2], 0.084, 0.084, 6, trim);
    for (const z of [-1.2, 1.2]) hull.tube([s * 0.5, 0.93, z], [s * 1.15, 0.15, z], 0.07, 0.07, 6, trim);
    hull.box(s * 0.5, 1.35, -2.75, 0.24, 0.14, 0.1, '#fff1aa', luminous);
  }
  hull.build(root);
  const blades = new Batch();
  for (let i = 0; i < 4; i++) {
    const yaw = i * Math.PI / 2;
    blades.box(Math.sin(yaw) * 2.85, 0, Math.cos(yaw) * 2.85, 0.24, 0.06, 5.7, trim, undefined, yaw);
    blades.box(Math.sin(yaw) * 5.7, 0, Math.cos(yaw) * 5.7, 0.25, 0.065, 0.35, '#ffd065', undefined, yaw);
  }
  const rotor = blades.build(root);
  rotor.position.y = 3.5;
  const tail = new Batch();
  tail.box(0, 0, 0, 0.06, 1.65, 0.11, trim);
  tail.box(0, 0, 0, 0.06, 0.11, 1.65, trim);
  const tailRotor = tail.build(root);
  tailRotor.position.set(0.22, 2.4, 6.85);
  root.position.set(point.x, 0.15, point.z);
  root.visible = false;
  scene.add(root);
  return {
    root,
    spin(dt) {
      rotor.rotation.y += dt * 18;
      tailRotor.rotation.x += dt * 31;
    },
    dispose() {
      root.removeFromParent();
      root.traverse((obj) => obj.geometry?.dispose());
    },
  };
}
