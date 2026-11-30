/**
 * Grip (direct manipulation handle) geometry: which grips an element offers, picking a grip,
 * and the pure transforms a grip drag produces. No React, no store. mm / degrees CCW / Y-up.
 *
 * Screen-constant offsets (rotation handle, swing indicator) are given in pixels together with
 * the current scale (px per mm), so grips keep their screen distance at every zoom.
 */
import type { Element, Id, OpeningElement, Project, RoomElement, Vec2, WallElement } from '../domain/schema';
import { EPS, add, dist, dot, normalizeAngleDeg, perp, rotate, roundMm, roundVec, scale, sub, angleDeg, midpoint, normalize } from './vec';
import { area, centroid, dedupePolygon, isSelfIntersecting } from './polygon';
import { closestPointOnSegment } from './segment';
import { effectiveComponentSize } from './transform';
import { openingWorld, validateOpeningOnWall, wallDirection, wallLength, wallNormal, type OpeningFitReason } from './walls';

/** Smallest allowed size of a grip-resized rectangle side or opening width (mm). */
export const MIN_GRIP_SIZE_MM = 10;
/** Default rotation snap step for the rotation grip (degrees). */
export const ROTATE_STEP_DEG = 15;
/** Rotation handle distance beyond the element's front (+local Y) edge, in screen px. */
export const ROTATE_HANDLE_PX = 28;
/** Swing indicator distance from the opening centre, in screen px (beyond the wall face). */
export const SWING_HANDLE_PX = 18;

export type GripKind =
  | 'rect-side'
  | 'rect-corner'
  | 'rotate'
  | 'wall-end'
  | 'wall-mid'
  | 'room-vertex'
  | 'room-edge'
  | 'opening-move'
  | 'opening-jamb'
  | 'opening-swing'
  | 'route-point';

export interface Grip {
  /** Stable id within the element, e.g. "corner:1:-1", "vertex:3". */
  key: string;
  kind: GripKind;
  /** World position (mm). */
  pos: Vec2;
  /** Vertex / edge / point index, or wall end (0 = start, 1 = end), or jamb (0 = start side, 1 = end side). */
  index?: number;
  /** Rectangle handle direction in the element's local frame (-1, 0, 1). */
  sx?: number;
  sy?: number;
  /** World point a connector line is drawn to (rotation handle -> front edge). */
  stem?: Vec2;
}

export interface RectLike {
  position: Vec2;
  widthMm: number;
  depthMm: number;
  rotationDeg: number;
}

type Doc = Pick<Project, 'elements' | 'componentDefinitions'>;

/** Local (rotated) point -> world for a rectangle frame. */
export const rectLocalToWorld = (r: Pick<RectLike, 'position' | 'rotationDeg'>, local: Vec2): Vec2 => add(r.position, rotate(local, r.rotationDeg));
/** World -> local (rotated) point for a rectangle frame. */
export const rectWorldToLocal = (r: Pick<RectLike, 'position' | 'rotationDeg'>, world: Vec2): Vec2 => rotate(sub(world, r.position), -r.rotationDeg);

/** Rectangle grips: 4 sides, 4 corners, rotation handle (only resize when `resizable`). */
export function rectGrips(r: RectLike, pxPerMm: number, resizable: boolean): Grip[] {
  const out: Grip[] = [];
  const hw = r.widthMm / 2;
  const hd = r.depthMm / 2;
  if (resizable) {
    for (const [sx, sy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      out.push({ key: `side:${sx}:${sy}`, kind: 'rect-side', pos: rectLocalToWorld(r, { x: sx * hw, y: sy * hd }), sx, sy });
    }
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
      out.push({ key: `corner:${sx}:${sy}`, kind: 'rect-corner', pos: rectLocalToWorld(r, { x: sx * hw, y: sy * hd }), sx, sy });
    }
  }
  out.push({ key: 'rotate', kind: 'rotate', pos: rectLocalToWorld(r, { x: 0, y: hd + ROTATE_HANDLE_PX / pxPerMm }), stem: rectLocalToWorld(r, { x: 0, y: hd }) });
  return out;
}

