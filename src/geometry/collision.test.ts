import { describe, expect, it } from 'vitest';
import { orientedBoxPrism, polygonDistance, polygonsOverlap, prismsOverlap, satOverlap } from './collision';
import { rectanglePolygon } from './polygon';

const sq = (cx: number, cy: number, s = 100, rot = 0) => rectanglePolygon({ x: cx, y: cy }, s, s, rot);
const L = [
  { x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 },
  { x: 3000, y: 2000 }, { x: 3000, y: 4000 }, { x: 0, y: 4000 },
];

describe('SAT (convex)', () => {
  it('overlap returns penetration depth', () => {
    const r = satOverlap(sq(0, 0), sq(80, 0));
    expect(r.overlapping).toBe(true);
    if (r.overlapping) {
      expect(r.depth).toBeCloseTo(20);
      expect(r.axis.x).toBeCloseTo(1);
    }
  });
  it('touching edge or corner is NOT overlapping', () => {
    expect(satOverlap(sq(0, 0), sq(100, 0))).toEqual({ overlapping: false, depth: 0 });
    expect(satOverlap(sq(0, 0), sq(100, 100)).overlapping).toBe(false);
  });
  it('separated and rotated', () => {
    expect(satOverlap(sq(0, 0), sq(200, 0)).overlapping).toBe(false);
    // 45° diamond with half-diagonal 70.7 next to a square: overlap
    expect(satOverlap(sq(0, 0), sq(115, 0, 100, 45)).overlapping).toBe(true);
    expect(satOverlap(sq(0, 0), sq(125, 0, 100, 45)).overlapping).toBe(false);
  });
});

describe('general polygons', () => {
  it('concave: box in the notch of an L touches but does not overlap', () => {
    expect(polygonsOverlap(L, rectanglePolygon({ x: 4500, y: 3000 }, 3000, 2000))).toBe(false);
    expect(polygonsOverlap(L, rectanglePolygon({ x: 4500, y: 3000 }, 1000, 1000))).toBe(false);
    expect(polygonsOverlap(L, rectanglePolygon({ x: 4500, y: 2400 }, 1000, 1000))).toBe(true);
  });
  it('containment and identical shapes overlap', () => {
    expect(polygonsOverlap(L, sq(1000, 1000))).toBe(true);
    expect(polygonsOverlap(sq(1000, 1000), L)).toBe(true);
    expect(polygonsOverlap(sq(0, 0), sq(0, 0))).toBe(true);
  });
  it('crossing without vertex containment (plus sign)', () => {
    const h = rectanglePolygon({ x: 0, y: 0 }, 300, 50);
    const v = rectanglePolygon({ x: 0, y: 0 }, 50, 300);
    expect(polygonsOverlap(h, v)).toBe(true);
  });
  it('edge touching is not overlap', () => {
    expect(polygonsOverlap(sq(0, 0), sq(100, 30))).toBe(false);
    expect(polygonsOverlap(sq(0, 0), sq(100, 100))).toBe(false);
  });
  it('distance', () => {
    expect(polygonDistance(sq(0, 0), sq(300, 0))).toBeCloseTo(200);
    expect(polygonDistance(sq(0, 0), sq(100, 0))).toBe(0);
    expect(polygonDistance(L, sq(1000, 1000))).toBe(0);
    expect(polygonDistance(L, rectanglePolygon({ x: 4500, y: 3500 }, 1000, 1000))).toBeCloseTo(1000);
  });
});

describe('prisms', () => {
  it('needs both plan and z overlap; stacking is touching', () => {
    const a = orientedBoxPrism({ x: 0, y: 0 }, 1000, 1000, 0, 0, 1000);
    expect(prismsOverlap(a, orientedBoxPrism({ x: 500, y: 0 }, 1000, 1000, 30, 500, 1500))).toBe(true);
    expect(prismsOverlap(a, orientedBoxPrism({ x: 0, y: 0 }, 1000, 1000, 0, 1000, 2000))).toBe(false);
    expect(prismsOverlap(a, orientedBoxPrism({ x: 2000, y: 0 }, 1000, 1000, 0, 0, 1000))).toBe(false);
  });
});
