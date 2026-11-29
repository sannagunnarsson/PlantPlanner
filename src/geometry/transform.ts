/**
 * 2D affine transforms and component instance transforms.
 *
 * Component frame: definition-local origin = footprint centre at base. World transform is
 *   world = T(position) · R(rotationDeg) · M(mirrored)   applied to local XY,
 * where M flips local X (x -> -x). Z is lifted by baseElevationMm.
 */
import type { ComponentDefinition, ComponentElement, PortDef, ZoneDef } from '../domain/schema';
import { cosSinDeg, normalize3, type Vec2, type Vec3 } from './vec';
import { ensureCCW, rectanglePolygon } from './polygon';

/** x' = a·x + c·y + tx ; y' = b·x + d·y + ty */
export interface Transform2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export const identityTransform = (): Transform2D => ({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });
export const translation = (t: Vec2): Transform2D => ({ a: 1, b: 0, c: 0, d: 1, tx: t.x, ty: t.y });
export function rotation(deg: number): Transform2D {
  const { cos, sin } = cosSinDeg(deg);
  return { a: cos, b: sin, c: -sin, d: cos, tx: 0, ty: 0 };
}
/** Mirror across the local Y axis (flips X). */
export const mirrorX = (): Transform2D => ({ a: -1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });

/** compose(outer, inner) = outer ∘ inner (inner applied first). */
export function compose(outer: Transform2D, inner: Transform2D): Transform2D {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    tx: outer.a * inner.tx + outer.c * inner.ty + outer.tx,
    ty: outer.b * inner.tx + outer.d * inner.ty + outer.ty,
  };
}

export const applyToPoint = (m: Transform2D, p: Vec2): Vec2 => ({
  x: m.a * p.x + m.c * p.y + m.tx,
  y: m.b * p.x + m.d * p.y + m.ty,
});

/** Linear part only (no translation). */
export const applyToDirection = (m: Transform2D, v: Vec2): Vec2 => ({
  x: m.a * v.x + m.c * v.y,
  y: m.b * v.x + m.d * v.y,
});

export const determinant = (m: Transform2D): number => m.a * m.d - m.b * m.c;

/** Inverse; throws for singular transforms. */
export function invert(m: Transform2D): Transform2D {
  const det = determinant(m);
  if (det === 0) throw new Error('Transform2D is singular');
  const a = m.d / det;
  const b = -m.b / det;
  const c = -m.c / det;
  const d = m.a / det;
  return { a, b, c, d, tx: -(a * m.tx + c * m.ty), ty: -(b * m.tx + d * m.ty) };
}

/** T(position) · R(rotationDeg) · M(mirrored). */
export function fromPlacement(position: Vec2, rotationDeg: number, mirrored = false): Transform2D {
  const tr = compose(translation(position), rotation(rotationDeg));
  return mirrored ? compose(tr, mirrorX()) : tr;
}

export type ComponentPlacement = Pick<ComponentElement, 'position' | 'rotationDeg' | 'mirrored' | 'baseElevationMm'>;

export const componentTransform = (inst: ComponentPlacement): Transform2D =>
  fromPlacement(inst.position, inst.rotationDeg, inst.mirrored);

export function componentLocalToWorld(inst: ComponentPlacement, local: Vec3): Vec3 {
  const p = applyToPoint(componentTransform(inst), local);
  return { x: p.x, y: p.y, z: local.z + inst.baseElevationMm };
}

/** Transform a local direction (no translation, z unchanged), normalised. */
export function componentDirectionToWorld(inst: ComponentPlacement, dir: Vec3): Vec3 {
  const v = applyToDirection(componentTransform(inst), dir);
  return normalize3({ x: v.x, y: v.y, z: dir.z });
}

/** CCW world footprint rectangle (definition width along local X, depth along local Y). */
export function componentFootprint(inst: ComponentPlacement, def: Pick<ComponentDefinition, 'widthMm' | 'depthMm'>): Vec2[] {
  // Footprint is symmetric about the origin, so mirroring does not change it.
  return rectanglePolygon(inst.position, def.widthMm, def.depthMm, inst.rotationDeg);
}

/** CCW world polygon of a definition zone. */
export function zoneWorldPolygon(inst: ComponentPlacement, zone: ZoneDef): Vec2[] {
  const m = componentTransform(inst);
  const local = rectanglePolygon(zone.center, zone.widthMm, zone.depthMm, 0);
  return ensureCCW(local.map((p) => applyToPoint(m, p)));
}

/** World z-range of a zone. */
export function zoneWorldZRange(inst: ComponentPlacement, zone: ZoneDef): { minZ: number; maxZ: number } {
  return { minZ: inst.baseElevationMm + zone.minZMm, maxZ: inst.baseElevationMm + zone.maxZMm };
}

export interface PortWorld {
  position: Vec3;
  /** Unit outward direction in world. */
  direction: Vec3;
}

/** World position/direction of a port. `_def` is accepted for API symmetry (future parametric ports). */
export function portWorld(inst: ComponentPlacement, _def: ComponentDefinition | undefined, port: PortDef): PortWorld {
  return { position: componentLocalToWorld(inst, port.local), direction: componentDirectionToWorld(inst, port.direction) };
}
