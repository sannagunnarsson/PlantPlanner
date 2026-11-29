/**
 * Pure helpers for the route tool (no React, no store): network keywords, layer choice,
 * port attach decision, z handling, risers, route building. Port compatibility is injected
 * (`canConnect` lives in src/networks/compat) so these helpers stay unit-testable.
 */
import type { Id, NetworkKind, Phase, RouteElement, Vec2, Vec3, Project } from '@/domain/schema';
import type { WorldPort } from '@/networks/types';
import { newId } from '@/commands/elements';

export const DEFAULT_Z_MM = 2500;
export const DEFAULT_DIAMETER_MM = 50;

const KEYWORDS: Record<string, NetworkKind> = {
  bränsle: 'fuel', bransle: 'fuel', fuel: 'fuel',
  framledning: 'water-supply', fram: 'water-supply', supply: 'water-supply',
  retur: 'water-return', returledning: 'water-return', return: 'water-return',
  ventilation: 'ventilation', vent: 'ventilation', ventilationskanal: 'ventilation',
  rökgas: 'flue-gas', rokgas: 'flue-gas', flue: 'flue-gas', fluegas: 'flue-gas',
  el: 'electrical', elec: 'electrical', electrical: 'electrical',
  egen: 'custom', custom: 'custom', övrigt: 'custom',
};

/** Network keyword (Swedish or English, case-insensitive, exact word) or null. */
export function parseNetworkKeyword(text: string): NetworkKind | null {
  return KEYWORDS[text.trim().toLowerCase()] ?? null;
}

const LAYER_BY_NETWORK: Record<NetworkKind, string> = {
  fuel: 'layer-fuel',
  'water-supply': 'layer-water',
  'water-return': 'layer-water',
  ventilation: 'layer-ventilation',
  'flue-gas': 'layer-flue',
  electrical: 'layer-electrical',
  custom: 'layer-equipment',
};

/** Layer for a network; falls back to `fallback` when the project lacks the layer. */
export function layerForNetwork(network: NetworkKind, layerIds: ReadonlySet<Id> | readonly Id[], fallback: Id): Id {
  const id = LAYER_BY_NETWORK[network];
  const has = Array.isArray(layerIds) ? (layerIds as readonly Id[]).includes(id) : (layerIds as ReadonlySet<Id>).has(id);
  return has ? id : fallback;
}

const d2 = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Port within `tolMm` (plan distance) of `at`. Nearest wins; ties (stacked ports) go to the
 * one whose z is closest to `zHint`. `sourceIds` (the snap result's owners) are preferred.
 */
export function findPortAt(ports: readonly WorldPort[], at: Vec2, tolMm: number, opts: { zHint?: number; sourceIds?: readonly Id[] } = {}): WorldPort | null {
  let best: { p: WorldPort; d: number; dz: number; own: boolean } | null = null;
  for (const p of ports) {
    const d = d2(p.position, at);
    if (d > tolMm) continue;
    const c = {
      p, d,
      dz: opts.zHint === undefined ? 0 : Math.abs(p.position.z - opts.zHint),
      own: opts.sourceIds?.includes(p.elementId) ?? false,
    };
    if (!best) { best = c; continue; }
    if (c.own !== best.own) { if (c.own) best = c; continue; }
    if (Math.abs(c.d - best.d) > 0.5) { if (c.d < best.d) best = c; continue; }
    if (c.dz < best.dz) best = c;
  }
  return best?.p ?? null;
}

export type AttachDecision =
  | { kind: 'none' }
  /** Port accepted: use its exact XYZ and record the attachment. */
  | { kind: 'attach'; port: WorldPort }
  /** Port found at the cursor but it does not fit the route's network. */
  | { kind: 'reject'; port: WorldPort };

/**
 * Decide what a point at a port means. `network` is the route network (null = not chosen yet,
 * which accepts any port at the start). Ending on a port that cannot connect is rejected.
 */
export function decideAttach(port: WorldPort | null, network: NetworkKind | null, canConnect: (p: WorldPort, to: NetworkKind) => boolean): AttachDecision {
  if (!port) return { kind: 'none' };
  if (network === null) return { kind: 'attach', port };
  return canConnect(port, network) ? { kind: 'attach', port } : { kind: 'reject', port };
}

/** Initial z: start port z when attached, else the explicit/typed z, else the default. */
export function initialZ(startPort: WorldPort | null, typedZ: number | null): number {
  return startPort ? startPort.position.z : typedZ ?? DEFAULT_Z_MM;
}

/** Initial diameter: typed value, else the start port's diameter, else the default. */
export function initialDiameter(startPort: WorldPort | null, typedD: number | null): number {
  return typedD ?? startPort?.diameterMm ?? DEFAULT_DIAMETER_MM;
}

export const to3 = (p: Vec2, z: number): Vec3 => ({ x: p.x, y: p.y, z });

/** Two consecutive points form a riser when they share XY (within `tol`) but differ in z. */
export function isRiser(a: Vec3, b: Vec3, tol = 0.5): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tol && Math.abs(a.z - b.z) > tol;
}

/** Same point in 3D (a no-op duplicate that must not be added). */
export function samePoint3(a: Vec3, b: Vec3, tol = 0.5): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tol && Math.abs(a.z - b.z) <= tol;
}

/** Append a point unless it duplicates the last one. */
export function pushPoint3(points: readonly Vec3[], p: Vec3): Vec3[] {
  const last = points[points.length - 1];
  if (last && samePoint3(last, p)) return [...points];
  return [...points, p];
}

/** "=" keyword (same XY as the previous point). */
export const isSameXyWord = (s: string) => s.trim() === '=';

export interface PortRef { elementId: Id; portId: Id }

/** Phase and alternatives of a new route: proposed when attached to a proposed element. */
export function phaseForAttachments(project: Pick<Project, 'elements'>, refs: ReadonlyArray<PortRef | undefined>, activeAlternativeId: Id | null): { phase: Phase; alternativeIds: Id[] } {
  const proposed = refs.some((r) => r && project.elements[r.elementId]?.phase === 'proposed');
  return proposed ? { phase: 'proposed', alternativeIds: activeAlternativeId ? [activeAlternativeId] : [] } : { phase: 'existing', alternativeIds: [] };
}

export interface BuildRouteOptions {
  network: NetworkKind;
  points: readonly Vec3[];
  diameterMm: number;
  levelId: Id;
  layerId: Id;
  phase: Phase;
  alternativeIds: Id[];
  fromPort?: PortRef;
  toPort?: PortRef;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function buildRoute(o: BuildRouteOptions): RouteElement {
  return {
    id: newId('route'),
    type: 'route',
    name: '',
    levelId: o.levelId,
    layerId: o.layerId,
    phase: o.phase,
    alternativeIds: [...o.alternativeIds],
    locked: false,
    hidden: false,
    notes: '',
    network: o.network,
    points: o.points.map((p) => ({ x: r3(p.x), y: r3(p.y), z: r3(p.z) })),
    diameterMm: o.diameterMm,
    ...(o.fromPort ? { fromPort: { ...o.fromPort } } : {}),
    ...(o.toPort ? { toPort: { ...o.toPort } } : {}),
  };
}

/** Live readout for a segment: 3D length, inclination from horizontal (deg). */
export function segmentReadout(a: Vec3, b: Vec3): { lengthMm: number; planMm: number; inclinationDeg: number } {
  const planMm = Math.hypot(b.x - a.x, b.y - a.y);
  const rise = b.z - a.z;
  return { lengthMm: Math.hypot(planMm, rise), planMm, inclinationDeg: (Math.atan2(rise, planMm) * 180) / Math.PI };
}
