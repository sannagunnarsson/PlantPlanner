/**
 * Route metrics and geometric route checks. Pure; no React/store.
 * Checks are geometric only: nothing here states that a route is feasible, approved or compliant.
 */
import type { Id, Project, RouteElement, Vec2, Vec3, WallElement } from '@/domain/schema';
import {
  EPS, componentFootprint, effectiveComponentSize, dist3, ensureCCW, lerp3, radToDeg, segmentIntersection, sub3, wallOutline, orientedBoxPrism, offsetPolygon, openingWorld,
  type Prism,
} from '@/geometry';
import { isElementVisible } from '@/commands/visibility';
import type { Issue, IssueSeverity } from '@/analysis/types';
import { findWorldPort } from './ports';
import { portAcceptsNetwork } from './compat';
import type { RouteBend, RouteMetrics, RouteSegmentMetrics, WorldPort } from './types';

const POS_TOL_MM = 1;
const DIAM_TOL_MM = 1;
const CLIP_TOL_MM = 0.5;
/** Fuel conveyor inclination above which feasibility needs manufacturer verification. */
export const FUEL_INCLINATION_LIMIT_DEG = 45;
/** Flue segments descending steeper than this (away from the boiler) are flagged. */
const FLUE_DOWN_TOL_DEG = 0.5;

// ------------------------------------------------------------------ metrics

export function routeMetrics(route: Pick<RouteElement, 'points'>, bendToleranceDeg = 1): RouteMetrics {
  const pts = route.points;
  const segments: RouteSegmentMetrics[] = [];
  const kept: Array<{ index: number; d: Vec3 }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const d = sub3(b, a);
    const lengthMm = Math.hypot(d.x, d.y, d.z);
    if (lengthMm <= EPS) continue;
    const planLengthMm = Math.hypot(d.x, d.y);
    segments.push({
      index: i,
      lengthMm,
      planLengthMm,
      riseMm: d.z,
      inclinationDeg: radToDeg(Math.atan2(d.z, planLengthMm)),
    });
    kept.push({ index: i, d });
  }
  const bends: RouteBend[] = [];
  for (let k = 1; k < kept.length; k++) {
    const p = kept[k - 1]!;
    const q = kept[k]!;
    const lp = Math.hypot(p.d.x, p.d.y, p.d.z);
    const lq = Math.hypot(q.d.x, q.d.y, q.d.z);
    const c = (p.d.x * q.d.x + p.d.y * q.d.y + p.d.z * q.d.z) / (lp * lq);
    const angleDeg = radToDeg(Math.acos(Math.max(-1, Math.min(1, c))));
    if (angleDeg > bendToleranceDeg) bends.push({ vertex: q.index, angleDeg });
  }
  const zs = pts.map((p) => p.z);
  const first = pts[0];
  const last = pts[pts.length - 1];
  return {
    segments,
    totalLengthMm: segments.reduce((s, x) => s + x.lengthMm, 0),
    totalPlanLengthMm: segments.reduce((s, x) => s + x.planLengthMm, 0),
    elevationDifferenceMm: first && last ? last.z - first.z : 0,
    minZMm: zs.length ? Math.min(...zs) : 0,
    maxZMm: zs.length ? Math.max(...zs) : 0,
    bends,
  };
}

// ------------------------------------------------------------------ issue helpers

const RULE_MSG = (ruleId: string) => `net.issue.${ruleId.replace(/^route\./, '')}`;

function issue(
  ruleId: string,
  severity: IssueSeverity,
  elementIds: Id[],
  vars?: Record<string, string | number>,
  at?: Vec2,
): Issue {
  const ids = Array.from(new Set(elementIds)).sort();
  return {
    id: `${ruleId}:${ids.join(',')}`,
    ruleId,
    severity,
    messageKey: RULE_MSG(ruleId),
    ...(vars ? { messageVars: vars } : {}),
    elementIds: ids,
    ...(at ? { at } : {}),
  };
}

// ------------------------------------------------------------------ 3D segment vs prism

