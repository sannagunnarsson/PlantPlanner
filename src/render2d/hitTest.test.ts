import { describe, expect, it } from 'vitest';
import type { Element } from '@/domain/schema';
import { boxSelect, pickAt, rectFrom } from './hitTest';
import { doorGeom, wallPieces } from './shapes';

const base = { name: '', levelId: 'l', layerId: 'y', phase: 'existing' as const, alternativeIds: [], locked: false, hidden: false, notes: '' };
const room: Element = { ...base, id: 'room', type: 'room', roomKind: 'room', outline: [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 4000 }, { x: 0, y: 4000 }], floorElevationMm: 0, ceilingHeightMm: 3000 };
const wall: Element = { ...base, id: 'wall', type: 'wall', start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '' };
const door: Element = { ...base, id: 'door', type: 'opening', hostWallId: 'wall', openingKind: 'door', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in' };
const col: Element = { ...base, id: 'col', type: 'obstacle', obstacleKind: 'column', position: { x: 2500, y: 2000 }, rotationDeg: 0, widthMm: 400, depthMm: 400, heightMm: 3000, baseElevationMm: 0 };
const route: Element = { ...base, id: 'route', type: 'route', network: 'water-supply', points: [{ x: 0, y: 3000, z: 0 }, { x: 5000, y: 3000, z: 0 }], diameterMm: 100 };
const els = [room, wall, door, col, route];
const doc = { elements: Object.fromEntries(els.map((e) => [e.id, e])), componentDefinitions: {}, assets: {} };

describe('pickAt', () => {
  it('prefers obstacle over room, opening over wall, route over room', () => {
    expect(pickAt(els, doc, { x: 2500, y: 2000 }, 20)).toBe('col');
    expect(pickAt(els, doc, { x: 1000, y: 0 }, 20)).toBe('door');
    expect(pickAt(els, doc, { x: 3500, y: 0 }, 20)).toBe('wall');
    expect(pickAt(els, doc, { x: 3000, y: 3030 }, 20)).toBe('route');
    expect(pickAt(els, doc, { x: 1500, y: 1500 }, 20)).toBe('room');
    expect(pickAt(els, doc, { x: 9000, y: 9000 }, 20)).toBeNull();
  });
});

describe('boxSelect', () => {
  it('window needs full containment, crossing needs any intersection', () => {
    const r = rectFrom({ x: 2000, y: 1500 }, { x: 3000, y: 2500 });
    expect(boxSelect(els, doc, r, 'window')).toEqual(['col']);
    expect(boxSelect(els, doc, r, 'crossing')).toEqual(['col']);
    const r2 = rectFrom({ x: 2000, y: -500 }, { x: 3000, y: 500 });
    expect(boxSelect(els, doc, r2, 'window')).toEqual([]);
    expect(boxSelect(els, doc, r2, 'crossing').sort()).toEqual(['room', 'wall']);
    const all = rectFrom({ x: -100, y: -300 }, { x: 5100, y: 4100 });
    expect(boxSelect(els, doc, all, 'window').sort()).toEqual(['col', 'door', 'room', 'route', 'wall']);
  });
});

describe('wall geometry', () => {
  it('wallPieces removes the opening span', () => {
    const pieces = wallPieces(wall as never, [door as never]);
    expect(pieces).toHaveLength(2);
    expect(Math.max(...pieces[0]!.map((p) => p.x))).toBeCloseTo(550);
    expect(Math.min(...pieces[1]!.map((p) => p.x))).toBeCloseTo(1450);
  });
  it('door swing hinge/side', () => {
    const g = doorGeom(door as never, wall as never)!;
    expect(g.hinge.x).toBeCloseTo(550);
    expect(g.openEnd.y).toBeCloseTo(900); // left-in => +normal (north for an eastward wall)
    expect(g.closedEnd.x).toBeCloseTo(1450);
  });
});
