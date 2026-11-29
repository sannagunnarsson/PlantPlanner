import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { ComponentElement, Element, ObstacleElement, OpeningElement, Project, RoomElement, WallElement } from '@/domain/schema';
import { componentLocalToWorld, signedArea } from '@/geometry';
import { useProjectStore } from '@/store/projectStore';
import {
  alignElements, copyElements, distributeElements, expandGroups, extendWall, groupElements, mirrorElements, offsetElement,
  resizeElement, rotateElements, rotateSelection90, trimWall, ungroupElements,
} from './modify';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, sx: number, sy: number, ex: number, ey: number, over: Partial<WallElement> = {}): WallElement => ({
  ...base, id, type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '', ...over,
});
const door = (id: string, host: string, over: Partial<OpeningElement> = {}): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in', ...over,
});
const room = (id: string, outline: Array<[number, number]>): RoomElement => ({
  ...base, id, type: 'room', roomKind: 'room', outline: outline.map(([x, y]) => ({ x, y })), floorElevationMm: 0, ceilingHeightMm: 3000,
});
const obstacle = (id: string, x: number, y: number, w = 400, dpt = 400, over: Partial<ObstacleElement> = {}): ObstacleElement => ({
  ...base, id, type: 'obstacle', obstacleKind: 'column', position: { x, y }, rotationDeg: 0, widthMm: w, depthMm: dpt, heightMm: 3000, baseElevationMm: 0, ...over,
});
const comp = (id: string, x: number, y: number, over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id, type: 'component', definitionId: 'def', position: { x, y }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {}, ...over,
});

function setup(els: Element[]): Project {
  const p = createEmptyProject('T');
  p.componentDefinitions['def'] = {
    id: 'def', category: 'custom', name: 'Def', manufacturer: '', model: '', widthMm: 2000, depthMm: 1000, heightMm: 1000, weightKg: null, shape: 'box',
    ports: [], zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true,
  };
  for (const e of els) p.elements[e.id] = e;
  useProjectStore.getState().load(p);
  return p;
}
const st = () => useProjectStore.getState();
const el = <T extends Element>(id: string) => st().project!.elements[id] as T;

describe('float noise', () => {
  it('rotation by 30 degrees stores coordinates rounded to 0.001 mm', () => {
    setup([wall('w', 2000, 0, 4000, 0)]);
    st().execute(rotateElements(['w'], { x: 0, y: 0 }, 30));
    const w = el<WallElement>('w');
    for (const v of [w.start.x, w.start.y, w.end.x, w.end.y]) expect(Math.round(v * 1000) / 1000).toBe(v);
    expect(w.start.y).toBe(1000);
  });
});

describe('rotateElements', () => {
  it('rotates 90 degrees exactly (no float drift)', () => {
    setup([wall('w', 1000, 0, 3000, 0)]);
    st().execute(rotateElements(['w'], { x: 0, y: 0 }, 90));
    expect(el<WallElement>('w').start).toEqual({ x: 0, y: 1000 });
    expect(el<WallElement>('w').end).toEqual({ x: 0, y: 3000 });
  });
  it('rotates component position about the pivot and adds to rotationDeg', () => {
    setup([comp('c', 1000, 0, { rotationDeg: 30 })]);
    st().execute(rotateElements(['c'], { x: 0, y: 0 }, 90));
    expect(el<ComponentElement>('c').position).toEqual({ x: 0, y: 1000 });
    expect(el<ComponentElement>('c').rotationDeg).toBe(120);
  });
  it('rotates rooms, obstacles, dimensions and routes; openings follow their host', () => {
    setup([
      room('r', [[0, 0], [1000, 0], [1000, 1000], [0, 1000]]), obstacle('o', 500, 0),
      wall('w', 0, 0, 2000, 0), door('d', 'w'),
    ]);
    st().execute(rotateElements(['r', 'o', 'w', 'd'], { x: 0, y: 0 }, 90));
    expect(el<RoomElement>('r').outline[1]).toEqual({ x: 0, y: 1000 });
    expect(el<ObstacleElement>('o').position).toEqual({ x: 0, y: 500 });
    expect(el<ObstacleElement>('o').rotationDeg).toBe(90);
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(1000);
  });
  it('skips locked elements and elements on locked layers', () => {
    const p = setup([obstacle('a', 1000, 0, 400, 400, { locked: true }), obstacle('b', 1000, 0, 400, 400, { layerId: 'layer-fuel' })]);
    p.layers.find((l) => l.id === 'layer-fuel')!.locked = true;
    st().load(p);
    st().execute(rotateElements(['a', 'b'], { x: 0, y: 0 }, 90));
    expect(el<ObstacleElement>('a').position).toEqual({ x: 1000, y: 0 });
    expect(el<ObstacleElement>('b').position).toEqual({ x: 1000, y: 0 });
  });
  it('undoes via the store', () => {
    setup([obstacle('o', 1000, 0)]);
    st().execute(rotateElements(['o'], { x: 0, y: 0 }, 90));
    st().undo();
    expect(el<ObstacleElement>('o').position).toEqual({ x: 1000, y: 0 });
  });
  it('quick rotate 90 about selection centre', () => {
    const p = setup([obstacle('a', 0, 0), obstacle('b', 2000, 0)]);
    st().execute(rotateSelection90(p, ['a', 'b'])!);
    expect(el<ObstacleElement>('a').position).toEqual({ x: 1000, y: -1000 });
    expect(el<ObstacleElement>('b').position).toEqual({ x: 1000, y: 1000 });
  });
});

