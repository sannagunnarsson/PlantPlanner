import { describe, expect, it } from 'vitest';
import { calibrateScale, imageToWorld, worldToImage } from './calibration';

describe('calibration', () => {
  it('computes mm per pixel and throws on zero length', () => {
    expect(calibrateScale({ x: 10, y: 10 }, { x: 110, y: 10 }, 5000)).toBe(50);
    expect(() => calibrateScale({ x: 1, y: 1 }, { x: 1, y: 1 }, 1000)).toThrow();
    expect(() => calibrateScale({ x: 0, y: 0 }, { x: 1, y: 0 }, 0)).toThrow();
  });
  it('maps corners with y-down image frame', () => {
    const f = { position: { x: 1000, y: 2000 }, rotationDeg: 0, mmPerPixel: 10, heightPx: 100 };
    expect(imageToWorld(f, { x: 0, y: 100 })).toEqual({ x: 1000, y: 2000 }); // bottom-left
    expect(imageToWorld(f, { x: 0, y: 0 })).toEqual({ x: 1000, y: 3000 }); // top-left
  });
  it('round trips with rotation', () => {
    const f = { position: { x: -500, y: 300 }, rotationDeg: 33, mmPerPixel: 2.5, heightPx: 800 };
    for (const px of [{ x: 0, y: 0 }, { x: 123.4, y: 567.8 }, { x: 1000, y: 800 }]) {
      const back = worldToImage(f, imageToWorld(f, px));
      expect(back.x).toBeCloseTo(px.x, 9);
      expect(back.y).toBeCloseTo(px.y, 9);
    }
    const f90 = { ...f, rotationDeg: 90, position: { x: 0, y: 0 }, mmPerPixel: 1 };
    expect(imageToWorld(f90, { x: 10, y: 800 })).toEqual({ x: 0, y: 10 });
  });
});
