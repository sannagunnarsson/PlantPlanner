import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { Element, ObstacleElement, OpeningElement, Project, RoomElement, RouteElement, WallElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import {
  flipSwing, insertRoomVertex, insertRoutePoint, moveRoomEdge, moveRoomVertex, moveWall, removeRoomVertex, removeRoutePoint, resizeOpening,
  resizeRect, rotateElement, setComponentSize, setRoutePoint, setWallEndpoint, slideOpening,
} from './geometryEdit';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, sx: number, sy: number, ex: number, ey: number): WallElement => ({
  ...base, id, type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});
const door = (id: string, host: string, off: number): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: off, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in',
});
const room = (id: string): RoomElement => ({
  ...base, id, type: 'room', roomKind: 'room', outline: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], floorElevationMm: 0, ceilingHeightMm: 3000,
});
const obst = (id: string): ObstacleElement => ({
  ...base, id, type: 'obstacle', obstacleKind: 'column', position: { x: 0, y: 0 }, rotationDeg: 0, widthMm: 400, depthMm: 400, heightMm: 3000, baseElevationMm: 0,
});
const route = (id: string): RouteElement => ({
  ...base, id, type: 'route', network: 'water-supply', points: [{ x: 0, y: 0, z: 2000 }, { x: 1000, y: 0, z: 2000 }, { x: 1000, y: 1000, z: 3000 }], diameterMm: 50,
  fromPort: { elementId: 'x', portId: 'p' },
});

function setup(els: Element[]): Project {
  const p = createEmptyProject('T');
  for (const e of els) p.elements[e.id] = e;
  useProjectStore.getState().load(p);
  return p;
}
const st = () => useProjectStore.getState();
const el = <T extends Element>(id: string) => st().project!.elements[id] as T;

