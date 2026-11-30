/**
 * Pure 3D scene model: Project -> plain shape descriptors in model millimetres.
 * No React / three imports. The R3F viewport (Viewport3D.tsx) turns these into meshes;
 * the coordinate mapping model (Z-up, mm) -> three (Y-up, metres) lives in `toThree` only.
 *
 * Model frame: X east, Y north, Z up, mm, rotations CCW about +Z in degrees.
 */
import type { ComponentDefinition, Element, Id, NetworkKind, OpeningElement, Phase, Project, Vec2, Vec3, WallElement, ZoneDef } from '@/domain/schema';
import { isElementVisible } from '@/commands/visibility';
import { angleDeg, componentLocalToWorld, effectiveComponentSize, portWorld, zoneLocalRect, wallDirection, wallLength, zoneWorldZRange } from '@/geometry';
import { CATEGORY_COLOR, NETWORK_COLOR } from '@/render2d/drawStyle';

/** three.js world units per model millimetre (1 unit = 1 m). */
export const MM_TO_UNITS = 0.001;

/** Model point (mm, Z-up) -> three position [x, y, z] (m, Y-up): (x, z, -y) scaled. */
export function toThree(p: Vec3): [number, number, number] {
  return [p.x * MM_TO_UNITS, p.z * MM_TO_UNITS, -p.y * MM_TO_UNITS];
}

/** Inverse of `toThree`. */
export function fromThree(v: readonly [number, number, number]): Vec3 {
  return { x: v[0] / MM_TO_UNITS, y: -v[2] / MM_TO_UNITS, z: v[1] / MM_TO_UNITS };
}

/** Model rotation about +Z (deg CCW from above) -> three rotation about +Y (radians). */
export const rotationToThreeY = (deg: number): number => (deg * Math.PI) / 180;

/** Box: centre in model mm; size along the rotated local axes (x = length, y = depth, z = height). */
export interface BoxShape { kind: 'box'; center: Vec3; size: Vec3; rotationDeg: number }
/** Vertical (elliptic) cylinder standing on `base`. */
export interface CylinderShape { kind: 'cylinder'; base: Vec3; radiusXMm: number; radiusYMm: number; heightMm: number; rotationDeg: number }
/** Round tube between two centreline points. */
export interface TubeShape { kind: 'tube'; start: Vec3; end: Vec3; radiusMm: number }
/** Sphere (route joints, port markers). */
export interface SphereShape { kind: 'sphere'; center: Vec3; radiusMm: number }
/** Plan polygon extruded from bottomMm to topMm. */
export interface SlabShape { kind: 'slab'; outline: Vec2[]; bottomMm: number; topMm: number }
export type Shape3D = BoxShape | CylinderShape | TubeShape | SphereShape | SlabShape;

export type SceneRole =
  | 'wall' | 'floor' | 'space' | 'opening' | 'component' | 'obstacle' | 'route' | 'joint' | 'port' | 'zone';

export interface ItemStyle {
  /** CSS custom property name of the base colour token (e.g. '--color-draw-supply'). */
  token: string;
  /** 0..1 fill opacity. < 1 renders transparent and without cut caps. */
  opacity: number;
  /** 0..1 mix of the base colour towards neutral grey (existing phase is greyer). */
  greyMix: number;
  /** Draw CAD edge outlines. */
  edges: boolean;
}

export interface SceneItem {
  /** Unique React key. */
  key: string;
  /** Element this item picks/highlights. */
  elementId: Id;
  elementType: Element['type'];
  role: SceneRole;
  phase: Phase;
  shape: Shape3D;
  style: ItemStyle;
  pickable: boolean;
}

export interface SceneOptions {
  isolateIds?: readonly Id[];
  /** Component maintenance/access zones as translucent boxes. Default false. */
  showZones?: boolean;
}

/** 'var(--color-x)' -> '--color-x'. */
export function tokenOf(cssVar: string): string {
  const m = /var\((--[\w-]+)\)/.exec(cssVar);
  return m?.[1] ?? '--color-ink-2';
}

const SLAB_THICKNESS_MM = 150;
const MISSING_DEF_MM = 500;
const PORT_MARKER_MIN_MM = 40;
const OPENING_PANE_MM = 40;

const ZONE_TOKEN: Record<ZoneDef['kind'], string> = {
  maintenance: '--color-warn',
  hatch: '--color-accent',
  'door-swing': '--color-accent',
  access: '--color-ok',
};

