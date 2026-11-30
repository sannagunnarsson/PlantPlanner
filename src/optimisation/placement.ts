/**
 * Heuristic placement generator for ONE component (typically the proposed boiler) in one room.
 *
 * Pure TypeScript (no React/stores). The result is a heuristic RANKING of a sampled grid of
 * positions x rotations, scored by a weighted sum (lower is better). It is never "optimal",
 * never "approved": only the listed geometric criteria are considered.
 *
 * Method
 * 1. Context (once): every element visible in the active alternative except the target is turned
 *    into static solids (wall pieces around openings, obstacles, other component bodies), other
 *    components' zones, door leaf cuts and swing sectors - the same geometry as analyzeLayout.
 * 2. Grid: positions on world multiples of `stepMm` covering the room's bounding box, for each
 *    requested rotation (absolute degrees; `mirrored` and base elevation are kept).
 * 3. Cheap stage (every candidate): footprint bbox + polygon-inside-room test (outside-room),
 *    headroom (smallest room containing the centre), 3D prism collision vs static solids -> any of
 *    these rejects. Survivors get penalties: zone-blocked, door-blocked and door-swing counts
 *    (same rule semantics as layout.ts), estimated route lengths, flue descent, wall clearance and
 *    displacement.
 * 4. Exact stage (top K by cheap score, K = max(3 x maxResults, 30)): analyzeLayout is run on a
 *    shallow project copy with only the target moved/rotated. Its layout.* issues involving the
 *    target replace the cheap counts, and layout.access (100 mm flood fill) is evaluated only
 *    here - it is too slow for every grid point. Access issues are counted relative to a baseline
 *    without the target, so pre-existing unrelated access issues do not count.
 *
 * Route lengths are ESTIMATES: 3D Manhattan distance (|dx|+|dy|+|dz|) from the target's port to
 * the port it is connected to. Connections are (a) routes whose fromPort/toPort reference the
 * target (the other end's port, or the route's far end point if that end is free) and (b) direct
 * port contacts at the current placement (another visible port of the same network within 5 mm,
 * e.g. a conveyor outlet feeding the boiler inlet). Route geometry, obstacles along the way and
 * the route checks are not evaluated; when a placement is applied, attached route END POINTS
 * follow the ports (reattachRoutes) but intermediate points are not re-routed.
 */
import type {
  ComponentDefinition, ComponentElement, Element, Id, NetworkKind, ObstacleElement, OpeningElement, Project, RoomElement, Vec2, Vec3, WallElement,
} from '@/domain/schema';
import {
  EPS, area, boundingBox, componentFootprint, effectiveComponentSize, componentLocalToWorld, ensureCCW, openingWorld, orientedBoxPrism,
  pointPolygonRelation, polygonDistance, polygonsOverlap, wallLength, zoneWorldPolygon, zoneWorldZRange,
  type BBox, type Prism,
} from '@/geometry';
import { isElementVisible } from '@/commands/visibility';
import { analyzeLayout, doorSwingPolygon, polygonInsideUnion, wallSolidPieces } from '@/analysis/layout';
import { elementWorldPorts, findWorldPort } from '@/networks/ports';

// ------------------------------------------------------------------ public types

export const PLACEMENT_ROTATIONS = [0, 90, 180, 270] as const;
export type PlacementRotation = (typeof PLACEMENT_ROTATIONS)[number];

export const PLACEMENT_CRITERIA = [
  'zoneBlocked', 'doorBlocked', 'doorSwing', 'access', 'fuelRoute', 'flueRoute', 'otherRoutes', 'flueDescent', 'wallClearance', 'displacement',
] as const;
export type PlacementCriterion = (typeof PLACEMENT_CRITERIA)[number];

/** Points per unit of each criterion (count or metre). wallClearance is a bonus (subtracted). */
export type PlacementWeights = Record<PlacementCriterion, number>;

