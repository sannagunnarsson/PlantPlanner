import { describe, expect, it } from 'vitest';
import type { ComponentDefinition, WallElement } from '@/domain/schema';
import { area, componentFootprint } from '@/geometry';
import {
  buildComponent, buildObstacle, buildRoom, buildWallChain, checkRoomOutline, findHostWall, nextRoomNumber, nameSequentially, nextSwing,
  offsetAlongWall, OPENING_DEFAULTS, overlappingOpening, placeOpening, pushPoint, rectFromCorners,
} from './logic';
import { angleOption, lengthOption, looksLikePoint, matchOption, parsePointInput } from './input';

const W = { thicknessMm: 200, heightMm: 3000, levelId: 'level-0', layerId: 'layer-building' };

describe('typed point input', () => {
  it('parses absolute, relative and polar points', () => {
    expect(parsePointInput('1000;2000', null, null)).toEqual({ ok: true, point: { x: 1000, y: 2000 } });
    const r = parsePointInput('@500;-200', { x: 1000, y: 1000 }, null);
    expect(r).toEqual({ ok: true, point: { x: 1500, y: 800 } });
    const p = parsePointInput('@2000<90', { x: 0, y: 0 }, null);
    expect(p.ok && p.point.x).toBeCloseTo(0, 9);
    expect(p.ok && p.point.y).toBe(2000);
  });
  it('plain length follows the cursor direction from the anchor', () => {
    expect(parsePointInput('3000', { x: 0, y: 0 }, { x: 0, y: 50 })).toEqual({ ok: true, point: { x: 0, y: 3000 } });
    expect(parsePointInput('2,5 m', { x: 100, y: 0 }, { x: 50, y: 0 })).toEqual({ ok: true, point: { x: -2400, y: 0 } });
    expect(parsePointInput('1000', { x: 0, y: 0 }, null)).toEqual({ ok: true, point: { x: 1000, y: 0 } });
  });
  it('"6000,0" after a first point is ambiguous (decimal comma vs x,y); first point reads x,y', () => {
    expect(parsePointInput('6000,0', { x: 0, y: 0 }, { x: 0, y: 50 })).toEqual({ ok: false, error: 'ambiguous-separator' });
    expect(parsePointInput('6000,0', null, null)).toEqual({ ok: true, point: { x: 6000, y: 0 } });
    expect(parsePointInput('6000;0', { x: 0, y: 0 }, null)).toEqual({ ok: true, point: { x: 6000, y: 0 } });
  });
  it('rejects relative input without a reference point and garbage', () => {
    expect(parsePointInput('@100;0', null, null)).toEqual({ ok: false, error: 'no-reference-point' });
    expect(parsePointInput('3000', null, null)).toEqual({ ok: false, error: 'no-reference-point' });
    expect(parsePointInput('abc', { x: 0, y: 0 }, null).ok).toBe(false);
  });
  it('options and point detection', () => {
    expect(lengthOption('t 250', ['t'])).toEqual({ ok: true, value: 250 });
    expect(lengthOption('h3,5m', ['h'])).toEqual({ ok: true, value: 3500 });
    expect(lengthOption('z -1500', ['z'], false)).toEqual({ ok: true, value: -1500 });
    expect(lengthOption('t -5', ['t'])).toEqual({ ok: false, error: 'invalid-number' });
    expect(lengthOption('tjocklek 300', ['tjocklek', 't'])).toEqual({ ok: true, value: 300 });
    expect(matchOption('tak', ['t'])).toBeNull();
    expect(angleOption('r 45', ['r'])).toEqual({ ok: true, value: 45 });
    expect(looksLikePoint('@1<2')).toBe(true);
    expect(looksLikePoint('close')).toBe(false);
  });
});

