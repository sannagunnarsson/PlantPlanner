/**
 * Layout analysis (Milestone 4): collision, clearance and access rules -> Issue[].
 *
 * Pure TypeScript (no React/stores). Only elements visible in the active alternative
 * (`isElementVisible`) and only pairs on the same level are compared. Every check is purely
 * geometric: an empty result never means a layout is safe, approved or compliant.
 *
 * Conventions
 * - Touching (shared face/edge/vertex) is not overlap; overlap needs positive volume/area.
 * - Component bodies are their definition box (cylinders use their bounding box: conservative).
 * - Walls are split into solid pieces around their hosted openings. A component passing through
 *   an opening is therefore NOT a wall collision; if that opening is a door it raises
 *   `layout.door-blocked` instead (the door cannot be used).
 * - Routes vs components are covered by the route checks (src/networks/routes.ts).
 * - `layout.outside-room`: the footprint must lie inside the union of the level's room outlines,
 *   so equipment passing from one room into an adjacent one (e.g. a conveyor through a door) is
 *   accepted. Overlapping room outlines are assumed not to occur.
 * - `layout.headroom` skips chimneys and ventilation ducts (they pass the ceiling by design) and
 *   uses the smallest room containing the component centre.
 *
 * Access method (`layout.access`): per room, a uniform grid (100 mm cells, coarser for very
 * large rooms) is flood-filled 4-connected from the doorway cells of every passable door of the
 * room. A cell is free when its centre is inside the room outline and not strictly inside any
 * obstacle footprint (wall pieces, obstacles, components) grown by half the corridor width; only
 * obstacles intersecting the walking band [floor, floor + ACCESS_HEIGHT_MM] count. A zone is
 * reachable if a reached cell centre lies inside it. Limits: resolution is one cell (a corridor
 * must be about ACCESS_CORRIDOR_MM + one cell wide to be found reliably); grown rectangles keep
 * square corners (slightly conservative); diagonal-only passages need extra width; floor height
 * changes, stairs and routes are not modelled; outdoor rooms are entered from anywhere on their
 * outline; access is only checked from the zone's own room doors.
 */
import type {
  ComponentDefinition, ComponentElement, Element, Id, ObstacleElement, OpeningElement, Project, RoomElement, Vec2, WallElement,
} from '@/domain/schema';
import {
  EPS, add, area, boundingBox, centroid, componentFootprint, effectiveComponentSize, distancePointSegment, ensureCCW, offsetPolygon, openingWorld,
  orientedBoxPrism, perp, pointPolygonRelation, polygonEdges, polygonsOverlap, scale, segmentIntersection, sub, wallDirection,
  wallLength, wallNormal, zoneWorldPolygon, zoneWorldZRange,
  type BBox, type Polygon, type Prism,
} from '@/geometry';
import { isElementVisible } from '@/commands/visibility';
import type { Issue, IssueSeverity } from './types';

/** Assumed minimum free walking corridor to reach maintenance/access zones (mm). Assumption, not a regulation. */
export const ACCESS_CORRIDOR_MM = 600;
/** Height of the walking band above room floor used for access (mm). Assumption. */
export const ACCESS_HEIGHT_MM = 2000;
/** Base grid cell for the access flood fill (mm). */
export const ACCESS_CELL_MM = 100;
const MAX_CELLS = 400_000;
const SWING_SEGMENTS = 16;
/** Categories that by design pass through the ceiling; excluded from the headroom rule. */
const CEILING_PENETRATING = new Set<ComponentDefinition['category']>(['chimney', 'ventilation-duct']);

// ------------------------------------------------------------------ helpers

function issue(ruleId: string, severity: IssueSeverity, elementIds: Id[], at: Vec2, vars?: Record<string, string | number>): Issue {
  const ids = Array.from(new Set(elementIds)).sort();
  return {
    id: `${ruleId}:${ids.join(',')}`,
    ruleId,
    severity,
    messageKey: `ana.${ruleId}`,
    ...(vars ? { messageVars: vars } : {}),
    elementIds: ids,
    at: { x: Math.round(at.x), y: Math.round(at.y) },
  };
}