export const DEFAULT_PLACEMENT_WEIGHTS: Readonly<PlacementWeights> = Object.freeze({
  zoneBlocked: 1000,
  doorBlocked: 2000,
  doorSwing: 800,
  access: 1500,
  fuelRoute: 10,
  flueRoute: 15,
  otherRoutes: 5,
  flueDescent: 50,
  wallClearance: 20,
  displacement: 2,
});

export const CRITERION_UNIT: Readonly<Record<PlacementCriterion, 'count' | 'm'>> = Object.freeze({
  zoneBlocked: 'count', doorBlocked: 'count', doorSwing: 'count', access: 'count',
  fuelRoute: 'm', flueRoute: 'm', otherRoutes: 'm', flueDescent: 'm', wallClearance: 'm', displacement: 'm',
});

/** Wall clearance counts up to this distance (mm); more space earns no further bonus. */
export const WALL_CLEARANCE_CAP_MM = 1000;
/** Two ports closer than this (mm) at the current placement are treated as directly connected. */
export const PORT_CONTACT_TOL_MM = 5;
export const DEFAULT_STEP_MM = 250;
export const MIN_STEP_MM = 50;
export const DEFAULT_MAX_RESULTS = 10;

export interface PlacementRequest {
  componentId: Id;
  roomId: Id;
  stepMm?: number;
  rotationsDeg?: readonly number[];
  weights?: Partial<PlacementWeights>;
  maxResults?: number;
}

export type RejectReason = 'outside-room' | 'headroom' | 'collision';

export interface CriterionScore {
  key: PlacementCriterion;
  /** Raw value in `unit`; null when not evaluated. */
  value: number | null;
  unit: 'count' | 'm';
  /** Contribution to the score (weight x value; negative for the clearance bonus). */
  weighted: number;
}

export interface PlacementCandidate {
  position: Vec2;
  rotationDeg: number;
  score: number;
  breakdown: CriterionScore[];
  /** Ids of the layout issues (exact stage) that involve the component at this placement. */
  issueIds: string[];
  /** Hard-constraint violations (always empty for ranked candidates; may be set for `current`). */
  violations: RejectReason[];
}

export interface PlacementConnection {
  portId: Id;
  network: NetworkKind;
  via: 'route' | 'contact';
  routeId?: Id;
  /** Counterpart position (world mm). */
  target: Vec3;
}

export interface PlacementCounts {
  /** Grid points x rotations tested. */
  evaluated: number;
  accepted: number;
  rejected: Record<RejectReason, number>;
  /** Candidates that went through the exact stage (analyzeLayout incl. access). */
  exactEvaluated: number;
}

export interface PlacementResultOk {
  ok: true;
  componentId: Id;
  roomId: Id;
  stepMm: number;
  rotationsDeg: number[];
  weights: PlacementWeights;
  candidates: PlacementCandidate[];
  /** The component's current placement scored the same way (for comparison). */
  current: PlacementCandidate;
  connections: PlacementConnection[];
  counts: PlacementCounts;
  runtimeMs: number;
}

export type PlacementError =
  | 'component-not-found' | 'not-a-component' | 'definition-missing' | 'not-visible' | 'room-not-found' | 'level-mismatch'
  | 'invalid-step' | 'no-rotations';

export type PlacementResult = PlacementResultOk | { ok: false; error: PlacementError };

export interface PlacementProgress {
  phase: 'grid' | 'exact' | 'done';
  done: number;
  total: number;
}

// ------------------------------------------------------------------ context

interface Solid {
  id: Id;
  kind: 'wall' | 'obstacle' | 'component';
  prism: Prism;
  bbox: BBox;
}

interface ZoneShape {
  ownerId: Id;
  polygon: Vec2[];
  bbox: BBox;
  minZ: number;
  maxZ: number;
}

interface DoorShape {
  id: Id;
  cut: { polygon: Vec2[]; bbox: BBox } | null;
  swing: { polygon: Vec2[]; bbox: BBox } | null;
  minZ: number;
  maxZ: number;
}

