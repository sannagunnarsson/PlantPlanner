import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { ComponentElement, Element, OpeningElement, Project, RoomElement, RouteElement, WallElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { deleteElements, deletionImpact } from './elements';
import { duplicateElements } from './duplicate';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, over: Partial<WallElement> = {}): WallElement => ({
  ...base, id, type: 'wall', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '', ...over,
});
const door = (id: string, host: string, over: Partial<OpeningElement> = {}): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in', ...over,
});
const comp = (id: string, over: Partial<ComponentElement> = {}): ComponentElement => ({
  ...base, id, type: 'component', definitionId: 'def', position: { x: 1000, y: 1000 }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {}, ...over,
});
const route = (id: string, over: Partial<RouteElement> = {}): RouteElement => ({
  ...base, id, type: 'route', network: 'fuel', diameterMm: 100, points: [{ x: 0, y: 0, z: 0 }, { x: 500, y: 0, z: 0 }], ...over,
} as RouteElement);
const room = (id: string): RoomElement => ({
  ...base, id, type: 'room', roomKind: 'room', outline: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }], floorElevationMm: 0, ceilingHeightMm: 3000,
});

function setup(els: Element[]): Project {
  const p = createEmptyProject('T');
  for (const e of els) p.elements[e.id] = e;
  useProjectStore.getState().load(p);
  return p;
}
const st = () => useProjectStore.getState();

describe('deletionImpact / deleteElements', () => {
  beforeEach(() => setup([]));

  it('reports hosted openings of a deleted wall as cascaded', () => {
    const p = setup([wall('w1'), door('d1', 'w1'), door('d2', 'w1'), door('other', 'w2')]);
    const imp = deletionImpact(p, ['w1']);
    expect(imp.direct).toEqual(['w1']);
    expect(imp.cascadedOpenings.sort()).toEqual(['d1', 'd2']);
    expect(imp.detachedRoutes).toEqual([]);
  });

  it('does not list a selected opening as cascaded', () => {
    const p = setup([wall('w1'), door('d1', 'w1')]);
    expect(deletionImpact(p, ['w1', 'd1']).cascadedOpenings).toEqual([]);
  });

  it('plain delete has no impact beyond the selection', () => {
    const p = setup([comp('c1'), room('r1')]);
    const imp = deletionImpact(p, ['c1', 'r1']);
    expect(imp.cascadedOpenings).toEqual([]);
    expect(imp.detachedRoutes).toEqual([]);
    expect(imp.lockedSkipped).toEqual([]);
  });

  it('skips locked elements and elements on locked layers', () => {
    const p = setup([comp('c1', { locked: true }), comp('c2')]);
    p.layers.find((l) => l.id === 'layer-building')!.locked = false;
    const imp = deletionImpact(p, ['c1', 'c2']);
    expect(imp.lockedSkipped).toEqual(['c1']);
    expect(imp.direct).toEqual(['c2']);
  });

  it('deletes wall + openings in one undo step and undo restores both', () => {
    setup([wall('w1'), door('d1', 'w1')]);
    st().execute(deleteElements(['w1']));
    expect(Object.keys(st().project!.elements)).toEqual([]);
    expect(st().undoStack).toHaveLength(1);
    st().undo();
    expect(Object.keys(st().project!.elements).sort()).toEqual(['d1', 'w1']);
  });

  it('detaches routes from a deleted component instead of leaving dangling refs, undo restores them', () => {
    const p = setup([comp('c1'), route('rt', { fromPort: { elementId: 'c1', portId: 'p1' }, toPort: { elementId: 'c2', portId: 'p2' } }), comp('c2')]);
    expect(deletionImpact(p, ['c1']).detachedRoutes).toEqual(['rt']);
    st().execute(deleteElements(['c1']));
    const r = st().project!.elements['rt'] as RouteElement;
    expect(r.fromPort).toBeUndefined();
    expect(r.toPort).toEqual({ elementId: 'c2', portId: 'p2' });
    expect(r.points).toHaveLength(2);
    st().undo();
    expect((st().project!.elements['rt'] as RouteElement).fromPort).toEqual({ elementId: 'c1', portId: 'p1' });
  });

  it('a route deleted together with its component is not reported as detached', () => {
    const p = setup([comp('c1'), route('rt', { fromPort: { elementId: 'c1', portId: 'p1' } })]);
    expect(deletionImpact(p, ['c1', 'rt']).detachedRoutes).toEqual([]);
  });

  it('keeps locked elements in the command itself', () => {
    setup([comp('c1', { locked: true }), comp('c2')]);
    st().execute(deleteElements(['c1', 'c2']));
    expect(Object.keys(st().project!.elements)).toEqual(['c1']);
  });
});

describe('duplicateElements', () => {
  it('offsets copies by 500 mm (+X, -Y), gives new ids and keeps alternativeIds', () => {
    const p = setup([comp('c1', { alternativeIds: ['alt1'], name: 'Panna' })]);
    const { command, newIds } = duplicateElements(['c1'], p);
    st().execute(command);
    expect(newIds).toHaveLength(1);
    const c = st().project!.elements[newIds[0]!] as ComponentElement;
    expect(c.id).not.toBe('c1');
    expect(c.position).toEqual({ x: 1500, y: 500 });
    expect(c.alternativeIds).toEqual(['alt1']);
    expect(c.name).toBe('Panna');
    expect((st().project!.elements['c1'] as ComponentElement).position).toEqual({ x: 1000, y: 1000 });
    st().undo();
    expect(Object.keys(st().project!.elements)).toEqual(['c1']);
  });

  it('copies hosted openings with their wall and ignores a lone opening', () => {
    const p = setup([wall('w1'), door('d1', 'w1')]);
    const { command, newIds } = duplicateElements(['w1', 'd1'], p);
    st().execute(command);
    expect(newIds).toHaveLength(1);
    const els = Object.values(st().project!.elements);
    expect(els).toHaveLength(4);
    const opening = els.find((e): e is OpeningElement => e.type === 'opening' && e.id !== 'd1')!;
    expect(opening.hostWallId).toBe(newIds[0]);
    expect(duplicateElements(['d1'], p).newIds).toEqual([]);
  });

  it('drops port attachments on copied routes and unlocks copies', () => {
    const p = setup([route('rt', { fromPort: { elementId: 'c1', portId: 'p1' }, locked: true }), comp('c1')]);
    const { command, newIds } = duplicateElements(['rt'], p);
    st().execute(command);
    const c = st().project!.elements[newIds[0]!] as RouteElement;
    expect(c.fromPort).toBeUndefined();
    expect(c.locked).toBe(false);
    expect(c.points[0]).toEqual({ x: 500, y: -500, z: 0 });
    expect((st().project!.elements['rt'] as RouteElement).fromPort).toBeDefined();
  });
});
