import { describe, expect, it } from 'vitest';
import { imageToWorld, worldToImage } from '@/geometry';
import { calibrateReferenceImage } from './calibrate';
import { MAX_FILE_BYTES, checkImportFile, initialMmPerPixel, pdfRenderPlan } from './limits';

describe('calibrateReferenceImage', () => {
  const asset = { heightPx: 800 };
  const frameOf = (el: { position: { x: number; y: number }; rotationDeg: number; mmPerPixel: number }) => ({ ...el, heightPx: 800 });

  it('sets scale so the picked points have the real distance', () => {
    const el = { position: { x: 1000, y: 2000 }, rotationDeg: 0, mmPerPixel: 10 };
    const p1 = { x: 2000, y: 3000 };
    const p2 = { x: 3000, y: 3000 }; // 1000 mm at old scale
    const r = calibrateReferenceImage(el, asset, p1, p2, 4200);
    expect(r.mmPerPixel).toBeCloseTo(42, 9);
    expect(r.measuredMm).toBeCloseTo(1000, 9);
  });

  it('keeps first point fixed in world and preserves rotation (rotated image)', () => {
    const el = { position: { x: -300, y: 450 }, rotationDeg: 37, mmPerPixel: 3.3 };
    const p1px = { x: 120, y: 200 };
    const p2px = { x: 520, y: 380 };
    const p1 = imageToWorld(frameOf(el), p1px);
    const p2 = imageToWorld(frameOf(el), p2px);
    const real = 5000;
    const r = calibrateReferenceImage(el, asset, p1, p2, real);
    const nf = frameOf({ position: r.position, rotationDeg: el.rotationDeg, mmPerPixel: r.mmPerPixel });
    const w1 = imageToWorld(nf, p1px);
    const w2 = imageToWorld(nf, p2px);
    expect(w1.x).toBeCloseTo(p1.x, 6);
    expect(w1.y).toBeCloseTo(p1.y, 6);
    expect(Math.hypot(w2.x - w1.x, w2.y - w1.y)).toBeCloseTo(real, 6);
    // the pixel under p2 is still p2px (direction preserved)
    const back = worldToImage(nf, w2);
    expect(back.x).toBeCloseTo(p2px.x, 6);
  });

  it('rejects coincident points and non-positive distances', () => {
    const el = { position: { x: 0, y: 0 }, rotationDeg: 0, mmPerPixel: 1 };
    expect(() => calibrateReferenceImage(el, asset, { x: 5, y: 5 }, { x: 5, y: 5 }, 100)).toThrow();
    expect(() => calibrateReferenceImage(el, asset, { x: 0, y: 0 }, { x: 5, y: 5 }, 0)).toThrow();
  });
});

describe('import limits', () => {
  it('accepts supported types and refuses oversized or unknown files', () => {
    expect(checkImportFile({ name: 'a.png', type: 'image/png', size: 10 })).toEqual({ ok: true, kind: 'image' });
    expect(checkImportFile({ name: 'a.PDF', type: '', size: 10 })).toEqual({ ok: true, kind: 'pdf' });
    expect(checkImportFile({ name: 'a.png', type: 'image/png', size: MAX_FILE_BYTES + 1 })).toEqual({ ok: false, reason: 'too-large' });
    expect(checkImportFile({ name: 'a.gif', type: 'image/gif', size: 1 })).toEqual({ ok: false, reason: 'unsupported' });
  });
  it('plans PDF render at 200 dpi and caps the longest side at 8000 px', () => {
    const a4 = pdfRenderPlan(595, 842);
    expect(a4.widthPx).toBe(Math.round(595 * 200 / 72));
    expect(a4.effectiveDpi).toBeCloseTo(200, 6);
    const a0 = pdfRenderPlan(2384, 3370);
    expect(Math.max(a0.widthPx, a0.heightPx)).toBe(8000);
    expect(a0.effectiveDpi).toBeLessThan(200);
    expect(initialMmPerPixel(200)).toBeCloseTo(0.127, 9);
  });
});
