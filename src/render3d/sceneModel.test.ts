import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import { createDemoProject } from '@/demo/demoProject';
import type { ComponentDefinition, ComponentElement, Element, OpeningElement, RoomElement, RouteElement, WallElement } from '@/domain/schema';
import {
  buildSceneModel, fitDistance, fitDistanceBox, fromThree, keepPoint, presetDirection, rotationToThreeY, sceneBounds, sectionPlanes, shapeBounds, toThree,
  tokenOf, wallSolidPieces, type BoxShape, type SectionSettings,
} from './sceneModel';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, over: Partial<WallElement> = {}): WallElement => ({
  ...base, id, type: 'wall', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '', ...over,
});
const opening = (id: string, host: string, over: Partial<OpeningElement> = {}): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in', ...over,
});
const def: ComponentDefinition = {
  id: 'd1', category: 'boiler', name: 'B', manufacturer: '', model: '', widthMm: 1000, depthMm: 2000, heightMm: 1500, weightKg: null, shape: 'box',
  ports: [{ id: 'p1', name: 'out', network: 'water-supply', local: { x: 500, y: 0, z: 1000 }, direction: { x: 1, y: 0, z: 0 }, flow: 'out', compatibleWith: [], parameters: {} }],
  zones: [{ id: 'z1', name: 'service', kind: 'maintenance', center: { x: 0, y: -1500 }, widthMm: 1000, depthMm: 1000, minZMm: 0, maxZMm: 2000 }],
  parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true,
};
const comp = (over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id: 'c1', type: 'component', phase: 'proposed', definitionId: 'd1', position: { x: 2000, y: 3000 }, baseElevationMm: 100, rotationDeg: 90, mirrored: false, parameterOverrides: {}, ...over,
});

function project(els: Element[]) {
  const p = createEmptyProject('T');
  p.componentDefinitions.d1 = def;
  for (const e of els) p.elements[e.id] = e;
  return p;
}

describe('coordinate mapping', () => {
  it('maps model Z-up mm to three Y-up metres as (x, z, -y)', () => {
    expect(toThree({ x: 1000, y: 2000, z: 3000 })).toEqual([1, 3, -2]);
    expect(fromThree([1, 3, -2])).toEqual({ x: 1000, y: 2000, z: 3000 });
  });
  it('maps CCW model rotation to a positive three Y rotation that turns +X towards model +Y', () => {
    const r = rotationToThreeY(90);
    // three rotation about +Y by r maps (1,0,0) to (cos r, 0, -sin r)
    const v: [number, number, number] = [Math.cos(r), 0, -Math.sin(r)];
    const m = fromThree(v);
    expect(m.x).toBeCloseTo(0);
    expect(m.y).toBeCloseTo(1000); // model +Y (1 m)
  });
});

describe('wallSolidPieces', () => {
  it('keeps a plain wall as one piece', () => {
    expect(wallSolidPieces(4000, 3000, [])).toEqual([[0, 4000, 0, 3000]]);
  });
  it('splits around a door (no sill) and leaves a lintel', () => {
    const p = wallSolidPieces(4000, 3000, [{ offsetAlongMm: 1000, widthMm: 1000, heightMm: 2100, sillHeightMm: 0 }]);
    expect(p).toContainEqual([0, 500, 0, 3000]);
    expect(p).toContainEqual([500, 1500, 2100, 3000]);
    expect(p).toContainEqual([1500, 4000, 0, 3000]);
    expect(p).toHaveLength(3);
  });
  it('leaves a sill piece under a window', () => {
    const p = wallSolidPieces(4000, 3000, [{ offsetAlongMm: 2000, widthMm: 1000, heightMm: 1000, sillHeightMm: 900 }]);
    expect(p).toContainEqual([1500, 2500, 0, 900]);
    expect(p).toContainEqual([1500, 2500, 1900, 3000]);
  });
  it('clamps openings beyond the wall and ignores empty ones', () => {
    const p = wallSolidPieces(1000, 3000, [{ offsetAlongMm: 0, widthMm: 400, heightMm: 5000, sillHeightMm: 0 }]);
    expect(p).toEqual([[200, 1000, 0, 3000]]);
  });
});

