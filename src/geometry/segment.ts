/**
 * Segment and line primitives: intersections, projections, trim/extend.
 * Parameters t (on segment A, a1->a2) and u (on segment B, b1->b2) are in [0, 1] on the segment.
 */
import { EPS, add, cross, dist, dot, lenSq, lerp, scale, sub, type Vec2 } from './vec';

export interface Segment {
  a: Vec2;
  b: Vec2;
}

export type SegmentIntersection =
  | { kind: 'none' }
  /** Distinct parallel lines. */
  | { kind: 'parallel' }
  /** Single intersection point (includes collinear segments touching at exactly one end). */
  | { kind: 'point'; point: Vec2; t: number; u: number }
  /** Collinear with a shared stretch. tStart <= tEnd are parameters on segment A. */
  | { kind: 'overlap'; start: Vec2; end: Vec2; tStart: number; tEnd: number }
  /** On the same infinite line but not touching. */
  | { kind: 'collinear-disjoint' };

/** Parameter tolerance scaled so that it corresponds to ~EPS mm on the segment. */
const paramEps = (segLen: number): number => (segLen > EPS ? EPS / segLen : EPS);

/**
 * Segment–segment intersection with parallel/collinear handling.
 * Endpoint contact counts as an intersection (t or u at 0/1).
 */
export function segmentIntersection(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): SegmentIntersection {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const qp = sub(b1, a1);
  const denom = cross(r, s);
  const lr = Math.sqrt(lenSq(r));
  const ls = Math.sqrt(lenSq(s));
  const te = paramEps(lr);
  const ue = paramEps(ls);

  if (Math.abs(denom) <= EPS * Math.max(1, lr * ls)) {
    // Parallel: check collinearity via distance of b1 from line A.
    const lineDist = lr > EPS ? Math.abs(cross(r, qp)) / lr : dist(a1, b1);
    if (lineDist > EPS) return { kind: 'parallel' };
    if (lr <= EPS) {
      // Degenerate A (a point) on B's line.
      const u = ls > EPS ? dot(sub(a1, b1), s) / lenSq(s) : 0;
      if (u >= -ue && u <= 1 + ue) return { kind: 'point', point: a1, t: 0, u: clamp01(u) };
      return { kind: 'collinear-disjoint' };
    }
    const rr = lenSq(r);
    const t0 = dot(qp, r) / rr;
    const t1 = dot(sub(b2, a1), r) / rr;
    const lo = Math.max(0, Math.min(t0, t1));
    const hi = Math.min(1, Math.max(t0, t1));
    if (hi < lo - te) return { kind: 'collinear-disjoint' };
    if (hi - lo <= te) {
      const t = clamp01((lo + hi) / 2);
      const p = lerp(a1, a2, t);
      const u = ls > EPS ? clamp01(dot(sub(p, b1), s) / lenSq(s)) : 0;
      return { kind: 'point', point: p, t, u };
    }
    return { kind: 'overlap', start: lerp(a1, a2, lo), end: lerp(a1, a2, hi), tStart: lo, tEnd: hi };
  }

  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  if (t < -te || t > 1 + te || u < -ue || u > 1 + ue) return { kind: 'none' };
  const tc = clamp01(t);
  return { kind: 'point', point: lerp(a1, a2, tc), t: tc, u: clamp01(u) };
}

/** True if the segments share at least one point. */
export function segmentsIntersect(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): boolean {
  const r = segmentIntersection(a1, a2, b1, b2);
  return r.kind === 'point' || r.kind === 'overlap';
}

/**
 * Infinite line–line intersection (lines through a1,a2 and b1,b2).
 * t/u are unbounded parameters. Returns null for parallel or degenerate lines.
 */
export function lineLineIntersection(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
): { point: Vec2; t: number; u: number } | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const denom = cross(r, s);
  const lr = Math.sqrt(lenSq(r));
  const ls = Math.sqrt(lenSq(s));
  if (lr <= EPS || ls <= EPS) return null;
  if (Math.abs(denom) <= EPS * lr * ls) return null;
  const qp = sub(b1, a1);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  return { point: add(a1, scale(r, t)), t, u };
}

