import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type {
  ComponentDefinition, ComponentElement, Element, ObstacleElement, OpeningElement, Project, RoomElement, WallElement, ZoneDef,
} from '@/domain/schema';
import { createDemoProject } from '@/demo/demoProject';
import analysisLocale from '@/i18n/locales/analysis';
import { ACCESS_CORRIDOR_MM, analyzeLayout, polygonInsideUnion, wallSolidPieces } from './layout';
import { analyzeAll } from './index';
import type { Issue } from './types';

const base = { levelId: 'level-0', layerId: 'layer-equipment', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const zone = (id: string, kind: ZoneDef['kind'], x: number, y: number, w: number, d: number): ZoneDef => ({ id, name: id, kind, center: { x, y }, widthMm: w, depthMm: d, minZMm: 0, maxZMm: 2000 });
const def = (id: string, over: Partial<ComponentDefinition> = {}): ComponentDefinition => ({
  id, category: 'custom', name: id, manufacturer: '', model: '', widthMm: 1000, depthMm: 1000, heightMm: 1500, weightKg: null, shape: 'box',
  ports: [], zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true, ...over,
});
const comp = (id: string, x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id, type: 'component', definitionId: 'd', position: { x, y }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {}, ...over,
});
const room = (id: string, outline: Array<[number, number]>, over: Partial<RoomElement> = {}): RoomElement => ({
  ...base, id, layerId: 'layer-building', type: 'room', roomKind: 'room', outline: outline.map(([x, y]) => ({ x, y })), floorElevationMm: 0, ceilingHeightMm: 3000, ...over,
});
const wall = (id: string, sx: number, sy: number, ex: number, ey: number, over: Partial<WallElement> = {}): WallElement => ({
  ...base, id, layerId: 'layer-building', type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '', ...over,
});
const door = (id: string, hostWallId: string, offsetAlongMm: number, over: Partial<OpeningElement> = {}): OpeningElement => ({
  ...base, id, layerId: 'layer-building', type: 'opening', hostWallId, openingKind: 'door', offsetAlongMm, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'none', ...over,
});
const obstacle = (id: string, x: number, y: number, w: number, d: number, over: Partial<ObstacleElement> = {}): ObstacleElement => ({
  ...base, id, layerId: 'layer-building', type: 'obstacle', obstacleKind: 'column', position: { x, y }, rotationDeg: 0, widthMm: w, depthMm: d, heightMm: 3000, baseElevationMm: 0, ...over,
});

/** 10 x 8 m room with four walls and a door (no swing) in the south wall at x = 7500. */
function shell(): Element[] {
  return [
    room('r', [[0, 0], [10000, 0], [10000, 8000], [0, 8000]]),
    wall('ws', 0, 0, 10000, 0),
    wall('we', 10000, 0, 10000, 8000),
    wall('wn', 10000, 8000, 0, 8000),
    wall('ww', 0, 8000, 0, 0),
    door('door', 'ws', 7500),
  ];
}
const proj = (els: Element[], defs: ComponentDefinition[] = [def('d')]): Project => {
  const p = createEmptyProject('T');
  for (const d of defs) p.componentDefinitions[d.id] = d;
  for (const e of els) p.elements[e.id] = e;
  return p;
};
/** Local translate over the analysis bundle (importing '@/i18n' pulls in the UI store). */
const translate = (lang: 'sv' | 'en', key: string, vars?: Record<string, string | number>): string => {
  let s = analysisLocale[lang][key] ?? key;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replaceAll(`{${k}}`, String(v));
  return s;
};
const rule = (issues: Issue[], r: string) => issues.filter((i) => i.ruleId === r);
const run = (els: Element[], defs?: ComponentDefinition[]) => analyzeLayout(proj(els, defs));

