import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { ComponentElement, ComponentDefinition, Element, ObstacleElement, Project, RoomElement, RouteElement, WallElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { moveElements, updateElement } from '@/commands/elements';
import { rotateElements } from '@/commands/modify';
import { canConnect, checkAllRoutes, checkRoute, findWorldPort, listWorldPorts, routeMetrics } from './index';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const def = (id: string, over: Partial<ComponentDefinition> = {}): ComponentDefinition => ({
  id, category: 'custom', name: id, manufacturer: '', model: '', widthMm: 2000, depthMm: 1000, heightMm: 1500, weightKg: null, shape: 'box',
  ports: [
    { id: 'out', name: 'Out', network: 'fuel', local: { x: 1000, y: 200, z: 500 }, direction: { x: 1, y: 0, z: 0 }, flow: 'out', diameterMm: 200, compatibleWith: [], parameters: {} },
    { id: 'in', name: 'In', network: 'fuel', local: { x: -1000, y: 0, z: 500 }, direction: { x: -1, y: 0, z: 0 }, flow: 'in', diameterMm: 200, compatibleWith: [], parameters: {} },
  ],
  zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true, ...over,
});
const comp = (id: string, x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id, type: 'component', definitionId: 'd', position: { x, y }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {}, ...over,
});
const route = (id: string, pts: Array<[number, number, number]>, over: Partial<RouteElement> = {}): RouteElement => ({
  ...base, id, type: 'route', network: 'fuel', points: pts.map(([x, y, z]) => ({ x, y, z })), diameterMm: 200, ...over,
});
const proj = (els: Element[], defs: ComponentDefinition[] = [def('d')]): Project => {
  const p = createEmptyProject('T');
  for (const d of defs) p.componentDefinitions[d.id] = d;
  for (const e of els) p.elements[e.id] = e;
  return p;
};
const has = (issues: { ruleId: string }[], r: string) => issues.some((i) => i.ruleId === r);

describe('routeMetrics', () => {
  it('computes lengths, rise, inclination and bends on a 3D polyline', () => {
    // seg0: 30deg up over 1000 plan; seg1: 90deg turn in plan, flat; seg2: 45deg turn in plan, flat; zero-length seg ignored
    const dz = 1000 * Math.tan((30 * Math.PI) / 180);
    const m = routeMetrics(route('r', [[0, 0, 0], [1000, 0, dz], [1000, 0, dz], [1000, 1000, dz], [2000, 2000, dz]]));
    expect(m.segments.map((s) => s.index)).toEqual([0, 2, 3]);
    expect(m.segments[0]!.planLengthMm).toBeCloseTo(1000);
    expect(m.segments[0]!.lengthMm).toBeCloseTo(1000 / Math.cos((30 * Math.PI) / 180));
    expect(m.segments[0]!.inclinationDeg).toBeCloseTo(30);
    expect(m.segments[1]!.inclinationDeg).toBeCloseTo(0);
    expect(m.elevationDifferenceMm).toBeCloseTo(dz);
    expect(m.minZMm).toBe(0);
    expect(m.maxZMm).toBeCloseTo(dz);
    expect(m.totalPlanLengthMm).toBeCloseTo(1000 + 1000 + Math.SQRT2 * 1000);
    expect(m.bends).toHaveLength(2);
    expect(m.bends[1]!.angleDeg).toBeCloseTo(45);
    expect(m.bends[1]!.vertex).toBe(3);
  });
  it('straight route has no bends', () => {
    expect(routeMetrics(route('r', [[0, 0, 0], [500, 0, 0], [1000, 0, 0]])).bends).toEqual([]);
  });
  it('bend of exactly 90 deg in plan', () => {
    expect(routeMetrics(route('r', [[0, 0, 0], [1000, 0, 0], [1000, 1000, 0]])).bends[0]!.angleDeg).toBeCloseTo(90);
  });
});

