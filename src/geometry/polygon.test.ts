import { describe, expect, it } from 'vitest';
import {
  area, boundingBox, centroid, ensureCCW, isClockwise, isSelfIntersecting, offsetPolygon, perimeter,
  pointInPolygon, pointPolygonRelation, rectanglePolygon, signedArea,
} from './polygon';

// L-shaped room: 6000 x 4000 with a 3000 x 2000 notch removed from the top-right.
const L = [
  { x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 2000 },
  { x: 3000, y: 2000 }, { x: 3000, y: 4000 }, { x: 0, y: 4000 },
];

describe('polygon', () => {
  it('concave L-shape area, perimeter, centroid', () => {
    expect(signedArea(L)).toBe(18_000_000);
    expect(area([...L].reverse())).toBe(18_000_000);
    expect(perimeter(L)).toBe(20000);
    const c = centroid(L);
    // (12e6*(3000,1000) + 6e6*(1500,3000)) / 18e6
    expect(c.x).toBeCloseTo(2500, 9);
    expect(c.y).toBeCloseTo(5000 / 3, 9);
  });
  it('point in concave polygon', () => {
    expect(pointInPolygon({ x: 1000, y: 3000 }, L)).toBe(true);
    expect(pointInPolygon({ x: 5000, y: 1000 }, L)).toBe(true);
    expect(pointInPolygon({ x: 5000, y: 3000 }, L)).toBe(false); // in the notch
    expect(pointPolygonRelation({ x: 3000, y: 3000 }, L)).toBe('boundary');
    expect(pointInPolygon({ x: 3000, y: 3000 }, L, false)).toBe(false);
    expect(pointPolygonRelation({ x: 0, y: 0 }, L)).toBe('boundary');
  });
  it('orientation', () => {
    const cw = [...L].reverse();
    expect(isClockwise(cw)).toBe(true);
    expect(isClockwise(ensureCCW(cw))).toBe(false);
  });
  it('self intersection', () => {
    expect(isSelfIntersecting(L)).toBe(false);
    const bowtie = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(isSelfIntersecting(bowtie)).toBe(true);
  });
  it('bounding box', () => {
    expect(boundingBox(L)).toEqual({ minX: 0, minY: 0, maxX: 6000, maxY: 4000 });
  });
  it('miter offset outward and inward', () => {
    const sq = rectanglePolygon({ x: 0, y: 0 }, 100, 100);
    expect(area(offsetPolygon(sq, 10))).toBeCloseTo(120 * 120, 6);
    expect(area(offsetPolygon(sq, -10))).toBeCloseTo(80 * 80, 6);
    const outL = offsetPolygon(L, 100);
    const bb = boundingBox(outL);
    expect(bb.minX).toBeCloseTo(-100, 9);
    expect(bb.minY).toBeCloseTo(-100, 9);
    expect(bb.maxX).toBeCloseTo(6100, 9);
    expect(bb.maxY).toBeCloseTo(4100, 9);
    expect(pointInPolygon({ x: 3050, y: 3000 }, outL)).toBe(true);
    expect(signedArea(offsetPolygon([...L].reverse(), 100))).toBeGreaterThan(0);
  });
  it('rotated rectangle is CCW', () => {
    const r = rectanglePolygon({ x: 100, y: 100 }, 200, 100, 90);
    expect(signedArea(r)).toBeCloseTo(20000);
    expect(r[0]).toEqual({ x: 150, y: 0 });
  });
});