/** Parameter interval [lo, hi] where the 3D segment a-b lies inside the (convex) prism, inset by `tol` mm. */
function clipSegmentPrism(a: Vec3, b: Vec3, prism: Prism, tol = CLIP_TOL_MM): [number, number] | null {
  let lo = 0;
  let hi = 1;
  const clip = (v0: number, v1: number, min: number): boolean => {
    // Keep t where v0 + t (v1 - v0) > min.
    const dv = v1 - v0;
    if (Math.abs(dv) < 1e-12) return v0 > min;
    const t = (min - v0) / dv;
    if (dv > 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
    return lo < hi;
  };
  if (!clip(a.z, b.z, prism.minZ + tol)) return null;
  if (!clip(-a.z, -b.z, -(prism.maxZ - tol))) return null;
  const poly = ensureCCW([...prism.footprint]);
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const l = Math.hypot(ex, ey);
    if (l <= EPS) continue;
    const d0 = (ex * (a.y - p.y) - ey * (a.x - p.x)) / l;
    const d1 = (ex * (b.y - p.y) - ey * (b.x - p.x)) / l;
    if (!clip(d0, d1, tol)) return null;
  }
  return hi - lo <= 1e-9 ? null : [lo, hi];
}

const grow = (prism: Prism, r: number): Prism =>
  r > 0 ? { footprint: offsetPolygon(prism.footprint, r), minZ: prism.minZ - r, maxZ: prism.maxZ + r } : prism;

interface Obstacle {
  id: Id;
  prism: Prism;
  wall?: WallElement;
}

function collectObstacles(project: Project): Obstacle[] {
  const out: Obstacle[] = [];
  for (const el of Object.values(project.elements)) {
    if (!isElementVisible(project, el)) continue;
    if (el.type === 'wall') {
      const fp = wallOutline(el);
      if (fp.length) out.push({ id: el.id, wall: el, prism: { footprint: fp, minZ: el.baseElevationMm, maxZ: el.baseElevationMm + el.heightMm } });
    } else if (el.type === 'obstacle') {
      out.push({
        id: el.id,
        prism: orientedBoxPrism(el.position, el.widthMm, el.depthMm, el.rotationDeg, el.baseElevationMm, el.baseElevationMm + el.heightMm),
      });
    } else if (el.type === 'component') {
      const def = project.componentDefinitions[el.definitionId];
      if (!def) continue;
      out.push({
        id: el.id,
        prism: { footprint: componentFootprint(el, def), minZ: el.baseElevationMm, maxZ: el.baseElevationMm + effectiveComponentSize(el, def).heightMm },
      });
    }
  }
  return out;
}

type OpeningResult = 'free' | 'tight' | 'blocked';

/** Does the segment part inside the wall pass through a hosted opening, with and without pipe radius? */
function openingResult(project: Project, wall: WallElement, a: Vec3, b: Vec3, r: number): OpeningResult {
  let tight = false;
  // Oblique crossings cut a wider slot along the wall: chord = d / sin(angle between pipe and wall).
  const wdx = wall.end.x - wall.start.x;
  const wdy = wall.end.y - wall.start.y;
  const sdx = b.x - a.x;
  const sdy = b.y - a.y;
  const den = Math.hypot(wdx, wdy) * Math.hypot(sdx, sdy);
  const sin = den > 0 ? Math.max(Math.abs(wdx * sdy - wdy * sdx) / den, 0.2) : 1;
  for (const o of Object.values(project.elements)) {
    if (o.type !== 'opening' || o.hostWallId !== wall.id || !isElementVisible(project, o)) continue;
    const covers = (rad: number): boolean => {
      // Opening box with the pipe's along-wall half-chord deducted, exactly as thick as the
      // radius-expanded wall interval (plus a small tolerance) so oblique pipes are not misjudged.
      const w = o.widthMm - (2 * rad) / sin;
      if (w <= 0) return false;
      const z0 = wall.baseElevationMm + o.sillHeightMm + rad;
      const z1 = wall.baseElevationMm + o.sillHeightMm + o.heightMm - rad;
      if (z1 <= z0) return false;
      // Centreline interval inside the wall slab (unbounded along the wall, any height).
      const slab = openingWorld({ offsetAlongMm: o.offsetAlongMm, widthMm: 1e7 }, { ...wall, thicknessMm: wall.thicknessMm + 2 });
      const need = clipSegmentPrism(a, b, { footprint: slab.polygon, minZ: -1e7, maxZ: 1e7 });
      if (!need) return true;
      // The centreline must stay inside the narrowed slot over that whole interval.
      const ow = openingWorld({ offsetAlongMm: o.offsetAlongMm, widthMm: w }, { ...wall, thicknessMm: wall.thicknessMm + 4 });
      const c = clipSegmentPrism(a, b, { footprint: ow.polygon, minZ: z0, maxZ: z1 }, -CLIP_TOL_MM);
      return !!c && c[0] <= need[0] + 1e-6 && c[1] >= need[1] - 1e-6;
    };
    if (covers(r)) return 'free';
    if (covers(0)) tight = true;
  }
  return tight ? 'tight' : 'blocked';
}

