/**
 * Object snapping.
 *
 * Priority (first tier with a hit within tolerance wins; nearest hit inside a tier):
 *   endpoint/port > face-corner > intersection > midpoint > center > perpendicular > nearest > grid
 * If no object snap hits and `from` is set with ortho or angleStepDeg > 0, the cursor is
 * constrained to the snapped direction (kind 'ortho' / 'angle'); with grid enabled the
 * constrained length is then rounded to gridSizeMm (kind 'grid').
 * Face corners (corners of the drawn wall body, mitred where walls share an end) sit half a wall
 * thickness from the centreline endpoint, so they rank BELOW endpoints: walls are drawn on the
 * centreline. With `preferFaceCorners` (room tool, inner-face mode) they rank first instead,
 * because the room outline belongs on the wall faces.
 * `drawing` (draw tools): under ortho the point always stays on the ortho ray; only object snaps
 * on that ray and crossings of it are used (ports are exempt: attaching is explicit). A grid
 * finer than the tolerance does not pull; lengths are rounded to whole mm instead.
 * Grid snap without a constraint rounds x and y independently and is not tolerance-limited.
 */
import type { ComponentDefinition, Element, Id, WallElement } from '../domain/schema';
import { EPS, add, angleDeg, dist, dot, fromAngleDeg, midpoint, scale, sub, type Vec2 } from './vec';
import { centroid, polygonEdges, rectanglePolygon } from './polygon';
import { closestPointOnSegment, perpendicularFoot, segmentIntersection } from './segment';
import { componentFootprint, portWorld } from './transform';
import { openingWorld, wallFaceCorners, wallOutline } from './walls';

export type SnapKind =
  | 'endpoint'
  | 'face-corner'
  | 'port'
  | 'intersection'
  | 'midpoint'
  | 'center'
  | 'perpendicular'
  | 'nearest'
  | 'grid'
  | 'ortho'
  | 'angle';

export interface SnapPoint {
  point: Vec2;
  sourceIds: Id[];
}

export interface SnapSegment {
  a: Vec2;
  b: Vec2;
  sourceId: Id;
}

export interface SnapCandidates {
  endpoints: SnapPoint[];
  /** Wall body corners (inner/outer face), kept apart from centreline endpoints. */
  faceCorners: SnapPoint[];
  midpoints: SnapPoint[];
  centers: SnapPoint[];
  ports: SnapPoint[];
  segments: SnapSegment[];
}

export interface SnapSettings {
  grid: boolean;
  endpoint: boolean;
  midpoint: boolean;
  intersection: boolean;
  center: boolean;
  nearest: boolean;
  perpendicular: boolean;
  port: boolean;
  gridSizeMm: number;
  ortho: boolean;
  angleStepDeg: number;
  /** Last drawn point (for perpendicular, ortho and angle snap). */
  from?: Vec2;
  /** Rank wall face corners above centreline endpoints. */
  preferFaceCorners?: boolean;
  /** Draw-tool rules (ortho beats object snaps, fine grids do not pull). */
  drawing?: boolean;
}

export interface SnapResult {
  point: Vec2;
  kind: SnapKind;
  sourceIds: Id[];
}

export interface BuildSnapOptions {
  /** Elements to ignore (e.g. the element being dragged). */
  excludeIds?: readonly Id[];
  /** Include hidden elements (default false). */
  includeHidden?: boolean;
}

export const emptySnapCandidates = (): SnapCandidates => ({
  endpoints: [],
  faceCorners: [],
  midpoints: [],
  centers: [],
  ports: [],
  segments: [],
});

