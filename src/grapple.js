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
  const bulletSurfaces = [];
  const moving = new Set();
  const shotObjects = new Set();
  const direction = new THREE.Vector3();
  const instanceMatrix = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  function toWorldNormal(hit, normal) {
    const { object, instanceId } = hit;
    let matrix = object.matrixWorld;
    if (instanceId !== undefined) {
      object.getMatrixAt(instanceId, instanceMatrix);
      matrix = instanceMatrix.premultiply(matrix);
    }
    return normal.applyNormalMatrix(normalMatrix.getNormalMatrix(matrix));
  }
  const eligible = (mesh) => mesh.isMesh && mesh.material.visible && mesh.material.depthWrite &&
    mesh.material.opacity > 0 && mesh.parent?.name !== 'ground';
  const shootable = (mesh) => mesh.isMesh && mesh.visible && mesh.material.visible && mesh.material.opacity > 0 &&
    !mesh.userData.impactEffect && (mesh.material.depthWrite || mesh.material.userData.breakableGlass);

  for (const root of city.grappleSurfaces) {
    root.updateMatrixWorld();
    root.traverseVisible((mesh) => {
      if (!eligible(mesh) && !shootable(mesh)) return;
      if (mesh.isInstancedMesh) {
        // Keep Three.js's raycast so it tests each instance's transform.
        mesh.geometry.computeBoundingBox();
      } else if (mesh.geometry.attributes.position.count > 500) {
        mesh.geometry.boundsTree = new MeshBVH(mesh.geometry);
        mesh.raycast = acceleratedRaycast;
      }
      if (eligible(mesh)) fixed.push(mesh);
      if (shootable(mesh)) bulletSurfaces.push(mesh);
    });
  }
  moving.add(city.core);

  function cast(origin, aim, range, bullets = false) {
    caster.set(origin, aim);
    caster.far = range;
    hits.length = 0;
    caster.intersectObjects(bullets ? bulletSurfaces : fixed, false, hits);
    const first = hits.find(({ object }) => object.visible);
    let best = first;
    let hitRoot = null;
    const inspect = (root) => {
      if (!root?.visible || !root.parent || root.position.distanceToSquared(origin) > (range + 10) ** 2) return;
      if (bullets && (root.userData.actor || root.userData.noBulletMark)) return;
      root.updateMatrixWorld();
      root.traverseVisible((mesh) => {
        if (!(bullets ? shootable(mesh) : eligible(mesh))) return;
        hits.length = 0;
        caster.far = best?.distance ?? range;
        mesh.raycast(caster, hits);
        for (const hit of hits) if (!best || hit.distance < best.distance) {
          best = hit;
          hitRoot = root;
        }
      });
    };
    for (const root of moving) inspect(root);
    if (bullets) for (const root of shotObjects) inspect(root);
    return { hit: best, root: hitRoot };
  }

  return {
    moving, shotObjects,
    shoot(origin, aim, range) {
      const { hit, root } = cast(origin, aim, range, true);
      if (!hit?.face) return null;
      hit.root = root;
      hit.worldNormal = toWorldNormal(hit, hit.face.normal.clone());
      if (hit.worldNormal.dot(aim) > 0) hit.worldNormal.negate();
      return hit;
    },
    pick(origin, aim, range) {
      const { hit, root: dynamic } = cast(origin, aim, range);
      if (!hit || !hit.face || hit.distance <= 0) return null;
      const mesh = hit.object;
      const localNormal = hit.face.normal.clone();
      const surfaceNormal = toWorldNormal(hit, localNormal.clone());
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
          toWorldNormal(hit, surfaceNormal.copy(localNormal));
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
