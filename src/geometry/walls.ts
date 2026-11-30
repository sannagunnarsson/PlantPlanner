/** Wall centreline geometry and hosted openings. */
import type { OpeningElement, WallElement } from '../domain/schema';
import { EPS, add, angleDeg, dist, dot, normalize, perp, scale, sub, type Vec2 } from './vec';

type WallGeom = Pick<WallElement, 'start' | 'end' | 'thicknessMm'>;

export const wallLength = (wall: Pick<WallElement, 'start' | 'end'>): number => dist(wall.start, wall.end);

/** Unit direction start -> end; (0,0) for a degenerate wall. */
export const wallDirection = (wall: Pick<WallElement, 'start' | 'end'>): Vec2 => normalize(sub(wall.end, wall.start));

/** Unit left-hand normal (direction rotated 90° CCW). */
export const wallNormal = (wall: Pick<WallElement, 'start' | 'end'>): Vec2 => perp(wallDirection(wall));

/** Point on the centreline at distance `along` mm from start. */
export const pointAlongWall = (wall: Pick<WallElement, 'start' | 'end'>, along: number): Vec2 =>
  add(wall.start, scale(wallDirection(wall), along));

/** CCW rectangle around a centreline segment a-b with the given thickness. */
function bandPolygon(a: Vec2, b: Vec2, n: Vec2, thickness: number): Vec2[] {
  const h = scale(n, thickness / 2);
  return [sub(a, h), sub(b, h), add(b, h), add(a, h)];
}

/** 4-corner CCW outline: [start-right, end-right, end-left, start-left]. Empty for zero-length walls. */
export function wallOutline(wall: WallGeom): Vec2[] {
  if (wallLength(wall) <= EPS) return [];
  return bandPolygon(wall.start, wall.end, wallNormal(wall), wall.thicknessMm);
}

/**
 * Corners of the drawn wall faces. Where walls share an end the faces are mitred: one corner per
 * pair of neighbouring walls, so a closed room gives its true inner and outer corners. Free ends
 * give the two square end corners; collinear neighbours and extreme spikes give none.
 */
export function wallFaceCorners(walls: ReadonlyArray<WallGeom & { id: string }>): Array<{ point: Vec2; wallIds: string[] }> {
  interface End { id: string; p: Vec2; dir: Vec2; half: number }
  const joints = new Map<string, End[]>();
  for (const w of walls) {
    if (wallLength(w) <= EPS) continue;
    const d = wallDirection(w);
    for (const [p, dir] of [[w.start, d], [w.end, scale(d, -1)]] as const) {
      const key = `${Math.round(p.x * 100)}:${Math.round(p.y * 100)}`;
      joints.set(key, [...(joints.get(key) ?? []), { id: w.id, p, dir, half: w.thicknessMm / 2 }]);
    }
  }
  const out: Array<{ point: Vec2; wallIds: string[] }> = [];
  for (const ends of joints.values()) {
    if (ends.length === 1) {
      const e = ends[0]!;
      for (const side of [1, -1]) out.push({ point: add(e.p, scale(perp(e.dir), side * e.half)), wallIds: [e.id] });
      continue;
    }
    ends.sort((a, b) => angleDeg(a.dir) - angleDeg(b.dir));
    ends.forEach((a, i) => {
      // Left face of `a` meets the right face of the next wall counter-clockwise.
      const b = ends[(i + 1) % ends.length]!;
      const cross = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
      if (Math.abs(cross) < 1e-6) return;
      const cos = dot(a.dir, b.dir);
      const along = (b.half + a.half * cos) / cross;
      const off = add(scale(a.dir, along), scale(perp(a.dir), a.half));
      if (Math.hypot(off.x, off.y) <= 4 * Math.max(a.half, b.half)) out.push({ point: add(a.p, off), wallIds: [a.id, b.id] });
    });
  }
  return out;
}

/**
 * Drawing-only fills for the outer notch left where two butt-ended walls meet at an angle:
 * [joint, face corner of a, mitred corner, face corner of b].
 */