describe('ports', () => {
  it('rotated and mirrored component ports', () => {
    const p = proj([comp('a', 5000, 0, { rotationDeg: 90, baseElevationMm: 100 }), comp('b', 0, 0, { mirrored: true })]);
    const a = findWorldPort(p, { elementId: 'a', portId: 'out' })!;
    // local (1000,200) rotated 90 -> (-200,1000) + (5000,0)
    expect(a.position.x).toBeCloseTo(4800);
    expect(a.position.y).toBeCloseTo(1000);
    expect(a.position.z).toBe(600);
    expect(a.direction.y).toBeCloseTo(1);
    const b = findWorldPort(p, { elementId: 'b', portId: 'out' })!;
    expect(b.position.x).toBeCloseTo(-1000);
    expect(b.position.y).toBeCloseTo(200);
    expect(b.direction.x).toBeCloseTo(-1);
    expect(listWorldPorts(p)).toHaveLength(4);
  });
  it('storage outputs and visibility', () => {
    const room: RoomElement = {
      ...base, id: 's', type: 'room', roomKind: 'storage', outline: [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 5000 }], floorElevationMm: 0, ceilingHeightMm: 3000,
      storage: { outputs: [{ id: 'o1', name: 'Utmatning', position: { x: 100, y: 200, z: 300 }, direction: { x: 0, y: 2, z: 0 } }] } as RoomElement['storage'],
    };
    const p = proj([room, comp('h', 0, 0, { hidden: true })]);
    const ports = listWorldPorts(p);
    expect(ports).toHaveLength(1);
    expect(ports[0]).toMatchObject({ elementId: 's', portId: 'o1', network: 'fuel', flow: 'out', compatibleWith: ['fuel'] });
    expect(ports[0]!.direction.y).toBeCloseTo(1);
    expect(findWorldPort(p, { elementId: 'h', portId: 'out' })).toBeDefined();
    expect(findWorldPort(p, { elementId: 's', portId: 'nope' })).toBeUndefined();
  });
  it('canConnect', () => {
    const p = proj([comp('a', 0, 0)]);
    const port = findWorldPort(p, { elementId: 'a', portId: 'out' })!;
    expect(canConnect(port, 'fuel')).toBe(true);
    expect(canConnect(port, 'water-supply')).toBe(false);
    expect(canConnect(port, { ...port, network: 'ventilation' })).toBe(false);
    expect(canConnect({ ...port, compatibleWith: ['ventilation'] }, { ...port, network: 'ventilation' })).toBe(true);
  });
});

