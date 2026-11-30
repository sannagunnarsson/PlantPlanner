import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type {
  ComponentDefinition, ComponentElement, Element, ObstacleElement, OpeningElement, Project, RoomElement, RouteElement, WallElement,
} from '@/domain/schema';
import { createDemoProject } from '@/demo/demoProject';
import { componentFootprint } from '@/geometry';
import { analyzeLayout, polygonInsideUnion } from '@/analysis/layout';
import {
  DEFAULT_PLACEMENT_WEIGHTS, PLACEMENT_CRITERIA, createPlacementRun, defaultRoomFor, generatePlacements,
  type PlacementResultOk, type PlacementCandidate,
} from './placement';

const base = { levelId: 'level-0', layerId: 'layer-equipment', phase: 'proposed' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const def = (id: string, over: Partial<ComponentDefinition> = {}): ComponentDefinition => ({
  id, category: 'boiler', name: id, manufacturer: '', model: '', widthMm: 1000, depthMm: 1000, heightMm: 1500, weightKg: null, shape: 'box',
  ports: [], zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true, ...over,
});
const comp = (id: string, defId: string, x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id, type: 'component', definitionId: defId, position: { x, y }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {}, ...over,
});
const room = (id: string, outline: Array<[number, number]>, over: Partial<RoomElement> = {}): RoomElement => ({
  ...base, phase: 'existing', id, layerId: 'layer-building', type: 'room', roomKind: 'room', outline: outline.map(([x, y]) => ({ x, y })), floorElevationMm: 0, ceilingHeightMm: 3000, ...over,
});
const wall = (id: string, sx: number, sy: number, ex: number, ey: number): WallElement => ({
  ...base, phase: 'existing', id, layerId: 'layer-building', type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});
const door = (id: string, hostWallId: string, offsetAlongMm: number, over: Partial<OpeningElement> = {}): OpeningElement => ({
  ...base, phase: 'existing', id, layerId: 'layer-building', type: 'opening', hostWallId, openingKind: 'door', offsetAlongMm, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'none', ...over,
});
const obstacle = (id: string, x: number, y: number, w: number, d: number): ObstacleElement => ({
  ...base, phase: 'existing', id, layerId: 'layer-building', type: 'obstacle', obstacleKind: 'column', position: { x, y }, rotationDeg: 0, widthMm: w, depthMm: d, heightMm: 3000, baseElevationMm: 0,
});

/** 6 x 4 m room, door in the south wall at x = 5000, a fixed fuel port at (6000, 2000, 900) on the east wall. */
function testProject(extra: Element[] = [], over: { ceiling?: number } = {}): Project {
  const p = createEmptyProject('T');
  p.componentDefinitions.boiler = def('boiler', {
    ports: [{ id: 'fuel-in', name: 'fuel', network: 'fuel', local: { x: -500, y: 0, z: 900 }, direction: { x: -1, y: 0, z: 0 }, flow: 'in', compatibleWith: [], parameters: {} }],
    zones: [{ id: 'front', name: 'front', kind: 'maintenance', center: { x: 0, y: -900 }, widthMm: 1000, depthMm: 800, minZMm: 0, maxZMm: 1500 }],
  });
  p.componentDefinitions.feeder = def('feeder', {
    category: 'screw-conveyor', widthMm: 200, depthMm: 200, heightMm: 1000,
    ports: [{ id: 'out', name: 'out', network: 'fuel', local: { x: 0, y: 0, z: 900 }, direction: { x: -1, y: 0, z: 0 }, flow: 'out', compatibleWith: [], parameters: {} }],
  });
  const els: Element[] = [
    room('r', [[0, 0], [6000, 0], [6000, 4000], [0, 4000]], { ceilingHeightMm: over.ceiling ?? 3000 }),
    wall('ws', 0, 0, 6000, 0), wall('we', 6000, 0, 6000, 4000), wall('wn', 6000, 4000, 0, 4000), wall('ww', 0, 4000, 0, 0),
    door('door', 'ws', 5000),
    comp('feeder1', 'feeder', 5800, 2000, { phase: 'existing' }),
    comp('b', 'boiler', 2000, 2000),
    ...extra,
  ];
  for (const e of els) p.elements[e.id] = e;
  const route: RouteElement = {
    ...base, id: 'rt', type: 'route', network: 'fuel', diameterMm: 300, layerId: 'layer-fuel',
    points: [{ x: 5800, y: 2000, z: 900 }, { x: 1500, y: 2000, z: 900 }],
    fromPort: { elementId: 'feeder1', portId: 'out' }, toPort: { elementId: 'b', portId: 'fuel-in' },
  };
  p.elements.rt = route;
  return p;
}