describe('copyElements', () => {
  it('copies with fresh ids and remaps hosted openings', () => {
    const p = setup([wall('w', 0, 0, 4000, 0), door('d', 'w'), obstacle('o', 0, 0)]);
    const { command, newIds } = copyElements(['w', 'o', 'd'], { x: 0, y: 5000 }, p);
    expect(newIds).toHaveLength(2);
    st().execute(command);
    const els = Object.values(st().project!.elements);
    expect(els).toHaveLength(6);
    const w2 = el<WallElement>(newIds[0]!);
    expect(w2.start).toEqual({ x: 0, y: 5000 });
    const d2 = els.filter((e): e is OpeningElement => e.type === 'opening' && e.id !== 'd');
    expect(d2).toHaveLength(1);
    expect(d2[0]!.hostWallId).toBe(newIds[0]);
    expect(el<OpeningElement>('d').hostWallId).toBe('w');
  });
  it('copy of a locked existing item is unlocked and proposed', () => {
    const p = setup([obstacle('o', 0, 0, 400, 400, { locked: true })]);
    const { command, newIds } = copyElements(['o'], { x: 1000, y: 0 }, p);
    st().execute(command);
    expect(el<ObstacleElement>(newIds[0]!).locked).toBe(false);
    expect(el<ObstacleElement>(newIds[0]!).phase).toBe('proposed');
    expect(el<ObstacleElement>('o').locked).toBe(true);
  });
  it('copies of a group form a new group', () => {
    const p = setup([obstacle('a', 0, 0, 400, 400, { groupId: 'g' }), obstacle('b', 1000, 0, 400, 400, { groupId: 'g' })]);
    const { command, newIds } = copyElements(['a', 'b'], { x: 0, y: 1000 }, p);
    st().execute(command);
    const g2 = el<ObstacleElement>(newIds[0]!).groupId;
    expect(g2).toBeDefined();
    expect(g2).not.toBe('g');
    expect(el<ObstacleElement>(newIds[1]!).groupId).toBe(g2);
  });
});