const ROOM_FLOOR_TOKEN: Record<string, string> = {
  room: '--color-chrome-2',
  storage: '--color-draw-fuel',
  culvert: '--color-ink-3',
  shaft: '--color-ink-3',
  outdoor: '--color-ok',
};

/** Phase styling: existing = greyer, proposed = full colour, demolish = danger + translucent. */
export function phaseStyle(phase: Phase, token: string, opacity = 1, edges = true): ItemStyle {
  if (phase === 'demolish') return { token: '--color-danger', opacity: Math.min(opacity, 0.35), greyMix: 0, edges };
  if (phase === 'existing') return { token, opacity, greyMix: 0.55, edges };
  return { token, opacity, greyMix: 0, edges };
}

/** Wall material token: existing walls neutral concrete, proposed walls accent tinted. */
function wallStyle(phase: Phase): ItemStyle {
  if (phase === 'demolish') return phaseStyle(phase, '--color-danger');
  if (phase === 'proposed') return { token: '--color-accent-soft', opacity: 1, greyMix: 0, edges: true };
  return { token: '--color-rule', opacity: 1, greyMix: 0, edges: true };
}

/**
 * Solid pieces of a wall with hosted openings cut out, as [along0, along1, z0, z1] in wall-local mm
 * (along from wall start, z above wall base). Openings are clamped to the wall; overlapping
 * openings are unioned per span.
 */
export function wallSolidPieces(
  lengthMm: number,
  heightMm: number,
  openings: ReadonlyArray<Pick<OpeningElement, 'offsetAlongMm' | 'widthMm' | 'heightMm' | 'sillHeightMm'>>,
): Array<[number, number, number, number]> {
  if (lengthMm <= 0 || heightMm <= 0) return [];
  const holes = openings
    .map((o) => ({
      a: Math.max(0, o.offsetAlongMm - o.widthMm / 2),
      b: Math.min(lengthMm, o.offsetAlongMm + o.widthMm / 2),
      z0: Math.max(0, o.sillHeightMm),
      z1: Math.min(heightMm, o.sillHeightMm + o.heightMm),
    }))
    .filter((h) => h.b > h.a && h.z1 > h.z0);
  const breaks = Array.from(new Set([0, lengthMm, ...holes.flatMap((h) => [h.a, h.b])])).sort((p, q) => p - q);
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i < breaks.length - 1; i++) {
    const a = breaks[i]!;
    const b = breaks[i + 1]!;
    if (b - a <= 1e-6) continue;
    const mid = (a + b) / 2;
    // Vertical intervals cut in this span, merged.
    const cuts = holes.filter((h) => h.a <= mid && mid <= h.b).map((h) => [h.z0, h.z1] as [number, number]).sort((p, q) => p[0] - q[0]);
    let z = 0;
    for (const [z0, z1] of cuts) {
      if (z0 > z) out.push([a, b, z, z0]);
      z = Math.max(z, z1);
    }
    if (z < heightMm) out.push([a, b, z, heightMm]);
  }
  // Merge horizontally adjacent pieces with identical z range (keeps solid walls as one box).
  const merged: Array<[number, number, number, number]> = [];
  for (const p of out) {
    const prev = merged.find((m) => Math.abs(m[1] - p[0]) < 1e-6 && m[2] === p[2] && m[3] === p[3]);
    if (prev) prev[1] = p[1];
    else merged.push([...p]);
  }
  return merged;
}

function wallItems(wall: WallElement, openings: OpeningElement[]): SceneItem[] {
  const L = wallLength(wall);
  if (L <= 0) return [];
  const d = wallDirection(wall);
  const rot = angleDeg(d);
  return wallSolidPieces(L, wall.heightMm, openings).map(([a, b, z0, z1], i) => {
    const m = (a + b) / 2;
    return {
      key: `${wall.id}#${i}`,
      elementId: wall.id,
      elementType: 'wall',
      role: 'wall',
      phase: wall.phase,
      shape: {
        kind: 'box',
        center: { x: wall.start.x + d.x * m, y: wall.start.y + d.y * m, z: wall.baseElevationMm + (z0 + z1) / 2 },
        size: { x: b - a, y: wall.thicknessMm, z: z1 - z0 },
        rotationDeg: rot,
      },
      style: wallStyle(wall.phase),
      pickable: true,
    };
  });
}