interface LocalShape {
  rotationDeg: number;
  /** Footprint relative to the position. */
  footprint: Vec2[];
  half: { x: number; y: number };
  zones: Array<{ polygon: Vec2[]; minZ: number; maxZ: number }>;
  /** Port offsets (world-aligned, relative to the position; z absolute). */
  ports: Map<Id, Vec3>;
}

interface Context {
  project: Project;
  target: ComponentElement;
  def: ComponentDefinition;
  room: RoomElement;
  roomBBox: BBox;
  levelRooms: RoomElement[];
  solids: Solid[];
  walls: Solid[];
  zones: ZoneShape[];
  doors: DoorShape[];
  connections: PlacementConnection[];
  portFlow: Map<Id, 'in' | 'out' | 'bidirectional'>;
  minZ: number;
  maxZ: number;
  baselineAccess: Set<string>;
  exempt: boolean;
}

const CEILING_PENETRATING = new Set<ComponentDefinition['category']>(['chimney', 'ventilation-duct']);

const mkSolid = (id: Id, kind: Solid['kind'], prism: Prism): Solid => {
  const footprint = ensureCCW([...prism.footprint]);
  return { id, kind, prism: { ...prism, footprint }, bbox: boundingBox(footprint) };
};

const bboxOverlap = (a: BBox, b: BBox): boolean =>
  Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > EPS && Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > EPS;
const zOverlap = (a0: number, a1: number, b0: number, b1: number): boolean => Math.min(a1, b1) - Math.max(a0, b0) > EPS;
const translate = (poly: readonly Vec2[], p: Vec2): Vec2[] => poly.map((v) => ({ x: v.x + p.x, y: v.y + p.y }));

function withPlacement(project: Project, target: ComponentElement, position: Vec2, rotationDeg: number): Project {
  return { ...project, elements: { ...project.elements, [target.id]: { ...target, position, rotationDeg } } };
}

function withoutTarget(project: Project, id: Id): Project {
  const elements = { ...project.elements };
  delete elements[id];
  return { ...project, elements };
}

function buildConnections(project: Project, target: ComponentElement): PlacementConnection[] {
  const out: PlacementConnection[] = [];
  const routed = new Set<Id>();
  const ports = elementWorldPorts(project, target);
  const byId = new Map(ports.map((p) => [p.portId, p]));
  const routes = Object.values(project.elements)
    .filter((e): e is Extract<Element, { type: 'route' }> => e.type === 'route' && isElementVisible(project, e))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const r of routes) {
    const ends: Array<[typeof r.fromPort, typeof r.toPort, Vec3 | undefined]> = [
      [r.fromPort, r.toPort, r.points[r.points.length - 1]],
      [r.toPort, r.fromPort, r.points[0]],
    ];
    for (const [mine, other, farPoint] of ends) {
      if (!mine || mine.elementId !== target.id || !byId.has(mine.portId)) continue;
      if (other?.elementId === target.id) continue;
      const otherPos = other ? findWorldPort(project, other)?.position : farPoint;
      if (!otherPos) continue;
      out.push({ portId: mine.portId, network: byId.get(mine.portId)!.network, via: 'route', routeId: r.id, target: { ...otherPos } });
      routed.add(mine.portId);
    }
  }
  // Direct contacts with other visible ports (same network) at the current placement.
  const others = Object.values(project.elements)
    .filter((e) => e.id !== target.id && isElementVisible(project, e))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .flatMap((e) => elementWorldPorts(project, e));
  for (const p of ports) {
    if (routed.has(p.portId)) continue;
    const hit = others.find((q) => q.network === p.network &&
      Math.hypot(q.position.x - p.position.x, q.position.y - p.position.y, q.position.z - p.position.z) <= PORT_CONTACT_TOL_MM);
    if (hit) out.push({ portId: p.portId, network: p.network, via: 'contact', target: { ...hit.position } });
  }
  return out;
}

type ContextResult = { ok: true; ctx: Context } | { ok: false; error: PlacementError };