describe('wall chain', () => {
  it('consecutive walls share exact endpoints; closed chain returns to the first point', () => {
    let pts = pushPoint([], { x: 0, y: 0 });
    pts = pushPoint(pts, { x: 4000, y: 0 });
    pts = pushPoint(pts, { x: 4000, y: 0 }); // duplicate click ignored
    pts = pushPoint(pts, { x: 4000, y: 3000 });
    const open = buildWallChain(pts, false, W);
    expect(open).toHaveLength(2);
    expect(open[0]!.end).toEqual(open[1]!.start);
    const closed = buildWallChain(pts, true, W);
    expect(closed).toHaveLength(3);
    expect(closed[2]!.end).toEqual(closed[0]!.start);
    expect(closed.every((w) => w.thicknessMm === 200 && w.heightMm === 3000)).toBe(true);
    expect(new Set(closed.map((w) => w.id)).size).toBe(3);
  });
  it('typed lengths build an exact chain', () => {
    let pts = [{ x: 0, y: 0 }];
    for (const [txt, cur] of [['5000', { x: 10, y: 0 }], ['3000', { x: 5000, y: 10 }], ['@2000<180', null]] as const) {
      const r = parsePointInput(txt, pts[pts.length - 1]!, cur);
      if (!r.ok) throw new Error(r.error);
      pts = pushPoint(pts, r.point);
    }
    const walls = buildWallChain(pts, false, W);
    expect(walls.map((w) => [w.end.x, Math.round(w.end.y)])).toEqual([[5000, 0], [5000, 3000], [3000, 3000]]);
  });
});