describe('checkRoute', () => {
  const A = comp('a', 0, 0);
  const B = comp('b', 10000, 0);
  const aOut = { elementId: 'a', portId: 'out' };
  const bIn = { elementId: 'b', portId: 'in' };
  const good = () => route('r', [[1000, 200, 500], [9000, 0, 500]], { fromPort: aOut, toPort: bIn });

  it('clean attached route: only the unverified feasibility note', () => {
    const r = good();
    const issues = checkRoute(proj([A, B, r]), r);
    expect(issues.map((i) => i.ruleId)).toEqual(['route.feasibility-unverified']);
    expect(issues[0]!.severity).toBe('unverified');
    expect(issues[0]!.id).toBe('route.feasibility-unverified:r');
  });
  it('port-missing', () => {
    const r = good();
    expect(has(checkRoute(proj([A, r]), r), 'route.port-missing')).toBe(true);
    const r2 = { ...good(), fromPort: { elementId: 'a', portId: 'zzz' } };
    const iss = checkRoute(proj([A, r2]), r2).find((i) => i.ruleId === 'route.port-missing')!;
    expect(iss.severity).toBe('missing-info');
  });
  it('port-network', () => {
    const r = { ...good(), network: 'ventilation' as const };
    expect(has(checkRoute(proj([A, B, r]), r), 'route.port-network')).toBe(true);
    expect(has(checkRoute(proj([A, B, good()]), good()), 'route.port-network')).toBe(false);
  });
  it('port-direction', () => {
    const r = { ...good(), toPort: { elementId: 'b', portId: 'out' } };
    expect(has(checkRoute(proj([A, B, r]), r), 'route.port-direction')).toBe(true);
    expect(has(checkRoute(proj([A, B, good()]), good()), 'route.port-direction')).toBe(false);
  });
  it('diameter-mismatch', () => {
    const r = { ...good(), diameterMm: 250 };
    expect(has(checkRoute(proj([A, B, r]), r), 'route.diameter-mismatch')).toBe(true);
    const ok = { ...good(), diameterMm: 200.5 };
    expect(has(checkRoute(proj([A, B, ok]), ok), 'route.diameter-mismatch')).toBe(false);
  });
  it('endpoint-detached', () => {
    const r = route('r', [[1010, 200, 500], [9000, 0, 500]], { fromPort: aOut, toPort: bIn });
    expect(has(checkRoute(proj([A, B, r]), r), 'route.endpoint-detached')).toBe(true);
    expect(has(checkRoute(proj([A, B, good()]), good()), 'route.endpoint-detached')).toBe(false);
  });
  it('obstacle: obstacle, wall and component', () => {
    const ob: ObstacleElement = { ...base, id: 'o', type: 'obstacle', obstacleKind: 'column', position: { x: 5000, y: 100 }, rotationDeg: 0, widthMm: 400, depthMm: 400, heightMm: 3000, baseElevationMm: 0 };
    const r = good();
    const iss = checkRoute(proj([A, B, r, ob]), r).find((i) => i.ruleId === 'route.obstacle')!;
    expect(iss.severity).toBe('collision');
    expect(iss.elementIds).toEqual(['o', 'r']);
    // above the obstacle: no collision
    const high = route('r', [[1000, 200, 3500], [9000, 0, 3500]]);
    expect(has(checkRoute(proj([high, ob]), high), 'route.obstacle')).toBe(false);
    // wall across the path
    const w: WallElement = { ...base, id: 'w', type: 'wall', start: { x: 5000, y: -2000 }, end: { x: 5000, y: 2000 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '' };
    expect(has(checkRoute(proj([A, B, r, w]), r), 'route.obstacle')).toBe(true);
    // unrelated component in the way; attached ones ignored
    const c = comp('c', 5000, 0);
    expect(has(checkRoute(proj([A, B, r, c]), r), 'route.obstacle')).toBe(true);
    expect(has(checkRoute(proj([A, B, r]), r), 'route.obstacle')).toBe(false);
  });
  it('walls with openings', () => {
    const w: WallElement = { ...base, id: 'w', type: 'wall', start: { x: 5000, y: -3000 }, end: { x: 5000, y: 3000 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '' };
    const door = (width: number): Element => ({ ...base, id: 'dr', type: 'opening', hostWallId: 'w', openingKind: 'door', offsetAlongMm: 3000, widthMm: width, heightMm: 2100, sillHeightMm: 0, swing: 'none' });
    const through = (z: number, d = 100) => route('r', [[0, 0, z], [9000, 0, z]], { diameterMm: d });
    const run = (r: RouteElement, width = 900) => checkRoute(proj([w, door(width), r]), r);
    expect(has(run(through(1000)), 'route.obstacle')).toBe(false);
    expect(has(run(through(1000)), 'route.opening-clearance')).toBe(false);
    expect(has(run(through(2500)), 'route.obstacle')).toBe(true);
    const tight = run(through(1000, 200), 150);
    expect(tight.find((i) => i.ruleId === 'route.opening-clearance')?.severity).toBe('warning');
    expect(has(tight, 'route.obstacle')).toBe(false);
    // opening too narrow even without radius: collision
    expect(has(run(through(1000, 200), 150), 'route.obstacle')).toBe(false);
    // oblique 45° crossing: needs ≈ d/sin45 + t·cot45 ≈ 283 + 202 mm along the wall
    const oblique = route('r', [[4000, -1000, 1000], [6000, 1000, 1000]], { diameterMm: 200 });
    expect(has(run(oblique, 600), 'route.opening-clearance')).toBe(false);
    expect(has(run(oblique, 600), 'route.obstacle')).toBe(false);
    expect(has(run(oblique, 400), 'route.opening-clearance')).toBe(true);
    expect(has(run(oblique, 150), 'route.obstacle')).toBe(true);
    // pipe radius counts for plain obstacles
    const ob: ObstacleElement = { ...base, id: 'o', type: 'obstacle', obstacleKind: 'column', position: { x: 5000, y: 250 }, rotationDeg: 0, widthMm: 400, depthMm: 400, heightMm: 3000, baseElevationMm: 0 };
    const fat = route('r', [[0, 0, 500], [9000, 0, 500]], { diameterMm: 100 });
    expect(has(checkRoute(proj([fat, ob]), fat), 'route.obstacle')).toBe(false);
    const fatter = { ...fat, diameterMm: 100 + 2 * 100 };
    expect(has(checkRoute(proj([fatter, ob]), fatter), 'route.obstacle')).toBe(true);
  });
  it('attached components are ignored only near the attached end', () => {
    const A2 = comp('a', 0, 0);
    const far = route('r', [[1000, 200, 500], [9000, 0, 500]], { fromPort: aOut });
    const c = comp('c', 6000, 0);
    expect(has(checkRoute(proj([A2, far, c]), far), 'route.obstacle')).toBe(true);
    const back = route('r', [[1000, 200, 500], [-5000, 200, 500]], { fromPort: aOut });
    expect(has(checkRoute(proj([A2, back]), back), 'route.obstacle')).toBe(false);
  });
  it('route-crossing', () => {
    const r1 = route('r1', [[0, 0, 1000], [4000, 0, 1000]]);
    const r2 = route('r2', [[2000, -1000, 1100], [2000, 1000, 1100]]);
    expect(has(checkRoute(proj([r1, r2]), r1), 'route.route-crossing')).toBe(true);
    const r3 = route('r3', [[2000, -1000, 2000], [2000, 1000, 2000]]);
    expect(has(checkRoute(proj([r1, r3]), r1), 'route.route-crossing')).toBe(false);
    const ids = checkAllRoutes(proj([r1, r2])).filter((i) => i.ruleId === 'route.route-crossing');
    expect(ids).toHaveLength(1);
  });
  it('inclination (fuel only, > 45 deg)', () => {
    const steep = route('r', [[0, 0, 0], [1000, 0, 1500]]);
    const iss = checkRoute(proj([steep]), steep).find((i) => i.ruleId === 'route.inclination')!;
    expect(iss.severity).toBe('unverified');
    const gentle = route('r', [[0, 0, 0], [1000, 0, 1000]]);
    expect(has(checkRoute(proj([gentle]), gentle), 'route.inclination')).toBe(false);
    const water = route('r', [[0, 0, 0], [1000, 0, 1500]], { network: 'water-supply' });
    expect(has(checkRoute(proj([water]), water), 'route.inclination')).toBe(false);
  });
  it('flue-slope', () => {
    const boiler = def('boiler', { category: 'boiler', ports: [{ id: 'f', name: 'Flue', network: 'flue-gas', local: { x: 0, y: 0, z: 1000 }, direction: { x: 1, y: 0, z: 0 }, flow: 'out', compatibleWith: [], parameters: {} }] });
    const bo = comp('bo', 0, 0, { definitionId: 'boiler' });
    const down = route('r', [[0, 0, 1000], [3000, 0, 500]], { network: 'flue-gas', fromPort: { elementId: 'bo', portId: 'f' } });
    expect(has(checkRoute(proj([bo, down], [boiler]), down), 'route.flue-slope')).toBe(true);
    const up = route('r', [[0, 0, 1000], [3000, 0, 1500]], { network: 'flue-gas', fromPort: { elementId: 'bo', portId: 'f' } });
    expect(has(checkRoute(proj([bo, up], [boiler]), up), 'route.flue-slope')).toBe(false);
    // boiler at the "to" end: route descending toward the boiler rises away from it
    const toEnd = route('r', [[3000, 0, 1500], [0, 0, 1000]], { network: 'flue-gas', toPort: { elementId: 'bo', portId: 'f' } });
    expect(has(checkRoute(proj([bo, toEnd], [boiler]), toEnd), 'route.flue-slope')).toBe(false);
  });
});

describe('port following via the store', () => {
  const st = () => useProjectStore.getState();
  const setup = (locked = false) => {
    const A = comp('a', 0, 0, { baseElevationMm: 0 });
    const r = route('r', [[1000, 200, 500], [5000, 200, 500]], { fromPort: { elementId: 'a', portId: 'out' }, locked });
    st().load(proj([A, r]));
  };
  const pt0 = () => (st().project!.elements['r'] as RouteElement).points[0]!;

  it('moveElements moves the endpoint and undo restores it', () => {
    setup();
    st().execute(moveElements(['a'], { x: 300, y: 50 }));
    expect(pt0()).toEqual({ x: 1300, y: 250, z: 500 });
    expect((st().project!.elements['r'] as RouteElement).points[1]).toEqual({ x: 5000, y: 200, z: 500 });
    st().undo();
    expect(pt0()).toEqual({ x: 1000, y: 200, z: 500 });
  });
  it('rotateElements and updateElement follow; undo restores', () => {
    setup();
    st().execute(rotateElements(['a'], { x: 0, y: 0 }, 90));
    expect(pt0().x).toBeCloseTo(-200);
    expect(pt0().y).toBeCloseTo(1000);
    st().undo();
    expect(pt0()).toEqual({ x: 1000, y: 200, z: 500 });
    st().execute(updateElement('a', { baseElevationMm: 100 }));
    expect(pt0().z).toBe(600);
  });
  it('locked routes do not follow and are reported detached', () => {
    setup(true);
    st().execute(moveElements(['a'], { x: 300, y: 0 }));
    expect(pt0().x).toBe(1000);
    const p = st().project!;
    expect(has(checkRoute(p, p.elements['r'] as RouteElement), 'route.endpoint-detached')).toBe(true);
  });
});