describe('geometry edit commands', () => {
  it('resizeRect / rotateElement: one undo step each, rejects zero size and locked', () => {
    setup([obst('o'), { ...obst('L'), locked: true }]);
    st().execute(resizeRect('o', { position: { x: 100, y: 0 }, widthMm: 600, depthMm: 400 }));
    expect(el<ObstacleElement>('o')).toMatchObject({ position: { x: 100, y: 0 }, widthMm: 600 });
    st().execute(resizeRect('o', { position: { x: 0, y: 0 }, widthMm: 0, depthMm: 400 }));
    expect(el<ObstacleElement>('o').widthMm).toBe(600);
    st().execute(rotateElement('o', 375));
    expect(el<ObstacleElement>('o').rotationDeg).toBe(15);
    st().execute(rotateElement('L', 90));
    expect(el<ObstacleElement>('L').rotationDeg).toBe(0);
    expect(st().undoStack).toHaveLength(2);
    st().undo();
    st().undo();
    expect(el<ObstacleElement>('o')).toMatchObject({ widthMm: 400, rotationDeg: 0, position: { x: 0, y: 0 } });
  });

  it('setWallEndpoint moves connected ends and clamps hosted openings in one step', () => {
    setup([wall('a', 0, 0, 4000, 0), wall('b', 4000, 0, 4000, 3000), door('d', 'a', 3000)]);
    st().execute(setWallEndpoint('a', 1, { x: 2000, y: 0 }));
    expect(el<WallElement>('a').end).toEqual({ x: 2000, y: 0 });
    expect(el<WallElement>('b').start).toEqual({ x: 2000, y: 0 });
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(1550);
    expect(st().undoStack).toHaveLength(1);
    st().undo();
    expect(el<WallElement>('b').start).toEqual({ x: 4000, y: 0 });
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(3000);
    st().execute(setWallEndpoint('a', 1, { x: 0, y: 0 }));
    expect(st().undoStack).toHaveLength(0);
  });

  it('moveWall stretches connected walls', () => {
    setup([wall('a', 0, 0, 4000, 0), wall('b', 4000, 0, 4000, 3000)]);
    st().execute(moveWall('a', { x: 0, y: -500 }));
    expect(el<WallElement>('a')).toMatchObject({ start: { x: 0, y: -500 }, end: { x: 4000, y: -500 } });
    expect(el<WallElement>('b').start).toEqual({ x: 4000, y: -500 });
  });

  it('room vertex/edge edits reject self-intersection; insert/remove keep >= 3', () => {
    setup([room('r')]);
    st().execute(moveRoomVertex('r', 2, { x: 2000, y: -1000 }));
    expect(st().undoStack).toHaveLength(0);
    st().execute(moveRoomVertex('r', 2, { x: 5000, y: 3000 }));
    expect(el<RoomElement>('r').outline[2]).toEqual({ x: 5000, y: 3000 });
    st().execute(moveRoomEdge('r', 0, -500));
    expect(el<RoomElement>('r').outline[0]).toEqual({ x: 0, y: -500 });
    st().execute(insertRoomVertex('r', 0, { x: 2000, y: -800 }));
    expect(el<RoomElement>('r').outline).toHaveLength(5);
    st().execute(removeRoomVertex('r', 1));
    st().execute(removeRoomVertex('r', 1));
    expect(el<RoomElement>('r').outline).toHaveLength(3);
    st().execute(removeRoomVertex('r', 0));
    expect(el<RoomElement>('r').outline).toHaveLength(3);
  });

  it('opening slide / resize validate on the host; swing flips', () => {
    setup([wall('a', 0, 0, 4000, 0), door('d', 'a', 1000)]);
    st().execute(slideOpening('d', 2500, 900));
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(2500);
    st().execute(slideOpening('d', 3900, 900));
    expect(el<OpeningElement>('d').offsetAlongMm).toBe(2500);
    st().execute(resizeOpening('d', 2400, 1200));
    expect(el<OpeningElement>('d')).toMatchObject({ offsetAlongMm: 2400, widthMm: 1200 });
    st().execute(flipSwing('d'));
    expect(el<OpeningElement>('d').swing).toBe('right-in');
  });

  it('route points: move/detach/attach, insert with interpolated z, remove keeps 2', () => {
    setup([route('r')]);
    st().execute(setRoutePoint('r', 0, { x: -500, y: 0 }, null));
    expect(el<RouteElement>('r').points[0]).toEqual({ x: -500, y: 0, z: 2000 });
    expect(el<RouteElement>('r').fromPort).toBeUndefined();
    st().execute(setRoutePoint('r', 2, { x: 1000, y: 1200, z: 1500 }, { elementId: 'c', portId: 'in' }));
    expect(el<RouteElement>('r').toPort).toEqual({ elementId: 'c', portId: 'in' });
    expect(el<RouteElement>('r').points[2]!.z).toBe(1500);
    st().execute(insertRoutePoint('r', 1, { x: 1000, y: 600 }));
    expect(el<RouteElement>('r').points[2]).toEqual({ x: 1000, y: 600, z: 1750 });
    st().execute(removeRoutePoint('r', 3));
    expect(el<RouteElement>('r').toPort).toBeUndefined();
    st().execute(removeRoutePoint('r', 0));
    st().execute(removeRoutePoint('r', 0));
    expect(el<RouteElement>('r').points).toHaveLength(2);
  });

  it('components: grip resize sets a size override, setComponentSize(null) resets', () => {
    const p = createEmptyProject('T');
    p.componentDefinitions['def'] = {
      id: 'def', category: 'custom', name: 'Def', manufacturer: '', model: '', widthMm: 2000, depthMm: 1000, heightMm: 1500, weightKg: null, shape: 'box',
      ports: [], zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true,
    };
    p.elements['c'] = { ...base, id: 'c', type: 'component', definitionId: 'def', position: { x: 0, y: 0 }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {} };
    useProjectStore.getState().load(p);
    st().execute(resizeRect('c', { position: { x: 500, y: 0 }, widthMm: 3000, depthMm: 1000 }));
    expect(el<Element & { type: 'component' }>('c')).toMatchObject({ position: { x: 500, y: 0 }, sizeOverride: { widthMm: 3000, depthMm: 1000, heightMm: 1500 } });
    st().execute(setComponentSize('c', { widthMm: 1000, depthMm: 1000, heightMm: 0 }));
    expect(el<Element & { type: 'component' }>('c').sizeOverride?.widthMm).toBe(3000);
    st().execute(setComponentSize('c', null));
    expect(el<Element & { type: 'component' }>('c').sizeOverride).toBeUndefined();
  });
});

describe('degenerate results are refused', () => {
  it('a wall edit never collapses a connected wall', () => {
    setup([wall('a', 0, 0, 4000, 0), wall('b', 4000, 0, 4000, 3000)]);
    st().execute(setWallEndpoint('a', 1, { x: 4000, y: 3000 })); // would give b zero length
    expect(el<WallElement>('a').end).toEqual({ x: 4000, y: 0 });
    expect(el<WallElement>('b').start).toEqual({ x: 4000, y: 0 });
    st().execute(setWallEndpoint('a', 1, { x: 4200, y: 0 }));
    expect(el<WallElement>('b').start).toEqual({ x: 4200, y: 0 });
  });
  it('a route point cannot be placed on its neighbour', () => {
    setup([route('r')]);
    st().execute(setRoutePoint('r', 1, { x: 0, y: 0 }));
    expect(el<RouteElement>('r').points[1]).toMatchObject({ x: 1000, y: 0 });
  });
});
