/** Wall centreline geometry and hosted openings. */
import type { OpeningElement, WallElement } from '../domain/schema';
import { EPS, add, dist, normalize, perp, scale, sub, type Vec2 } from './vec';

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