describe('layout.collision', () => {
  it('reports overlapping components once, with stable sorted id, at and elementIds', () => {
    const issues = rule(run([...shell(), comp('b', 3000, 3000), comp('a', 3500, 3000)]), 'layout.collision');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.id).toBe('layout.collision:a,b');
    expect(issues[0]!.elementIds).toEqual(['a', 'b']);
    expect(issues[0]!.severity).toBe('collision');
    expect(issues[0]!.at).toEqual({ x: 3250, y: 3000 });
  });
  it('touching components do not collide', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000), comp('b', 4000, 3000), comp('c', 3000, 4000)]), 'layout.collision')).toHaveLength(0);
  });
  it('uses the rotated footprint, not the bounding box', () => {
    // 45° rotated 1000 square reaches 707 mm from its centre along X, 500 at the corner diagonal.
    const nearMiss = run([...shell(), comp('a', 3000, 3000, { rotationDeg: 45 }), comp('b', 3000 + 707.2 + 500, 3000 + 600)]);
    expect(rule(nearMiss, 'layout.collision')).toHaveLength(0);
    const hit = run([...shell(), comp('a', 3000, 3000, { rotationDeg: 45 }), comp('b', 3000 + 1150, 3000)]);
    expect(rule(hit, 'layout.collision')).toHaveLength(1);
  });
  it('stacked components (z ranges only touching) do not collide', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000), comp('b', 3000, 3000, { baseElevationMm: 1500 })]), 'layout.collision')).toHaveLength(0);
  });
  it('ignores other levels, other alternatives and hidden elements', () => {
    const p = proj([...shell(), comp('a', 3000, 3000), comp('b', 3200, 3000, { levelId: 'level-1' }), comp('c', 3200, 3000, { alternativeIds: ['alt-2'] }), comp('h', 3200, 3000, { hidden: true })]);
    p.alternatives = [{ id: 'alt-1', name: '1', description: '' }, { id: 'alt-2', name: '2', description: '' }];
    p.activeAlternativeId = 'alt-1';
    expect(rule(analyzeLayout(p), 'layout.collision')).toHaveLength(0);
    p.activeAlternativeId = 'alt-2';
    expect(rule(analyzeLayout(p), 'layout.collision').map((i) => i.id)).toEqual(['layout.collision:a,c']);
  });
  it('component vs wall: overlap collides, flush against the face does not', () => {
    expect(rule(run([...shell(), comp('a', 3000, 550)]), 'layout.collision').map((i) => i.id)).toEqual(['layout.collision:a,ws']);
    expect(rule(run([...shell(), comp('a', 3000, 600)]), 'layout.collision')).toHaveLength(0);
  });
  it('component vs obstacle', () => {
    expect(rule(run([...shell(), obstacle('col', 3000, 3000, 400, 400), comp('a', 3600, 3000)]), 'layout.collision')).toHaveLength(1);
    expect(rule(run([...shell(), obstacle('col', 3000, 3000, 400, 400), comp('a', 3700, 3000)]), 'layout.collision')).toHaveLength(0);
  });
  it('a component through a door opening is not a wall collision but blocks the door', () => {
    const d = def('d', { widthMm: 300, depthMm: 2000, heightMm: 300 });
    const issues = run([...shell(), comp('a', 7500, 0, { baseElevationMm: 700 })], [d]);
    expect(rule(issues, 'layout.collision')).toHaveLength(0);
    expect(rule(issues, 'layout.door-blocked').map((i) => i.id)).toEqual(['layout.door-blocked:a,door']);
    // Above the door head it hits the wall.
    expect(rule(run([...shell(), comp('a', 7500, 0, { baseElevationMm: 2000 })], [d]), 'layout.collision')).toHaveLength(1);
  });
  it('wall pieces leave the opening free and keep lintel/sill', () => {
    const pieces = wallSolidPieces(wall('w', 0, 0, 4000, 0), [door('o', 'w', 2000, { openingKind: 'window', sillHeightMm: 900, heightMm: 1200 })]);
    // left jamb, right jamb, below sill, above head
    expect(pieces).toHaveLength(4);
    expect(pieces.map((p) => [p.minZ, p.maxZ]).sort()).toEqual([[0, 3000], [0, 3000], [0, 900], [2100, 3000]].sort());
  });
});

describe('layout.headroom', () => {
  it('flags a component above the ceiling, not one exactly at it', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000)], [def('d', { heightMm: 3200 })]), 'layout.headroom')).toHaveLength(1);
    expect(rule(run([...shell(), comp('a', 3000, 3000)], [def('d', { heightMm: 3000 })]), 'layout.headroom')).toHaveLength(0);
    expect(rule(run([...shell(), comp('a', 3000, 3000, { baseElevationMm: 1600 })]), 'layout.headroom')[0]!.messageVars).toMatchObject({ topMm: 3100, ceilingMm: 3000 });
  });
  it('chimneys pass the ceiling by design', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000)], [def('d', { category: 'chimney', heightMm: 8000 })]), 'layout.headroom')).toHaveLength(0);
  });
});