function buildContext(project: Project, req: PlacementRequest): ContextResult {
  const el = project.elements[req.componentId];
  if (!el) return { ok: false, error: 'component-not-found' };
  if (el.type !== 'component') return { ok: false, error: 'not-a-component' };
  const def = project.componentDefinitions[el.definitionId];
  if (!def) return { ok: false, error: 'definition-missing' };
  if (!isElementVisible(project, el)) return { ok: false, error: 'not-visible' };
  const room = project.elements[req.roomId];
  if (!room || room.type !== 'room') return { ok: false, error: 'room-not-found' };
  if (room.levelId !== el.levelId) return { ok: false, error: 'level-mismatch' };

  const visible = Object.values(project.elements).filter((e) => e.id !== el.id && e.levelId === el.levelId && isElementVisible(project, e));
  const walls = visible.filter((e): e is WallElement => e.type === 'wall');
  const wallOf = new Map(walls.map((w) => [w.id, w]));
  const openings = visible.filter((e): e is OpeningElement => e.type === 'opening' && wallOf.has(e.hostWallId));
  const solids: Solid[] = [];
  const wallSolids: Solid[] = [];
  for (const w of walls) {
    for (const p of wallSolidPieces(w, openings.filter((o) => o.hostWallId === w.id))) {
      const s = mkSolid(w.id, 'wall', p);
      solids.push(s);
      wallSolids.push(s);
    }
  }
  for (const o of visible.filter((e): e is ObstacleElement => e.type === 'obstacle')) {
    solids.push(mkSolid(o.id, 'obstacle', orientedBoxPrism(o.position, o.widthMm, o.depthMm, o.rotationDeg, o.baseElevationMm, o.baseElevationMm + o.heightMm)));
  }
  const zones: ZoneShape[] = [];
  for (const c of visible) {
    if (c.type !== 'component') continue;
    const d = project.componentDefinitions[c.definitionId];
    if (!d) continue;
    solids.push(mkSolid(c.id, 'component', { footprint: componentFootprint(c, d), minZ: c.baseElevationMm, maxZ: c.baseElevationMm + effectiveComponentSize(c, d).heightMm }));
    for (const z of d.zones) {
      const polygon = zoneWorldPolygon(c, z, d);
      const { minZ, maxZ } = zoneWorldZRange(c, z, d);
      zones.push({ ownerId: c.id, polygon, bbox: boundingBox(polygon), minZ, maxZ });
    }
  }
  const doors: DoorShape[] = [];
  for (const o of openings) {
    const wall = wallOf.get(o.hostWallId)!;
    if (wallLength(wall) <= EPS) continue;
    const minZ = wall.baseElevationMm + o.sillHeightMm;
    const maxZ = minZ + o.heightMm;
    const cutPoly = o.openingKind === 'door' ? ensureCCW(openingWorld(o, wall).polygon) : null;
    const swingPoly = doorSwingPolygon(o, wall);
    if (!cutPoly && !swingPoly) continue;
    doors.push({
      id: o.id,
      cut: cutPoly ? { polygon: cutPoly, bbox: boundingBox(cutPoly) } : null,
      swing: swingPoly ? { polygon: swingPoly, bbox: boundingBox(swingPoly) } : null,
      minZ, maxZ,
    });
  }
  const levelRooms = visible.filter((e): e is RoomElement => e.type === 'room');
  if (!levelRooms.some((r) => r.id === room.id)) levelRooms.push(room);
  const portFlow = new Map(def.ports.map((p) => [p.id, p.flow] as const));
  const baselineAccess = new Set(analyzeLayout(withoutTarget(project, el.id)).filter((i) => i.ruleId === 'layout.access').map((i) => i.id));
  return {
    ok: true,
    ctx: {
      project, target: el, def, room, roomBBox: boundingBox(room.outline), levelRooms, solids, walls: wallSolids, zones, doors,
      connections: buildConnections(project, el), portFlow,
      minZ: el.baseElevationMm, maxZ: el.baseElevationMm + effectiveComponentSize(el, def).heightMm, baselineAccess,
      exempt: CEILING_PENETRATING.has(def.category),
    },
  };
}