function openingItem(o: OpeningElement, wall: WallElement): SceneItem | null {
  const L = wallLength(wall);
  if (L <= 0) return null;
  const a = Math.max(0, o.offsetAlongMm - o.widthMm / 2);
  const b = Math.min(L, o.offsetAlongMm + o.widthMm / 2);
  const z0 = Math.max(0, o.sillHeightMm);
  const z1 = Math.min(wall.heightMm, o.sillHeightMm + o.heightMm);
  if (b <= a || z1 <= z0) return null;
  const d = wallDirection(wall);
  const m = (a + b) / 2;
  const token = o.openingKind === 'window' ? '--color-info' : o.openingKind === 'door' ? '--color-accent' : '--color-ink-3';
  return {
    key: o.id,
    elementId: o.id,
    elementType: 'opening',
    role: 'opening',
    phase: o.phase,
    // Thin translucent pane in the hole so the opening stays visible and pickable.
    shape: {
      kind: 'box',
      center: { x: wall.start.x + d.x * m, y: wall.start.y + d.y * m, z: wall.baseElevationMm + (z0 + z1) / 2 },
      size: { x: b - a, y: Math.min(OPENING_PANE_MM, wall.thicknessMm), z: z1 - z0 },
      rotationDeg: angleDeg(d),
    },
    style: { ...phaseStyle(o.phase, token, o.openingKind === 'opening' ? 0.12 : 0.3), greyMix: 0 },
    pickable: true,
  };
}

function componentItems(el: Extract<Element, { type: 'component' }>, def: ComponentDefinition | undefined, showZones: boolean): SceneItem[] {
  const items: SceneItem[] = [];
  const eff = def ? effectiveComponentSize(el, def) : null;
  const w = eff?.widthMm ?? MISSING_DEF_MM;
  const dpt = eff?.depthMm ?? MISSING_DEF_MM;
  const h = eff?.heightMm ?? MISSING_DEF_MM;
  const token = def ? tokenOf(CATEGORY_COLOR[def.category]) : '--color-danger';
  const style = def ? phaseStyle(el.phase, token) : { token, opacity: 0.4, greyMix: 0, edges: true };
  items.push({
    key: el.id,
    elementId: el.id,
    elementType: 'component',
    role: 'component',
    phase: el.phase,
    shape:
      def?.shape === 'cylinder'
        ? { kind: 'cylinder', base: { x: el.position.x, y: el.position.y, z: el.baseElevationMm }, radiusXMm: w / 2, radiusYMm: dpt / 2, heightMm: h, rotationDeg: el.rotationDeg }
        : { kind: 'box', center: { x: el.position.x, y: el.position.y, z: el.baseElevationMm + h / 2 }, size: { x: w, y: dpt, z: h }, rotationDeg: el.rotationDeg },
    style,
    pickable: true,
  });
  if (!def) return items;
  for (const port of def.ports) {
    const pw = portWorld(el, def, port);
    items.push({
      key: `${el.id}#port:${port.id}`,
      elementId: el.id,
      elementType: 'component',
      role: 'port',
      phase: el.phase,
      shape: { kind: 'sphere', center: pw.position, radiusMm: Math.max(PORT_MARKER_MIN_MM, (port.diameterMm ?? 0) * 0.35) },
      style: { token: tokenOf(NETWORK_COLOR[port.network]), opacity: 1, greyMix: 0, edges: false },
      pickable: true,
    });
  }
  if (showZones) {
    for (const z of def.zones) {
      const zr = zoneLocalRect(el, z, def);
      const c = componentLocalToWorld(el, { x: zr.center.x, y: zr.center.y, z: 0 });
      const { minZ, maxZ } = zoneWorldZRange(el, z, def);
      if (maxZ <= minZ) continue;
      items.push({
        key: `${el.id}#zone:${z.id}`,
        elementId: el.id,
        elementType: 'component',
        role: 'zone',
        phase: el.phase,
        shape: { kind: 'box', center: { x: c.x, y: c.y, z: (minZ + maxZ) / 2 }, size: { x: zr.widthMm, y: zr.depthMm, z: maxZ - minZ }, rotationDeg: el.rotationDeg },
        style: { token: ZONE_TOKEN[z.kind], opacity: 0.12, greyMix: 0, edges: true },
        pickable: false,
      });
    }
  }
  return items;
}