describe('layout.outside-room', () => {
  it('flags footprints not fully inside a room', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000)]), 'layout.outside-room')).toHaveLength(0);
    expect(rule(run([...shell(), comp('a', 9800, 3000)]), 'layout.outside-room')).toHaveLength(1);
    expect(rule(run([...shell(), comp('a', 20000, 3000)]), 'layout.outside-room')).toHaveLength(1);
  });
  it('accepts a component spanning two adjacent rooms; outdoor rooms count', () => {
    const els = [room('r1', [[0, 0], [5000, 0], [5000, 5000], [0, 5000]]), room('r2', [[5000, 0], [9000, 0], [9000, 5000], [5000, 5000]], { roomKind: 'outdoor' })];
    expect(rule(run([...els, comp('a', 5000, 2500)]), 'layout.outside-room')).toHaveLength(0);
    expect(rule(run([...els, comp('a', 8000, 2500)]), 'layout.outside-room')).toHaveLength(0);
  });
  it('detects an edge crossing a concave notch', () => {
    const u = room('u', [[0, 0], [6000, 0], [6000, 4000], [4000, 4000], [4000, 1000], [2000, 1000], [2000, 4000], [0, 4000]]);
    // Wide footprint spanning the notch: all four corners inside, top edge crosses the notch.
    const d = def('d', { widthMm: 5000, depthMm: 400 });
    expect(rule(run([u, comp('a', 3000, 1100)], [d]), 'layout.outside-room')).toHaveLength(1);
    expect(rule(run([u, comp('a', 3000, 500)], [d]), 'layout.outside-room')).toHaveLength(0);
  });
  it('polygonInsideUnion detects gaps between rooms', () => {
    const sq = (x0: number, x1: number) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 10 }, { x: x0, y: 10 }];
    expect(polygonInsideUnion(sq(1, 9), [sq(0, 5), sq(5, 10)])).toBe(true);
    expect(polygonInsideUnion(sq(1, 9), [sq(0, 4), sq(6, 10)])).toBe(false);
  });
});

describe('layout.zone-blocked', () => {
  const zd = def('d', { zones: [zone('front', 'maintenance', 0, -900, 1000, 800)] });
  it('flags a zone overlapping another component body', () => {
    // a's zone is y 3700..4500; b's body y 2700..3700 only touches it.
    const issues = rule(run([...shell(), comp('a', 3000, 5000), comp('b', 3000, 3200)], [zd]), 'layout.zone-blocked');
    expect(issues).toHaveLength(0);
    const hit = rule(run([...shell(), comp('a', 3000, 5000), comp('b', 3000, 3400)], [zd]), 'layout.zone-blocked');
    expect(hit.map((i) => i.id)).toEqual(['layout.zone-blocked:a,b']);
    expect(hit[0]!.messageVars).toMatchObject({ zones: 'front' });
  });
  it('zones may overlap other zones (shared service space)', () => {
    // a's zone y 3700..4500; b rotated 180° at y 3200 has its zone at the same place: zones overlap, bodies do not.
    const issues = run([...shell(), comp('a', 3000, 5000), comp('b', 3000, 3200, { rotationDeg: 180 })], [zd]);
    expect(rule(issues, 'layout.zone-blocked')).toHaveLength(0);
  });
  it('flags a zone into a wall or obstacle, not one touching the wall face', () => {
    expect(rule(run([...shell(), comp('a', 3000, 1200)], [zd]), 'layout.zone-blocked').map((i) => i.id)).toEqual(['layout.zone-blocked:a,ws']);
    expect(rule(run([...shell(), comp('a', 3000, 1400)], [zd]), 'layout.zone-blocked')).toHaveLength(0);
    expect(rule(run([...shell(), comp('a', 3000, 3000), obstacle('col', 3000, 2500, 200, 200)], [zd]), 'layout.zone-blocked')).toHaveLength(1);
  });
  it('rotates zones with the component', () => {
    // Rotated 90°: the zone sits east of the component (x 3600..4400).
    expect(rule(run([...shell(), comp('a', 3000, 3000, { rotationDeg: 90 }), obstacle('col', 4000, 3000, 200, 200)], [zd]), 'layout.zone-blocked')).toHaveLength(1);
    expect(rule(run([...shell(), comp('a', 3000, 3000), obstacle('col', 4000, 3000, 200, 200)], [zd]), 'layout.zone-blocked')).toHaveLength(0);
  });
});