export function wallJointFills(walls: ReadonlyArray<WallGeom & { id: string }>): Array<{ polygon: Vec2[]; wallId: string }> {
  const joints = new Map<string, Array<{ id: string; p: Vec2; dir: Vec2; half: number }>>();
  for (const w of walls) {
    if (wallLength(w) <= EPS) continue;
    const d = wallDirection(w);
    for (const [p, dir] of [[w.start, d], [w.end, scale(d, -1)]] as const) {
      const key = `${Math.round(p.x * 100)}:${Math.round(p.y * 100)}`;
      joints.set(key, [...(joints.get(key) ?? []), { id: w.id, p, dir, half: w.thicknessMm / 2 }]);
    }
  }
  const out: Array<{ polygon: Vec2[]; wallId: string }> = [];
  for (const ends of joints.values()) {
    if (ends.length < 2) continue;
    ends.sort((a, b) => angleDeg(a.dir) - angleDeg(b.dir));
    ends.forEach((a, i) => {
      const b = ends[(i + 1) % ends.length]!;
      const cross = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
      if (cross >= -1e-6) return; // only the reflex (outer) side of a corner has a notch
      const along = (b.half + a.half * dot(a.dir, b.dir)) / cross;
      const off = add(scale(a.dir, along), scale(perp(a.dir), a.half));
      if (Math.hypot(off.x, off.y) > 4 * Math.max(a.half, b.half)) return;
      out.push({ wallId: a.id, polygon: [a.p, add(a.p, scale(perp(a.dir), a.half)), add(a.p, off), sub(b.p, scale(perp(b.dir), b.half))] });
    });
  }
  return out;
}

export interface OpeningWorld {
  center: Vec2;
  /** Centreline point at the opening's start (towards wall start). */
  start: Vec2;
  /** Centreline point at the opening's end (towards wall end). */
  end: Vec2;
  /** Unit wall direction. */
  direction: Vec2;
  /** CCW cut polygon through the full wall thickness. */
  polygon: Vec2[];
}

export function openingWorld(
  opening: Pick<OpeningElement, 'offsetAlongMm' | 'widthMm'>,
  wall: WallGeom,
): OpeningWorld {
  const d = wallDirection(wall);
  const center = add(wall.start, scale(d, opening.offsetAlongMm));
  const half = scale(d, opening.widthMm / 2);
  const start = sub(center, half);
  const end = add(center, half);
  return { center, start, end, direction: d, polygon: bandPolygon(start, end, perp(d), wall.thicknessMm) };
}

export type OpeningFitReason =
  | 'wrong-host'
  | 'degenerate-wall'
  | 'wider-than-wall'
  | 'before-start'
  | 'beyond-end'
  | 'exceeds-wall-height';

export type OpeningFit = { ok: true } | { ok: false; reason: OpeningFitReason };

/** Check that an opening fits on its host wall (length and height). Reason codes are i18n keys suffixes. */
export function validateOpeningOnWall(
  opening: Pick<OpeningElement, 'hostWallId' | 'offsetAlongMm' | 'widthMm' | 'heightMm' | 'sillHeightMm'>,
  wall: Pick<WallElement, 'id' | 'start' | 'end' | 'thicknessMm' | 'heightMm'>,
): OpeningFit {
  if (opening.hostWallId !== wall.id) return { ok: false, reason: 'wrong-host' };
  const L = wallLength(wall);
  if (L <= EPS) return { ok: false, reason: 'degenerate-wall' };
  if (opening.widthMm > L + EPS) return { ok: false, reason: 'wider-than-wall' };
  if (opening.offsetAlongMm - opening.widthMm / 2 < -EPS) return { ok: false, reason: 'before-start' };
  if (opening.offsetAlongMm + opening.widthMm / 2 > L + EPS) return { ok: false, reason: 'beyond-end' };
  if (opening.sillHeightMm + opening.heightMm > wall.heightMm + EPS) return { ok: false, reason: 'exceeds-wall-height' };
  return { ok: true };
}
