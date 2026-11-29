import type { ReactNode } from 'react';
import { parseCoordinateInput, formatLength, type Vec2 } from '@/geometry';
import { formatNumber } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { Label } from '../../ElementViews';

export const OVERLAY = 'var(--color-accent)';
export const NS = 'non-scaling-stroke' as const;

export const lang = () => useUiStore.getState().language;
export const fmtLen = (mm: number) => formatLength(mm, 'm', { decimals: 3, decimalSeparator: lang() === 'sv' ? ',' : '.' });
export const fmtNum = (v: number, decimals = 2) => formatNumber(lang(), v, decimals);
export const fmtAreaM2 = (mm2: number) => `${fmtNum(mm2 / 1e6, 3)} m²`;
export const fmtDeg = (d: number) => `${fmtNum(d, 2)}°`;

/** Parse typed absolute/relative/polar coordinates; null when the text is not a coordinate. */
export function parsePointText(text: string, ref: Vec2 | null): Vec2 | null {
  const r = parseCoordinateInput(text, ref ?? undefined);
  return r.ok ? r.value.point : null;
}

export function matchKeyword(text: string, words: string[]): boolean {
  return words.includes(text.trim().toLowerCase());
}

export function Dot({ p }: { p: Vec2 }) {
  return <circle cx={p.x} cy={p.y} r={3} fill={OVERLAY} vectorEffect={NS} />;
}

export function Seg({ a, b, dash }: { a: Vec2; b: Vec2; dash?: boolean }) {
  return (
    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={OVERLAY} strokeWidth={1.25} vectorEffect={NS}
      strokeDasharray={dash ? '6 4' : undefined} />
  );
}

export function Tag({ at, text }: { at: Vec2; text: string }): ReactNode {
  return <Label at={at} text={text} color={OVERLAY} weight={600} dy={-10} halo={5} />;
}