/** Collect snap candidates from model elements. Reference images are ignored. */
export function buildSnapCandidates(
  elements: readonly Element[] | Readonly<Record<Id, Element>>,
  defs: Readonly<Record<Id, ComponentDefinition>>,
  options: BuildSnapOptions = {},
): SnapCandidates {
  const list: readonly Element[] = Array.isArray(elements) ? elements : Object.values(elements);
  const byId = new Map<Id, Element>(list.map((e) => [e.id, e]));
  const exclude = new Set(options.excludeIds ?? []);
  const c = emptySnapCandidates();

  const addRing = (id: Id, ring: readonly Vec2[], withMidpoints: boolean): void => {
    for (const [a, b] of polygonEdges(ring)) {
      c.endpoints.push({ point: a, sourceIds: [id] });
      c.segments.push({ a, b, sourceId: id });
      if (withMidpoints) c.midpoints.push({ point: midpoint(a, b), sourceIds: [id] });
    }
  };
  const addPolyline = (id: Id, pts: readonly Vec2[]): void => {
    pts.forEach((p, i) => {
      c.endpoints.push({ point: p, sourceIds: [id] });
      const q = pts[i + 1];
      if (q) {
        c.segments.push({ a: p, b: q, sourceId: id });
        c.midpoints.push({ point: midpoint(p, q), sourceIds: [id] });
      }
    });
  };

  for (const e of list) {
    if (exclude.has(e.id) || (e.hidden && !options.includeHidden)) continue;
    switch (e.type) {
      case 'wall': {
        addPolyline(e.id, [e.start, e.end]);
        const outline = wallOutline(e);
        for (const [a, b] of polygonEdges(outline)) c.segments.push({ a, b, sourceId: e.id });
        break;
      }
      case 'room':
        addRing(e.id, e.outline, true);
        c.centers.push({ point: centroid(e.outline), sourceIds: [e.id] });
        break;
      case 'opening': {
        const host = byId.get(e.hostWallId);
        if (!host || host.type !== 'wall') break;
        const ow = openingWorld(e, host);
        c.endpoints.push({ point: ow.start, sourceIds: [e.id] }, { point: ow.end, sourceIds: [e.id] });
        c.centers.push({ point: ow.center, sourceIds: [e.id] });
        break;
      }
      case 'obstacle': {
        const ring = rectanglePolygon(e.position, e.widthMm, e.depthMm, e.rotationDeg);
        addRing(e.id, ring, true);
        c.centers.push({ point: e.position, sourceIds: [e.id] });
        break;
      }
      case 'component': {
        const def = defs[e.definitionId];
        c.centers.push({ point: e.position, sourceIds: [e.id] });
        if (!def) break;
        addRing(e.id, componentFootprint(e, def), true);
        for (const port of def.ports) {
          const pw = portWorld(e, def, port);
          c.ports.push({ point: { x: pw.position.x, y: pw.position.y }, sourceIds: [e.id] });
        }
        break;
      }
      case 'route':
        addPolyline(
          e.id,
          e.points.map((p) => ({ x: p.x, y: p.y })),
        );
        break;
      case 'dimension':
        c.endpoints.push({ point: e.a, sourceIds: [e.id] }, { point: e.b, sourceIds: [e.id] });
        break;
      case 'reference-image':
        break;
    }
  }
  const walls = list.filter((e): e is WallElement => e.type === 'wall' && !exclude.has(e.id) && (!e.hidden || !!options.includeHidden));
  c.faceCorners.push(...wallFaceCorners(walls).map((f) => ({ point: f.point, sourceIds: f.wallIds })));
  return c;
}

/**
 * Constrain `to` relative to `from`: ortho = multiples of 90°, otherwise multiples of
 * `stepDeg` (if > 0). The result is the projection of `to` onto the snapped ray.
 * Ortho takes precedence over the angle step. Returns `to` unchanged if no constraint applies.
 */
