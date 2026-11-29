import { type Calc, type LimitationKeys, type Quantity, type TraceStep, fail, isFiniteNum, ok } from './types';

export interface ExtractionFlags {
  pushFloor?: boolean;
  screws?: boolean;
  agitator?: boolean;
}

export interface StorageInput {
  /** Floor area (m²), e.g. from polygon area computed elsewhere. */
  areaM2: number;
  /** Usable filling height (m). */
  fillingHeightM: number;
  /** Fill factor 0–1 (share of the gross volume actually filled). */
  fillFactor: number;
  bulkDensityKgPerM3: number;
  /** LHV as received (kWh/kg), from computeFuel. */
  lhvArKwhPerKg: number;
  /** Average boiler fuel input power (kW). */
  averageFuelPowerKw: number;
  /** Peak boiler fuel input power (kW). */
  peakFuelPowerKw: number;
  /** Optional dead volume (m³) not reachable by the extraction system. */
  deadVolumeM3?: number;
  /** Informational only: flags never change the maths. Use deadVolumeM3. */
  extraction?: ExtractionFlags;
}

export interface StorageResult {
  grossVolumeM3: Quantity;
  usableVolumeM3: Quantity;
  fuelMassKg: Quantity;
  storedEnergyMWh: Quantity;
  autonomyAtAverageH: Quantity;
  autonomyAtAverageDays: Quantity;
  autonomyAtPeakH: Quantity;
  autonomyAtPeakDays: Quantity;
  trace: TraceStep[];
  limitations: LimitationKeys;
}

export function computeStorage(i: StorageInput): Calc<StorageResult> {
  const e: string[] = [];
  if (!isFiniteNum(i.areaM2) || i.areaM2 <= 0) e.push('eng.err.areaPositive');
  if (!isFiniteNum(i.fillingHeightM) || i.fillingHeightM <= 0) e.push('eng.err.heightPositive');
  if (!isFiniteNum(i.fillFactor) || i.fillFactor < 0 || i.fillFactor > 1) e.push('eng.err.fillFactorRange');
  if (!isFiniteNum(i.bulkDensityKgPerM3) || i.bulkDensityKgPerM3 <= 0) e.push('eng.err.bulkDensityPositive');
  if (!isFiniteNum(i.lhvArKwhPerKg) || i.lhvArKwhPerKg <= 0) e.push('eng.err.lhvPositive');
  if (!isFiniteNum(i.averageFuelPowerKw) || i.averageFuelPowerKw <= 0) e.push('eng.err.powerPositive');
  if (!isFiniteNum(i.peakFuelPowerKw) || i.peakFuelPowerKw <= 0) e.push('eng.err.powerPositive');
  if (i.deadVolumeM3 !== undefined && (!isFiniteNum(i.deadVolumeM3) || i.deadVolumeM3 < 0)) e.push('eng.err.deadVolumeNegative');
  if (e.length) return fail([...new Set(e)]);

  const dead = i.deadVolumeM3 ?? 0;
  const gross = i.areaM2 * i.fillingHeightM;
  const usable = Math.max(0, gross * i.fillFactor - dead);
  const mass = usable * i.bulkDensityKgPerM3;
  const energyKwh = mass * i.lhvArKwhPerKg;
  const hAvg = energyKwh / i.averageFuelPowerKw;
  const hPeak = energyKwh / i.peakFuelPowerKw;

  const limitations = ['eng.lim.storageNoFactors', 'eng.lim.storageSettling'];
  const x = i.extraction;
  if ((x?.pushFloor || x?.screws || x?.agitator) && dead === 0) limitations.push('eng.lim.storageExtractionNoDeadVolume');

  return ok({
    grossVolumeM3: { value: gross, unit: 'm³' },
    usableVolumeM3: { value: usable, unit: 'm³' },
    fuelMassKg: { value: mass, unit: 'kg' },
    storedEnergyMWh: { value: energyKwh / 1000, unit: 'MWh' },
    autonomyAtAverageH: { value: hAvg, unit: 'h' },
    autonomyAtAverageDays: { value: hAvg / 24, unit: 'days' },
    autonomyAtPeakH: { value: hPeak, unit: 'h' },
    autonomyAtPeakDays: { value: hPeak / 24, unit: 'days' },
    trace: [
      { label: 'eng.trace.grossVolume', formula: 'A·h', value: gross, unit: 'm³' },
      { label: 'eng.trace.usableVolume', formula: 'A·h·fill − V_dead', value: usable, unit: 'm³' },
      { label: 'eng.trace.fuelMass', formula: 'V_usable·ρ_bulk', value: mass, unit: 'kg' },
      { label: 'eng.trace.storedEnergy', formula: 'm·LHV_ar / 1000', value: energyKwh / 1000, unit: 'MWh' },
      { label: 'eng.trace.autonomyAvg', formula: 'E / P_avg', value: hAvg, unit: 'h' },
      { label: 'eng.trace.autonomyPeak', formula: 'E / P_peak', value: hPeak, unit: 'h' },
    ],
    limitations,
  });
}