describe('buildSceneModel', () => {
  it('cuts walls around hosted openings and adds an opening pane', () => {
    const items = buildSceneModel(project([wall('w'), opening('o', 'w')]));
    expect(items.filter((i) => i.elementId === 'w')).toHaveLength(3);
    const pane = items.find((i) => i.elementId === 'o')!;
    expect(pane.role).toBe('opening');
    expect(pane.style.opacity).toBeLessThan(1);
  });
  it('places wall boxes at centre with wall rotation', () => {
    const items = buildSceneModel(project([wall('w', { start: { x: 0, y: 0 }, end: { x: 0, y: 4000 }, baseElevationMm: 500 })]));
    const s = items[0]!.shape as BoxShape;
    expect(s.center).toEqual({ x: 0, y: 2000, z: 2000 });
    expect(s.rotationDeg).toBeCloseTo(90);
    expect(s.size).toEqual({ x: 4000, y: 200, z: 3000 });
  });
  it('honours hidden, layer and isolate; openings follow an isolated host', () => {
    const p = project([wall('w'), opening('o', 'w'), wall('w2', { hidden: true })]);
    expect(buildSceneModel(p).some((i) => i.elementId === 'w2')).toBe(false);
    const iso = buildSceneModel(p, { isolateIds: ['w'] });
    expect(new Set(iso.map((i) => i.elementId))).toEqual(new Set(['w', 'o']));
    p.layers.find((l) => l.id === 'layer-building')!.visible = false;
    expect(buildSceneModel(p)).toHaveLength(0);
  });
  it('honours the active alternative', () => {
    const p = project([comp({ alternativeIds: ['alt-b'] })]);
    p.activeAlternativeId = 'alt-a';
    expect(buildSceneModel(p)).toHaveLength(0);
    p.activeAlternativeId = 'alt-b';
    expect(buildSceneModel(p).length).toBeGreaterThan(0);
  });
  it('builds components from their definition with ports, zones off by default', () => {
    const items = buildSceneModel(project([comp()]));
    const body = items.find((i) => i.role === 'component')!;
    expect(body.shape).toEqual({ kind: 'box', center: { x: 2000, y: 3000, z: 850 }, size: { x: 1000, y: 2000, z: 1500 }, rotationDeg: 90 });
    expect(body.style.greyMix).toBe(0); // proposed = full colour
    const port = items.find((i) => i.role === 'port')!;
    // local (500,0,1000) rotated 90 deg -> (0,500), + position, z + base
    expect(port.shape.kind).toBe('sphere');
    if (port.shape.kind === 'sphere') {
      expect(port.shape.center.x).toBeCloseTo(2000);
      expect(port.shape.center.y).toBeCloseTo(3500);
      expect(port.shape.center.z).toBeCloseTo(1100);
    }
    expect(items.some((i) => i.role === 'zone')).toBe(false);
    const withZones = buildSceneModel(project([comp()]), { showZones: true });
    const zone = withZones.find((i) => i.role === 'zone')!;
    expect(zone.pickable).toBe(false);
    if (zone.shape.kind === 'box') {
      expect(zone.shape.center.x).toBeCloseTo(3500); // local (0,-1500) rotated 90 -> (1500, 0)
      expect(zone.shape.center.y).toBeCloseTo(3000);
      expect(zone.shape.center.z).toBeCloseTo(1100);
    }
  });
  it('greys existing components and makes demolished ones translucent', () => {
    expect(buildSceneModel(project([comp({ phase: 'existing' })]))[0]!.style.greyMix).toBeGreaterThan(0);
    const d = buildSceneModel(project([comp({ phase: 'demolish' })]))[0]!;
    expect(d.style.token).toBe('--color-danger');
    expect(d.style.opacity).toBeLessThan(1);
  });
  it('builds cylinders for cylinder definitions', () => {
    const p = project([comp()]);
    p.componentDefinitions.d1 = { ...def, shape: 'cylinder' };
    const s = buildSceneModel(p)[0]!.shape;
    expect(s).toMatchObject({ kind: 'cylinder', base: { x: 2000, y: 3000, z: 100 }, radiusXMm: 500, radiusYMm: 1000, heightMm: 1500 });
  });
  it('turns routes into tube segments plus joints in the network colour', () => {
    const r: RouteElement = {
      ...base, id: 'r', type: 'route', network: 'water-return', diameterMm: 100,
      points: [{ x: 0, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }, { x: 1000, y: 0, z: 2000 }],
    };
    const items = buildSceneModel(project([r]));
    const tubes = items.filter((i) => i.role === 'route');
    expect(tubes).toHaveLength(2); // zero-length segment skipped
    expect(tubes[0]!.shape).toEqual({ kind: 'tube', start: { x: 0, y: 0, z: 1000 }, end: { x: 1000, y: 0, z: 1000 }, radiusMm: 50 });
    expect(tubes[0]!.style.token).toBe('--color-draw-return');
    expect(items.filter((i) => i.role === 'joint')).toHaveLength(2);
  });
  it('puts room floors at floor elevation and adds a volume for culverts', () => {
    const room: RoomElement = {
      ...base, id: 'k', type: 'room', roomKind: 'culvert', outline: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }], floorElevationMm: -1500, ceilingHeightMm: 1800,
    };
    const items = buildSceneModel(project([room]));
    const floor = items.find((i) => i.role === 'floor')!;
    expect(floor.shape).toMatchObject({ kind: 'slab', topMm: -1500 });
    const space = items.find((i) => i.role === 'space')!;
    expect(space.shape).toMatchObject({ kind: 'slab', bottomMm: -1500, topMm: 300 });
  });
  it('builds the demo project and bounds it', () => {
    const items = buildSceneModel(createDemoProject());
    expect(items.length).toBeGreaterThan(20);
    const b = sceneBounds(items)!;
    expect(b.min.z).toBeLessThan(-1500); // culvert below ground
    expect(b.max.x).toBeGreaterThanOrEqual(15000);
  });
});

