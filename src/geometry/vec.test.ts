import { describe, expect, it } from 'vitest';
import { roundMm, roundVec, angleBetweenDeg, angleDeg, cross, dist, normalize, normalizeAngleDeg, rotate, lerp, cross3, normalize3 } from './vec';

describe('vec', () => {
  it('rotates exactly by 90, 180, -90 and 270', () => {
    expect(rotate({ x: 1000, y: 0 }, 90)).toEqual({ x: 0, y: 1000 });
    expect(rotate({ x: 1000, y: 0 }, 180)).toEqual({ x: -1000, y: 0 });
    expect(rotate({ x: 1000, y: 0 }, -90)).toEqual({ x: 0, y: -1000 });
    expect(rotate({ x: 3, y: 4 }, 270)).toEqual({ x: 4, y: -3 });
    expect(rotate({ x: 2, y: 1 }, 90, { x: 1, y: 1 })).toEqual({ x: 1, y: 2 });
  });
  it('rotates by arbitrary angle preserving length', () => {
    const r = rotate({ x: 1, y: 0 }, 30);
    expect(r.x).toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(r.y).toBeCloseTo(0.5, 12);
  });
  it('angles', () => {
    expect(angleDeg({ x: 0, y: 1 })).toBe(90);
    expect(angleDeg({ x: 0, y: -1 })).toBe(270);
    expect(normalizeAngleDeg(-450)).toBe(270);
    expect(angleBetweenDeg({ x: 1, y: 0 }, { x: 0, y: -1 })).toBeCloseTo(-90);
  });
  it('basic ops', () => {
    expect(cross({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
    expect(dist({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(normalize({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(lerp({ x: 0, y: 0 }, { x: 10, y: 20 }, 0.25)).toEqual({ x: 2.5, y: 5 });
    expect(cross3({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toEqual({ x: 0, y: 0, z: 1 });
    expect(normalize3({ x: 0, y: 0, z: 5 })).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe('roundMm', () => {
  it('rounds float noise to 0.001 mm and never returns -0', () => {
    expect(roundMm(2999.9999999999995)).toBe(3000);
    expect(roundMm(1000.00049)).toBe(1000);
    expect(roundMm(1234.5678)).toBe(1234.568);
    expect(Object.is(roundMm(-1e-9), 0)).toBe(true);
    expect(roundVec({ x: 0.1 + 0.2, y: 5949.0000001 })).toEqual({ x: 0.3, y: 5949 });
  });
  it('rotating a point by 30 degrees and rounding gives a clean value', () => {
    expect(roundVec(rotate({ x: 2000, y: 0 }, 30)).y).toBe(1000);
  });
});