function routeItems(el: Extract<Element, { type: 'route' }>): SceneItem[] {
  const r = el.diameterMm / 2;
  const ps = phaseStyle(el.phase, tokenOf(NETWORK_COLOR[el.network as NetworkKind]), 1, false);
  // Network colours must stay readable (MEP convention), so existing routes are only lightly greyed.
  const style = { ...ps, greyMix: Math.min(ps.greyMix, 0.25) };
  const items: SceneItem[] = [];
  for (let i = 0; i < el.points.length - 1; i++) {
    const a = el.points[i]!;
    const b = el.points[i + 1]!;
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) < 1e-6) continue;
    items.push({ key: `${el.id}#s${i}`, elementId: el.id, elementType: 'route', role: 'route', phase: el.phase, shape: { kind: 'tube', start: a, end: b, radiusMm: r }, style, pickable: true });
  }
  // Joints at interior vertices so bends read as continuous.
  for (let i = 1; i < el.points.length - 1; i++) {
    items.push({ key: `${el.id}#j${i}`, elementId: el.id, elementType: 'route', role: 'joint', phase: el.phase, shape: { kind: 'sphere', center: el.points[i]!, radiusMm: r }, style, pickable: true });
  }
  return items;
}

function roomItems(el: Extract<Element, { type: 'room' }>): SceneItem[] {
  const items: SceneItem[] = [];
  const below = el.roomKind === 'culvert' || el.roomKind === 'shaft';
  const token = ROOM_FLOOR_TOKEN[el.roomKind] ?? '--color-chrome-2';
  items.push({
    key: `${el.id}#floor`,
    elementId: el.id,
    elementType: 'room',
    role: 'floor',
    phase: el.phase,
    shape: { kind: 'slab', outline: el.outline.slice(), bottomMm: el.floorElevationMm - SLAB_THICKNESS_MM, topMm: el.floorElevationMm },
    // Opaque floors; coloured kinds are toned down towards grey so they read as a tint.
    style: { token, opacity: 1, greyMix: el.roomKind === 'room' ? 0 : 0.6, edges: true },
    pickable: true,
  });
  if (below) {
    // Culverts/shafts: translucent volume so the space below ground reads in 3D.
    items.push({
      key: `${el.id}#space`,
      elementId: el.id,
      elementType: 'room',
      role: 'space',
      phase: el.phase,
      shape: { kind: 'slab', outline: el.outline.slice(), bottomMm: el.floorElevationMm, topMm: el.floorElevationMm + el.ceilingHeightMm },
      style: { token: '--color-ink-3', opacity: 0.14, greyMix: 0, edges: true },
      pickable: true,
    });
  }
  if (el.storage) {
    for (const out of el.storage.outputs) {
      items.push({
        key: `${el.id}#out:${out.id}`,
        elementId: el.id,
        elementType: 'room',
        role: 'port',
        phase: el.phase,
        shape: { kind: 'sphere', center: out.position, radiusMm: 80 },
        style: { token: tokenOf(NETWORK_COLOR.fuel), opacity: 1, greyMix: 0, edges: false },
        pickable: true,
      });
    }
  }
  return items;
}

function obstacleItem(el: Extract<Element, { type: 'obstacle' }>): SceneItem {
  return {
    key: el.id,
    elementId: el.id,
    elementType: 'obstacle',
    role: 'obstacle',
    phase: el.phase,
    shape: { kind: 'box', center: { x: el.position.x, y: el.position.y, z: el.baseElevationMm + el.heightMm / 2 }, size: { x: el.widthMm, y: el.depthMm, z: el.heightMm }, rotationDeg: el.rotationDeg },
    style: el.phase === 'existing' ? { token: '--color-rule-strong', opacity: 1, greyMix: 0, edges: true } : phaseStyle(el.phase, '--color-draw-building'),
    pickable: true,
  };
}

/** Element is shown in 3D: visible (hidden/layer/alternative/host) and passes isolate (openings follow their host). */
export function isShown3D(project: Project, el: Element, iso: ReadonlySet<Id> | null): boolean {
  if (!isElementVisible(project, el)) return false;
  if (!iso) return true;
  return iso.has(el.id) || (el.type === 'opening' && iso.has(el.hostWallId));
}

/**
 * Build the scene. Dimensions and reference images are 2D annotations/backdrops and are not shown.
 * Walls are cut by every visible hosted opening (also when only the wall is isolated).
 */
