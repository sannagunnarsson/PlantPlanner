import { describe, expect, it } from 'vitest';
import { applyTypedOffset, dimensionOffsetFromCursor, makeDimensionDraft, measureAngle, measureArea, measureDistance, measureRadius } from './math';
import { dimensionGeom } from '../../shapes';

describe('measure math', () => {
  it('distance with deltas and angle', () => {
    const r = measureDistance({ x: 1000, y: 1000 }, { x: 4000, y: 5000 });
    expect(r.length).toBeCloseTo(5000, 9);
    expect(r.dx).toBe(3000);
    expect(r.dy).toBe(4000);
    expect(r.angleDeg).toBeCloseTo(53.130102, 5);
  });
  it('angle at vertex', () => {
    expect(measureAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90, 9);
    expect(measureAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 })).toBeCloseTo(180, 9);
    expect(measureAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull();
  });
  it('area and perimeter, orientation independent', () => {
    const sq = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }];
    expect(measureArea(sq)).toEqual({ areaMm2: 12e6, perimeterMm: 14000 });
    expect(measureArea([...sq].reverse())!.areaMm2).toBe(12e6);
    expect(measureArea(sq.slice(0, 2))).toBeNull();
  });
  it('radius', () => {
    const r = measureRadius({ x: 0, y: 0 }, { x: 0, y: 500 });
    expect(r.radius).toBe(500);
    expect(r.diameter).toBe(1000);
    expect(r.areaMm2).toBeCloseTo(Math.PI * 250000, 6);
  });
});

describe('dimension geometry', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 4000, y: 0 };
  it('offset sign follows the cursor side and matches dimensionGeom', () => {
    expect(dimensionOffsetFromCursor(a, b, { x: 2000, y: 700 })).toBeCloseTo(700, 9);
    expect(dimensionOffsetFromCursor(a, b, { x: 2000, y: -300 })).toBeCloseTo(-300, 9);
    const off = dimensionOffsetFromCursor(a, b, { x: 100, y: 700 });
    expect(dimensionGeom({ a, b, offsetMm: off }).a2.y).toBeCloseTo(700, 9);
    expect(dimensionGeom({ a, b, offsetMm: off }).length).toBe(4000);
  });
  it('typed offset keeps its sign (positive = left of a->b)', () => {
    expect(applyTypedOffset(600)).toBe(600);
    expect(applyTypedOffset(-600)).toBe(-600);
    expect(dimensionGeom({ a, b, offsetMm: applyTypedOffset(-600) }).a2.y).toBeLessThan(0);
  });
  it('rejects zero-length dimensions', () => {
    expect(makeDimensionDraft(a, a, 500)).toBeNull();
    expect(makeDimensionDraft(a, b, 500)).toEqual({ a, b, offsetMm: 500 });
  });
});
