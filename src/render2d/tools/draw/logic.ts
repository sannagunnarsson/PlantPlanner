/** Pure element builders for the drawing tools (no React, no store). mm / degrees CCW / Y-up. */
import type {
  ComponentDefinition, ComponentElement, Element, Id, ObstacleElement, OpeningElement, RoomElement, WallElement,
} from '@/domain/schema';
import {
  EPS, add, area, dedupePolygon, dot, ensureCCW, isSelfIntersecting, normalizeAngleDeg, rotate, scale, sub,
  roundMm, roundVec, validateOpeningOnWall, nextDoorSwing, vecNearlyEqual, wallDirection, wallLength, closestPointOnSegment, dist, type OpeningFitReason, type Vec2,
} from '@/geometry';
import { newId } from '@/commands/elements';

/** Copy a point, rounded to 0.001 mm (float noise from snapping/trig never reaches the model). */
const copy = (p: Vec2): Vec2 => roundVec(p);

// ---- point chain (walls, rooms) ---------------------------------------------------------------

/** Append a point unless it coincides with the last one. Returns a new array. */
export function pushPoint(points: readonly Vec2[], p: Vec2): Vec2[] {
  const last = points[points.length - 1];
  if (last && vecNearlyEqual(last, p, 1e-6)) return [...points];
  return [...points, copy(p)];
}

export interface WallOptions {
  thicknessMm: number;
  heightMm: number;
  levelId: Id;
  layerId: Id;
  baseElevationMm?: number;
}

/**
 * Walls along a chain of centreline points. Consecutive walls share exact endpoint values;
 * a closed chain adds a last wall back to the first point. Zero-length segments are skipped.
 */
export function buildWallChain(points: readonly Vec2[], closed: boolean, o: WallOptions): WallElement[] {
  const pts = points.map(copy);
  const segs: Array<[Vec2, Vec2]> = [];
  for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i]!, pts[i + 1]!]);
  if (closed && pts.length >= 3 && !vecNearlyEqual(pts[0]!, pts[pts.length - 1]!)) segs.push([pts[pts.length - 1]!, pts[0]!]);
  return segs
    .filter(([a, b]) => dist(a, b) > EPS)
    .map(([a, b]) => ({
      id: newId('wall'),
      type: 'wall' as const,
      name: '',
      levelId: o.levelId,
      layerId: o.layerId,
      phase: 'existing' as const,
      alternativeIds: [],
      locked: false,
      hidden: false,
      notes: '',
      start: copy(a),
      end: copy(b),
      thicknessMm: o.thicknessMm,
      heightMm: o.heightMm,
      baseElevationMm: o.baseElevationMm ?? 0,
      material: '',
    }));
}

// ---- rooms ------------------------------------------------------------------------------------

export type RoomOutlineCheck =
  | { ok: true; outline: Vec2[] }
  | { ok: false; reason: 'too-few' | 'self-intersecting' | 'zero-area' };

/** Validate a drawn room outline (drops a repeated closing point and duplicates; CCW result). */
export function checkRoomOutline(points: readonly Vec2[]): RoomOutlineCheck {
  const pts = dedupePolygon(points);
  if (pts.length < 3) return { ok: false, reason: 'too-few' };
  if (isSelfIntersecting(pts)) return { ok: false, reason: 'self-intersecting' };
  if (area(pts) <= EPS) return { ok: false, reason: 'zero-area' };
  return { ok: true, outline: ensureCCW(pts) };
}

export type RoomKind = RoomElement['roomKind'];

export interface RoomOptions {
  name: string;
  roomKind: RoomKind;
  floorElevationMm: number;
  ceilingHeightMm: number;
  levelId: Id;
  layerId: Id;
}