describe('room outline', () => {
  it('accepts an irregular hexagon and computes its area', () => {
    const outline = [{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 }, { x: 4000, y: 2000 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }];
    const r = checkRoomOutline([...outline, { x: 0, y: 0 }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(area(r.outline) / 1e6).toBeCloseTo(20, 9);
  });
  it('rejects self-intersecting and degenerate outlines', () => {
    expect(checkRoomOutline([{ x: 0, y: 0 }, { x: 1000, y: 1000 }, { x: 1000, y: 0 }, { x: 0, y: 1000 }])).toEqual({ ok: false, reason: 'self-intersecting' });
    expect(checkRoomOutline([{ x: 0, y: 0 }, { x: 1000, y: 0 }])).toEqual({ ok: false, reason: 'too-few' });
    expect(checkRoomOutline([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 2000, y: 0 }]).ok).toBe(false);
  });
  it('names rooms "Rum N" after the highest existing number', () => {
    const r = buildRoom([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], {
      name: 'Rum 4', roomKind: 'room', floorElevationMm: 0, ceilingHeightMm: 3000, levelId: 'l', layerId: 'b',
    });
    expect(nextRoomNumber({ [r.id]: r }, 'Rum')).toBe(5);
    expect(nextRoomNumber({}, 'Rum')).toBe(1);
    expect(nextRoomNumber({ [r.id]: { ...r, name: 'Pannrum' } }, 'Rum')).toBe(2);
  });
});

describe('opening placement', () => {
  const wall: WallElement = { ...buildWallChain([{ x: 0, y: 0 }, { x: 5000, y: 0 }], false, W)[0]!, id: 'w1' };
  it('finds the host wall and projects the cursor onto it', () => {
    expect(findHostWall([wall], { x: 2000, y: 90 }, 50)?.id).toBe('w1');
    expect(findHostWall([wall], { x: 2000, y: 400 }, 50)).toBeNull();
    expect(offsetAlongWall(wall, { x: 2500, y: 77 })).toBe(2500);
  });
  it('validates the fit and keeps the door swing', () => {
    const d = { openingKind: 'door' as const, ...OPENING_DEFAULTS.door };
    const ok = placeOpening(wall, 2500, d, 'layer-building');
    expect(ok.ok).toBe(true);
    expect(ok.opening).toMatchObject({ hostWallId: 'w1', offsetAlongMm: 2500, widthMm: 900, swing: 'left-in' });
    expect(placeOpening(wall, 200, d, 'b')).toMatchObject({ ok: false, reason: 'before-start' });
    expect(placeOpening(wall, 4800, d, 'b')).toMatchObject({ ok: false, reason: 'beyond-end' });
    expect(placeOpening(wall, 2500, { ...d, heightMm: 3500 }, 'b')).toMatchObject({ ok: false, reason: 'exceeds-wall-height' });
    expect(placeOpening(wall, 2500, { ...d, openingKind: 'window' }, 'b').opening.swing).toBe('none');
    expect(nextSwing('left-in')).toBe('right-in');
    expect(nextSwing('left-out')).toBe('left-in');
  });
});

describe('repeated opening placement (double-click bug)', () => {
  it('an opening overlapping one on the same wall is detected; touching jambs are fine', () => {
    const w: WallElement = { id: 'w', type: 'wall', name: '', levelId: 'l', layerId: 'b', phase: 'existing', alternativeIds: [], locked: false, hidden: false, notes: '',
      start: { x: 0, y: 0 }, end: { x: 5000, y: 0 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '' };
    const d = { openingKind: 'door' as const, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in' as const };
    const first = placeOpening(w, 2000, d, 'b').opening;
    const els = { w, [first.id]: first };
    expect(overlappingOpening(els, placeOpening(w, 2000, d, 'b').opening)?.id).toBe(first.id);
    expect(overlappingOpening(els, placeOpening(w, 2600, d, 'b').opening)?.id).toBe(first.id);
    expect(overlappingOpening(els, placeOpening(w, 2900, d, 'b').opening)).toBeNull();
    expect(overlappingOpening(els, first)).toBeNull();
  });
});

describe('obstacle and component placement', () => {
  it('rectangle from two corners, also rotated', () => {
    expect(rectFromCorners({ x: 0, y: 0 }, { x: 400, y: -600 }, 0)).toEqual({ position: { x: 200, y: -300 }, widthMm: 400, depthMm: 600 });
    const r = rectFromCorners({ x: 0, y: 0 }, { x: -600, y: 400 }, 90);
    expect(r.widthMm).toBeCloseTo(400, 9);
    expect(r.depthMm).toBeCloseTo(600, 9);
    const o = buildObstacle('column', r, { rotationDeg: 450, heightMm: 3000, baseElevationMm: 0, levelId: 'l', layerId: 'b' });
    expect(o.rotationDeg).toBe(90);
  });
  it('draw builders round coordinates to 0.001 mm', () => {
    const walls = buildWallChain([{ x: 0.1 + 0.2, y: 0 }, { x: 2999.9999999999995, y: 1000.0000004 }], false, W);
    expect(walls[0]!.start.x).toBe(0.3);
    expect(walls[0]!.end).toEqual({ x: 3000, y: 1000 });
  });
  it('component instance: centre at cursor, rotation and alternative', () => {
    const def = { id: 'd1', name: 'Panna', widthMm: 2000, depthMm: 1000 } as ComponentDefinition;
    const c = buildComponent(def, { x: 5000, y: 3000 }, 450, { levelId: 'l', layerId: 'layer-equipment', activeAlternativeId: 'alt-a' });
    expect(c).toMatchObject({ phase: 'proposed', alternativeIds: ['alt-a'], rotationDeg: 90, definitionId: 'd1' });
    const fp = componentFootprint(c, def);
    const xs = fp.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1000, 9); // rotated 90°: depth along X
    expect(buildComponent(def, { x: 0, y: 0 }, 0, { levelId: 'l', layerId: 'e', activeAlternativeId: null }).alternativeIds).toEqual([]);
  });
});

describe('nameSequentially', () => {
  it('names unnamed walls after the highest existing number and keeps given names', () => {
    const o = { thicknessMm: 200, heightMm: 3000, levelId: 'lv', layerId: 'ly' };
    const [old] = buildWallChain([{ x: 0, y: 0 }, { x: 1000, y: 0 }], false, o);
    const existing = { [old!.id]: { ...old!, name: 'Vägg 3' } };
    const fresh = buildWallChain([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }], false, o);
    fresh[1] = { ...fresh[1]!, name: 'Fasad' };
    expect(nameSequentially(fresh, existing, 'Vägg').map((w) => w.name)).toEqual(['Vägg 4', 'Fasad']);
  });
});
