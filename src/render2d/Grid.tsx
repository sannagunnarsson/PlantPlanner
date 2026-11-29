import { memo, useMemo } from 'react';
import { worldToScreen, type ViewCamera, type ViewSize } from './viewTransform';

const MIN_PX = 6;

/** Adaptive grid in screen space. Minor step steps up x10 until lines are >= 6 px apart; major every 10th. */
export function gridSteps(gridMm: number, scale: number): number {
  let step = Math.max(gridMm, 1);
  let guard = 0;
  while (step * scale < MIN_PX && guard++ < 12) step *= 10;
  return step;
}

export const Grid = memo(function Grid({ cam, size, gridMm }: { cam: ViewCamera; size: ViewSize; gridMm: number }) {
  const { minor, major, axes } = useMemo(() => {
    const step = gridSteps(gridMm, cam.scale);
    const half = { x: size.w / 2 / cam.scale, y: size.h / 2 / cam.scale };
    const x0 = cam.center.x - half.x, x1 = cam.center.x + half.x;
    const y0 = cam.center.y - half.y, y1 = cam.center.y + half.y;
    let minor = '';
    let major = '';
    for (let i = Math.ceil(x0 / step); i <= Math.floor(x1 / step); i++) {
      const sx = Math.round(worldToScreen(cam, size, { x: i * step, y: 0 }).x) + 0.5;
      const seg = `M${sx} 0V${size.h}`;
      if (i % 10 === 0) major += seg;
      else minor += seg;
    }
    for (let j = Math.ceil(y0 / step); j <= Math.floor(y1 / step); j++) {
      const sy = Math.round(worldToScreen(cam, size, { x: 0, y: j * step }).y) + 0.5;
      const seg = `M0 ${sy}H${size.w}`;
      if (j % 10 === 0) major += seg;
      else minor += seg;
    }
    const o = worldToScreen(cam, size, { x: 0, y: 0 });
    let axes = '';
    if (o.x >= 0 && o.x <= size.w) axes += `M${o.x} 0V${size.h}`;
    if (o.y >= 0 && o.y <= size.h) axes += `M0 ${o.y}H${size.w}`;
    return { minor, major, axes };
  }, [cam, size, gridMm]);
  return (
    <g fill="none" pointerEvents="none">
      <path d={minor} stroke="var(--color-draw-grid)" strokeWidth={1} />
      <path d={major} stroke="var(--color-draw-grid-major)" strokeWidth={1} />
      <path d={axes} stroke="var(--color-ink-3)" strokeOpacity={0.35} strokeWidth={1} />
    </g>
  );
});