export function buildSceneModel(project: Project, opts: SceneOptions = {}): SceneItem[] {
  const iso = opts.isolateIds && opts.isolateIds.length ? new Set(opts.isolateIds) : null;
  const openingsByWall = new Map<Id, OpeningElement[]>();
  for (const e of Object.values(project.elements)) {
    if (e.type !== 'opening' || !isElementVisible(project, e)) continue;
    const l = openingsByWall.get(e.hostWallId);
    if (l) l.push(e);
    else openingsByWall.set(e.hostWallId, [e]);
  }
  const items: SceneItem[] = [];
  for (const el of Object.values(project.elements)) {
    if (!isShown3D(project, el, iso)) continue;
    switch (el.type) {
      case 'wall':
        items.push(...wallItems(el, openingsByWall.get(el.id) ?? []));
        break;
      case 'opening': {
        const host = project.elements[el.hostWallId];
        if (host?.type === 'wall') {
          const it = openingItem(el, host);
          if (it) items.push(it);
        }
        break;
      }
      case 'room':
        items.push(...roomItems(el));
        break;
      case 'obstacle':
        items.push(obstacleItem(el));
        break;
      case 'component':
        items.push(...componentItems(el, project.componentDefinitions[el.definitionId], !!opts.showZones));
        break;
      case 'route':
        items.push(...routeItems(el));
        break;
      default:
        break; // dimension, reference-image: plan-only
    }
  }
  return items;
}

/** Axis-aligned model-space bounds of a shape (mm). */
export function shapeBounds(s: Shape3D): { min: Vec3; max: Vec3 } {
  switch (s.kind) {
    case 'box': {
      const c = Math.abs(Math.cos((s.rotationDeg * Math.PI) / 180));
      const n = Math.abs(Math.sin((s.rotationDeg * Math.PI) / 180));
      const hx = (s.size.x * c + s.size.y * n) / 2;
      const hy = (s.size.x * n + s.size.y * c) / 2;
      return { min: { x: s.center.x - hx, y: s.center.y - hy, z: s.center.z - s.size.z / 2 }, max: { x: s.center.x + hx, y: s.center.y + hy, z: s.center.z + s.size.z / 2 } };
    }
    case 'cylinder': {
      const r = Math.max(s.radiusXMm, s.radiusYMm);
      return { min: { x: s.base.x - r, y: s.base.y - r, z: s.base.z }, max: { x: s.base.x + r, y: s.base.y + r, z: s.base.z + s.heightMm } };
    }
    case 'tube': {
      const r = s.radiusMm;
      return {
        min: { x: Math.min(s.start.x, s.end.x) - r, y: Math.min(s.start.y, s.end.y) - r, z: Math.min(s.start.z, s.end.z) - r },
        max: { x: Math.max(s.start.x, s.end.x) + r, y: Math.max(s.start.y, s.end.y) + r, z: Math.max(s.start.z, s.end.z) + r },
      };
    }
    case 'sphere':
      return { min: { x: s.center.x - s.radiusMm, y: s.center.y - s.radiusMm, z: s.center.z - s.radiusMm }, max: { x: s.center.x + s.radiusMm, y: s.center.y + s.radiusMm, z: s.center.z + s.radiusMm } };
    case 'slab': {
      const xs = s.outline.map((p) => p.x);
      const ys = s.outline.map((p) => p.y);
      return { min: { x: Math.min(...xs), y: Math.min(...ys), z: s.bottomMm }, max: { x: Math.max(...xs), y: Math.max(...ys), z: s.topMm } };
    }
  }
}

/** Model-space bounds (mm) of all items, or null if empty. */
export function sceneBounds(items: readonly SceneItem[]): { min: Vec3; max: Vec3 } | null {
  let min: Vec3 | null = null;
  let max: Vec3 | null = null;
  for (const it of items) {
    const b = shapeBounds(it.shape);
    min = min ? { x: Math.min(min.x, b.min.x), y: Math.min(min.y, b.min.y), z: Math.min(min.z, b.min.z) } : { ...b.min };
    max = max ? { x: Math.max(max.x, b.max.x), y: Math.max(max.y, b.max.y), z: Math.max(max.z, b.max.z) } : { ...b.max };
  }
  return min && max ? { min, max } : null;
}

// ---------------------------------------------------------------- sections

export interface SectionSettings {
  /** Horizontal section: clip everything above `heightMm` (model Z). */
  horizontal: { enabled: boolean; heightMm: number };
  /** Vertical section plane perpendicular to model X or Y at `positionMm`. Keeps the side
   *  x <= position (axis X) or y >= position (axis Y); `flip` keeps the other side. */
  vertical: { enabled: boolean; axis: 'x' | 'y'; positionMm: number; flip: boolean };
}

