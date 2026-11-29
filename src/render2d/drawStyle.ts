/** Colour/phase styling for plan drawing. Colours only via tokens. */
import type { ComponentCategory, NetworkKind, Phase } from '@/domain/schema';

export const NETWORK_COLOR: Record<NetworkKind, string> = {
  'water-supply': 'var(--color-draw-supply)',
  'water-return': 'var(--color-draw-return)',
  fuel: 'var(--color-draw-fuel)',
  ventilation: 'var(--color-draw-vent)',
  'flue-gas': 'var(--color-draw-flue)',
  electrical: 'var(--color-draw-elec)',
  custom: 'var(--color-ink-2)',
};

export const CATEGORY_COLOR: Record<ComponentCategory, string> = {
  boiler: 'var(--color-draw-supply)',
  'fuel-storage': 'var(--color-draw-fuel)',
  'screw-conveyor': 'var(--color-draw-fuel)',
  'hydraulic-feed': 'var(--color-draw-fuel)',
  'fuel-extraction': 'var(--color-draw-fuel)',
  'accumulator-tank': 'var(--color-draw-return)',
  pump: 'var(--color-draw-return)',
  pipe: 'var(--color-draw-return)',
  valve: 'var(--color-draw-return)',
  'ventilation-duct': 'var(--color-draw-vent)',
  chimney: 'var(--color-draw-flue)',
  'electrical-cabinet': 'var(--color-draw-elec)',
  custom: 'var(--color-ink-2)',
};

export interface PhaseStyle {
  stroke: string;
  dash?: string;
  /** Multiplier for fill opacity. */
  fillK: number;
}

/** existing: as is; proposed: accent; demolish: dashed red, hardly filled. */
export function phaseStyle(phase: Phase, base: string, accentForProposed = true): PhaseStyle {
  if (phase === 'demolish') return { stroke: 'var(--color-danger)', dash: '7 4', fillK: 0.3 };
  if (phase === 'proposed') return { stroke: accentForProposed ? 'var(--color-accent)' : base, fillK: 1.2 };
  return { stroke: base, fillK: 1 };
}

export const pts = (points: ReadonlyArray<{ x: number; y: number }>): string => points.map((p) => `${p.x},${p.y}`).join(' ');
export const pathOf = (rings: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>, closed = true): string =>
  rings.map((r) => 'M' + r.map((p) => `${p.x} ${p.y}`).join('L') + (closed ? 'Z' : '')).join('');