const ok = (r: ReturnType<typeof generatePlacements>): PlacementResultOk => {
  if (!r.ok) throw new Error(`placement failed: ${r.error}`);
  return r;
};
const valueOf = (c: PlacementCandidate, key: string) => c.breakdown.find((b) => b.key === key)!.value;

describe('generatePlacements: synthetic room', () => {
  it('ranks candidates by ascending score with a full breakdown', () => {
    const r = ok(generatePlacements(testProject(), { componentId: 'b', roomId: 'r' }));
    expect(r.candidates.length).toBe(10);
    for (let i = 1; i < r.candidates.length; i++) expect(r.candidates[i]!.score).toBeGreaterThanOrEqual(r.candidates[i - 1]!.score);
    for (const c of r.candidates) {
      expect(c.breakdown.map((b) => b.key)).toEqual([...PLACEMENT_CRITERIA]);
      const sum = c.breakdown.reduce((s, b) => s + b.weighted, 0);
      expect(c.score).toBeCloseTo(sum, 9);
      for (const b of c.breakdown) {
        const w = DEFAULT_PLACEMENT_WEIGHTS[b.key];
        expect(b.weighted).toBeCloseTo(b.value === null ? 0 : (b.key === 'wallClearance' ? -w : w) * b.value, 9);
      }
      expect(c.violations).toEqual([]);
    }
    expect(r.counts.evaluated).toBe(r.counts.accepted + r.counts.rejected['outside-room'] + r.counts.rejected.headroom + r.counts.rejected.collision);
    expect(r.connections).toEqual([expect.objectContaining({ portId: 'fuel-in', via: 'route', routeId: 'rt' })]);
  });

  it('pulls the component towards its connected port when route length dominates', () => {
    const r = ok(generatePlacements(testProject(), {
      componentId: 'b', roomId: 'r', rotationsDeg: [0],
      weights: { fuelRoute: 1000, displacement: 0, wallClearance: 0 },
    }));
    const best = r.candidates[0]!;
    // Fuel port at local x -500 must reach the feeder at x 5800: the boiler ends up east, but must not touch the feeder / east wall.
    expect(best.position.x).toBeGreaterThan(4000);
    expect(valueOf(best, 'fuelRoute')!).toBeLessThan(valueOf(r.current, 'fuelRoute')!);
  });

  it('respects step and rotation subset, footprint inside the room, no hard violations per analyzeLayout', () => {
    const p = testProject();
    const r = ok(generatePlacements(p, { componentId: 'b', roomId: 'r', stepMm: 500, rotationsDeg: [90, 270], maxResults: 5 }));
    expect(r.candidates.length).toBe(5);
    const target = p.elements.b as ComponentElement;
    for (const c of r.candidates) {
      expect([90, 270]).toContain(c.rotationDeg);
      expect(c.position.x % 500).toBe(0);
      expect(c.position.y % 500).toBe(0);
      const moved = { ...target, position: c.position, rotationDeg: c.rotationDeg };
      expect(polygonInsideUnion(componentFootprint(moved, p.componentDefinitions.boiler!), [(p.elements.r as RoomElement).outline])).toBe(true);
      const issues = analyzeLayout({ ...p, elements: { ...p.elements, b: moved } }).filter((i) => i.elementIds.includes('b'));
      expect(issues.filter((i) => ['layout.collision', 'layout.outside-room', 'layout.headroom'].includes(i.ruleId))).toEqual([]);
    }
  });

  it('rejects positions colliding with an obstacle', () => {
    const r = ok(generatePlacements(testProject([obstacle('col', 3000, 2000, 1600, 3600)]), { componentId: 'b', roomId: 'r' }));
    expect(r.counts.rejected.collision).toBeGreaterThan(0);
    for (const c of r.candidates) expect(Math.abs(c.position.x - 3000) >= 1300 - 1e-6).toBe(true);
  });

  it('rejects every position when the ceiling is too low (headroom)', () => {
    const r = ok(generatePlacements(testProject([], { ceiling: 1200 }), { componentId: 'b', roomId: 'r' }));
    expect(r.candidates).toEqual([]);
    expect(r.counts.rejected.headroom).toBeGreaterThan(0);
    expect(r.counts.accepted).toBe(0);
    expect(r.current.violations).toContain('headroom');
  });

  it('penalises a blocked zone and a door swing, matching analyzeLayout counts', () => {
    const p = testProject();
    (p.elements.door as OpeningElement).swing = 'left-in';
    const r = ok(generatePlacements(p, { componentId: 'b', roomId: 'r', stepMm: 250, maxResults: 30, weights: { zoneBlocked: 0, doorSwing: 0 } }));
    // With the penalties switched off, some top results sit in the swing or block the zone: counts are still reported.
    const flagged = r.candidates.filter((c) => (valueOf(c, 'zoneBlocked') ?? 0) > 0 || (valueOf(c, 'doorSwing') ?? 0) > 0);
    expect(flagged.length).toBeGreaterThan(0);
    for (const c of flagged) {
      expect(c.breakdown.find((b) => b.key === 'zoneBlocked')!.weighted).toBe(0);
      expect(c.issueIds.some((id) => id.startsWith('layout.zone-blocked') || id.startsWith('layout.door-swing'))).toBe(true);
    }
    const withPenalty = ok(generatePlacements(p, { componentId: 'b', roomId: 'r', stepMm: 250 }));
    for (const c of withPenalty.candidates) {
      expect(valueOf(c, 'zoneBlocked')).toBe(0);
      expect(valueOf(c, 'doorSwing')).toBe(0);
    }
  });

  it('returns errors for invalid requests', () => {
    const p = testProject();
    expect(generatePlacements(p, { componentId: 'nope', roomId: 'r' })).toEqual({ ok: false, error: 'component-not-found' });
    expect(generatePlacements(p, { componentId: 'ws', roomId: 'r' })).toEqual({ ok: false, error: 'not-a-component' });
    expect(generatePlacements(p, { componentId: 'b', roomId: 'ws' })).toEqual({ ok: false, error: 'room-not-found' });
    expect(generatePlacements(p, { componentId: 'b', roomId: 'r', stepMm: 10 })).toEqual({ ok: false, error: 'invalid-step' });
    expect(generatePlacements(p, { componentId: 'b', roomId: 'r', rotationsDeg: [45] })).toEqual({ ok: false, error: 'no-rotations' });
    const q = { ...p, elements: { ...p.elements, r: { ...(p.elements.r as RoomElement), levelId: 'level-1' } } };
    expect(generatePlacements(q, { componentId: 'b', roomId: 'r' })).toEqual({ ok: false, error: 'level-mismatch' });
  });

  it('chunked run gives the same result as the synchronous call', () => {
    const p = testProject();
    const sync = ok(generatePlacements(p, { componentId: 'b', roomId: 'r' }));
    const run = createPlacementRun(p, { componentId: 'b', roomId: 'r' });
    let steps = 0;
    let lastDone = -1;
    while (!run.step(0)) {
      steps++;
      if (run.progress.phase === 'grid') {
        expect(run.progress.done).toBeGreaterThanOrEqual(lastDone);
        lastDone = run.progress.done;
      }
    }
    expect(steps).toBeGreaterThan(1);
    const chunked = run.result as PlacementResultOk;
    expect(chunked.candidates.map((c) => [c.position, c.rotationDeg, c.score])).toEqual(sync.candidates.map((c) => [c.position, c.rotationDeg, c.score]));
  });
});