export function applyOrthoAndAngle(from: Vec2, to: Vec2, ortho: boolean, stepDeg: number): Vec2 {
  const step = ortho ? 90 : stepDeg;
  if (!(step > 0)) return { x: to.x, y: to.y };
  const v = sub(to, from);
  if (Math.hypot(v.x, v.y) <= EPS) return { x: to.x, y: to.y };
  const snapped = Math.round(angleDeg(v) / step) * step;
  const dir = fromAngleDeg(snapped);
  const l = Math.max(0, dot(v, dir));
  return add(from, { x: dir.x * l, y: dir.y * l });
}

function nearestOf(cursor: Vec2, pts: readonly SnapPoint[], tol: number): { p: SnapPoint; d: number } | null {
  let best: { p: SnapPoint; d: number } | null = null;
  for (const p of pts) {
    const d = dist(cursor, p.point);
    if (d <= tol && (!best || d < best.d)) best = { p, d };
  }
  return best;
}

const roundTo = (v: number, step: number): number => Math.round(v / step) * step;

/** Draw-tool ortho: the object snap on (or crossing) the ortho ray through the constrained cursor, if any. */
function snapOnRay(cursor: Vec2, from: Vec2, c: SnapCandidates, s: SnapSettings, tol: number): SnapResult | null {
  const p = applyOrthoAndAngle(from, cursor, true, 0);
  const l = dist(from, p);
  if (l <= EPS) return null;
  const dir = scale(sub(p, from), 1 / l);
  const onRay = (pts: SnapPoint[]) => pts.filter(({ point }) => {
    const v = sub(point, from);
    return dot(v, dir) > EPS && Math.abs(v.x * dir.y - v.y * dir.x) <= 0.5;
  });
  const hit = findSnap(p, {
    endpoints: onRay(c.endpoints), faceCorners: onRay(c.faceCorners), midpoints: onRay(c.midpoints), centers: onRay(c.centers), ports: [], segments: [],
  }, { ...s, grid: false, from: undefined, drawing: false }, tol);
  if (hit) return hit;
  if (!s.intersection) return null;
  const far = add(from, scale(dir, l + tol));
  let best: SnapResult | null = null;
  let bestD = Infinity;
  for (const seg of c.segments) {
    const r = segmentIntersection(from, far, seg.a, seg.b);
    if (r.kind !== 'point' || dist(r.point, from) <= EPS) continue;
    const d = dist(p, r.point);
    if (d <= tol && d < bestD) {
      bestD = d;
      best = { point: r.point, kind: 'intersection', sourceIds: [seg.sourceId] };
    }
  }
  return best;
}