const bboxOverlap = (a: BBox, b: BBox): boolean =>
  Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > EPS && Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > EPS;

const bboxCenterOfOverlap = (a: BBox, b: BBox): Vec2 => ({
  x: (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) / 2,
  y: (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) / 2,
});

const zOverlap = (a0: number, a1: number, b0: number, b1: number): boolean => Math.min(a1, b1) - Math.max(a0, b0) > EPS;

interface Solid {
  id: Id;
  kind: 'wall' | 'obstacle' | 'component';
  levelId: Id;
  prism: Prism;
  bbox: BBox;
}

const solid = (id: Id, kind: Solid['kind'], levelId: Id, prism: Prism): Solid => ({
  id, kind, levelId, prism: { ...prism, footprint: ensureCCW([...prism.footprint]) }, bbox: boundingBox(prism.footprint),
});

function solidsOverlap(a: Solid, b: Solid): boolean {
  return (
    zOverlap(a.prism.minZ, a.prism.maxZ, b.prism.minZ, b.prism.maxZ) &&
    bboxOverlap(a.bbox, b.bbox) &&
    polygonsOverlap(a.prism.footprint, b.prism.footprint)
  );
}

/** Rectangle along the wall between centreline distances t0..t1 (CCW, same order as wallOutline). */
function wallBand(wall: WallElement, t0: number, t1: number): Vec2[] {
  const d = wallDirection(wall);
  const h = scale(wallNormal(wall), wall.thicknessMm / 2);
  const a = add(wall.start, scale(d, t0));
  const b = add(wall.start, scale(d, t1));
  return [sub(a, h), sub(b, h), add(b, h), add(a, h)];
}

/** Subtract a union of z-intervals from [lo, hi]. */
function subtractIntervals(lo: number, hi: number, cuts: Array<[number, number]>): Array<[number, number]> {
  let parts: Array<[number, number]> = [[lo, hi]];
  for (const [c0, c1] of cuts) {
    const next: Array<[number, number]> = [];
    for (const [p0, p1] of parts) {
      if (c1 <= p0 || c0 >= p1) next.push([p0, p1]);
      else {
        if (c0 > p0) next.push([p0, c0]);
        if (c1 < p1) next.push([c1, p1]);
      }
    }
    parts = next;
  }
  return parts.filter(([a, b]) => b - a > EPS);
}

/** Solid wall volume as prisms, with every hosted opening cut through the full thickness. */
export function wallSolidPieces(wall: WallElement, openings: readonly OpeningElement[]): Prism[] {
  const L = wallLength(wall);
  if (L <= EPS) return [];
  const z0 = wall.baseElevationMm;
  const z1 = z0 + wall.heightMm;
  const cuts = openings
    .map((o) => ({
      a: Math.max(0, o.offsetAlongMm - o.widthMm / 2),
      b: Math.min(L, o.offsetAlongMm + o.widthMm / 2),
      z: [z0 + o.sillHeightMm, z0 + o.sillHeightMm + o.heightMm] as [number, number],
    }))
    .filter((c) => c.b - c.a > EPS);
  const breaks = Array.from(new Set([0, L, ...cuts.flatMap((c) => [c.a, c.b])])).sort((x, y) => x - y);
  const out: Prism[] = [];
  for (let i = 0; i + 1 < breaks.length; i++) {
    const t0 = breaks[i]!;
    const t1 = breaks[i + 1]!;
    if (t1 - t0 <= EPS) continue;
    const covering = cuts.filter((c) => c.a <= t0 + EPS && c.b >= t1 - EPS).map((c) => c.z);
    for (const [lo, hi] of subtractIntervals(z0, z1, covering)) out.push({ footprint: wallBand(wall, t0, t1), minZ: lo, maxZ: hi });
  }
  return out;
}

