/** Pure measurement and dimension math (no React, no store). mm / degrees CCW / Y-up. */
import { angleBetweenDeg, angleDeg, area, dist, perimeter, sub, normalize, perp, dot, type Vec2 } from '@/geometry';
import type { DimensionElement } from '@/domain/schema';

export interface DistanceResult { length: number; dx: number; dy: number; angleDeg: number }
export function measureDistance(a: Vec2, b: Vec2): DistanceResult {
  const d = sub(b, a);
  return { length: dist(a, b), dx: d.x, dy: d.y, angleDeg: angleDeg(d) };
}

/** Interior angle at `vertex` between the rays to a and b, in [0, 180]. Null if a ray has zero length. */
export function measureAngle(vertex: Vec2, a: Vec2, b: Vec2): number | null {
  const va = sub(a, vertex);
  const vb = sub(b, vertex);
  if (Math.hypot(va.x, va.y) === 0 || Math.hypot(vb.x, vb.y) === 0) return null;
  return Math.abs(angleBetweenDeg(va, vb));
}

export interface AreaResult { areaMm2: number; perimeterMm: number }
/** Area (mm2) and closed perimeter (mm) of a polygon. Null with fewer than 3 points. */
export function measureArea(pts: readonly Vec2[]): AreaResult | null {
  if (pts.length < 3) return null;
  return { areaMm2: area(pts), perimeterMm: perimeter(pts) };
}

export interface RadiusResult { radius: number; diameter: number; circumference: number; areaMm2: number }
export function measureRadius(centre: Vec2, p: Vec2): RadiusResult {
  const r = dist(centre, p);
  return { radius: r, diameter: 2 * r, circumference: 2 * Math.PI * r, areaMm2: Math.PI * r * r };
}

/**
 * Signed offset of a dimension line from segment a-b for a cursor position: positive on the
 * left of a->b (matches dimensionGeom, whose normal is perp(b - a)). Zero-length segments give 0.
 */
export function dimensionOffsetFromCursor(a: Vec2, b: Vec2, cursor: Vec2): number {
  const d = normalize(sub(b, a));
  if (d.x === 0 && d.y === 0) return 0;
  return dot(sub(cursor, a), perp(d));
}

/** Sign of the offset side for a typed (unsigned) distance, taken from the cursor side. */
export function applyTypedOffset(a: Vec2, b: Vec2, cursor: Vec2, typedMm: number): number {
  const s = Math.sign(dimensionOffsetFromCursor(a, b, cursor)) || 1;
  return s * Math.abs(typedMm);
}

export type DimensionDraft = Pick<DimensionElement, 'a' | 'b' | 'offsetMm'>;
export function makeDimensionDraft(a: Vec2, b: Vec2, offsetMm: number): DimensionDraft | null {
  if (dist(a, b) < 1e-6) return null;
  return { a: { ...a }, b: { ...b }, offsetMm };
}