function localShape(ctx: Context, rotationDeg: number): LocalShape {
  const o = { x: 0, y: 0 };
  const inst = { position: o, rotationDeg, mirrored: ctx.target.mirrored, baseElevationMm: ctx.target.baseElevationMm, sizeOverride: ctx.target.sizeOverride };
  const footprint = ensureCCW(componentFootprint(inst, ctx.def));
  const b = boundingBox(footprint);
  const zones = ctx.def.zones.map((z) => ({ polygon: zoneWorldPolygon(inst, z, ctx.def), ...zoneWorldZRange(inst, z, ctx.def) }));
  const ports = new Map(ctx.def.ports.map((p) => [p.id, componentLocalToWorld(inst, p.local, ctx.def)] as const));
  return { rotationDeg, footprint, half: { x: Math.max(-b.minX, b.maxX), y: Math.max(-b.minY, b.maxY) }, zones, ports };
}

// ------------------------------------------------------------------ evaluation

interface Cheap {
  position: Vec2;
  rotationDeg: number;
  violations: RejectReason[];
  values: Record<PlacementCriterion, number | null>;
}

/** Smallest room on the level containing p. */
function roomAt(rooms: readonly RoomElement[], p: Vec2): RoomElement | undefined {
  let best: RoomElement | undefined;
  let bestArea = Infinity;
  for (const r of rooms) {
    if (pointPolygonRelation(p, r.outline) === 'outside') continue;
    const a = area(r.outline);
    if (a < bestArea) { best = r; bestArea = a; }
  }
  return best;
}

