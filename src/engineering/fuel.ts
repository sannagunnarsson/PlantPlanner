import { type Calc, type LimitationKeys, type Quantity, type TraceStep, fail, isFiniteNum, ok, LATENT_HEAT_WATER_KWH_PER_KG } from './types';

export const DEFAULT_LHV_DRY_KWH_PER_KG = 5.3;
export const DEFAULT_LHV_DRY_SOURCE = 'typical literature value';

export interface FuelInput {
  /** Moisture content, wet basis (%), 0–70. */
  moisturePercentWetBasis: number;
  /** Lower heating value of dry fuel (kWh/kg dry). Default 5.3 (demo). */
  lhvDryKwhPerKg?: number;
  /** Bulk density as received (kg/m³ loose). */
  bulkDensityKgPerM3: number;
}

export interface FuelResult {
  lhvArKwhPerKg: Quantity;
  lhvDryKwhPerKg: Quantity;
  lhvDrySource: string;
  moisturePercentWetBasis: Quantity;
  bulkDensityKgPerM3: Quantity;
  energyDensityKwhPerM3Loose: Quantity;
  trace: TraceStep[];
  limitations: LimitationKeys;
}

/**
 * LHV_ar = LHV_dry·(1−M) − 0.6783·M  (kWh/kg as received, M = wet-basis fraction).
 * 0.6783 kWh/kg ≈ 2.442 MJ/kg = latent heat of vaporisation of water at 25 °C.
 * See docs/DECISIONS.md #8: moisture is applied exactly once.
 */
export function lhvAsReceived(lhvDryKwhPerKg: number, moistureFraction: number): number {
  return lhvDryKwhPerKg * (1 - moistureFraction) - LATENT_HEAT_WATER_KWH_PER_KG * moistureFraction;
}

export function validateFuel(i: FuelInput): string[] {
  const e: string[] = [];
  const lhv = i.lhvDryKwhPerKg ?? DEFAULT_LHV_DRY_KWH_PER_KG;
  if (!isFiniteNum(i.moisturePercentWetBasis) || i.moisturePercentWetBasis < 0 || i.moisturePercentWetBasis > 70) e.push('eng.err.moistureRange');
  if (!isFiniteNum(lhv) || lhv <= 0) e.push('eng.err.lhvPositive');
  if (!isFiniteNum(i.bulkDensityKgPerM3) || i.bulkDensityKgPerM3 <= 0) e.push('eng.err.bulkDensityPositive');
  return e;
}

export function computeFuel(i: FuelInput): Calc<FuelResult> {
  const errors = validateFuel(i);
  if (errors.length) return fail(errors);
  const lhvDry = i.lhvDryKwhPerKg ?? DEFAULT_LHV_DRY_KWH_PER_KG;
  const m = i.moisturePercentWetBasis / 100;
  const lhvAr = lhvAsReceived(lhvDry, m);
  const dens = lhvAr * i.bulkDensityKgPerM3;
  const limitations = ['eng.lim.fuelTypical', 'eng.lim.fuelBulkDensity'];
  if (lhvAr <= 0) limitations.push('eng.lim.fuelNonPositive');
  return ok({
    lhvArKwhPerKg: { value: lhvAr, unit: 'kWh/kg' },
    lhvDryKwhPerKg: { value: lhvDry, unit: 'kWh/kg' },
    lhvDrySource: i.lhvDryKwhPerKg === undefined ? DEFAULT_LHV_DRY_SOURCE : 'user input',
    moisturePercentWetBasis: { value: i.moisturePercentWetBasis, unit: '%' },
    bulkDensityKgPerM3: { value: i.bulkDensityKgPerM3, unit: 'kg/m³' },
    energyDensityKwhPerM3Loose: { value: dens, unit: 'kWh/m³' },
    trace: [
      { label: 'eng.trace.lhvAr', formula: 'LHV_dry·(1−M) − 0.6783·M', value: lhvAr, unit: 'kWh/kg' },
      { label: 'eng.trace.energyDensity', formula: 'LHV_ar·ρ_bulk', value: dens, unit: 'kWh/m³' },
    ],
    limitations,
  });
}
