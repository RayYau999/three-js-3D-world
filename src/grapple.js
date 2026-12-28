import * as THREE from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export function grappleCable(segments, color) {
  const geometry = new LineGeometry().setPositions(new Float32Array((segments + 1) * 3));
  const positions = geometry.attributes.instanceStart.data.setUsage(THREE.DynamicDrawUsage);
  const cable = new Line2(geometry, new LineMaterial({ color, worldUnits: true, linewidth: 0.09, alphaToCoverage: true }));
  cable.frustumCulled = false;
  cable.visible = false;
  cable.updatePoints = (pointAt) => {
    let point = pointAt(0);
    for (let segment = 0; segment < segments; segment++) {
      const offset = segment * 6;
      point.toArray(positions.array, offset);
      point = pointAt((segment + 1) / segments);
      point.toArray(positions.array, offset + 3);
    }
    positions.needsUpdate = true;
  };
  return cable;
}

// Only rendered world objects are registered. The collision shell, actors and HUD never enter the raycast.
export function createGrappleSurfaces(city) {
  const caster = new THREE.Raycaster();
  caster.firstHitOnly = true;
  const hits = [];
  const fixed = [];
  const moving = new Set();
  const direction = new THREE.Vector3();
  const eligible = (mesh) => mesh.isMesh && mesh.material.visible && mesh.material.depthWrite &&
    mesh.material.opacity > 0 && mesh.parent?.name !== 'ground';

  for (const root of city.grappleSurfaces) {
    root.updateMatrixWorld();
    root.traverseVisible((mesh) => {
      if (!eligible(mesh)) return;
      if (mesh.geometry.attributes.position.count > 500) {
        mesh.geometry.boundsTree = new MeshBVH(mesh.geometry);
        mesh.raycast = acceleratedRaycast;
      }
      fixed.push(mesh);
    });
  }
  moving.add(city.core);

  function cast(origin, aim, range) {
    caster.set(origin, aim);
    caster.far = range;
    hits.length = 0;
    caster.intersectObjects(fixed, false, hits);
    const first = hits[0];
    let best = first;
    for (const root of moving) {
      if (!root.visible || !root.parent || root.position.distanceToSquared(origin) > (range + 10) ** 2) continue;
      root.updateMatrixWorld();
      root.traverseVisible((mesh) => {
        if (!eligible(mesh)) return;
        hits.length = 0;
        caster.far = best?.distance ?? range;
        mesh.raycast(caster, hits);
        for (const hit of hits) if (!best || hit.distance < best.distance) best = hit;
      });
    }
    return { hit: best, moving: best !== first };
  }

  return {
    moving,
    pick(origin, aim, range) {
      const { hit, moving: dynamic } = cast(origin, aim, range);
      if (!hit || !hit.face || hit.distance <= 0) return null;
      const mesh = hit.object;
      const localNormal = hit.face.normal.clone();
      const surfaceNormal = localNormal.clone().transformDirection(mesh.matrixWorld);
      const position = hit.point.clone().addScaledVector(surfaceNormal, 0.035);
      if (!dynamic) return { position, surfaceNormal };
      const localPoint = mesh.worldToLocal(hit.point.clone());
      let object = mesh;
      while (object.parent && !moving.has(object)) object = object.parent;
      return {
        position, surfaceNormal, object,
        refresh() {
          let root = mesh;
          while (root && !moving.has(root)) {
            if (!root.visible) return false;
            root = root.parent;
          }
          if (!root?.visible || !root.parent) return false;
          mesh.updateWorldMatrix(true, false);
          surfaceNormal.copy(localNormal).transformDirection(mesh.matrixWorld);
          position.copy(localPoint).applyMatrix4(mesh.matrixWorld).addScaledVector(surfaceNormal, 0.035);
          return true;
        },
      };
    },
    clear(from, to) {
      direction.subVectors(to, from);
      const length = direction.length();
      return length <= 0.18 || !cast(from, direction.multiplyScalar(1 / length), length - 0.18).hit;
    },
  };
}