type Swing = OpeningElement['swing'];
const SWING_CYCLE: Swing[] = ['left-in', 'right-in', 'right-out', 'left-out'];
/** Next door swing in the cycle left-in -> right-in -> right-out -> left-out ('none' -> left-in). */
export function nextDoorSwing(s: Swing): Swing {
  const i = SWING_CYCLE.indexOf(s);
  return i < 0 ? 'left-in' : SWING_CYCLE[(i + 1) % SWING_CYCLE.length]!;
}

/** Side of the wall a door swings to (+1 = left-hand normal, -1 = right), 0 when no swing. */
export function swingSide(o: Pick<OpeningElement, 'swing'>): number {
  if (o.swing === 'none') return 0;
  return o.swing.endsWith('in') ? 1 : -1;
}

/** All grips for one element. `pxPerMm` = current camera scale. */
export function gripsFor(el: Element, doc: Doc, pxPerMm: number): Grip[] {
  switch (el.type) {
    case 'obstacle':
      return rectGrips(el, pxPerMm, true);
    case 'component': {
      const def = doc.componentDefinitions[el.definitionId];
      if (!def) return [];
      const s = effectiveComponentSize(el, def);
      return rectGrips({ position: el.position, rotationDeg: el.rotationDeg, widthMm: s.widthMm, depthMm: s.depthMm }, pxPerMm, true);
    }
    case 'wall':
      return [
        { key: 'end:0', kind: 'wall-end', pos: el.start, index: 0 },
        { key: 'end:1', kind: 'wall-end', pos: el.end, index: 1 },
        { key: 'mid', kind: 'wall-mid', pos: midpoint(el.start, el.end) },
      ];
    case 'room': {
      const n = el.outline.length;
      const out: Grip[] = el.outline.map((p, i) => ({ key: `vertex:${i}`, kind: 'room-vertex' as const, pos: p, index: i }));
      for (let i = 0; i < n; i++) out.push({ key: `edge:${i}`, kind: 'room-edge', pos: midpoint(el.outline[i]!, el.outline[(i + 1) % n]!), index: i });
      return out;
    }
    case 'opening': {
      const host = doc.elements[el.hostWallId];
      if (host?.type !== 'wall' || wallLength(host) <= EPS) return [];
      const ow = openingWorld(el, host);
      const out: Grip[] = [
        { key: 'move', kind: 'opening-move', pos: ow.center },
        { key: 'jamb:0', kind: 'opening-jamb', pos: ow.start, index: 0 },
        { key: 'jamb:1', kind: 'opening-jamb', pos: ow.end, index: 1 },
      ];
      if (el.openingKind === 'door') {
        const side = swingSide(el) || 1;
        const off = host.thicknessMm / 2 + SWING_HANDLE_PX / pxPerMm;
        out.push({ key: 'swing', kind: 'opening-swing', pos: add(ow.center, scale(wallNormal(host), side * off)) });
      }
      return out;
    }
    case 'route':
      return el.points.map((p, i) => ({ key: `point:${i}`, kind: 'route-point' as const, pos: { x: p.x, y: p.y }, index: i }));
    default:
      return [];
  }
}