describe('layout.door-swing', () => {
  // Door centre x = 7500 on wall ws (start (0,0) -> end (10000,0)); opening 7050..7950; room side is +Y.
  const small = def('d', { widthMm: 100, depthMm: 100 });
  const at = (swing: OpeningElement['swing']) => {
    const els = shell().map((e) => (e.id === 'door' ? { ...e, swing } : e)) as Element[];
    return rule(run([...els, comp('a', 7890, 760)], [small]), 'layout.door-swing');
  };
  it('respects hinge side: right-* hinges at the wall-end jamb', () => {
    expect(at('right-in')).toHaveLength(1);
    expect(at('left-in')).toHaveLength(0);
  });
  it('respects swing side: *-out swings to the wall right-hand side', () => {
    expect(at('right-out')).toHaveLength(0);
    expect(at('none')).toHaveLength(0);
    const els = shell().map((e) => (e.id === 'door' ? { ...e, swing: 'right-out' as const } : e)) as Element[];
    expect(rule(run([...els, obstacle('o', 7800, -700, 100, 100)], [small]), 'layout.door-swing').map((i) => i.id)).toEqual(['layout.door-swing:door,o']);
  });
});

describe('layout.access', () => {
  const zd = def('d', { zones: [zone('front', 'maintenance', 0, -900, 1000, 800)] });
  it('reachable in an open room', () => {
    expect(rule(run([...shell(), comp('a', 3000, 3000)], [zd]), 'layout.access')).toHaveLength(0);
  });
  it('blocked by an internal wall, reachable through a wide enough gap', () => {
    // Internal wall at x = 5000 separates the west half from the door (x = 7500).
    const closed = run([...shell(), wall('wi', 5000, 0, 5000, 8000), comp('a', 2500, 4000)], [zd]);
    const acc = rule(closed, 'layout.access');
    expect(acc).toHaveLength(1);
    expect(acc[0]!.severity).toBe('warning');
    expect(acc[0]!.messageVars).toMatchObject({ corridorMm: ACCESS_CORRIDOR_MM, zones: 'front' });
    const narrow = run([...shell(), wall('wi1', 5000, 0, 5000, 3750), wall('wi2', 5000, 4250, 5000, 8000), comp('a', 2500, 4000)], [zd]);
    expect(rule(narrow, 'layout.access')).toHaveLength(1);
    const wide = run([...shell(), wall('wi1', 5000, 0, 5000, 3500), wall('wi2', 5000, 4500, 5000, 8000), comp('a', 2500, 4000)], [zd]);
    expect(rule(wide, 'layout.access')).toHaveLength(0);
  });
  it('a door in the internal wall makes the zone reachable', () => {
    const els = [...shell(), wall('wi', 5000, 0, 5000, 8000), door('d2', 'wi', 4000), comp('a', 2500, 4000)];
    expect(rule(run(els, [zd]), 'layout.access')).toHaveLength(0);
  });
  it('zone enclosed by components is unreachable', () => {
    const big = def('big', { widthMm: 3000, depthMm: 400, heightMm: 1500 });
    const side = def('side', { widthMm: 400, depthMm: 1800, heightMm: 1500 });
    const els = [...shell(), comp('a', 3000, 3000), comp('c1', 3000, 1300, { definitionId: 'big' }), comp('c2', 1900, 2400, { definitionId: 'side' }), comp('c3', 4100, 2400, { definitionId: 'side' })];
    expect(rule(run(els, [zd, big, side]), 'layout.access').map((i) => i.id)).toEqual(['layout.access:a']);
  });
  it('elevated components do not block the walking band only above it', () => {
    const big = def('big', { widthMm: 9800, depthMm: 400, heightMm: 300 });
    // Full-width beam-like component at 2500 mm separates nothing on foot.
    const els = [...shell(), comp('a', 3000, 6000), comp('c1', 5000, 3000, { definitionId: 'big', baseElevationMm: 2500 })];
    expect(rule(run(els, [zd, big]), 'layout.access')).toHaveLength(0);
    const low = [...shell(), comp('a', 3000, 6000), comp('c1', 5000, 3000, { definitionId: 'big', baseElevationMm: 700 })];
    expect(rule(run(low, [zd, big]), 'layout.access')).toHaveLength(1);
  });
  it('room without a door gives missing-info', () => {
    const els = shell().filter((e) => e.id !== 'door');
    const issues = run([...els, comp('a', 3000, 3000)], [zd]);
    expect(rule(issues, 'layout.no-door').map((i) => [i.id, i.severity])).toEqual([['layout.no-door:r', 'missing-info']]);
    expect(rule(issues, 'layout.access')).toHaveLength(0);
    // No zones to check: no issue.
    expect(rule(run([...els, comp('a', 3000, 3000)]), 'layout.no-door')).toHaveLength(0);
  });
  it('outdoor rooms are entered from their outline', () => {
    const r = room('yard', [[0, 0], [6000, 0], [6000, 6000], [0, 6000]], { roomKind: 'outdoor' });
    const issues = run([r, comp('a', 3000, 3000)], [zd]);
    expect(rule(issues, 'layout.access')).toHaveLength(0);
    expect(rule(issues, 'layout.no-door')).toHaveLength(0);
  });
});