function evaluateCheap(ctx: Context, shape: LocalShape, position: Vec2, stopAtFirstViolation: boolean): Cheap {
  const violations: RejectReason[] = [];
  const values = Object.fromEntries(PLACEMENT_CRITERIA.map((k) => [k, null])) as Cheap['values'];
  const fp = translate(shape.footprint, position);
  const fb = boundingBox(fp);
  const rb = ctx.roomBBox;
  const inBBox = fb.minX >= rb.minX - EPS && fb.maxX <= rb.maxX + EPS && fb.minY >= rb.minY - EPS && fb.maxY <= rb.maxY + EPS;
  if (!inBBox || !polygonInsideUnion(fp, [ctx.room.outline])) {
    violations.push('outside-room');
    if (stopAtFirstViolation) return { position, rotationDeg: shape.rotationDeg, violations, values };
  }
  if (!ctx.exempt) {
    const r = roomAt(ctx.levelRooms, position);
    if (r && ctx.maxZ > r.floorElevationMm + r.ceilingHeightMm + EPS) {
      violations.push('headroom');
      if (stopAtFirstViolation) return { position, rotationDeg: shape.rotationDeg, violations, values };
    }
  }
  for (const s of ctx.solids) {
    if (!zOverlap(ctx.minZ, ctx.maxZ, s.prism.minZ, s.prism.maxZ) || !bboxOverlap(fb, s.bbox)) continue;
    if (polygonsOverlap(fp, s.prism.footprint)) { violations.push('collision'); break; }
  }
  if (violations.length && stopAtFirstViolation) return { position, rotationDeg: shape.rotationDeg, violations, values };

  // Zone-blocked: own zones vs solids (distinct blockers) + other zones vs the body (distinct owners).
  const zonesWorld = shape.zones.map((z) => {
    const polygon = translate(z.polygon, position);
    return { polygon, bbox: boundingBox(polygon), minZ: z.minZ, maxZ: z.maxZ };
  });
  const blockers = new Set<Id>();
  for (const z of zonesWorld) {
    for (const s of ctx.solids) {
      if (blockers.has(s.id) || !zOverlap(z.minZ, z.maxZ, s.prism.minZ, s.prism.maxZ) || !bboxOverlap(z.bbox, s.bbox)) continue;
      if (polygonsOverlap(z.polygon, s.prism.footprint)) blockers.add(s.id);
    }
  }
  const owners = new Set<Id>();
  for (const z of ctx.zones) {
    if (owners.has(z.ownerId) || !zOverlap(z.minZ, z.maxZ, ctx.minZ, ctx.maxZ) || !bboxOverlap(z.bbox, fb)) continue;
    if (polygonsOverlap(z.polygon, fp)) owners.add(z.ownerId);
  }
  values.zoneBlocked = blockers.size + owners.size;

  let doorBlocked = 0;
  let doorSwing = 0;
  for (const d of ctx.doors) {
    if (!zOverlap(d.minZ, d.maxZ, ctx.minZ, ctx.maxZ)) continue;
    if (d.cut && bboxOverlap(d.cut.bbox, fb) && polygonsOverlap(d.cut.polygon, fp)) { doorBlocked++; continue; }
    if (d.swing && bboxOverlap(d.swing.bbox, fb) && polygonsOverlap(d.swing.polygon, fp)) doorSwing++;
  }
  values.doorBlocked = doorBlocked;
  values.doorSwing = doorSwing;

  let fuel = 0;
  let flue = 0;
  let other = 0;
  let descent = 0;
  for (const c of ctx.connections) {
    const off = shape.ports.get(c.portId);
    if (!off) continue;
    const p = { x: position.x + off.x, y: position.y + off.y, z: off.z };
    const m = (Math.abs(p.x - c.target.x) + Math.abs(p.y - c.target.y) + Math.abs(p.z - c.target.z)) / 1000;
    if (c.network === 'fuel') fuel += m;
    else if (c.network === 'flue-gas') {
      flue += m;
      const flow = ctx.portFlow.get(c.portId);
      const drop = flow === 'in' ? c.target.z - p.z : p.z - c.target.z;
      descent += Math.max(0, drop) / 1000;
    } else other += m;
  }
  values.fuelRoute = fuel;
  values.flueRoute = flue;
  values.otherRoutes = other;
  values.flueDescent = descent;

  // Clearance from footprint + own zones to the nearest wall piece (capped).
  const envelope = [fp, ...zonesWorld.map((z) => z.polygon)];
  const eb = boundingBox(envelope.flat());
  const reach = { minX: eb.minX - WALL_CLEARANCE_CAP_MM, minY: eb.minY - WALL_CLEARANCE_CAP_MM, maxX: eb.maxX + WALL_CLEARANCE_CAP_MM, maxY: eb.maxY + WALL_CLEARANCE_CAP_MM };
  let clear = WALL_CLEARANCE_CAP_MM;
  for (const w of ctx.walls) {
    if (!bboxOverlap(reach, w.bbox)) continue;
    for (const poly of envelope) clear = Math.min(clear, polygonDistance(poly, w.prism.footprint));
    if (clear <= 0) break;
  }
  values.wallClearance = Math.max(0, clear) / 1000;
  values.displacement = Math.hypot(position.x - ctx.target.position.x, position.y - ctx.target.position.y) / 1000;
  return { position, rotationDeg: shape.rotationDeg, violations, values };
}

const HARD_RULES: Record<string, RejectReason> = {
  'layout.collision': 'collision', 'layout.outside-room': 'outside-room', 'layout.headroom': 'headroom',
};

