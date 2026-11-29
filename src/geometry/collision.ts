/**
 * Collision tests.
 *
 * Definition used throughout: TOUCHING IS NOT OVERLAPPING. Shapes that only share boundary
 * (an edge, part of an edge, or a vertex) within EPS do not overlap; overlap requires a
 * shared interior region with positive area (in 3D: positive volume).
 */
import { EPS, dot, len, normalize, perp, scale, add, sub, midpoint, type Vec2 } from './vec';
import { ensureCCW, pointPolygonRelation, polygonEdges, rectanglePolygon, type Polygon } from './polygon';
import { distancePointSegment, segmentIntersection, segmentsIntersect } from './segment';

export type SatResult =
  | { overlapping: false; depth: 0 }
  /** `axis` is the unit separation axis; moving `b` by axis*depth separates the shapes. */
  | { overlapping: true; depth: number; axis: Vec2 };

function project(poly: Polygon, axis: Vec2): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = dot(p, axis);
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

/** Separating-axis test for two CONVEX polygons (any orientation). Returns minimum penetration. */
export function satOverlap(a: Polygon, b: Polygon): SatResult {
  if (a.length < 3 || b.length < 3) return { overlapping: false, depth: 0 };
  let bestDepth = Infinity;
  let bestAxis: Vec2 = { x: 1, y: 0 };
  for (const poly of [a, b]) {
    for (const [p, q] of polygonEdges(poly)) {
      const e = sub(q, p);
      if (len(e) <= EPS) continue;
      const axis = normalize(perp(e));
      const [amin, amax] = project(a, axis);
      const [bmin, bmax] = project(b, axis);
      const overlap = Math.min(amax, bmax) - Math.max(amin, bmin);
      if (overlap <= EPS) return { overlapping: false, depth: 0 };
      if (overlap < bestDepth) {
        bestDepth = overlap;
        // Orient axis from a towards b.
        const aC = (amin + amax) / 2;
        const bC = (bmin + bmax) / 2;
        bestAxis = bC >= aC ? axis : scale(axis, -1);
      }
    }
  }
  return { overlapping: true, depth: bestDepth, axis: bestAxis };
}

/** Nudge distance (mm) used to probe the interior side of boundary contacts. */
const PROBE_MM = 1e-3;

/**
 * True if some piece of P's boundary passes through Q's interior, or lies on Q's boundary
 * with both interiors on the same side.
 */
function boundaryEntersInterior(p: Vec2[], q: Vec2[]): boolean {
  const qEdges = polygonEdges(q);
  for (const [a, b] of polygonEdges(p)) {
    const ab = sub(b, a);
    const l = len(ab);
    if (l <= EPS) continue;
    // Split edge at every contact with Q's edges.
    const ts: number[] = [0, 1];
    for (const [c, d] of qEdges) {
      const r = segmentIntersection(a, b, c, d);
      if (r.kind === 'point') ts.push(r.t);
      else if (r.kind === 'overlap') ts.push(r.tStart, r.tEnd);
    }
    ts.sort((x, y) => x - y);
    const inward = scale(perp(scale(ab, 1 / l)), PROBE_MM); // CCW => interior on the left
    for (let i = 0; i + 1 < ts.length; i++) {
      const t0 = ts[i]!;
      const t1 = ts[i + 1]!;
      if ((t1 - t0) * l <= EPS) continue;
      const m = midpoint(add(a, scale(ab, t0)), add(a, scale(ab, t1)));
      const rel = pointPolygonRelation(m, q);
      if (rel === 'inside') return true;
      if (rel === 'boundary' && pointPolygonRelation(add(m, inward), q, PROBE_MM / 10) === 'inside') return true;
    }
  }
  return false;
}

/**
 * Overlap test for general simple polygons (concave allowed), without triangulation:
 * edge splitting + containment probing. Touching = not overlapping.
 */
export function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const pa = ensureCCW(a);
  const pb = ensureCCW(b);
  return boundaryEntersInterior(pa, pb) || boundaryEntersInterior(pb, pa);
}

/** Minimum distance between polygon regions; 0 if they overlap or touch. */
export function polygonDistance(a: Polygon, b: Polygon): number {
  if (a.length === 0 || b.length === 0) return Infinity;
  const ea = polygonEdges(a);
  const eb = polygonEdges(b);
  for (const [p, q] of ea) for (const [r, s] of eb) if (segmentsIntersect(p, q, r, s)) return 0;
  if (a.length >= 3 && pointPolygonRelation(b[0]!, a) !== 'outside') return 0;
  if (b.length >= 3 && pointPolygonRelation(a[0]!, b) !== 'outside') return 0;
  let best = Infinity;
  for (const p of a) for (const [r, s] of eb) best = Math.min(best, distancePointSegment(p, r, s));
  for (const p of b) for (const [r, s] of ea) best = Math.min(best, distancePointSegment(p, r, s));
  return best;
}

/** Vertical prism: plan footprint extruded between minZ and maxZ (mm). */
export interface Prism {
  footprint: Polygon;
  minZ: number;
  maxZ: number;
}

/** Oriented box as a prism. */
export function orientedBoxPrism(
  center: Vec2,
  widthMm: number,
  depthMm: number,
  rotationDeg: number,
  minZ: number,
  maxZ: number,
): Prism {
  return { footprint: rectanglePolygon(center, widthMm, depthMm, rotationDeg), minZ, maxZ };
}

/** True if z-ranges share positive thickness (> EPS). */
export const zRangesOverlap = (a: Prism, b: Prism): boolean => Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ) > EPS;

/** 3D overlap of prisms (oriented boxes included). Face/edge contact is not overlap. */
export function prismsOverlap(a: Prism, b: Prism): boolean {
  return zRangesOverlap(a, b) && polygonsOverlap(a.footprint, b.footprint);
}