/** Nearest grip within `tolMm` of `p` (later grips win exact ties so vertices beat centres). */
export function pickGrip(grips: readonly Grip[], p: Vec2, tolMm: number): Grip | null {
  let best: Grip | null = null;
  let bestD = Infinity;
  for (const g of grips) {
    const d = dist(g.pos, p);
    if (d <= tolMm && d <= bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

// ---- rectangles --------------------------------------------------------------------------------

/**
 * Resize a rotated rectangle by dragging the handle (sx, sy) to `target` (world). The opposite
 * side/corner stays fixed in the rectangle's local frame. `keepAspect` scales both dimensions
 * uniformly. Dragged dimensions are rounded to `stepMm` (whole mm when omitted or with keepAspect). Sizes never drop below `minMm` (the handle cannot flip past the fixed side).
 */
export function resizeRectByGrip(
  r: RectLike,
  sx: number,
  sy: number,
  target: Vec2,
  opts: { keepAspect?: boolean; minMm?: number; stepMm?: number } = {},
): { position: Vec2; widthMm: number; depthMm: number } {
  const min = opts.minMm ?? MIN_GRIP_SIZE_MM;
  const t = rectWorldToLocal(r, target);
  const fixedX = -sx * r.widthMm / 2;
  const fixedY = -sy * r.depthMm / 2;
  let w = sx !== 0 ? Math.max(min, sx * (t.x - fixedX)) : r.widthMm;
  let d = sy !== 0 ? Math.max(min, sy * (t.y - fixedY)) : r.depthMm;
  const step = opts.keepAspect ? 1 : Math.max(1, opts.stepMm ?? 1);
  const toStep = (v: number) => Math.max(min, Math.round(v / step) * step);
  if (sx !== 0) w = toStep(w);
  if (sy !== 0) d = toStep(d);
  if (opts.keepAspect) {
    const kx = sx !== 0 ? w / r.widthMm : 0;
    const ky = sy !== 0 ? d / r.depthMm : 0;
    const k = Math.max(kx, ky, min / r.widthMm, min / r.depthMm);
    w = toStep(r.widthMm * k);
    d = toStep(r.depthMm * k);
  }
  const cx = sx !== 0 ? fixedX + sx * w / 2 : 0;
  const cy = sy !== 0 ? fixedY + sy * d / 2 : 0;
  return { position: roundVec(rectLocalToWorld(r, { x: cx, y: cy })), widthMm: roundMm(w), depthMm: roundMm(d) };
}

/**
 * Rotation from the rotation handle: the handle sits on the local +Y axis, so the element's
 * rotation is the cursor bearing minus 90°. Snapped to `stepDeg` unless it is 0.
 */
export function rotationFromGrip(center: Vec2, target: Vec2, stepDeg: number): number | null {
  if (dist(center, target) <= EPS) return null;
  let deg = angleDeg(sub(target, center)) - 90;
  if (stepDeg > 0) deg = Math.round(deg / stepDeg) * stepDeg;
  return roundMm(normalizeAngleDeg(deg));
}

// ---- walls -------------------------------------------------------------------------------------

export interface WallEndRef {
  wallId: Id;
  end: 0 | 1;
}

/** Wall ends (other than `exclude`) that sit at exactly the same coordinates as `p`. */
export function wallEndsAt(elements: Readonly<Record<Id, Element>>, p: Vec2, exclude?: WallEndRef): WallEndRef[] {
  const out: WallEndRef[] = [];
  for (const el of Object.values(elements)) {
    if (el.type !== 'wall') continue;
    for (const end of [0, 1] as const) {
      if (exclude && exclude.wallId === el.id && exclude.end === end) continue;
      const q = end === 0 ? el.start : el.end;
      if (q.x === p.x && q.y === p.y) out.push({ wallId: el.id, end });
    }
  }
  return out;
}

export type OpeningAdjust = 'ok' | 'clamped' | 'invalid';

export interface WallEditPlan {
  /** New centrelines of every wall that changes (the edited wall and connected ones). */
  walls: Array<{ id: Id; start: Vec2; end: Vec2 }>;
  /** Hosted openings on changed walls whose placement was checked: new offset + outcome. */
  openings: Array<{ id: Id; offsetAlongMm: number; result: OpeningAdjust; reason?: OpeningFitReason }>;
}

/**
 * Plan a wall edit: move the given wall ends to new points; every other wall end that shares the
 * exact old coordinates follows (connected geometry stays connected) unless `canEdit` says no.
 * Hosted openings keep their offset from the wall start; ones that no longer fit are clamped into
 * the wall, or flagged invalid when the wall became narrower than the opening.
 */
export function planWallEdit(
  elements: Readonly<Record<Id, Element>>,
  moves: ReadonlyArray<{ wallId: Id; end: 0 | 1; to: Vec2 }>,
  canEdit: (el: Element) => boolean = () => true,
): WallEditPlan {
  const next = new Map<Id, { start: Vec2; end: Vec2 }>();
  const get = (w: WallElement) => next.get(w.id) ?? { start: { ...w.start }, end: { ...w.end } };
  const setEnd = (w: WallElement, end: 0 | 1, to: Vec2) => {
    const g = get(w);
    if (end === 0) g.start = roundVec(to);
    else g.end = roundVec(to);
    next.set(w.id, g);
  };
  const direct = new Set(moves.map((m) => `${m.wallId}:${m.end}`));
  for (const m of moves) {
    const w = elements[m.wallId];
    if (w?.type !== 'wall') continue;
    const old = m.end === 0 ? w.start : w.end;
    setEnd(w, m.end, m.to);
    for (const ref of wallEndsAt(elements, old, { wallId: m.wallId, end: m.end })) {
      if (direct.has(`${ref.wallId}:${ref.end}`)) continue;
      const other = elements[ref.wallId] as WallElement;
      if (!canEdit(other)) continue;
      setEnd(other, ref.end, m.to);
    }
  }
  const walls = [...next.entries()].map(([id, g]) => ({ id, start: g.start, end: g.end }));
  const openings: WallEditPlan['openings'] = [];
  for (const el of Object.values(elements)) {
    if (el.type !== 'opening') continue;
    const g = next.get(el.hostWallId);
    const host = elements[el.hostWallId];
    if (!g || host?.type !== 'wall') continue;
    const wall = { ...host, start: g.start, end: g.end };
    const fit = validateOpeningOnWall(el, wall);
    if (fit.ok) {
      openings.push({ id: el.id, offsetAlongMm: el.offsetAlongMm, result: 'ok' });
      continue;
    }
    const L = wallLength(wall);
    if (fit.reason === 'before-start' || fit.reason === 'beyond-end') {
      const off = roundMm(Math.min(Math.max(el.offsetAlongMm, el.widthMm / 2), L - el.widthMm / 2));
      openings.push({ id: el.id, offsetAlongMm: off, result: 'clamped' });
    } else openings.push({ id: el.id, offsetAlongMm: el.offsetAlongMm, result: 'invalid', reason: fit.reason });
  }
  return { walls, openings };
}

// ---- openings ----------------------------------------------------------------------------------

export type OpeningEdit =
  | { ok: true; offsetAlongMm: number; widthMm: number }
  | { ok: false; reason: OpeningFitReason; offsetAlongMm: number; widthMm: number };

/** Slide an opening so its centre follows the projection of `target`, clamped to the wall. */
export function slideOpeningTo(o: Pick<OpeningElement, 'hostWallId' | 'widthMm' | 'heightMm' | 'sillHeightMm'>, wall: WallElement, target: Vec2): OpeningEdit {
  const L = wallLength(wall);
  const raw = dot(sub(target, wall.start), wallDirection(wall));
  const off = roundMm(Math.min(Math.max(raw, o.widthMm / 2), L - o.widthMm / 2));
  const fit = validateOpeningOnWall({ ...o, offsetAlongMm: off }, wall);
  return fit.ok ? { ok: true, offsetAlongMm: off, widthMm: o.widthMm } : { ok: false, reason: fit.reason, offsetAlongMm: off, widthMm: o.widthMm };
}

/** Wall kept on each side of an opening resized by its jambs, and its minimum width (mm). */
export const JAMB_MARGIN_MM = 100;
export const JAMB_MIN_WIDTH_MM = 100;

/**
 * Drag one jamb (0 = start side, 1 = end side) to the projection of `target`; the other jamb stays.
 * The dragged jamb keeps JAMB_MARGIN_MM to the wall end and the width stays within
 * [minMm, wall length - 2 * JAMB_MARGIN_MM]. No change when the two limits leave no room.
 */
export function resizeOpeningByJamb(o: Pick<OpeningElement, 'hostWallId' | 'offsetAlongMm' | 'widthMm' | 'heightMm' | 'sillHeightMm'>, wall: WallElement, jamb: 0 | 1, target: Vec2, minMm = JAMB_MIN_WIDTH_MM): OpeningEdit {
  const L = wallLength(wall);
  const t = dot(sub(target, wall.start), wallDirection(wall));
  const a = o.offsetAlongMm - o.widthMm / 2;
  const b = o.offsetAlongMm + o.widthMm / 2;
  let lo = a;
  let hi = b;
  const maxW = L - 2 * JAMB_MARGIN_MM;
  if (jamb === 0) {
    const min = Math.max(JAMB_MARGIN_MM, b - maxW);
    if (min <= b - minMm) lo = Math.max(min, Math.min(t, b - minMm));
  } else {
    const max = Math.min(L - JAMB_MARGIN_MM, a + maxW);
    if (max >= a + minMm) hi = Math.min(max, Math.max(t, a + minMm));
  }
  const widthMm = roundMm(hi - lo);
  const offsetAlongMm = roundMm((lo + hi) / 2);
  const fit = validateOpeningOnWall({ ...o, offsetAlongMm, widthMm }, wall);
  return fit.ok ? { ok: true, offsetAlongMm, widthMm } : { ok: false, reason: fit.reason, offsetAlongMm, widthMm };
}

// ---- rooms ---------------------------------------------------------------------------------------

export type OutlineProblem = 'too-few' | 'self-intersecting' | 'zero-area' | 'duplicate-vertex';

/** Why a room outline is not acceptable, or null when it is. */
export function outlineProblem(outline: readonly Vec2[]): OutlineProblem | null {
  if (outline.length < 3) return 'too-few';
  if (dedupePolygon(outline).length < outline.length) return 'duplicate-vertex';
  if (isSelfIntersecting(outline)) return 'self-intersecting';
  if (area(outline) <= EPS) return 'zero-area';
  return null;
}

export function moveRoomVertexOutline(outline: readonly Vec2[], i: number, p: Vec2): Vec2[] {
  return outline.map((q, k) => (k === i ? roundVec(p) : { x: q.x, y: q.y }));
}

/** Unit outward-or-inward normal of edge i (left-hand normal of the edge direction). */
export function edgeNormal(outline: readonly Vec2[], i: number): Vec2 {
  const a = outline[i]!;
  const b = outline[(i + 1) % outline.length]!;
  return perp(normalize(sub(b, a)));
}

/** Move edge i (vertices i and i+1) by `distanceMm` along its left-hand normal. */
export function moveRoomEdgeOutline(outline: readonly Vec2[], i: number, distanceMm: number): Vec2[] {
  const n = outline.length;
  const off = scale(edgeNormal(outline, i), distanceMm);
  const j = (i + 1) % n;
  return outline.map((q, k) => (k === i || k === j ? roundVec(add(q, off)) : { x: q.x, y: q.y }));
}

/** Signed distance of `target` from edge i's line along its normal (for edge drags). */
export function edgeDragDistance(outline: readonly Vec2[], i: number, from: Vec2, target: Vec2): number {
  return dot(sub(target, from), edgeNormal(outline, i));
}

/** Insert a vertex after index i (on edge i). */
export function insertRoomVertexOutline(outline: readonly Vec2[], i: number, p: Vec2): Vec2[] {
  const out = outline.map((q) => ({ x: q.x, y: q.y }));
  out.splice(i + 1, 0, roundVec(p));
  return out;
}

export function removeRoomVertexOutline(outline: readonly Vec2[], i: number): Vec2[] {
  return outline.filter((_, k) => k !== i).map((q) => ({ x: q.x, y: q.y }));
}

/** Centroid of a room (rooms have no explicit position). */
export const roomCenter = (r: Pick<RoomElement, 'outline'>): Vec2 => centroid(r.outline);

// ---- polylines (routes) ------------------------------------------------------------------------

/** Index of the polyline segment nearest to `p` within `tolMm` (segment i = points i..i+1), and the foot point. */
export function nearestSegment(points: readonly Vec2[], p: Vec2, tolMm: number): { index: number; point: Vec2; t: number } | null {
  let best: { index: number; point: Vec2; t: number; d: number } | null = null;
  for (let i = 0; i + 1 < points.length; i++) {
    const c = closestPointOnSegment(p, points[i]!, points[i + 1]!);
    const d = dist(p, c.point);
    if (d <= tolMm && (!best || d < best.d)) best = { index: i, point: c.point, t: c.t, d };
  }
  return best ? { index: best.index, point: best.point, t: best.t } : null;
}

/** True when every wall in the plan keeps a usable length (an edit may otherwise collapse a connected wall). */
export function isWallPlanValid(plan: { walls: ReadonlyArray<{ start: Vec2; end: Vec2 }> }): boolean {
  return plan.walls.every((w) => dist(w.start, w.end) >= 1);
}