// ------------------------------------------------------------------ checks

type PortRef = NonNullable<RouteElement['fromPort']>;

export function checkRoute(project: Project, route: RouteElement): Issue[] {
  const issues: Issue[] = [];
  const pts = route.points;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const ends: Array<{ label: 'from' | 'to'; ref: PortRef | undefined; point: Vec3 | undefined }> = [
    { label: 'from', ref: route.fromPort, point: first },
    { label: 'to', ref: route.toPort, point: last },
  ];
  const resolved: Array<{ label: 'from' | 'to'; port: WorldPort; point: Vec3 | undefined }> = [];

  // Missing ports
  const missing: string[] = [];
  for (const e of ends) {
    if (!e.ref) continue;
    const port = findWorldPort(project, e.ref);
    if (port) resolved.push({ label: e.label, port, point: e.point });
    else missing.push(e.label);
  }
  if (missing.length) issues.push(issue('route.port-missing', 'missing-info', [route.id], { ends: missing.join('+') }, first && { x: first.x, y: first.y }));

  const attachedIds = resolved.map((r) => r.port.elementId);
  const withPorts = (extra: Id[] = []) => [route.id, ...attachedIds, ...extra];

  // Network
  const badNet = resolved.filter((r) => !portAcceptsNetwork(r.port, route.network));
  if (badNet.length) {
    issues.push(issue('route.port-network', 'warning', [route.id, ...badNet.map((r) => r.port.elementId)], {
      network: route.network,
      ports: badNet.map((r) => r.port.name).join(', '),
    }));
  }

  // Flow direction: two out-ports or two in-ports connected to each other.
  const from = resolved.find((r) => r.label === 'from')?.port;
  const to = resolved.find((r) => r.label === 'to')?.port;
  if (from && to && from.flow === to.flow && from.flow !== 'bidirectional') {
    issues.push(issue('route.port-direction', 'warning', withPorts(), { flow: from.flow, from: from.name, to: to.name }));
  }

  // Diameter
  const badDia = resolved.filter((r) => r.port.diameterMm !== undefined && Math.abs(r.port.diameterMm - route.diameterMm) > DIAM_TOL_MM);
  if (badDia.length) {
    issues.push(issue('route.diameter-mismatch', 'warning', [route.id, ...badDia.map((r) => r.port.elementId)], {
      routeMm: route.diameterMm,
      portMm: badDia.map((r) => r.port.diameterMm!).join('/'),
    }));
  }

  // Detached endpoints
  const detached = resolved.filter((r) => r.point && dist3(r.point, r.port.position) > POS_TOL_MM);
  if (detached.length) {
    const p = detached[0]!.point!;
    issues.push(issue('route.endpoint-detached', 'warning', [route.id, ...detached.map((r) => r.port.elementId)], {
      ends: detached.map((r) => r.label).join('+'),
      distMm: Math.round(Math.max(...detached.map((r) => dist3(r.point!, r.port.position)))),
    }, { x: p.x, y: p.y }));
  }

  // Obstacles (pipe radius included; walls honour hosted openings)
  const r = route.diameterMm / 2;
  const attachedEnds = new Map<Id, Vec3[]>();
  for (const e of ends) {
    if (e.ref && e.point) attachedEnds.set(e.ref.elementId, [...(attachedEnds.get(e.ref.elementId) ?? []), e.point]);
  }
  for (const ob of collectObstacles(project)) {
    if (ob.id === route.id) continue;
    const near = attachedEnds.get(ob.id);
    const diag = near ? Math.hypot(...[0, 1].map((k) => {
      const xs = ob.prism.footprint.map((q) => (k ? q.y : q.x));
      return Math.max(...xs) - Math.min(...xs);
    }) as [number, number]) : 0;
    const grown = grow(ob.prism, r);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const iv = clipSegmentPrism(a, b, grown);
      if (!iv) continue;
      const m = lerp3(a, b, iv[0]);
      if (near?.some((e) => Math.hypot(e.x - m.x, e.y - m.y) <= 1.5 * diag)) continue;
      const el = project.elements[ob.id];
      const vars = { obstacle: el?.name || el?.type || ob.id };
      if (ob.wall) {
        const res = openingResult(project, ob.wall, a, b, r);
        if (res === 'free') continue;
        if (res === 'tight') {
          issues.push(issue('route.opening-clearance', 'warning', [route.id, ob.id], vars, { x: m.x, y: m.y }));
          break;
        }
      }
      issues.push(issue('route.obstacle', 'collision', [route.id, ob.id], vars, { x: m.x, y: m.y }));
      break;
    }
  }

  // Crossings with other visible routes
  for (const other of Object.values(project.elements)) {
    if (other.type !== 'route' || other.id === route.id || !isElementVisible(project, other)) continue;
    const at = routeCrossing(route, other);
    if (at) issues.push(issue('route.route-crossing', 'warning', [route.id, other.id], { other: other.name || other.id }, at));
  }

  // Fuel inclination
  const m = routeMetrics(route);
  if (route.network === 'fuel') {
    let worst: RouteSegmentMetrics | undefined;
    for (const s of m.segments) if (!worst || Math.abs(s.inclinationDeg) > Math.abs(worst.inclinationDeg)) worst = s;
    if (worst && Math.abs(worst.inclinationDeg) > FUEL_INCLINATION_LIMIT_DEG) {
      const a = pts[worst.index]!;
      issues.push(issue('route.inclination', 'unverified', [route.id], {
        maxDeg: Math.round(Math.abs(worst.inclinationDeg) * 10) / 10,
        limitDeg: FUEL_INCLINATION_LIMIT_DEG,
      }, { x: a.x, y: a.y }));
    }
  }

  // Flue gas slope away from the boiler
  if (route.network === 'flue-gas') {
    const boilerAt = (ref: PortRef | undefined): boolean => {
      const el = ref && project.elements[ref.elementId];
      return !!el && el.type === 'component' && project.componentDefinitions[el.definitionId]?.category === 'boiler';
    };
    const fromBoiler = boilerAt(route.fromPort);
    const toBoiler = !fromBoiler && boilerAt(route.toPort);
    if (fromBoiler || toBoiler) {
      const segs = toBoiler ? [...m.segments].reverse().map((s) => ({ ...s, riseMm: -s.riseMm, inclinationDeg: -s.inclinationDeg })) : m.segments;
      const down = segs.find((s) => s.inclinationDeg < -FLUE_DOWN_TOL_DEG);
      if (down) {
        const a = pts[down.index]!;
        issues.push(issue('route.flue-slope', 'unverified', [route.id], { deg: Math.round(Math.abs(down.inclinationDeg) * 10) / 10 }, { x: a.x, y: a.y }));
      }
    }
  }

  issues.push(issue('route.feasibility-unverified', 'unverified', [route.id]));
  return dedupe(issues);
}