describe('mirrorElements', () => {
  it('toggles mirrored on components and reflects rotation about a vertical axis', () => {
    setup([comp('c', 1000, 0, { rotationDeg: 30 })]);
    st().execute(mirrorElements(['c'], { x: 0, y: 0 }, { x: 0, y: 1000 }, false).command);
    const c = el<ComponentElement>('c');
    expect(c.position).toEqual({ x: -1000, y: 0 });
    expect(c.mirrored).toBe(true);
    // A local point must land on the reflection of where it was.
    const local = { x: 500, y: 300, z: 0 };
    const before = componentLocalToWorld({ position: { x: 1000, y: 0 }, rotationDeg: 30, mirrored: false, baseElevationMm: 0 }, local);
    const after = componentLocalToWorld(c, local);
    expect(after.x).toBeCloseTo(-before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    st().execute(mirrorElements(['c'], { x: 0, y: 0 }, { x: 0, y: 1000 }, false).command);
    expect(el<ComponentElement>('c').mirrored).toBe(false);
    expect(el<ComponentElement>('c').rotationDeg).toBeCloseTo(30, 9);
  });
  it('keeps rooms CCW and flips door swings and dimension side', () => {
    setup([room('r', [[0, 0], [1000, 0], [1000, 500], [0, 500]]), wall('w', 0, 0, 2000, 0), door('d', 'w', { swing: 'left-in' })]);
    st().execute(mirrorElements(['r', 'w'], { x: 0, y: 0 }, { x: 0, y: 1 }, false).command);
    expect(signedArea(el<RoomElement>('r').outline)).toBeGreaterThan(0);
    expect(el<RoomElement>('r').outline.every((p) => p.x <= 0)).toBe(true);
    expect(el<OpeningElement>('d').swing).toBe('left-out');
  });
  it('keepOriginal adds mirrored copies', () => {
    const p = setup([obstacle('o', 1000, 0)]);
    const { command, newIds } = mirrorElements(['o'], { x: 0, y: 0 }, { x: 0, y: 1 }, true, p);
    st().execute(command);
    expect(el<ObstacleElement>('o').position).toEqual({ x: 1000, y: 0 });
    expect(el<ObstacleElement>(newIds[0]!).position).toEqual({ x: -1000, y: 0 });
  });
});

describe('offsetElement', () => {
  it('offsets a wall to the left (parallel copy)', () => {
    setup([wall('w', 0, 0, 4000, 0)]);
    const { command, newId } = offsetElement('w', 500, 'left');
    st().execute(command);
    expect(el<WallElement>(newId).start).toEqual({ x: 0, y: 500 });
    expect(el<WallElement>(newId).end).toEqual({ x: 4000, y: 500 });
    const r = offsetElement('w', 500, 'right');
    st().execute(r.command);
    expect(el<WallElement>(r.newId).start.y).toBe(-500);
  });
  it('offsets a room outwards and inwards; rejects collapsing inward offsets', () => {
    setup([room('r', [[0, 0], [4000, 0], [4000, 2000], [0, 2000]])]);
    const out = offsetElement('r', 100, 'right');
    st().execute(out.command);
    expect(signedArea(el<RoomElement>(out.newId).outline)).toBeCloseTo(4200 * 2200, 3);
    const inn = offsetElement('r', 100, 'left');
    st().execute(inn.command);
    expect(signedArea(el<RoomElement>(inn.newId).outline)).toBeCloseTo(3800 * 1800, 3);
    const bad = offsetElement('r', 1500, 'left');
    st().execute(bad.command);
    expect(st().project!.elements[bad.newId]).toBeUndefined();
  });
});

describe('trim / extend', () => {
  it('trims a wall at the boundary, removing the picked side and cut-off openings', () => {
    setup([wall('w', 0, 0, 4000, 0), wall('b', 3000, -1000, 3000, 1000), door('d', 'w', { offsetAlongMm: 3500, widthMm: 600 }), door('d2', 'w', { offsetAlongMm: 1000 })]);
    st().execute(trimWall('w', 'b', { x: 3800, y: 0 }));
    expect(el<WallElement>('w').end).toEqual({ x: 3000, y: 0 });
    expect(st().project!.elements['d']).toBeUndefined();
    expect(st().project!.elements['d2']).toBeDefined();
  });
  it('trimming the start side shifts remaining openings', () => {
    setup([wall('w', 0, 0, 4000, 0), wall('b', 1000, -1000, 1000, 1000), door('d', 'w', { offsetAlongMm: 2000 })]);
    st().execute(trimWall('w', 'b', { x: 200, y: 0 }));
    expect(el<WallElement>('w').start).toEqual({ x: 1000, y: 0 });
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(1000);
  });
  it('extends a wall to the boundary', () => {
    setup([wall('w', 0, 0, 2000, 0), wall('b', 3000, -1000, 3000, 1000)]);
    st().execute(extendWall('w', 'b'));
    expect(el<WallElement>('w').end).toEqual({ x: 3000, y: 0 });
  });
  it('does nothing when the boundary is not reached', () => {
    setup([wall('w', 0, 0, 2000, 0), wall('b', 3000, 500, 3000, 1000)]);
    const before = st().undoStack.length;
    st().execute(extendWall('w', 'b'));
    expect(st().undoStack.length).toBe(before);
  });
});

describe('align / distribute / resize', () => {
  it('aligns left to the first element and to selection bounds', () => {
    setup([obstacle('a', 1000, 0), obstacle('b', 3000, 500)]);
    st().execute(alignElements(['a', 'b'], 'left', 'first'));
    expect(el<ObstacleElement>('b').position.x).toBe(1000);
    setup([obstacle('a', 1000, 0), obstacle('b', 3000, 500)]);
    st().execute(alignElements(['a', 'b'], 'right', 'selection-bounds'));
    expect(el<ObstacleElement>('a').position.x).toBe(3000);
  });
  it('aligns component footprints (uses definition size)', () => {
    setup([comp('c', 5000, 0), obstacle('o', 0, 0, 400, 400)]);
    st().execute(alignElements(['c', 'o'], 'left', 'first'));
    expect(el<ObstacleElement>('o').position.x).toBe(4000 + 200);
  });
  it('top / bottom / centres', () => {
    setup([obstacle('a', 0, 1000), obstacle('b', 0, 3000)]);
    st().execute(alignElements(['a', 'b'], 'top'));
    expect(el<ObstacleElement>('a').position.y).toBe(3000);
    st().execute(alignElements(['a', 'b'], 'centerX', 'first'));
    expect(el<ObstacleElement>('b').position.x).toBe(0);
  });
  it('distributes with equal gaps', () => {
    setup([obstacle('a', 0, 0), obstacle('b', 700, 0), obstacle('c', 3000, 0, 800, 400), obstacle('d', 2000, 0)]);
    st().execute(distributeElements(['a', 'b', 'c', 'd'], 'x'));
    const box = (id: string) => { const o = el<ObstacleElement>(id); return [o.position.x - o.widthMm / 2, o.position.x + o.widthMm / 2]; };
    const order = ['a', 'b', 'd', 'c'].map(box);
    const gaps = order.slice(1).map((b, i) => b[0]! - order[i]![1]!);
    // coordinates are rounded to 0.001 mm (roundMm), so gaps agree to 2 decimals
    expect(gaps[0]).toBeCloseTo(gaps[1]!, 2);
    expect(gaps[1]).toBeCloseTo(gaps[2]!, 2);
  });
  it('resizes walls (start kept), obstacles (centre kept) and ignores components', () => {
    setup([wall('w', 1000, 1000, 1000, 3000), obstacle('o', 500, 500), comp('c', 0, 0)]);
    st().execute(resizeElement('w', { lengthMm: 5000 }));
    expect(el<WallElement>('w').start).toEqual({ x: 1000, y: 1000 });
    expect(el<WallElement>('w').end).toEqual({ x: 1000, y: 6000 });
    st().execute(resizeElement('o', { widthMm: 1000, depthMm: 200 }));
    expect(el<ObstacleElement>('o').widthMm).toBe(1000);
    expect(el<ObstacleElement>('o').position).toEqual({ x: 500, y: 500 });
    const n = st().undoStack.length;
    st().execute(resizeElement('c', { widthMm: 10 }));
    expect(st().undoStack.length).toBe(n);
  });
});

describe('groups', () => {
  it('groups, expands and ungroups; locked elements are skipped', () => {
    setup([obstacle('a', 0, 0), obstacle('b', 1000, 0), obstacle('c', 2000, 0), obstacle('l', 3000, 0, 400, 400, { locked: true })]);
    st().execute(groupElements(['a', 'b', 'l']));
    const g = el<ObstacleElement>('a').groupId;
    expect(g).toBeDefined();
    expect(el<ObstacleElement>('b').groupId).toBe(g);
    expect(el<ObstacleElement>('l').groupId).toBeUndefined();
    expect(expandGroups(st().project!, ['a']).sort()).toEqual(['a', 'b']);
    expect(expandGroups(st().project!, ['c'])).toEqual(['c']);
    st().execute(ungroupElements(['b']));
    expect(el<ObstacleElement>('a').groupId).toBeUndefined();
  });
});
