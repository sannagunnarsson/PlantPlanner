import { describe, expect, it } from 'vitest';
import type { Element, OpeningElement, WallElement } from '@/domain/schema';
import {
  edgeDragDistance, gripsFor, insertRoomVertexOutline, moveRoomEdgeOutline, moveRoomVertexOutline, nearestSegment, nextDoorSwing, outlineProblem,
  pickGrip, planWallEdit, removeRoomVertexOutline, resizeOpeningByJamb, resizeRectByGrip, rotationFromGrip, slideOpeningTo, wallEndsAt,
} from './grips';

const base = { levelId: 'l', layerId: 'b', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, sx: number, sy: number, ex: number, ey: number): WallElement => ({
  ...base, id, type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});
const door = (id: string, host: string, off: number, w = 900): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: off, widthMm: w, heightMm: 2100, sillHeightMm: 0, swing: 'left-in',
});
const rec = (els: Element[]) => Object.fromEntries(els.map((e) => [e.id, e]));

describe('rectangle grips', () => {
  const r = { position: { x: 0, y: 0 }, widthMm: 1000, depthMm: 500, rotationDeg: 0 };
  it('side grip keeps the opposite side fixed', () => {
    expect(resizeRectByGrip(r, 1, 0, { x: 800, y: 123 })).toEqual({ position: { x: 150, y: 0 }, widthMm: 1300, depthMm: 500 });
    expect(resizeRectByGrip(r, 0, -1, { x: 0, y: -500 })).toEqual({ position: { x: 0, y: -125 }, widthMm: 1000, depthMm: 750 });
  });
  it('rounds the dragged dimensions to whole mm, or to the step', () => {
    expect(resizeRectByGrip(r, 1, 0, { x: 800.4, y: 0 }).widthMm).toBe(1300);
    expect(resizeRectByGrip(r, 1, 1, { x: 2329, y: 431 }, { stepMm: 100 })).toEqual({ position: { x: 900, y: 100 }, widthMm: 2800, depthMm: 700 });
    expect(resizeRectByGrip(r, 1, 0, { x: 800, y: 0 }, { stepMm: 100 }).depthMm).toBe(500);
    const k = resizeRectByGrip(r, 1, 0, { x: 833.3, y: 0 }, { keepAspect: true, stepMm: 100 });
    expect(k).toMatchObject({ widthMm: 1333, depthMm: 667 });
  });
  it('corner grip keeps the opposite corner fixed; never below the minimum', () => {
    expect(resizeRectByGrip(r, 1, 1, { x: 1500, y: 750 })).toEqual({ position: { x: 500, y: 250 }, widthMm: 2000, depthMm: 1000 });
    const tiny = resizeRectByGrip(r, 1, 1, { x: -5000, y: -5000 });
    expect(tiny.widthMm).toBe(10);
    expect(tiny.depthMm).toBe(10);
  });
  it('shift keeps the aspect ratio', () => {
    const k = resizeRectByGrip(r, 1, 1, { x: 1500, y: 260 }, { keepAspect: true });
    expect(k.widthMm / k.depthMm).toBeCloseTo(2);
    expect(k.widthMm).toBe(2000);
  });
  it('works in the rotated local frame', () => {
    const rot = { ...r, rotationDeg: 90 };
    // local +X is world +Y: dragging the +X side to y=800 gives width 1300, centre shifted along world Y.
    const out = resizeRectByGrip(rot, 1, 0, { x: 50, y: 800 });
    expect(out.widthMm).toBe(1300);
    expect(out.position.x).toBeCloseTo(0);
    expect(out.position.y).toBeCloseTo(150);
  });
  it('rotation handle: bearing minus 90, snapped unless step 0', () => {
    expect(rotationFromGrip({ x: 0, y: 0 }, { x: 0, y: 100 }, 15)).toBe(0);
    expect(rotationFromGrip({ x: 0, y: 0 }, { x: -100, y: 4 }, 15)).toBe(90);
    expect(rotationFromGrip({ x: 0, y: 0 }, { x: -100, y: 30 }, 0)).toBeCloseTo(73.301, 2);
    expect(rotationFromGrip({ x: 0, y: 0 }, { x: 0, y: 0 }, 15)).toBeNull();
  });
  it('obstacle offers 8 resize grips + rotation; grips are picked by distance', () => {
    const obst = { ...base, id: 'o', type: 'obstacle' as const, obstacleKind: 'column' as const, position: { x: 0, y: 0 }, rotationDeg: 0, widthMm: 1000, depthMm: 500, heightMm: 1, baseElevationMm: 0 };
    const gs = gripsFor(obst, { elements: {}, componentDefinitions: {} }, 0.1);
    expect(gs.map((g) => g.kind).filter((k) => k === 'rect-side')).toHaveLength(4);
    expect(gs.find((g) => g.kind === 'rotate')!.pos.y).toBeCloseTo(250 + 280);
    expect(pickGrip(gs, { x: 505, y: 245 }, 20)?.key).toBe('corner:1:1');
    expect(pickGrip(gs, { x: 0, y: 0 }, 20)).toBeNull();
  });
});