describe('layout.clearance-unverified', () => {
  it('one per proposed boiler with zones', () => {
    const b = def('d', { category: 'boiler', zones: [zone('front', 'maintenance', 0, -900, 1000, 800)] });
    expect(rule(run([...shell(), comp('a', 3000, 3000, { phase: 'proposed' })], [b]), 'layout.clearance-unverified').map((i) => i.severity)).toEqual(['unverified']);
    expect(rule(run([...shell(), comp('a', 3000, 3000)], [b]), 'layout.clearance-unverified')).toHaveLength(0);
  });
});

describe('general', () => {
  it('every message key exists in sv and en, no approval wording', () => {
    const zd = def('d', { category: 'boiler', heightMm: 3500, zones: [zone('front', 'maintenance', 0, -900, 1000, 800)] });
    const issues = run([...shell().filter((e) => e.id !== 'door'), comp('a', 3000, 500, { phase: 'proposed' }), comp('b', 3200, 500), comp('c', 20000, 0), comp('e', 6000, 4000)], [zd]);
    expect(new Set(issues.map((i) => i.ruleId))).toEqual(new Set(['layout.collision', 'layout.headroom', 'layout.outside-room', 'layout.zone-blocked', 'layout.no-door', 'layout.clearance-unverified']));
    for (const i of issues) {
      for (const lang of ['sv', 'en'] as const) {
        const s = translate(lang, i.messageKey, i.messageVars);
        expect(s).not.toBe(i.messageKey);
        expect(s).not.toMatch(/\{\w+\}/);
        expect(s.toLowerCase()).not.toMatch(/\b(safe|approved|compliant|säker|godkänd)\b/);
      }
      expect(i.at).toBeDefined();
      expect(i.id).toBe(`${i.ruleId}:${[...i.elementIds].sort().join(',')}`);
    }
  });
  it('handles ~200 elements quickly', () => {
    const zd = def('d', { widthMm: 400, depthMm: 400, zones: [zone('front', 'maintenance', 0, -500, 400, 600)] });
    const els: Element[] = [...shell().map((e) => (e.type === 'room' ? { ...e, outline: [{ x: 0, y: 0 }, { x: 30000, y: 0 }, { x: 30000, y: 20000 }, { x: 0, y: 20000 }] } : e))];
    for (let i = 0; i < 200; i++) els.push(comp(`c${i}`, 1000 + (i % 20) * 1400, 1500 + Math.floor(i / 20) * 1800));
    const t0 = performance.now();
    analyzeLayout(proj(els, [zd]));
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('analyzeAll includes layout issues', () => {
    expect(analyzeAll(proj([...shell(), comp('a', 3000, 3000), comp('b', 3500, 3000)])).some((i) => i.ruleId === 'layout.collision')).toBe(true);
  });
});

describe('demo project', () => {
  it('per alternative: no hard collisions, prints issues', () => {
    for (const alt of ['demo-alt-a', 'demo-alt-b']) {
      const p = createDemoProject();
      p.activeAlternativeId = alt;
      const issues = analyzeLayout(p);
      console.log(`[${alt}]\n` + issues.map((i) => `  ${i.severity} ${i.id} — ${translate('en', i.messageKey, i.messageVars)}`).join('\n'));
      expect(issues.filter((i) => i.severity === 'collision')).toEqual([]);
      expect(rule(issues, 'layout.clearance-unverified')).toHaveLength(1);
    }
  });
});