/** Plan crossing of two routes where the z gap at the crossing is below (d1 + d2) / 2. */
function routeCrossing(a: RouteElement, b: RouteElement): Vec2 | null {
  const clearance = (a.diameterMm + b.diameterMm) / 2;
  const endTol = Math.max(POS_TOL_MM, clearance / 2);
  const ends = [a.points[0], a.points[a.points.length - 1], b.points[0], b.points[b.points.length - 1]];
  for (let i = 0; i < a.points.length - 1; i++) {
    const a1 = a.points[i]!;
    const a2 = a.points[i + 1]!;
    for (let j = 0; j < b.points.length - 1; j++) {
      const b1 = b.points[j]!;
      const b2 = b.points[j + 1]!;
      const r = segmentIntersection(a1, a2, b1, b2);
      if (r.kind !== 'point') continue;
      // Routes meeting at their ends (shared port, junction) are not crossings.
      if (ends.some((e) => e && Math.hypot(e.x - r.point.x, e.y - r.point.y) <= endTol)) continue;
      const za = a1.z + r.t * (a2.z - a1.z);
      const zb = b1.z + r.u * (b2.z - b1.z);
      if (Math.abs(za - zb) < clearance) return r.point;
    }
  }
  return null;
}

function dedupe(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));
}

/** Checks every visible route in the active alternative. */
export function checkAllRoutes(project: Project): Issue[] {
  const out: Issue[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type === 'route' && isElementVisible(project, el)) out.push(...checkRoute(project, el));
  }
  return dedupe(out);
}