describe('wall grips', () => {
  it('connected wall ends (exact coordinates) follow the dragged end', () => {
    const els = rec([wall('a', 0, 0, 4000, 0), wall('b', 4000, 0, 4000, 3000), wall('c', 4000.5, 0, 9000, 0)]);
    expect(wallEndsAt(els, { x: 4000, y: 0 }, { wallId: 'a', end: 1 })).toEqual([{ wallId: 'b', end: 0 }]);
    const plan = planWallEdit(els, [{ wallId: 'a', end: 1, to: { x: 5000, y: 0 } }]);
    expect(plan.walls).toEqual([
      { id: 'a', start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      { id: 'b', start: { x: 5000, y: 0 }, end: { x: 4000, y: 3000 } },
    ]);
  });
  it('hosted openings keep their offset, are clamped or flagged', () => {
    const els = rec([wall('a', 0, 0, 4000, 0), door('d1', 'a', 3000), door('d2', 'a', 500, 900)]);
    const plan = planWallEdit(els, [{ wallId: 'a', end: 1, to: { x: 2000, y: 0 } }]);
    expect(plan.openings.find((o) => o.id === 'd1')).toEqual({ id: 'd1', offsetAlongMm: 1550, result: 'clamped' });
    expect(plan.openings.find((o) => o.id === 'd2')).toEqual({ id: 'd2', offsetAlongMm: 500, result: 'ok' });
    const tiny = planWallEdit(els, [{ wallId: 'a', end: 1, to: { x: 600, y: 0 } }]);
    expect(tiny.openings.find((o) => o.id === 'd2')).toMatchObject({ result: 'invalid', reason: 'wider-than-wall' });
  });
  it('locked connected walls do not follow', () => {
    const els = rec([wall('a', 0, 0, 4000, 0), { ...wall('b', 4000, 0, 4000, 3000), locked: true }]);
    const plan = planWallEdit(els, [{ wallId: 'a', end: 1, to: { x: 5000, y: 0 } }], (e) => !e.locked);
    expect(plan.walls.map((w) => w.id)).toEqual(['a']);
  });
});

describe('opening grips', () => {
  const w = wall('a', 0, 0, 4000, 0);
  it('slide is clamped to the wall', () => {
    expect(slideOpeningTo(door('d', 'a', 1000), w, { x: 2500, y: 90 })).toEqual({ ok: true, offsetAlongMm: 2500, widthMm: 900 });
    expect(slideOpeningTo(door('d', 'a', 1000), w, { x: 9000, y: 0 })).toEqual({ ok: true, offsetAlongMm: 3550, widthMm: 900 });
    expect(slideOpeningTo(door('d', 'a', 1000, 5000), w, { x: 0, y: 0 }).ok).toBe(false);
  });
  it('jamb drag keeps the other jamb', () => {
    // door 1000 ± 450 -> jambs at 550 / 1450; drag end jamb to 1750
    expect(resizeOpeningByJamb(door('d', 'a', 1000), w, 1, { x: 1750, y: 0 })).toEqual({ ok: true, offsetAlongMm: 1150, widthMm: 1200 });
    expect(resizeOpeningByJamb(door('d', 'a', 1000), w, 0, { x: -500, y: 0 })).toEqual({ ok: true, offsetAlongMm: 775, widthMm: 1350 }); // 100 mm margin
    expect(resizeOpeningByJamb(door('d', 'a', 1000), w, 1, { x: 0, y: 0 }).widthMm).toBe(100);
    for (const j of [0, 1] as const) {
      const r = resizeOpeningByJamb(door('d', 'a', 450), w, j, { x: 1e6, y: 0 });
      expect(r.widthMm).toBeLessThanOrEqual(Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) - 200);
    }
    // Wall too short for margins + minimum width: unchanged.
    expect(resizeOpeningByJamb(door('d', 's', 125, 250), wall('s', 0, 0, 250, 0), 1, { x: 100, y: 0 }).widthMm).toBe(250);
  });
  it('swing cycles', () => {
    expect(nextDoorSwing('left-in')).toBe('right-in');
    expect(nextDoorSwing('left-out')).toBe('left-in');
    expect(nextDoorSwing('none')).toBe('left-in');
  });
});

describe('room outline grips', () => {
  const sq = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }];
  it('vertex move, invalid self-intersection detected', () => {
    expect(outlineProblem(moveRoomVertexOutline(sq, 2, { x: 5000, y: 3500 }))).toBeNull();
    expect(outlineProblem(moveRoomVertexOutline(sq, 2, { x: 2000, y: -1000 }))).toBe('self-intersecting');
    expect(outlineProblem(moveRoomVertexOutline(sq, 2, { x: 4000, y: 0 }))).toBe('duplicate-vertex');
  });
  it('edge move along the normal', () => {
    // edge 0 runs +X; its left-hand normal is +Y (into the CCW room); dragging to y=-500 moves it outwards.
    const d = edgeDragDistance(sq, 0, { x: 2000, y: 0 }, { x: 2100, y: -500 });
    expect(d).toBe(-500);
    expect(moveRoomEdgeOutline(sq, 0, d).slice(0, 2)).toEqual([{ x: 0, y: -500 }, { x: 4000, y: -500 }]);
  });
  it('insert and remove vertices', () => {
    const ins = insertRoomVertexOutline(sq, 1, { x: 4500, y: 1500 });
    expect(ins).toHaveLength(5);
    expect(ins[2]).toEqual({ x: 4500, y: 1500 });
    expect(removeRoomVertexOutline(ins, 2)).toEqual(sq);
    expect(outlineProblem(removeRoomVertexOutline(removeRoomVertexOutline(sq, 0), 0))).toBe('too-few');
  });
  it('nearest polyline segment', () => {
    expect(nearestSegment([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }], { x: 990, y: 400 }, 20)).toMatchObject({ index: 1, point: { x: 1000, y: 400 } });
    expect(nearestSegment([{ x: 0, y: 0 }, { x: 1000, y: 0 }], { x: 500, y: 400 }, 20)).toBeNull();
  });
});