/** Closest point on segment a-b to p, with clamped parameter t in [0,1]. */
export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number } {
  const ab = sub(b, a);
  const l2 = lenSq(ab);
  if (l2 <= EPS * EPS) return { point: { x: a.x, y: a.y }, t: 0 };
  const t = clamp01(dot(sub(p, a), ab) / l2);
  return { point: lerp(a, b, t), t };
}

export function distancePointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  return dist(p, closestPointOnSegment(p, a, b).point);
}

/**
 * Perpendicular foot of p on the infinite line through a-b. `t` is unbounded
 * (0 at a, 1 at b). Returns null if a == b.
 */
export function perpendicularFoot(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number } | null {
  const ab = sub(b, a);
  const l2 = lenSq(ab);
  if (l2 <= EPS * EPS) return null;
  const t = dot(sub(p, a), ab) / l2;
  return { point: lerp(a, b, t), t };
}

/** Minimum distance between two segments. */
export function segmentSegmentDistance(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    distancePointSegment(a1, b1, b2),
    distancePointSegment(a2, b1, b2),
    distancePointSegment(b1, a1, a2),
    distancePointSegment(b2, a1, a2),
  );
}

/**
 * Extend `seg` so that it reaches the line of `boundary`. The endpoint on the side of the
 * intersection is moved. Returns null if parallel, if the segment already reaches/crosses the
 * boundary line (0 <= t <= 1), or if the hit misses the boundary segment (unless
 * `boundaryInfinite` is true).
 */
export function extendToBoundary(seg: Segment, boundary: Segment, boundaryInfinite = false): Segment | null {
  const hit = lineLineIntersection(seg.a, seg.b, boundary.a, boundary.b);
  if (!hit) return null;
  const te = paramEps(dist(seg.a, seg.b));
  const ue = paramEps(dist(boundary.a, boundary.b));
  if (!boundaryInfinite && (hit.u < -ue || hit.u > 1 + ue)) return null;
  if (hit.t > 1 + te) return { a: seg.a, b: hit.point };
  if (hit.t < -te) return { a: hit.point, b: seg.b };
  return null;
}

/**
 * Trim `seg` at its crossing with `cutter`, removing the part on the side of `pick`
 * (AutoCAD-style: you pick the piece to remove). Returns null if they do not cross strictly
 * inside `seg`. If `cutterInfinite`, the cutter is treated as an infinite line.
 */
export function trimAtCutter(seg: Segment, cutter: Segment, pick: Vec2, cutterInfinite = false): Segment | null {
  const hit = lineLineIntersection(seg.a, seg.b, cutter.a, cutter.b);
  if (!hit) return null;
  const te = paramEps(dist(seg.a, seg.b));
  const ue = paramEps(dist(cutter.a, cutter.b));
  if (hit.t <= te || hit.t >= 1 - te) return null;
  if (!cutterInfinite && (hit.u < -ue || hit.u > 1 + ue)) return null;
  const pickFoot = perpendicularFoot(pick, seg.a, seg.b);
  const pickT = pickFoot ? pickFoot.t : 0;
  return pickT < hit.t ? { a: hit.point, b: seg.b } : { a: seg.a, b: hit.point };
}

/**
 * Corner trim/extend (fillet with radius 0): move the endpoint of each segment nearest to the
 * intersection of their infinite lines onto that intersection. Returns null if parallel.
 */
export function trimExtendCorner(s1: Segment, s2: Segment): [Segment, Segment] | null {
  const hit = lineLineIntersection(s1.a, s1.b, s2.a, s2.b);
  if (!hit) return null;
  const p = hit.point;
  const fix = (s: Segment): Segment =>
    dist(s.a, p) < dist(s.b, p) ? { a: p, b: s.b } : { a: s.a, b: p };
  return [fix(s1), fix(s2)];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