export function findSnap(
  cursor: Vec2,
  candidates: SnapCandidates,
  settings: SnapSettings,
  toleranceMm: number,
): SnapResult | null {
  const tol = toleranceMm + EPS;

  if (settings.drawing && settings.ortho && settings.from) {
    const port = settings.port ? nearestOf(cursor, candidates.ports, tol) : null;
    if (port) return { point: port.p.point, kind: 'port', sourceIds: port.p.sourceIds };
    const hit = snapOnRay(cursor, settings.from, candidates, settings, tol);
    return hit ?? constrainedOrGrid(cursor, settings, tol);
  }

  // Face corners share the endpoint toggle; see the ranking rule at the top of this file.
  const face = settings.endpoint ? nearestOf(cursor, candidates.faceCorners, tol) : null;
  const faceHit: SnapResult | null = face && { point: face.p.point, kind: 'face-corner', sourceIds: face.p.sourceIds };
  if (faceHit && settings.preferFaceCorners) return faceHit;

  // 1. endpoint / port (same tier, nearest wins; port wins exact ties).
  {
    const ep = settings.endpoint ? nearestOf(cursor, candidates.endpoints, tol) : null;
    const pt = settings.port ? nearestOf(cursor, candidates.ports, tol) : null;
    if (pt && (!ep || pt.d <= ep.d)) return { point: pt.p.point, kind: 'port', sourceIds: pt.p.sourceIds };
    if (ep) return { point: ep.p.point, kind: 'endpoint', sourceIds: ep.p.sourceIds };
  }
  if (faceHit) return faceHit;

  const near = candidates.segments.filter((s) => dist(cursor, closestPointOnSegment(cursor, s.a, s.b).point) <= tol);

  // 2. intersection (only among segments near the cursor).
  if (settings.intersection) {
    let best: SnapResult | null = null;
    let bestD = Infinity;
    for (let i = 0; i < near.length; i++) {
      for (let j = i + 1; j < near.length; j++) {
        const s1 = near[i]!;
        const s2 = near[j]!;
        if (s1.sourceId === s2.sourceId) continue;
        const r = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
        if (r.kind !== 'point') continue;
        const d = dist(cursor, r.point);
        if (d <= tol && d < bestD) {
          bestD = d;
          best = { point: r.point, kind: 'intersection', sourceIds: [s1.sourceId, s2.sourceId] };
        }
      }
    }
    if (best) return best;
  }

  // 3. midpoint, 4. center
  if (settings.midpoint) {
    const m = nearestOf(cursor, candidates.midpoints, tol);
    if (m) return { point: m.p.point, kind: 'midpoint', sourceIds: m.p.sourceIds };
  }
  if (settings.center) {
    const m = nearestOf(cursor, candidates.centers, tol);
    if (m) return { point: m.p.point, kind: 'center', sourceIds: m.p.sourceIds };
  }

  // 5. perpendicular from `from` onto a nearby segment.
  if (settings.perpendicular && settings.from) {
    const from = settings.from;
    let best: SnapResult | null = null;
    let bestD = Infinity;
    for (const s of near) {
      const f = perpendicularFoot(from, s.a, s.b);
      if (!f || f.t < -EPS || f.t > 1 + EPS) continue;
      const d = dist(cursor, f.point);
      if (d <= tol && d < bestD) {
        bestD = d;
        best = { point: f.point, kind: 'perpendicular', sourceIds: [s.sourceId] };
      }
    }
    if (best) return best;
  }

  // 6. nearest point on a segment.
  if (settings.nearest) {
    let best: SnapResult | null = null;
    let bestD = Infinity;
    for (const s of near) {
      const p = closestPointOnSegment(cursor, s.a, s.b).point;
      const d = dist(cursor, p);
      if (d < bestD) {
        bestD = d;
        best = { point: p, kind: 'nearest', sourceIds: [s.sourceId] };
      }
    }
    if (best) return best;
  }

  return constrainedOrGrid(cursor, settings, tol);
}

/** 7. ortho / angle constraint, optionally with grid-rounded length; else plain grid. */
function constrainedOrGrid(cursor: Vec2, settings: SnapSettings, tol: number): SnapResult | null {
  const fine = !!settings.drawing && settings.gridSizeMm < tol - EPS;
  const g = settings.gridSizeMm;
  const gridOn = settings.grid && g > 0 && !fine;
  if (settings.from && (settings.ortho || settings.angleStepDeg > 0)) {
    const from = settings.from;
    const p = applyOrthoAndAngle(from, cursor, settings.ortho, settings.angleStepDeg);
    if (gridOn) {
      const l = dist(from, p);
      if (l > EPS) {
        const dir = { x: (p.x - from.x) / l, y: (p.y - from.y) / l };
        const lr = roundTo(l, g);
        return { point: add(from, { x: dir.x * lr, y: dir.y * lr }), kind: 'grid', sourceIds: [] };
      }
    }
    if (fine) {
      const l = dist(from, p);
      if (l > EPS) return { point: add(from, scale(sub(p, from), Math.round(l) / l)), kind: settings.ortho ? 'ortho' : 'angle', sourceIds: [] };
    }
    return { point: p, kind: settings.ortho ? 'ortho' : 'angle', sourceIds: [] };
  }
  if (gridOn) return { point: { x: roundTo(cursor.x, g), y: roundTo(cursor.y, g) }, kind: 'grid', sourceIds: [] };
  return null;
}
