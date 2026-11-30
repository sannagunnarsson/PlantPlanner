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

export type ComponentPlacement = Pick<ComponentElement, 'position' | 'rotationDeg' | 'mirrored' | 'baseElevationMm'> & {
  sizeOverride?: ComponentElement['sizeOverride'];
};

type DefSize = Pick<ComponentDefinition, 'widthMm' | 'depthMm'> & { heightMm?: number };
export interface ComponentSize { widthMm: number; depthMm: number; heightMm: number }

/**
 * THE effective size of a component instance: its `sizeOverride` when set, else the definition's
 * size. Every footprint / 3D / analysis / export / optimiser consumer reads size through this.
 */
export function effectiveComponentSize(inst: Pick<ComponentPlacement, 'sizeOverride'>, def: DefSize): ComponentSize {
  const o = inst.sizeOverride;
  if (o) return { widthMm: o.widthMm, depthMm: o.depthMm, heightMm: o.heightMm };
  return { widthMm: def.widthMm, depthMm: def.depthMm, heightMm: def.heightMm ?? 0 };
}

/**
 * Definition-local point adapted to a resized instance. Rule (per axis): a coordinate inside the
 * definition body scales proportionally (a port on a face stays on that face); one outside keeps
 * its distance to the nearest face (clearance zones keep their absolute depth). Z uses [0, height].
 */
function adaptAxis(v: number, half: number, newHalf: number): number {
  if (half <= 0 || half === newHalf) return v;
  if (Math.abs(v) <= half + 1e-9) return (v * newHalf) / half;
  return Math.sign(v) * (Math.abs(v) - half + newHalf);
}
function adaptZ(z: number, h: number, nh: number): number {
  if (h <= 0 || h === nh || z < 0) return z;
  return z <= h + 1e-9 ? (z * nh) / h : z - h + nh;
}

/** Local point of a definition, moved for the instance's size override (identity without one). */
export function adaptLocalToSize(inst: Pick<ComponentPlacement, 'sizeOverride'>, def: DefSize | undefined, local: Vec3): Vec3 {
  const o = inst.sizeOverride;
  if (!o || !def) return local;
  return {
    x: adaptAxis(local.x, def.widthMm / 2, o.widthMm / 2),
    y: adaptAxis(local.y, def.depthMm / 2, o.depthMm / 2),
    z: def.heightMm === undefined ? local.z : adaptZ(local.z, def.heightMm, o.heightMm),
  };
}

/** Zone rectangle (local) adapted to the instance size: extents scale along axes where the zone centre lies within the body. */
function adaptZone(inst: Pick<ComponentPlacement, 'sizeOverride'>, def: DefSize | undefined, zone: ZoneDef): { center: Vec2; widthMm: number; depthMm: number; minZMm: number; maxZMm: number } {
  const o = inst.sizeOverride;
  if (!o || !def) return zone;
  const c = adaptLocalToSize(inst, def, { x: zone.center.x, y: zone.center.y, z: 0 });
  const inX = Math.abs(zone.center.x) <= def.widthMm / 2;
  const inY = Math.abs(zone.center.y) <= def.depthMm / 2;
  const h = def.heightMm;
  return {
    center: { x: c.x, y: c.y },
    widthMm: inX ? (zone.widthMm * o.widthMm) / def.widthMm : zone.widthMm,
    depthMm: inY ? (zone.depthMm * o.depthMm) / def.depthMm : zone.depthMm,
    minZMm: h === undefined ? zone.minZMm : adaptZ(zone.minZMm, h, o.heightMm),
    maxZMm: h === undefined ? zone.maxZMm : adaptZ(zone.maxZMm, h, o.heightMm),
  };
}

export const componentTransform = (inst: ComponentPlacement): Transform2D =>
  fromPlacement(inst.position, inst.rotationDeg, inst.mirrored);

/** Local -> world. Pass `def` so a size override moves the point (ports, zone centres). */
export function componentLocalToWorld(inst: ComponentPlacement, local: Vec3, def?: DefSize): Vec3 {
  const l = adaptLocalToSize(inst, def, local);
  const p = applyToPoint(componentTransform(inst), l);
  return { x: p.x, y: p.y, z: l.z + inst.baseElevationMm };
}

/** Transform a local direction (no translation, z unchanged), normalised. */
export function componentDirectionToWorld(inst: ComponentPlacement, dir: Vec3): Vec3 {
  const v = applyToDirection(componentTransform(inst), dir);
  return normalize3({ x: v.x, y: v.y, z: dir.z });
}

/** CCW world footprint rectangle (effective width along local X, depth along local Y). */
export function componentFootprint(inst: ComponentPlacement, def: DefSize): Vec2[] {
  // Footprint is symmetric about the origin, so mirroring does not change it.
  const s = effectiveComponentSize(inst, def);
  return rectanglePolygon(inst.position, s.widthMm, s.depthMm, inst.rotationDeg);
}

/** CCW world polygon of a definition zone (adapted to the instance size when `def` is given). */
export function zoneWorldPolygon(inst: ComponentPlacement, zone: ZoneDef, def?: DefSize): Vec2[] {
  const m = componentTransform(inst);
  const z = adaptZone(inst, def, zone);
  const local = rectanglePolygon(z.center, z.widthMm, z.depthMm, 0);
  return ensureCCW(local.map((p) => applyToPoint(m, p)));
}

/** World z-range of a zone. */
export function zoneWorldZRange(inst: ComponentPlacement, zone: ZoneDef, def?: DefSize): { minZ: number; maxZ: number } {
  const z = adaptZone(inst, def, zone);
  return { minZ: inst.baseElevationMm + z.minZMm, maxZ: inst.baseElevationMm + z.maxZMm };
}

/** Local zone rectangle of an instance (centre + size, adapted to the size override). */
export function zoneLocalRect(inst: ComponentPlacement, zone: ZoneDef, def?: DefSize): { center: Vec2; widthMm: number; depthMm: number } {
  const z = adaptZone(inst, def, zone);
  return { center: z.center, widthMm: z.widthMm, depthMm: z.depthMm };
}

export interface PortWorld {
  position: Vec3;
  /** Unit outward direction in world. */
  direction: Vec3;
}

/** World position/direction of a port (moved with the instance's size override, see adaptLocalToSize). */
export function portWorld(inst: ComponentPlacement, def: ComponentDefinition | undefined, port: PortDef): PortWorld {
  return { position: componentLocalToWorld(inst, port.local, def), direction: componentDirectionToWorld(inst, port.direction) };
}
