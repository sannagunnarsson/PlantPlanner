/**
 * Alternative comparison (Milestone 5): project + engineering inputs -> energy, fuel, storage
 * autonomy and lifecycle economics per design alternative.
 * STUB: the engineering agent implements `compareAlternatives`. Types are the contract for the UI.
 */
import type { Project } from '@/domain/schema';
import type { EconomicsResult, SensitivityPoint } from './economics';
import type { EnergyResult } from './energy';
import type { FuelResult } from './fuel';
import type { ValueSource } from './inputs';
import type { TraceStep } from './types';

/** One resolved input value with where it came from (for the input/trace tables). */
export interface ResolvedValue {
  /** i18n key of the field label. */
  labelKey: string;
  value: number | null;
  unit: string;
  source: ValueSource | 'definition' | 'storage' | 'computed';
}

export interface AlternativeComparison {
  alternativeId: string;
  name: string;
  /** Boiler component used (null when none could be resolved). */
  boilerComponentId: string | null;
  boilerName: string | null;
  /** Values actually used, with provenance. */
  resolved: ResolvedValue[];
  /** i18n keys (+vars) of missing/invalid inputs that prevent a result. */
  missing: { key: string; vars?: Record<string, string | number> }[];
  energy: EnergyResult | null;
  /** Storage autonomy with this alternative's boiler: at nominal fuel power and at the annual average. */
  storage: {
    autonomyAtNominalH: number;
    autonomyAtAverageH: number;
    usableEnergyMWh: number;
    nominalFuelPowerKw: number;
    averageFuelPowerKw: number;
  } | null;
  sensitivity: SensitivityPoint[] | null;
  trace: TraceStep[];
  limitations: string[];
}

export interface ComparisonResult {
  fuel: FuelResult | null;
  /** Where fuel properties came from. */
  fuelSource: 'storage' | 'fallback' | 'missing';
  alternatives: AlternativeComparison[];
  /** Combined economics over every alternative that has complete inputs (null if none). */
  economics: EconomicsResult | null;
  /** Project-level missing inputs (site, economics, fuel). */
  missing: { key: string; vars?: Record<string, string | number> }[];
  /** True when the site demand profile is the fictional demo profile. */
  usingDemoProfile: boolean;
  limitations: string[];
}

export const SENSITIVITY_STEPS_PERCENT = [-20, -10, 10, 20];

export function compareAlternatives(_project: Project): ComparisonResult {
  return { fuel: null, fuelSource: 'missing', alternatives: [], economics: null, missing: [], usingDemoProfile: false, limitations: [] };
}