export function buildRoom(outline: readonly Vec2[], o: RoomOptions): RoomElement {
  return {
    id: newId('room'),
    type: 'room',
    name: o.name,
    levelId: o.levelId,
    layerId: o.layerId,
    phase: 'existing',
    alternativeIds: [],
    locked: false,
    hidden: false,
    notes: '',
    roomKind: o.roomKind,
    outline: outline.map(copy),
    floorElevationMm: o.floorElevationMm,
    ceilingHeightMm: o.ceilingHeightMm,
  };
}

/**
 * Next free "Rum N" number: one more than the highest N used by "<prefix> N" names. Rooms also count
 * renamed ones (max(N)+1 vs count+1), so renaming "Rum 1" does not make the next room "Rum 1" again.
 */
export function nextRoomNumber(elements: Readonly<Record<Id, Element>>, prefix: string, type: Element['type'] = 'room'): number {
  let max = 0;
  let count = 0;
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+)$`);
  for (const e of Object.values(elements)) {
    if (e.type !== type) continue;
    count++;
    const m = re.exec(e.name.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return (type === 'room' ? Math.max(max, count) : max) + 1;
}

/** Give unnamed new elements sequential "<prefix> N" names, continuing after names already in use. */
export function nameSequentially<E extends Element>(els: E[], elements: Readonly<Record<Id, Element>>, prefix: string): E[] {
  if (els.length === 0) return els;
  let n = nextRoomNumber(elements, prefix, els[0]!.type);
  return els.map((e) => (e.name ? e : { ...e, name: `${prefix} ${n++}` }));
}

// ---- openings ---------------------------------------------------------------------------------

export type OpeningKind = OpeningElement['openingKind'];
export type Swing = OpeningElement['swing'];

export const OPENING_DEFAULTS: Record<OpeningKind, { widthMm: number; heightMm: number; sillHeightMm: number; swing: Swing }> = {
  door: { widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in' },
  window: { widthMm: 1200, heightMm: 1200, sillHeightMm: 900, swing: 'none' },
  opening: { widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'none' },
  hatch: { widthMm: 800, heightMm: 800, sillHeightMm: 0, swing: 'none' },
};

/** Door swing cycle (left-in -> right-in -> right-out -> left-out); lives in geometry so commands can use it. */
export const nextSwing: (s: Swing) => Swing = nextDoorSwing;

/** Closest wall whose band (half thickness + tol) contains `p`. */
export function findHostWall(walls: readonly WallElement[], p: Vec2, tolMm: number): WallElement | null {
  let best: { w: WallElement; d: number } | null = null;
  for (const w of walls) {
    if (wallLength(w) <= EPS) continue;
    const d = dist(p, closestPointOnSegment(p, w.start, w.end).point);
    if (d <= w.thicknessMm / 2 + tolMm && (!best || d < best.d)) best = { w, d };
  }
  return best?.w ?? null;
}

/** Distance along the wall centreline from start to the projection of `p` (not clamped). */
export function offsetAlongWall(wall: Pick<WallElement, 'start' | 'end'>, p: Vec2): number {
  return dot(sub(p, wall.start), wallDirection(wall));
}

export interface OpeningDraft {
  openingKind: OpeningKind;
  widthMm: number;
  heightMm: number;
  sillHeightMm: number;
  swing: Swing;
}

export type OpeningPlacement =
  | { ok: true; opening: OpeningElement }
  | { ok: false; reason: OpeningFitReason; opening: OpeningElement };

/** Build an opening on `wall` at `offsetAlongMm` (centre), validated with geometry.validateOpeningOnWall. */
export function placeOpening(wall: WallElement, offsetAlongMm: number, d: OpeningDraft, layerId: Id): OpeningPlacement {
  const opening: OpeningElement = {
    id: newId('open'),
    type: 'opening',
    name: '',
    levelId: wall.levelId,
    layerId,
    phase: 'existing',
    alternativeIds: [],
    locked: false,
    hidden: false,
    notes: '',
    hostWallId: wall.id,
    openingKind: d.openingKind,
    offsetAlongMm: roundMm(offsetAlongMm),
    widthMm: d.widthMm,
    heightMm: d.heightMm,
    sillHeightMm: d.sillHeightMm,
    swing: d.openingKind === 'door' ? d.swing : 'none',
  };
  const fit = validateOpeningOnWall(opening, wall);
  return fit.ok ? { ok: true, opening } : { ok: false, reason: fit.reason, opening };
}

/**
 * First existing opening on the same host wall whose span overlaps the given one (shared jambs
 * do not count). Used to stop a repeated click from stacking a second door on top of the first.
 */
export function overlappingOpening(
  elements: Readonly<Record<Id, Element>>,
  o: Pick<OpeningElement, 'id' | 'hostWallId' | 'offsetAlongMm' | 'widthMm'>,
): OpeningElement | null {
  const a = o.offsetAlongMm - o.widthMm / 2;
  const b = o.offsetAlongMm + o.widthMm / 2;
  for (const e of Object.values(elements)) {
    if (e.type !== 'opening' || e.id === o.id || e.hostWallId !== o.hostWallId) continue;
    const c = e.offsetAlongMm - e.widthMm / 2;
    const d = e.offsetAlongMm + e.widthMm / 2;
    if (Math.min(b, d) - Math.max(a, c) > 1e-6) return e;
  }
  return null;
}

// ---- obstacles --------------------------------------------------------------------------------

/** Rectangle from two opposite corners, in a frame rotated by `rotationDeg`. */
export function rectFromCorners(a: Vec2, b: Vec2, rotationDeg: number): { position: Vec2; widthMm: number; depthMm: number } {
  const local = rotate(sub(b, a), -rotationDeg);
  return { position: add(a, scale(sub(b, a), 0.5)), widthMm: Math.abs(local.x), depthMm: Math.abs(local.y) };
}

export type ObstacleKind = ObstacleElement['obstacleKind'];

export const OBSTACLE_DEFAULTS: Record<ObstacleKind, { heightMm: number; baseElevationMm: number }> = {
  column: { heightMm: 3000, baseElevationMm: 0 },
  beam: { heightMm: 500, baseElevationMm: 2500 },
  obstacle: { heightMm: 1000, baseElevationMm: 0 },
  stair: { heightMm: 3000, baseElevationMm: 0 },
  slope: { heightMm: 300, baseElevationMm: 0 },
};

export function buildObstacle(
  kind: ObstacleKind,
  rect: { position: Vec2; widthMm: number; depthMm: number },
  o: { rotationDeg: number; heightMm: number; baseElevationMm: number; levelId: Id; layerId: Id; name?: string },
): ObstacleElement {
  return {
    id: newId('obst'),
    type: 'obstacle',
    name: o.name ?? '',
    levelId: o.levelId,
    layerId: o.layerId,
    phase: 'existing',
    alternativeIds: [],
    locked: false,
    hidden: false,
    notes: '',
    obstacleKind: kind,
    position: copy(rect.position),
    rotationDeg: normalizeAngleDeg(o.rotationDeg),
    widthMm: roundMm(rect.widthMm),
    depthMm: roundMm(rect.depthMm),
    heightMm: o.heightMm,
    baseElevationMm: o.baseElevationMm,
  };
}

// ---- components -------------------------------------------------------------------------------

/** New proposed component instance centred at `position`. */
export function buildComponent(
  def: ComponentDefinition,
  position: Vec2,
  rotationDeg: number,
  o: { levelId: Id; layerId: Id; activeAlternativeId: Id | null; name?: string },
): ComponentElement {
  return {
    id: newId('comp'),
    type: 'component',
    name: o.name ?? def.name,
    levelId: o.levelId,
    layerId: o.layerId,
    phase: 'proposed',
    alternativeIds: o.activeAlternativeId ? [o.activeAlternativeId] : [],
    locked: false,
    hidden: false,
    notes: '',
    definitionId: def.id,
    position: copy(position),
    baseElevationMm: 0,
    rotationDeg: normalizeAngleDeg(rotationDeg),
    mirrored: false,
    parameterOverrides: {},
  };
}