/** Exact stage: analyzeLayout on the modified copy; returns issue-derived counts + violations. */
function evaluateExact(ctx: Context, c: Cheap): { violations: RejectReason[]; issueIds: string[]; counts: Pick<Cheap['values'], 'zoneBlocked' | 'doorBlocked' | 'doorSwing' | 'access'> } {
  const issues = analyzeLayout(withPlacement(ctx.project, ctx.target, c.position, c.rotationDeg));
  const id = ctx.target.id;
  const mine = issues.filter((i) => i.elementIds.includes(id));
  const violations = Array.from(new Set(mine.map((i) => HARD_RULES[i.ruleId]).filter((r): r is RejectReason => !!r)));
  const count = (rule: string) => mine.filter((i) => i.ruleId === rule).length;
  const access = issues.filter((i) => i.ruleId === 'layout.access' && !ctx.baselineAccess.has(i.id)).length;
  const relevant = new Set(['layout.zone-blocked', 'layout.door-blocked', 'layout.door-swing', 'layout.access', ...Object.keys(HARD_RULES)]);
  return {
    violations,
    issueIds: issues.filter((i) => relevant.has(i.ruleId) && (i.elementIds.includes(id) || (i.ruleId === 'layout.access' && !ctx.baselineAccess.has(i.id)))).map((i) => i.id).sort(),
    counts: { zoneBlocked: count('layout.zone-blocked'), doorBlocked: count('layout.door-blocked'), doorSwing: count('layout.door-swing'), access },
  };
}

function score(values: Cheap['values'], weights: PlacementWeights): { score: number; breakdown: CriterionScore[] } {
  let total = 0;
  const breakdown = PLACEMENT_CRITERIA.map((key) => {
    const value = values[key];
    const w = weights[key];
    const weighted = value === null ? 0 : key === 'wallClearance' ? -w * value : w * value;
    total += weighted;
    return { key, value, unit: CRITERION_UNIT[key], weighted };
  });
  return { score: total, breakdown };
}

const compareCand = (a: { score: number; rotationDeg: number; position: Vec2 }, b: typeof a): number =>
  a.score - b.score || a.rotationDeg - b.rotationDeg || a.position.x - b.position.x || a.position.y - b.position.y;

// ------------------------------------------------------------------ run (chunked)

export interface PlacementRun {
  /** Work for up to `budgetMs`; returns true when finished (result available). */
  step(budgetMs: number): boolean;
  readonly progress: PlacementProgress;
  readonly result: PlacementResult | null;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function normaliseRequest(req: PlacementRequest): { stepMm: number; rotations: number[]; weights: PlacementWeights; maxResults: number } {
  const rotations = Array.from(new Set((req.rotationsDeg ?? PLACEMENT_ROTATIONS).filter((r) => (PLACEMENT_ROTATIONS as readonly number[]).includes(r)))).sort((a, b) => a - b);
  const weights = { ...DEFAULT_PLACEMENT_WEIGHTS };
  for (const k of PLACEMENT_CRITERIA) {
    const v = req.weights?.[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) weights[k] = v;
  }
  return {
    stepMm: req.stepMm ?? DEFAULT_STEP_MM,
    rotations,
    weights,
    maxResults: Math.max(1, Math.floor(req.maxResults ?? DEFAULT_MAX_RESULTS)),
  };
}

export function createPlacementRun(project: Project, request: PlacementRequest): PlacementRun {
  const t0 = now();
  const { stepMm, rotations, weights, maxResults } = normaliseRequest(request);
  let result: PlacementResult | null = null;
  let progress: PlacementProgress = { phase: 'done', done: 0, total: 0 };
  const fail = (error: PlacementError): PlacementRun => {
    result = { ok: false, error };
    return { step: () => true, get progress() { return progress; }, get result() { return result; } };
  };
  if (!Number.isFinite(stepMm) || stepMm < MIN_STEP_MM) return fail('invalid-step');
  if (rotations.length === 0) return fail('no-rotations');
  const built = buildContext(project, request);
  if (!built.ok) return fail(built.error);
  const ctx = built.ctx;
  const shapes = rotations.map((r) => localShape(ctx, r));
  const rb = ctx.roomBBox;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let x = Math.ceil(rb.minX / stepMm) * stepMm; x <= rb.maxX + EPS; x += stepMm) xs.push(x);
  for (let y = Math.ceil(rb.minY / stepMm) * stepMm; y <= rb.maxY + EPS; y += stepMm) ys.push(y);
  const total = xs.length * ys.length * shapes.length;
  const rejected: Record<RejectReason, number> = { 'outside-room': 0, headroom: 0, collision: 0 };
  const accepted: Array<Cheap & { score: number }> = [];
  const topK = Math.max(3 * maxResults, 30);
  let index = 0;
  let exactQueue: Array<Cheap & { score: number }> | null = null;
  let exactIndex = 0;
  let exactRejected = 0;
  const finals: PlacementCandidate[] = [];
  progress = { phase: 'grid', done: 0, total };

