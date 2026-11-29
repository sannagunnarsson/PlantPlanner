/**
 * Simple-polygon utilities. A polygon is an implicit closed ring of vertices (last vertex is
 * NOT repeated). Positive signed area = counter-clockwise (Y-up world).
 */
import { EPS, add, cross, dist, rotate, scale, sub, normalize, vecNearlyEqual, type Vec2 } from './vec';
import { distancePointSegment, lineLineIntersection, segmentIntersection } from './segment';

export type Polygon = readonly Vec2[];

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Vertex i with wrap-around (supports negative i). */
export function vertexAt(poly: Polygon, i: number): Vec2 {
  const n = poly.length;
  return poly[((i % n) + n) % n]!;
}

/** Shoelace signed area; > 0 for CCW. */
export function signedArea(poly: Polygon): number {
  let s = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) s += cross(poly[i]!, vertexAt(poly, i + 1));
  return s / 2;
}

export const area = (poly: Polygon): number => Math.abs(signedArea(poly));

export function perimeter(poly: Polygon): number {
  let p = 0;
  for (let i = 0; i < poly.length; i++) p += dist(poly[i]!, vertexAt(poly, i + 1));
  return p;
}

/** Area centroid. Falls back to vertex average for degenerate (zero-area) polygons. */
export function centroid(poly: Polygon): Vec2 {
  const n = poly.length;
  if (n === 0) return { x: 0, y: 0 };
  // Translate to first vertex for numerical stability with large coordinates.
  const o = poly[0]!;
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const p = sub(poly[i]!, o);
    const q = sub(vertexAt(poly, i + 1), o);
    const c = cross(p, q);
    a += c;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  }
  if (Math.abs(a) <= EPS) {
    let sx = 0;
    let sy = 0;
    for (const p of poly) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / n, y: sy / n };
  }
  return { x: o.x + cx / (3 * a), y: o.y + cy / (3 * a) };
}

export const isClockwise = (poly: Polygon): boolean => signedArea(poly) < 0;

/** Returns a CCW copy (reversed if clockwise). */
export function ensureCCW(poly: Polygon): Vec2[] {
  const copy = poly.map((p) => ({ x: p.x, y: p.y }));
  return isClockwise(poly) ? copy.reverse() : copy;
}

export type PointPolygonRelation = 'inside' | 'outside' | 'boundary';

/** Classify point relative to polygon; boundary within `eps` mm. Works for concave polygons. */
export function pointPolygonRelation(p: Vec2, poly: Polygon, eps: number = EPS): PointPolygonRelation {
  const n = poly.length;
  if (n < 3) return 'outside';
  for (let i = 0; i < n; i++) {
    if (distancePointSegment(p, poly[i]!, vertexAt(poly, i + 1)) <= eps) return 'boundary';
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y) {
      const x = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < x) inside = !inside;
    }
  }
  return inside ? 'inside' : 'outside';
}

/** Point-in-polygon (even-odd). Points on the boundary count as inside unless `includeBoundary` is false. */
export function pointInPolygon(p: Vec2, poly: Polygon, includeBoundary = true): boolean {
  const r = pointPolygonRelation(p, poly);
  return r === 'inside' || (includeBoundary && r === 'boundary');
}

/**
 * True if any two non-adjacent edges intersect, or adjacent edges overlap/fold back.
 * O(n²); fine for room/footprint sized polygons.
 */
export function isSelfIntersecting(poly: Polygon): boolean {
  const n = poly.length;
  if (n < 4) {
    if (n === 3) return Math.abs(signedArea(poly)) <= EPS;
    return false;
  }
  for (let i = 0; i < n; i++) {
    const a1 = poly[i]!;
    const a2 = vertexAt(poly, i + 1);
    for (let j = i + 1; j < n; j++) {
      const b1 = poly[j]!;
      const b2 = vertexAt(poly, j + 1);
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      const r = segmentIntersection(a1, a2, b1, b2);
      if (adjacent) {
        if (r.kind === 'overlap') return true;
        continue;
      }
      if (r.kind === 'point' || r.kind === 'overlap') return true;
    }
  }
  return false;
}

export function boundingBox(points: readonly Vec2[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Remove consecutive duplicate vertices (including last == first). */
export function dedupePolygon(poly: Polygon, eps: number = EPS): Vec2[] {
  const out: Vec2[] = [];
  for (const p of poly) {
    const last = out[out.length - 1];
    if (!last || !vecNearlyEqual(last, p, eps)) out.push({ x: p.x, y: p.y });
  }
  while (out.length > 1 && vecNearlyEqual(out[0]!, out[out.length - 1]!, eps)) out.pop();
  return out;
}

/**
 * Miter offset of a simple polygon. `distance` > 0 grows the polygon outward, < 0 shrinks it.
 * Orientation of the input does not matter; the result is CCW.
 *
 * Limits (documented, not handled):
 * - No miter limit: very sharp vertices produce long spikes.
 * - Inward offsets larger than the local feature size produce self-intersecting/inverted output;
 *   callers should check `isSelfIntersecting` or the sign of `signedArea` on the result.
 * - Collinear consecutive edges are handled (vertex is offset along the shared normal).
 * - Holes are not supported.
 */
export function offsetPolygon(poly: Polygon, distance: number): Vec2[] {
  const p = ensureCCW(dedupePolygon(poly));
  const n = p.length;
  if (n < 3 || distance === 0) return p;
  // For CCW, outward normal of edge direction d is the right-hand perpendicular (d.y, -d.x).
  const outward = (a: Vec2, b: Vec2): Vec2 => {
    const d = normalize(sub(b, a));
    return { x: d.y, y: -d.x };
  };
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = vertexAt(p, i - 1);
    const cur = p[i]!;
    const next = vertexAt(p, i + 1);
    const n1 = outward(prev, cur);
    const n2 = outward(cur, next);
    const a1 = add(prev, scale(n1, distance));
    const a2 = add(cur, scale(n1, distance));
    const b1 = add(cur, scale(n2, distance));
    const b2 = add(next, scale(n2, distance));
    const hit = lineLineIntersection(a1, a2, b1, b2);
    out.push(hit ? hit.point : add(cur, scale(n1, distance)));
  }
  return out;
}

/** CCW rectangle from centre, size (width along local X, height along local Y) and rotation. */
export function rectanglePolygon(center: Vec2, width: number, height: number, rotationDeg = 0): Vec2[] {
  const hw = width / 2;
  const hh = height / 2;
  const local: Vec2[] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];
  return local.map((v) => add(center, rotate(v, rotationDeg)));
}

/** Edges of a polygon as [start, end] pairs. */
export function polygonEdges(poly: Polygon): Array<[Vec2, Vec2]> {
  return poly.map((p, i) => [p, vertexAt(poly, i + 1)] as [Vec2, Vec2]);
}
