/**
 * Shape3D descriptor -> three geometry + mesh transform (three units, Y-up). No React.
 * Geometry is created once per distinct shape (callers memo on `shapeKey`).
 */
import * as THREE from 'three';
import { MM_TO_UNITS, rotationToThreeY, toThree, type Shape3D } from './sceneModel';

export interface BuiltShape {
  geometry: THREE.BufferGeometry;
  position: [number, number, number];
  quaternion: THREE.Quaternion;
  scale: [number, number, number];
}

const Y_UP = new THREE.Vector3(0, 1, 0);
const yRot = (deg: number) => new THREE.Quaternion().setFromAxisAngle(Y_UP, rotationToThreeY(deg));

export const shapeKey = (s: Shape3D): string => JSON.stringify(s);

export function buildShape(s: Shape3D): BuiltShape {
  const k = MM_TO_UNITS;
  switch (s.kind) {
    case 'box':
      // three box axes: X = local length, Y = height (model Z), Z = local depth (model -Y, symmetric).
      return { geometry: new THREE.BoxGeometry(s.size.x * k, s.size.z * k, s.size.y * k), position: toThree(s.center), quaternion: yRot(s.rotationDeg), scale: [1, 1, 1] };
    case 'cylinder': {
      const rx = Math.max(s.radiusXMm, 1) * k;
      const ry = Math.max(s.radiusYMm, 1) * k;
      const [x, y, z] = toThree(s.base);
      return {
        geometry: new THREE.CylinderGeometry(rx, rx, s.heightMm * k, 40),
        position: [x, y + (s.heightMm * k) / 2, z],
        quaternion: yRot(s.rotationDeg),
        scale: [1, 1, ry / rx],
      };
    }
    case 'tube': {
      const a = new THREE.Vector3(...toThree(s.start));
      const b = new THREE.Vector3(...toThree(s.end));
      const dir = b.clone().sub(a);
      const len = dir.length();
      const mid = a.clone().add(b).multiplyScalar(0.5);
      return {
        geometry: new THREE.CylinderGeometry(s.radiusMm * k, s.radiusMm * k, len, 20, 1, false),
        position: [mid.x, mid.y, mid.z],
        quaternion: new THREE.Quaternion().setFromUnitVectors(Y_UP, dir.normalize()),
        scale: [1, 1, 1],
      };
    }
    case 'sphere':
      return { geometry: new THREE.SphereGeometry(s.radiusMm * k, 20, 14), position: toThree(s.center), quaternion: new THREE.Quaternion(), scale: [1, 1, 1] };
    case 'slab': {
      // Shape in model plan (x, y), extruded along local +Z = model Z; rotateX(-90deg) maps
      // (x, y, z) -> (x, z, -y), i.e. exactly `toThree`.
      const shape = new THREE.Shape(s.outline.map((p) => new THREE.Vector2(p.x * k, p.y * k)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(s.topMm - s.bottomMm, 1) * k, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      return { geometry: g, position: [0, s.bottomMm * k, 0], quaternion: new THREE.Quaternion(), scale: [1, 1, 1] };
    }
  }
}