  const finish = () => {
    // Current placement, scored the same way (all criteria incl. exact layout checks).
    const curShape = localShape(ctx, ctx.target.rotationDeg);
    const cur = evaluateCheap(ctx, curShape, ctx.target.position, false);
    const ex = evaluateExact(ctx, cur);
    Object.assign(cur.values, ex.counts);
    const cs = score(cur.values, weights);
    const current: PlacementCandidate = {
      position: { ...ctx.target.position }, rotationDeg: ctx.target.rotationDeg, score: cs.score, breakdown: cs.breakdown,
      issueIds: ex.issueIds, violations: Array.from(new Set([...cur.violations, ...ex.violations])),
    };
    finals.sort(compareCand);
    result = {
      ok: true, componentId: ctx.target.id, roomId: ctx.room.id, stepMm, rotationsDeg: rotations, weights,
      candidates: finals.slice(0, maxResults), current, connections: ctx.connections,
      counts: { evaluated: total, accepted: accepted.length - exactRejected, rejected, exactEvaluated: exactQueue?.length ?? 0 },
      runtimeMs: now() - t0,
    };
    progress = { phase: 'done', done: total, total };
  };

  const step = (budgetMs: number): boolean => {
    if (result) return true;
    const until = now() + budgetMs;
    const perRot = xs.length * ys.length;
    while (index < total) {
      const s = shapes[Math.floor(index / perRot)]!;
      const k = index % perRot;
      const pos = { x: xs[k % xs.length]!, y: ys[Math.floor(k / xs.length)]! };
      index++;
      const c = evaluateCheap(ctx, s, pos, true);
      if (c.violations.length) rejected[c.violations[0]!]++;
      else accepted.push({ ...c, score: score(c.values, weights).score });
      if ((index & 31) === 0) {
        progress = { phase: 'grid', done: index, total };
        if (now() >= until) return false;
      }
    }
    if (!exactQueue) {
      accepted.sort(compareCand);
      exactQueue = accepted.slice(0, topK);
      progress = { phase: 'exact', done: 0, total: exactQueue.length };
      if (now() >= until) return false;
    }
    while (exactIndex < exactQueue.length) {
      const c = exactQueue[exactIndex++]!;
      const ex = evaluateExact(ctx, c);
      progress = { phase: 'exact', done: exactIndex, total: exactQueue.length };
      if (ex.violations.length) {
        // Cheap and exact checks disagree (should not happen): trust analyzeLayout.
        rejected[ex.violations[0]!]++;
        exactRejected++;
      } else {
        const values = { ...c.values, ...ex.counts };
        const sc = score(values, weights);
        finals.push({ position: c.position, rotationDeg: c.rotationDeg, score: sc.score, breakdown: sc.breakdown, issueIds: ex.issueIds, violations: [] });
      }
      if (now() >= until && exactIndex < exactQueue.length) return false;
    }
    finish();
    return true;
  };

  return { step, get progress() { return progress; }, get result() { return result; } };
}

/** Synchronous convenience wrapper (tests, small grids). */
export function generatePlacements(project: Project, request: PlacementRequest): PlacementResult {
  const run = createPlacementRun(project, request);
  while (!run.step(Infinity)) { /* run to completion */ }
  return run.result!;
}

/** Default room for a component: smallest room on its level containing its position. */
export function defaultRoomFor(project: Project, componentId: Id): Id | null {
  const el = project.elements[componentId];
  if (!el || el.type !== 'component') return null;
  const rooms = Object.values(project.elements).filter((e): e is RoomElement => e.type === 'room' && e.levelId === el.levelId && isElementVisible(project, e));
  return roomAt(rooms, el.position)?.id ?? null;
}
