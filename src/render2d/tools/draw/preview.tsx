/** Shared preview primitives for drawing tools (world <g>, mm, Y-up; strokes in screen px). */
import type { ReactNode } from 'react';
import type { Vec2 } from '@/domain/schema';
import { wallOutline } from '@/geometry';
import { ScreenFrame } from '../../ElementViews';
import { pathOf, pts } from '../../drawStyle';

const NS = 'non-scaling-stroke' as const;
export const ACCENT = 'var(--color-accent)';
export const BAD = 'var(--color-danger)';

export function PLine({ a, b, dashed, color = ACCENT, width = 1.25 }: { a: Vec2; b: Vec2; dashed?: boolean; color?: string; width?: number }) {
  return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={width} strokeDasharray={dashed ? '6 4' : undefined} vectorEffect={NS} />;
}

export function PPolyline({ points, closed, color = ACCENT, fill, width = 1.25, testId }: {
  points: readonly Vec2[]; closed?: boolean; color?: string; fill?: string; width?: number; testId?: string;
}) {
  if (points.length < 2) return null;
  return (
    <path
      data-testid={testId} d={pathOf([points], !!closed)} fill={fill ?? 'none'} fillOpacity={fill ? 0.08 : undefined}
      stroke={color} strokeWidth={width} strokeLinejoin="round" vectorEffect={NS}
    />
  );
}

/** Wall band outline (thickness) for a centreline segment. */
export function PWallBand({ a, b, thicknessMm, color = ACCENT }: { a: Vec2; b: Vec2; thicknessMm: number; color?: string }) {
  const o = wallOutline({ start: a, end: b, thicknessMm });
  if (!o.length) return null;
  return <polygon points={pts(o)} fill={color} fillOpacity={0.12} stroke={color} strokeWidth={0.75} vectorEffect={NS} />;
}

/** Small square vertex marker drawn at screen size. */
export function PVertex({ at, color = ACCENT, size = 6, hot }: { at: Vec2; color?: string; size?: number; hot?: boolean }) {
  const s = hot ? size + 4 : size;
  return (
    <ScreenFrame at={at}>
      <rect x={-s / 2} y={-s / 2} width={s} height={s} fill={hot ? color : 'var(--color-paper)'} stroke={color} strokeWidth={1.25} />
    </ScreenFrame>
  );
}

export function PGroup({ children, testId }: { children: ReactNode; testId?: string }) {
  return <g data-testid={testId} pointerEvents="none">{children}</g>;
}
