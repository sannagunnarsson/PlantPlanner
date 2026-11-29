/** Shared types for pure engineering calculations (no React/store imports). */

export interface TraceStep {
  /** i18n key (eng.*) describing the step. */
  label: string;
  /** Human-readable formula, e.g. "LHV_dry·(1−M) − 0.6783·M". */
  formula: string;
  value: number;
  unit: string;
}

export interface Quantity {
  value: number;
  unit: string;
}

/** i18n keys (eng.*) for caveats that apply to a result. */
export type LimitationKeys = string[];

export type Calc<T> = { ok: true; result: T } | { ok: false; errors: string[] };

export const fail = <T>(errors: string[]): Calc<T> => ({ ok: false, errors });
export const ok = <T>(result: T): Calc<T> => ({ ok: true, result });

export const isFiniteNum = (v: number): boolean => Number.isFinite(v);

/** Latent heat of water at 25 °C ≈ 2.442 MJ/kg = 0.6783 kWh/kg. */
export const LATENT_HEAT_WATER_KWH_PER_KG = 0.6783;
export const WATER_DENSITY_KG_PER_M3 = 1000;
export const WATER_CP_KJ_PER_KG_K = 4.186;
export const HOURS_PER_YEAR = 8760;
export const DAYS_IN_MONTH: readonly number[] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