/** Area of `subject` (any simple polygon) clipped to the CONVEX polygon `clip` (Sutherland–Hodgman). */
function clippedArea(subject: Polygon, clip: Polygon): number {
  let poly: Vec2[] = [...subject];
  const c = ensureCCW(clip);
  for (const [a, b] of polygonEdges(c)) {
    if (poly.length === 0) break;
    const side = (p: Vec2) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const next: Vec2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) next.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        next.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    poly = next;
  }
  return poly.length >= 3 ? area(poly) : 0;
}

/**
 * True if the CONVEX polygon `inner` lies inside the closed union of `outers` (simple polygons,
 * concave allowed, assumed not to overlap each other). Boundary test (every piece of the inner
 * boundary lies in some outer) plus an area test (covered area = inner area) for holes/gaps.
 */
export function polygonInsideUnion(inner: Polygon, outers: readonly Polygon[]): boolean {
  if (inner.length < 3 || outers.length === 0) return false;
  const inAny = (p: Vec2) => outers.some((o) => pointPolygonRelation(p, o) !== 'outside');
  for (const v of inner) if (!inAny(v)) return false;
  const oEdges = outers.flatMap((o) => polygonEdges(o));
  for (const [a, b] of polygonEdges(inner)) {
    const ts = [0, 1];
    for (const [c, d] of oEdges) {
      const r = segmentIntersection(a, b, c, d);
      if (r.kind === 'point') ts.push(r.t);
      else if (r.kind === 'overlap') ts.push(r.tStart, r.tEnd);
    }
    ts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < ts.length; i++) {
      if (ts[i + 1]! - ts[i]! <= 1e-9) continue;
      const t = (ts[i]! + ts[i + 1]!) / 2;
      if (!inAny({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
    }
  }
  if (outers.length === 1) return true; // a simple polygon has no holes: the boundary test suffices
  const covered = outers.reduce((s, o) => s + clippedArea(o, inner), 0);
  return covered >= area(inner) * (1 - 1e-6) - 1;
}

/** Door swing sector (quarter disc, radius = opening width), following the 2D drawing convention. */
export function doorSwingPolygon(o: OpeningElement, wall: WallElement): Vec2[] | null {
  if (o.swing === 'none' || wallLength(wall) <= EPS) return null;
  const ow = openingWorld(o, wall);
  const left = o.swing.startsWith('left');
  const side = o.swing.endsWith('in') ? 1 : -1;
  const hinge = left ? ow.start : ow.end;
  const closedEnd = left ? ow.end : ow.start;
  const openEnd = add(hinge, scale(perp(ow.direction), side * o.widthMm));
  const a0 = Math.atan2(closedEnd.y - hinge.y, closedEnd.x - hinge.x);
  const c = (closedEnd.x - hinge.x) * (openEnd.y - hinge.y) - (closedEnd.y - hinge.y) * (openEnd.x - hinge.x);
  const s = c > 0 ? 1 : -1;
  const pts: Vec2[] = [hinge];
  for (let k = 0; k <= SWING_SEGMENTS; k++) {
    const a = a0 + (s * (Math.PI / 2) * k) / SWING_SEGMENTS;
    pts.push({ x: hinge.x + o.widthMm * Math.cos(a), y: hinge.y + o.widthMm * Math.sin(a) });
  }
  return ensureCCW(pts);
}

/** Door or full-height plain opening at floor level: usable to enter a room on foot. */
const isPassable = (o: OpeningElement): boolean =>
  o.widthMm >= ACCESS_CORRIDOR_MM - EPS &&
  (o.openingKind === 'door' || (o.openingKind === 'opening' && o.sillHeightMm <= EPS && o.heightMm >= ACCESS_HEIGHT_MM - EPS));

const nameOf = (el: Element | undefined, project: Project): string => {
  if (!el) return '';
  if (el.name) return el.name;
  if (el.type === 'component') return project.componentDefinitions[el.definitionId]?.name ?? el.id;
  return el.id;
};

// ------------------------------------------------------------------ model extraction

interface Placed {
  el: ComponentElement;
  def: ComponentDefinition;
  body: Solid;
}

interface Model {
  project: Project;
  rooms: RoomElement[];
  walls: WallElement[];
  openings: OpeningElement[];
  components: Placed[];
  /** Wall pieces + obstacles + component bodies. */
  solids: Solid[];
  wallOf: Map<Id, WallElement>;
}

function buildModel(project: Project): Model {
  const visible = Object.values(project.elements).filter((e) => isElementVisible(project, e));
  const rooms = visible.filter((e): e is RoomElement => e.type === 'room');
  const walls = visible.filter((e): e is WallElement => e.type === 'wall');
  const wallOf = new Map(walls.map((w) => [w.id, w]));
  const openings = visible.filter((e): e is OpeningElement => e.type === 'opening' && wallOf.has(e.hostWallId));
  const solids: Solid[] = [];
  for (const w of walls) {
    const own = openings.filter((o) => o.hostWallId === w.id);
    for (const p of wallSolidPieces(w, own)) solids.push(solid(w.id, 'wall', w.levelId, p));
  }
  for (const o of visible.filter((e): e is ObstacleElement => e.type === 'obstacle')) {
    solids.push(solid(o.id, 'obstacle', o.levelId,
      orientedBoxPrism(o.position, o.widthMm, o.depthMm, o.rotationDeg, o.baseElevationMm, o.baseElevationMm + o.heightMm)));
  }
  const components: Placed[] = [];
  for (const el of visible) {
    if (el.type !== 'component') continue;
    const def = project.componentDefinitions[el.definitionId];
    if (!def) continue;
    const body = solid(el.id, 'component', el.levelId, {
      footprint: componentFootprint(el, def), minZ: el.baseElevationMm, maxZ: el.baseElevationMm + effectiveComponentSize(el, def).heightMm,
    });
    components.push({ el, def, body });
    solids.push(body);
  }
  return { project, rooms, walls, openings, components, solids, wallOf };
}

/** Smallest room on the level whose closed outline contains p. */
function roomAt(m: Model, levelId: Id, p: Vec2): RoomElement | undefined {
  let best: RoomElement | undefined;
  let bestArea = Infinity;
  for (const r of m.rooms) {
    if (r.levelId !== levelId || pointPolygonRelation(p, r.outline) === 'outside') continue;
    const a = area(r.outline);
    if (a < bestArea) {
      best = r;
      bestArea = a;
    }
  }
  return best;
}

// ------------------------------------------------------------------ rules

function collisionRule(m: Model, out: Issue[]): void {
  const { project } = m;
  for (const c of m.components) {
    for (const s of m.solids) {
      if (s.id === c.el.id || s.levelId !== c.el.levelId) continue;
      // Component pairs once (ordered by id).
      if (s.kind === 'component' && s.id < c.el.id) continue;
      if (!solidsOverlap(c.body, s)) continue;
      out.push(issue('layout.collision', 'collision', [c.el.id, s.id], bboxCenterOfOverlap(c.body.bbox, s.bbox), {
        a: nameOf(c.el, project),
        b: nameOf(project.elements[s.id], project),
      }));
    }
  }
}

function headroomRule(m: Model, out: Issue[]): void {
  for (const c of m.components) {
    if (CEILING_PENETRATING.has(c.def.category)) continue;
    const room = roomAt(m, c.el.levelId, c.el.position);
    if (!room) continue;
    const top = c.el.baseElevationMm + effectiveComponentSize(c.el, c.def).heightMm;
    const ceiling = room.floorElevationMm + room.ceilingHeightMm;
    if (top > ceiling + EPS) {
      out.push(issue('layout.headroom', 'collision', [c.el.id, room.id], c.el.position, {
        name: nameOf(c.el, m.project), room: nameOf(room, m.project), topMm: Math.round(top), ceilingMm: Math.round(ceiling),
      }));
    }
  }
}

function outsideRoomRule(m: Model, out: Issue[]): void {
  for (const c of m.components) {
    const outlines = m.rooms
      .filter((r) => r.levelId === c.el.levelId && bboxOverlap(c.body.bbox, boundingBox(r.outline)))
      .map((r) => r.outline);
    const inside = polygonInsideUnion(c.body.prism.footprint, outlines);
    if (!inside) out.push(issue('layout.outside-room', 'warning', [c.el.id], c.el.position, { name: nameOf(c.el, m.project) }));
  }
}

interface WorldZone {
  owner: Placed;
  name: string;
  kind: string;
  polygon: Vec2[];
  bbox: BBox;
  minZ: number;
  maxZ: number;
}

function worldZones(m: Model): WorldZone[] {
  const zones: WorldZone[] = [];
  for (const c of m.components) {
    for (const z of c.def.zones) {
      const polygon = zoneWorldPolygon(c.el, z, c.def);
      const { minZ, maxZ } = zoneWorldZRange(c.el, z, c.def);
      zones.push({ owner: c, name: z.name || z.id, kind: z.kind, polygon, bbox: boundingBox(polygon), minZ, maxZ });
    }
  }
  return zones;
}

function zoneBlockedRule(m: Model, zones: WorldZone[], out: Issue[]): void {
  const found = new Map<string, { owner: Placed; blocker: Solid; names: string[]; at: Vec2 }>();
  for (const z of zones) {
    for (const s of m.solids) {
      if (s.id === z.owner.el.id || s.levelId !== z.owner.el.levelId) continue;
      if (!zOverlap(z.minZ, z.maxZ, s.prism.minZ, s.prism.maxZ) || !bboxOverlap(z.bbox, s.bbox)) continue;
      if (!polygonsOverlap(z.polygon, s.prism.footprint)) continue;
      const key = `${z.owner.el.id}|${s.id}`;
      const hit = found.get(key) ?? { owner: z.owner, blocker: s, names: [], at: bboxCenterOfOverlap(z.bbox, s.bbox) };
      if (!hit.names.includes(z.name)) hit.names.push(z.name);
      found.set(key, hit);
    }
  }
  for (const h of found.values()) {
    out.push(issue('layout.zone-blocked', 'warning', [h.owner.el.id, h.blocker.id], h.at, {
      name: nameOf(h.owner.el, m.project), zones: h.names.join(', '), blocker: nameOf(m.project.elements[h.blocker.id], m.project),
    }));
  }
}

function doorRules(m: Model, out: Issue[]): void {
  const { project } = m;
  const targets = m.solids.filter((s) => s.kind !== 'wall');
  for (const o of m.openings) {
    const wall = m.wallOf.get(o.hostWallId)!;
    if (wallLength(wall) <= EPS) continue;
    const z0 = wall.baseElevationMm + o.sillHeightMm;
    const z1 = z0 + o.heightMm;
    const blocked = new Set<Id>();
    if (o.openingKind === 'door') {
      const cut = solid(o.id, 'wall', o.levelId, { footprint: openingWorld(o, wall).polygon, minZ: z0, maxZ: z1 });
      for (const s of targets) {
        if (s.levelId !== o.levelId || !solidsOverlap(cut, s)) continue;
        blocked.add(s.id);
        out.push(issue('layout.door-blocked', 'warning', [o.id, s.id], bboxCenterOfOverlap(cut.bbox, s.bbox), {
          door: nameOf(o, project), name: nameOf(project.elements[s.id], project),
        }));
      }
    }
    const sector = doorSwingPolygon(o, wall);
    if (!sector) continue;
    const sw = solid(o.id, 'wall', o.levelId, { footprint: sector, minZ: z0, maxZ: z1 });
    for (const s of targets) {
      if (s.levelId !== o.levelId || blocked.has(s.id) || !solidsOverlap(sw, s)) continue;
      out.push(issue('layout.door-swing', 'warning', [o.id, s.id], bboxCenterOfOverlap(sw.bbox, s.bbox), {
        door: nameOf(o, project), name: nameOf(project.elements[s.id], project),
      }));
    }
  }
}

// ------------------------------------------------------------------ access (grid flood fill)

interface Grid {
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  reached: Uint8Array;
}

const cellCenter = (g: Pick<Grid, 'x0' | 'y0' | 'cell'>, i: number, j: number): Vec2 => ({ x: g.x0 + (i + 0.5) * g.cell, y: g.y0 + (j + 0.5) * g.cell });

/** Flood fill for one room; null if the room has no passable entry. */
function floodRoom(m: Model, room: RoomElement): Grid | null {
  const half = ACCESS_CORRIDOR_MM / 2;
  const rb = boundingBox(room.outline);
  const w = rb.maxX - rb.minX;
  const h = rb.maxY - rb.minY;
  const cell = Math.max(ACCESS_CELL_MM, Math.ceil(Math.sqrt((w * h) / MAX_CELLS)));
  const nx = Math.max(1, Math.ceil(w / cell));
  const ny = Math.max(1, Math.ceil(h / cell));
  const g = { x0: rb.minX, y0: rb.minY, cell };
  const N = nx * ny;
  const free = new Uint8Array(N);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (pointPolygonRelation(cellCenter(g, i, j), room.outline) !== 'outside') free[j * nx + i] = 1;
  }
  const band0 = room.floorElevationMm;
  const band1 = band0 + ACCESS_HEIGHT_MM;
  for (const s of m.solids) {
    if (s.levelId !== room.levelId || !zOverlap(band0, band1, s.prism.minZ, s.prism.maxZ)) continue;
    const grown = offsetPolygon(s.prism.footprint, half);
    const b = boundingBox(grown);
    if (b.maxX < rb.minX || b.minX > rb.maxX || b.maxY < rb.minY || b.minY > rb.maxY) continue;
    const i0 = Math.max(0, Math.floor((b.minX - g.x0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((b.maxX - g.x0) / cell));
    const j0 = Math.max(0, Math.floor((b.minY - g.y0) / cell));
    const j1 = Math.min(ny - 1, Math.floor((b.maxY - g.y0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i;
      if (free[k] && pointPolygonRelation(cellCenter(g, i, j), grown) === 'inside') free[k] = 0;
    }
  }
  // Seeds
  const seeds: number[] = [];
  if (room.roomKind === 'outdoor') {
    const edges = polygonEdges(room.outline);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!free[k]) continue;
      const p = cellCenter(g, i, j);
      if (edges.some(([a, b]) => distancePointSegment(p, a, b) <= cell)) seeds.push(k);
    }
  } else {
    for (const o of doorsOfRoom(m, room)) {
      const wall = m.wallOf.get(o.hostWallId)!;
      const ow = openingWorld(o, wall);
      const n = perp(ow.direction);
      const reach = wall.thicknessMm / 2 + half + cell;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (!free[k]) continue;
        const d = sub(cellCenter(g, i, j), ow.center);
        const along = d.x * ow.direction.x + d.y * ow.direction.y;
        const across = d.x * n.x + d.y * n.y;
        if (Math.abs(along) <= o.widthMm / 2 && Math.abs(across) <= reach) seeds.push(k);
      }
    }
  }
  const reached = new Uint8Array(N);
  const q: number[] = Array.from(new Set(seeds));
  for (const k of q) reached[k] = 1;
  for (let head = 0; head < q.length; head++) {
    const k = q[head]!;
    const i = k % nx;
    const j = (k - i) / nx;
    const nb = [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, j > 0 ? k - nx : -1, j < ny - 1 ? k + nx : -1];
    for (const t of nb) {
      if (t >= 0 && free[t] && !reached[t]) {
        reached[t] = 1;
        q.push(t);
      }
    }
  }
  return { ...g, nx, ny, reached };
}

/** Passable openings whose centre lies on the room outline (within half the wall thickness). */
function doorsOfRoom(m: Model, room: RoomElement): OpeningElement[] {
  const edges = polygonEdges(room.outline);
  return m.openings.filter((o) => {
    if (o.levelId !== room.levelId || !isPassable(o)) return false;
    const wall = m.wallOf.get(o.hostWallId)!;
    if (wallLength(wall) <= EPS) return false;
    const c = openingWorld(o, wall).center;
    return edges.some(([a, b]) => distancePointSegment(c, a, b) <= wall.thicknessMm / 2 + 1);
  });
}

function zoneReached(g: Grid, zone: WorldZone): boolean {
  const i0 = Math.max(0, Math.floor((zone.bbox.minX - g.x0) / g.cell));
  const i1 = Math.min(g.nx - 1, Math.floor((zone.bbox.maxX - g.x0) / g.cell));
  const j0 = Math.max(0, Math.floor((zone.bbox.minY - g.y0) / g.cell));
  const j1 = Math.min(g.ny - 1, Math.floor((zone.bbox.maxY - g.y0) / g.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    if (g.reached[j * g.nx + i] && pointPolygonRelation(cellCenter(g, i, j), zone.polygon) === 'inside') return true;
  }
  return false;
}

function accessRule(m: Model, zones: WorldZone[], out: Issue[]): void {
  const grids = new Map<Id, Grid | null>();
  const unreachable = new Map<Id, { owner: Placed; names: string[]; at: Vec2; room: RoomElement }>();
  const noDoor = new Set<Id>();
  for (const z of zones) {
    if (z.kind !== 'maintenance' && z.kind !== 'access') continue;
    const room = roomAt(m, z.owner.el.levelId, centroid(z.polygon));
    if (!room) continue;
    if (room.roomKind !== 'outdoor' && doorsOfRoom(m, room).length === 0) {
      noDoor.add(room.id);
      continue;
    }
    if (!grids.has(room.id)) grids.set(room.id, floodRoom(m, room));
    const g = grids.get(room.id);
    if (!g || zoneReached(g, z)) continue;
    const hit = unreachable.get(z.owner.el.id) ?? { owner: z.owner, names: [], at: centroid(z.polygon), room };
    hit.names.push(z.name);
    unreachable.set(z.owner.el.id, hit);
  }
  for (const id of noDoor) {
    const room = m.project.elements[id] as RoomElement;
    out.push(issue('layout.no-door', 'missing-info', [id], centroid(room.outline), { room: nameOf(room, m.project) }));
  }
  for (const h of unreachable.values()) {
    out.push(issue('layout.access', 'warning', [h.owner.el.id], h.at, {
      name: nameOf(h.owner.el, m.project), zones: h.names.join(', '), room: nameOf(h.room, m.project), corridorMm: ACCESS_CORRIDOR_MM,
    }));
  }
}

function clearanceUnverifiedRule(m: Model, out: Issue[]): void {
  for (const c of m.components) {
    if (c.def.category !== 'boiler' || c.el.phase !== 'proposed' || c.def.zones.length === 0) continue;
    out.push(issue('layout.clearance-unverified', 'unverified', [c.el.id], c.el.position, { name: nameOf(c.el, m.project) }));
  }
}

// ------------------------------------------------------------------ entry point

export function analyzeLayout(project: Project): Issue[] {
  const m = buildModel(project);
  const zones = worldZones(m);
  const out: Issue[] = [];
  collisionRule(m, out);
  headroomRule(m, out);
  outsideRoomRule(m, out);
  zoneBlockedRule(m, zones, out);
  doorRules(m, out);
  accessRule(m, zones, out);
  clearanceUnverifiedRule(m, out);
  const seen = new Set<string>();
  return out.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}