describe('helpers', () => {
  it('extracts tokens from var()', () => {
    expect(tokenOf('var(--color-draw-fuel)')).toBe('--color-draw-fuel');
  });
  it('bounds a rotated box', () => {
    const b = shapeBounds({ kind: 'box', center: { x: 0, y: 0, z: 0 }, size: { x: 2000, y: 200, z: 1000 }, rotationDeg: 90 });
    expect(b.min.x).toBeCloseTo(-100);
    expect(b.max.y).toBeCloseTo(1000);
  });
  it('fits a sphere into the view', () => {
    const d = fitDistance(10, 45, 1, 1);
    expect(d).toBeCloseTo(10 / Math.sin((22.5 * Math.PI) / 180));
    expect(fitDistance(10, 45, 0.5, 1)).toBeGreaterThan(d); // narrow viewports back off
  });
  it('fits a box tightly from the front', () => {
    // 2 x 2 x 2 cube, camera on +Z: front face at z=1 must fit half-height 1 at 90 deg fov.
    const d = fitDistanceBox([-1, -1, -1], [1, 1, 1], [0, 0, 1], 90, 1, 1);
    expect(d).toBeCloseTo(2);
    expect(fitDistanceBox([-1, -1, -1], [1, 1, 1], [0, 1, 1e-4], 90, 1, 1)).toBeCloseTo(2, 2); // top view
  });
  it('gives unit preset directions', () => {
    for (const p of ['iso', 'top', 'front', 'side'] as const) expect(Math.hypot(...presetDirection(p))).toBeCloseTo(1, 3);
  });
});

describe('sectionPlanes', () => {
  const off: SectionSettings = { horizontal: { enabled: false, heightMm: 1500 }, vertical: { enabled: false, axis: 'x', positionMm: 0, flip: false } };
  it('is empty when off', () => expect(sectionPlanes(off)).toEqual([]));
  it('horizontal section keeps everything below the cut height', () => {
    const pl = sectionPlanes({ ...off, horizontal: { enabled: true, heightMm: 1500 } });
    expect(keepPoint(pl, toThree({ x: 0, y: 0, z: 1000 }))).toBe(true);
    expect(keepPoint(pl, toThree({ x: 0, y: 0, z: 2000 }))).toBe(false);
  });
  it('vertical X section keeps x <= position, flip keeps the other side', () => {
    const v = { enabled: true, axis: 'x' as const, positionMm: 5000, flip: false };
    expect(keepPoint(sectionPlanes({ ...off, vertical: v }), toThree({ x: 4000, y: 0, z: 0 }))).toBe(true);
    expect(keepPoint(sectionPlanes({ ...off, vertical: v }), toThree({ x: 6000, y: 0, z: 0 }))).toBe(false);
    expect(keepPoint(sectionPlanes({ ...off, vertical: { ...v, flip: true } }), toThree({ x: 6000, y: 0, z: 0 }))).toBe(true);
  });
  it('vertical Y section keeps y >= position, flip keeps the other side', () => {
    const v = { enabled: true, axis: 'y' as const, positionMm: 3000, flip: false };
    expect(keepPoint(sectionPlanes({ ...off, vertical: v }), toThree({ x: 0, y: 4000, z: 0 }))).toBe(true);
    expect(keepPoint(sectionPlanes({ ...off, vertical: v }), toThree({ x: 0, y: 2000, z: 0 }))).toBe(false);
    expect(keepPoint(sectionPlanes({ ...off, vertical: { ...v, flip: true } }), toThree({ x: 0, y: 2000, z: 0 }))).toBe(true);
  });
});