describe('generatePlacements: demo boiler room', () => {
  const cases = [['demo-alt-a', 'demo-boiler-a'], ['demo-alt-b', 'demo-boiler-b']] as const;
  for (const [alt, id] of cases) {
    it(`${id}: deterministic, valid and under 2 s`, () => {
      const p = { ...createDemoProject(), activeAlternativeId: alt };
      expect(defaultRoomFor(p, id)).toBe('demo-room-boiler');
      const t0 = performance.now();
      const r = ok(generatePlacements(p, { componentId: id, roomId: 'demo-room-boiler' }));
      expect(performance.now() - t0).toBeLessThan(2000);
      expect(r.candidates.length).toBe(10);
      expect(r.counts.exactEvaluated).toBe(30);
      const again = ok(generatePlacements(p, { componentId: id, roomId: 'demo-room-boiler' }));
      expect(again.candidates.map((c) => [c.position, c.rotationDeg, c.score])).toEqual(r.candidates.map((c) => [c.position, c.rotationDeg, c.score]));
      for (const c of r.candidates) expect(c.breakdown.find((b) => b.key === 'access')!.value).not.toBeNull();
      // The ranking never proposes anything with a hard violation; the current placement is scored for comparison.
      expect(r.current.violations).toEqual([]);
      expect(r.current.score).toBeGreaterThan(r.candidates[0]!.score - 1e-9);
    });
  }

  it('detects the conveyor-to-boiler direct port contact in Alt A', () => {
    const r = ok(generatePlacements(createDemoProject(), { componentId: 'demo-boiler-a', roomId: 'demo-room-boiler', stepMm: 1000 }));
    expect(r.connections.map((c) => [c.portId, c.via]).sort()).toEqual([['flue-gas-out', 'route'], ['fuel-in', 'contact']]);
    expect(valueOf(r.current, 'fuelRoute')).toBeCloseTo(0, 6);
  });

  it('only components visible in the active alternative can be placed', () => {
    expect(generatePlacements(createDemoProject(), { componentId: 'demo-boiler-b', roomId: 'demo-room-boiler' })).toEqual({ ok: false, error: 'not-visible' });
  });
});
