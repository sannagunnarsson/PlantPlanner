import { describe, expect, it } from 'vitest';
import { clampScale, fitBox, panByScreen, screenToWorld, worldMatrix, worldToScreen, zoomAbout, MAX_SCALE, MIN_SCALE } from './viewTransform';

const cam = { center: { x: 5000, y: 4000 }, scale: 0.08 };
const size = { w: 1000, h: 600 };

describe('viewTransform', () => {
  it('centre maps to the viewport middle and Y is flipped', () => {
    expect(worldToScreen(cam, size, cam.center)).toEqual({ x: 500, y: 300 });
    expect(worldToScreen(cam, size, { x: 5000, y: 5000 }).y).toBeLessThan(300);
  });
  it('round trips', () => {
    const p = { x: 1234.5, y: -987.25 };
    const q = screenToWorld(cam, size, worldToScreen(cam, size, p));
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.y).toBeCloseTo(p.y, 9);
  });
  it('world matrix agrees with worldToScreen', () => {
    const m = worldMatrix(cam, size).match(/-?[\d.e+-]+/g)!.map(Number);
    const p = { x: 2000, y: 3000 };
    const s = worldToScreen(cam, size, p);
    expect(m[0]! * p.x + m[4]!).toBeCloseTo(s.x, 9);
    expect(m[3]! * p.y + m[5]!).toBeCloseTo(s.y, 9);
  });
  it('zoom about the cursor keeps its world point fixed', () => {
    const cursor = { x: 220, y: 480 };
    const w0 = screenToWorld(cam, size, cursor);
    for (const f of [0.5, 1.25, 3]) {
      const c2 = zoomAbout(cam, size, cursor, f);
      const w1 = screenToWorld(c2, size, cursor);
      expect(w1.x).toBeCloseTo(w0.x, 6);
      expect(w1.y).toBeCloseTo(w0.y, 6);
      expect(c2.scale).toBeCloseTo(cam.scale * f, 9);
    }
  });
  it('clamps scale', () => {
    expect(clampScale(100)).toBe(MAX_SCALE);
    expect(clampScale(0)).toBe(MIN_SCALE);
    expect(zoomAbout(cam, size, { x: 0, y: 0 }, 1e6).scale).toBe(MAX_SCALE);
  });
  it('pan moves content with the cursor', () => {
    const c2 = panByScreen(cam, 40, -20);
    const p = { x: 3000, y: 2000 };
    const a = worldToScreen(cam, size, p);
    const b = worldToScreen(c2, size, p);
    expect(b.x - a.x).toBeCloseTo(40, 9);
    expect(b.y - a.y).toBeCloseTo(-20, 9);
  });
  it('fitBox contains the box', () => {
    const box = { minX: 0, minY: 0, maxX: 10000, maxY: 6000 };
    const c = fitBox(box, size, 40);
    const tl = worldToScreen(c, size, { x: 0, y: 6000 });
    const br = worldToScreen(c, size, { x: 10000, y: 0 });
    expect(tl.x).toBeGreaterThanOrEqual(39.99);
    expect(br.x).toBeLessThanOrEqual(960.01);
    expect(tl.y).toBeGreaterThanOrEqual(39.99);
    expect(br.y).toBeLessThanOrEqual(560.01);
  });
});