/** Clipping plane in three coordinates: a point p is kept when normal·p + constant >= 0. */
export interface ThreePlane { normal: [number, number, number]; constant: number }

export function sectionPlanes(s: SectionSettings): ThreePlane[] {
  const planes: ThreePlane[] = [];
  if (s.horizontal.enabled) planes.push({ normal: [0, -1, 0], constant: s.horizontal.heightMm * MM_TO_UNITS });
  if (s.vertical.enabled) {
    const c = s.vertical.positionMm * MM_TO_UNITS;
    if (s.vertical.axis === 'x') {
      // keep model x <= c  ->  -X + c >= 0
      planes.push(s.vertical.flip ? { normal: [1, 0, 0], constant: -c } : { normal: [-1, 0, 0], constant: c });
    } else {
      // three Z = -model y. keep model y >= c  ->  -Z >= c  ->  -Z - c >= 0
      planes.push(s.vertical.flip ? { normal: [0, 0, 1], constant: c } : { normal: [0, 0, -1], constant: -c });
    }
  }
  return planes;
}

/** True when a three-space point survives all clipping planes. */
export function keepPoint(planes: readonly ThreePlane[], p: readonly [number, number, number], eps = 1e-6): boolean {
  return planes.every((pl) => pl.normal[0] * p[0] + pl.normal[1] * p[1] + pl.normal[2] * p[2] + pl.constant >= -eps);
}

// ---------------------------------------------------------------- camera presets

export type ViewPreset = 'iso' | 'top' | 'front' | 'side';

/** Unit direction from target to camera, in three coordinates. */
export function presetDirection(p: ViewPreset): [number, number, number] {
  switch (p) {
    case 'iso': {
      // From model south-east, above: model (+1, -1, +1) -> three (1, 1, 1).
      const k = 1 / Math.sqrt(3);
      return [k, k, k];
    }
    case 'top':
      // Straight down; tiny southern offset keeps model north up on screen and OrbitControls stable.
      return [0, 1, 1e-4];
    case 'front':
      return [0, 0, 1]; // from model south (-y) looking north
    case 'side':
      return [1, 0, 0]; // from model east (+x) looking west
  }
}

/**
 * Camera distance (three units) so a bounding sphere of `radius` fits a perspective camera with
 * vertical field of view `fovDeg` and `aspect` (w/h), with `margin` (1 = tight).
 */
export function fitDistance(radius: number, fovDeg: number, aspect: number, margin = 1.15): number {
  const vf = (fovDeg * Math.PI) / 180 / 2;
  const hf = Math.atan(Math.tan(vf) * Math.max(aspect, 1e-3));
  const half = Math.min(vf, hf);
  return (Math.max(radius, 1e-3) / Math.sin(half)) * margin;
}

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * Tight camera distance (three units) from the box centre along `dir` (unit, target -> camera) so all
 * 8 corners of the three-space box [lo, hi] fit a perspective camera (vertical `fovDeg`, `aspect`).
 * `margin` > 1 adds air around the model.
 */
export function fitDistanceBox(lo: V3, hi: V3, dir: V3, fovDeg: number, aspect: number, margin = 1.08): number {
  const pts: V3[] = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) pts.push([x, y, z]);
  return fitDistancePoints(pts, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], dir, fovDeg, aspect, margin);
}

/** Like `fitDistanceBox` for arbitrary points around `center` (e.g. every item's bounding-box corners). */
export function fitDistancePoints(points: readonly V3[], center: V3, dir: V3, fovDeg: number, aspect: number, margin = 1.08): number {
  const d = unit(dir);
  const worldUp: V3 = Math.abs(d[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0];
  const right = unit(crossV(worldUp, d));
  const up = crossV(d, right);
  const tanV = Math.tan((fovDeg * Math.PI) / 360) / margin;
  const tanH = tanV * Math.max(aspect, 1e-3);
  let dist = 0;
  for (const p of points) {
    const o: V3 = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    const along = dot(o, d); // towards the camera
    dist = Math.max(dist, along + Math.abs(dot(o, right)) / tanH, along + Math.abs(dot(o, up)) / tanV);
  }
  return Math.max(dist, 1e-3);
}

/** Three-space bounding-box corners of every item (for a tight camera fit). */
export function sceneCornerPoints(items: readonly SceneItem[]): V3[] {
  const out: V3[] = [];
  for (const it of items) {
    const b = shapeBounds(it.shape);
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.push(toThree({ x, y, z }));
  }
  return out;
}
