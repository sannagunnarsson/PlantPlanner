/** Pure chart maths for the inline SVG charts (no React). */
import type { CashflowRow } from '@/engineering/economics';

/** "Nice" axis ticks (1, 2, 2.5, 5 × 10^n steps) covering [min, max]; always includes 0 when in range. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) { if (min === 0) return [0, 1]; min = Math.min(0, min); max = Math.max(0, max); }
  const span = max - min;
  const raw = span / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out;
}

/** Linear map from domain [d0, d1] to range [r0, r1]. */
export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

/** Cumulative discounted net cost per year (index = year 0..N). */
export function cumulativeDiscounted(rows: CashflowRow[]): { year: number; value: number }[] {
  let acc = 0;
  return rows.map((r) => ({ year: r.year, value: (acc += r.discountedNetCostSek) }));
}

/** Scale for axis labels: picks a divisor (1, 1e3, 1e6) so tick labels stay short. */
export function axisScale(maxAbs: number): { div: number; suffix: '' | 'k' | 'M' } {
  if (maxAbs >= 5e6) return { div: 1e6, suffix: 'M' };
  if (maxAbs >= 5e3) return { div: 1e3, suffix: 'k' };
  return { div: 1, suffix: '' };
}

/** Decimals for tick labels of a given step after scaling. */
export function tickDecimals(ticks: number[], div = 1): number {
  if (ticks.length < 2) return 0;
  const step = Math.abs(ticks[1]! - ticks[0]!) / div;
  for (let d = 0; d < 3; d++) if (Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) < 1e-6) return d;
  return 3;
}
