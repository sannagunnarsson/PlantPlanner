/**
 * Pure camera maths for the 2D viewport.
 * screen.x = (x - cx) * s + w/2 ; screen.y = (cy - y) * s + h/2   (Y flipped)
 */
import type { Vec2 } from '@/domain/schema';

export interface ViewCamera {
  /** World mm at the viewport centre. */
  center: Vec2;
  /** Screen px per world mm. */
  scale: number;
}
export interface ViewSize {
  w: number;
  h: number;
}
export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const MIN_SCALE = 0.005;
export const MAX_SCALE = 5;

export const clampScale = (s: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export function worldToScreen(cam: ViewCamera, size: ViewSize, p: Vec2): Vec2 {
  return { x: (p.x - cam.center.x) * cam.scale + size.w / 2, y: (cam.center.y - p.y) * cam.scale + size.h / 2 };
}

export function screenToWorld(cam: ViewCamera, size: ViewSize, s: Vec2): Vec2 {
  return { x: (s.x - size.w / 2) / cam.scale + cam.center.x, y: cam.center.y - (s.y - size.h / 2) / cam.scale };
}

/** SVG matrix() string mapping world mm to screen px for the single world <g>. */
export function worldMatrix(cam: ViewCamera, size: ViewSize): string {
  const s = cam.scale;
  return `matrix(${s} 0 0 ${-s} ${size.w / 2 - cam.center.x * s} ${size.h / 2 + cam.center.y * s})`;
}

/** Zoom by `factor` keeping the world point under `screenPt` fixed. Scale is clamped. */
export function zoomAbout(cam: ViewCamera, size: ViewSize, screenPt: Vec2, factor: number): ViewCamera {
  const before = screenToWorld(cam, size, screenPt);
  const scale = clampScale(cam.scale * factor);
  // Solve for the centre so that `before` still maps to screenPt at the new scale.
  return {
    scale,
    center: { x: before.x - (screenPt.x - size.w / 2) / scale, y: before.y + (screenPt.y - size.h / 2) / scale },
  };
}

/** Pan by a screen-pixel drag delta (content follows the cursor). */
export function panByScreen(cam: ViewCamera, dxPx: number, dyPx: number): ViewCamera {
  return { scale: cam.scale, center: { x: cam.center.x - dxPx / cam.scale, y: cam.center.y + dyPx / cam.scale } };
}

/** Camera that shows `box` centred with `paddingPx` margin. A degenerate box gets a 1 m span. */
export function fitBox(box: WorldBox, size: ViewSize, paddingPx = 40): ViewCamera {
  const spanX = Math.max(box.maxX - box.minX, 1000);
  const spanY = Math.max(box.maxY - box.minY, 1000);
  const availW = Math.max(size.w - 2 * paddingPx, 10);
  const availH = Math.max(size.h - 2 * paddingPx, 10);
  return {
    center: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 },
    scale: clampScale(Math.min(availW / spanX, availH / spanY)),
  };
}
