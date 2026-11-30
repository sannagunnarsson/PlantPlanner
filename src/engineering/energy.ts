import {
  type Calc, type LimitationKeys, type TraceStep, DAYS_IN_MONTH, HOURS_PER_YEAR, WATER_CP_KJ_PER_KG_K,
  WATER_DENSITY_KG_PER_M3, fail, isFiniteNum, ok,
} from './types';

/** Demo heating-degree-day-like monthly shape (Jan..Dec), sums to 1. Illustrative only, not climate data. */
export const DEMO_MONTHLY_FRACTIONS: readonly number[] = [0.16, 0.14, 0.12, 0.09, 0.05, 0.02, 0.01, 0.01, 0.04, 0.08, 0.12, 0.16];

export interface EnergyInput {
  /** Annual heat demand at the consumers (MWh). */
  annualHeatDemandMWh: number;
  /** Optional 12 values (fractions or MWh); normalised to sum 1. Default: demo profile. */
  monthlyProfile?: number[];
  peakDemandKw: number;
  boilerNominalKw: number;
  boilerMinOutputKw: number;
  seasonalEfficiencyPercent: number;
  distributionLossPercent: number;
  /** Optional bound on annual operating hours (≤ 8760). Reduces available hours pro rata. */
  maxOperatingHoursPerYear?: number;
  electricalConsumptionKw: number;
  /** LHV as received (kWh/kg). */
  lhvArKwhPerKg: number;
  bulkDensityKgPerM3: number;
  supplyTempC?: number;
  returnTempC?: number;
}

export interface MonthResult {
  month: number; // 1..12
  hours: number;
  demandMWh: number;
  requiredBoilerOutputMWh: number;
  usefulOutputMWh: number;
  unmetDemandMWh: number;
  fuelEnergyInputMWh: number;
  fuelMassKg: number;
  fuelVolumeM3Loose: number;
  averageLoadKw: number;
  operatingHours: number;
  cycling: boolean;
  electricityKWh: number;
}

export interface EnergyResult {
  usingDemoProfile: boolean;
  monthly: MonthResult[];
  annualDemandMWh: number;
  annualRequiredBoilerOutputMWh: number;
  annualUsefulOutputMWh: number;
  annualUnmetDemandMWh: number;
  annualFuelEnergyMWh: number;
  annualFuelMassKg: number;
  annualFuelVolumeM3Loose: number;
  fullLoadHoursH: number;
  loadFactorPercent: number;
  estimatedOperatingHoursH: number;
  annualElectricityKWh: number;
  /** Design flow (m³/h) at nominal power, if temperatures given. */
  designFlowM3PerH?: number;
  nominalBelowPeak: boolean;
  /** Peak boiler output needed incl. distribution loss (kW) = peak / (1 − loss). */
  peakWithLossesKw: number;
  trace: TraceStep[];
  limitations: LimitationKeys;
}

/** m³/h = P / (ρ·cp·ΔT) · 3600 ; ρ = 1000 kg/m³ (approximation for hot water). */
export function designWaterFlowM3PerH(powerKw: number, deltaTK: number): number {
  return (powerKw / (WATER_DENSITY_KG_PER_M3 * WATER_CP_KJ_PER_KG_K * deltaTK)) * 3600;
}

/** kWh = V·ρ·cp·ΔT / 3600. */
export function accumulatorEnergyKwh(volumeM3: number, deltaTK: number): number {
  return (volumeM3 * WATER_DENSITY_KG_PER_M3 * WATER_CP_KJ_PER_KG_K * deltaTK) / 3600;
}

export function normaliseProfile(p: readonly number[]): number[] | null {
  if (p.length !== 12 || p.some((v) => !isFiniteNum(v) || v < 0)) return null;
  const s = p.reduce((a, b) => a + b, 0);
  return s > 0 ? p.map((v) => v / s) : null;
}

export function computeEnergy(i: EnergyInput): Calc<EnergyResult> {
  const e: string[] = [];
  const pos = (v: number, k: string) => { if (!isFiniteNum(v) || v <= 0) e.push(k); };
  const nonNeg = (v: number, k: string) => { if (!isFiniteNum(v) || v < 0) e.push(k); };
  nonNeg(i.annualHeatDemandMWh, 'eng.err.demandNegative');
  pos(i.peakDemandKw, 'eng.err.powerPositive');
  pos(i.boilerNominalKw, 'eng.err.powerPositive');
  nonNeg(i.boilerMinOutputKw, 'eng.err.powerNegative');
  if (isFiniteNum(i.boilerMinOutputKw) && i.boilerMinOutputKw > i.boilerNominalKw) e.push('eng.err.minAboveNominal');
  if (!isFiniteNum(i.seasonalEfficiencyPercent) || i.seasonalEfficiencyPercent <= 0 || i.seasonalEfficiencyPercent > 100) e.push('eng.err.efficiencyRange');
  if (!isFiniteNum(i.distributionLossPercent) || i.distributionLossPercent < 0 || i.distributionLossPercent >= 100) e.push('eng.err.lossRange');
  nonNeg(i.electricalConsumptionKw, 'eng.err.powerNegative');
  pos(i.lhvArKwhPerKg, 'eng.err.lhvPositive');
  pos(i.bulkDensityKgPerM3, 'eng.err.bulkDensityPositive');
  if (i.maxOperatingHoursPerYear !== undefined && (!isFiniteNum(i.maxOperatingHoursPerYear) || i.maxOperatingHoursPerYear <= 0 || i.maxOperatingHoursPerYear > HOURS_PER_YEAR)) e.push('eng.err.hoursRange');
  const hasTemps = i.supplyTempC !== undefined && i.returnTempC !== undefined;
  if (hasTemps && !(i.supplyTempC! > i.returnTempC!)) e.push('eng.err.deltaTPositive');
  let profile: number[] = [...DEMO_MONTHLY_FRACTIONS];
  const usingDemo = i.monthlyProfile === undefined;
  if (i.monthlyProfile !== undefined) {
    const n = normaliseProfile(i.monthlyProfile);
    if (!n) e.push('eng.err.profileInvalid'); else profile = n;
  }
  if (e.length) return fail([...new Set(e)]);

  const eff = i.seasonalEfficiencyPercent / 100;
  const loss = i.distributionLossPercent / 100;
  const hoursScale = (i.maxOperatingHoursPerYear ?? HOURS_PER_YEAR) / HOURS_PER_YEAR;

  const monthly: MonthResult[] = profile.map((frac, idx) => {
    const hours = DAYS_IN_MONTH[idx]! * 24;
    const demand = i.annualHeatDemandMWh * frac;
    const required = demand / (1 - loss);
    const capacity = (i.boilerNominalKw * hours * hoursScale) / 1000;
    const useful = Math.min(required, capacity);
    const unmet = required - useful;
    const fuelE = useful / eff;
    const mass = (fuelE * 1000) / i.lhvArKwhPerKg;
    const avgKw = (useful * 1000) / hours;
    let opHours = 0;
    let cycling = false;
    if (useful > 0) {
      if (avgKw >= i.boilerMinOutputKw) opHours = hours * hoursScale;
      else { cycling = true; opHours = (useful * 1000) / i.boilerMinOutputKw; }
    }
    return {
      month: idx + 1, hours, demandMWh: demand, requiredBoilerOutputMWh: required, usefulOutputMWh: useful,
      unmetDemandMWh: unmet, fuelEnergyInputMWh: fuelE, fuelMassKg: mass, fuelVolumeM3Loose: mass / i.bulkDensityKgPerM3,
      averageLoadKw: avgKw, operatingHours: opHours, cycling, electricityKWh: i.electricalConsumptionKw * opHours,
    };
  });
  const sum = (f: (m: MonthResult) => number) => monthly.reduce((a, m) => a + f(m), 0);
  const useful = sum((m) => m.usefulOutputMWh);
  const fuelE = sum((m) => m.fuelEnergyInputMWh);
  const mass = sum((m) => m.fuelMassKg);
  const opH = sum((m) => m.operatingHours);
  const elec = sum((m) => m.electricityKWh);
  const fullLoad = (useful * 1000) / i.boilerNominalKw;
  const loadFactor = (useful * 1000) / (i.boilerNominalKw * HOURS_PER_YEAR) * 100;
  const flow = hasTemps ? designWaterFlowM3PerH(i.boilerNominalKw, i.supplyTempC! - i.returnTempC!) : undefined;
  const peakWithLossesKw = i.peakDemandKw / (1 - loss);
  const nominalBelowPeak = i.boilerNominalKw < peakWithLossesKw;

  const limitations = ['eng.lim.energyNoHourly', 'eng.lim.energyCycling', 'eng.lim.energyWaterProps', 'eng.lim.energyEfficiencyConstant'];
  if (usingDemo) limitations.push('eng.lim.energyDemoProfile');
  if (sum((m) => m.unmetDemandMWh) > 1e-9) limitations.push('eng.lim.energyUnmet');
  if (nominalBelowPeak) limitations.push('eng.lim.energyNominalBelowPeak');

  const trace: TraceStep[] = [
    { label: 'eng.trace.requiredOutput', formula: 'Q_demand / (1 − loss)', value: sum((m) => m.requiredBoilerOutputMWh), unit: 'MWh' },
    { label: 'eng.trace.usefulOutput', formula: 'Σ min(Q_req, P_nom·h_month)', value: useful, unit: 'MWh' },
    { label: 'eng.trace.fuelEnergy', formula: 'Q_useful / η', value: fuelE, unit: 'MWh' },
    { label: 'eng.trace.fuelMass', formula: 'E_fuel·1000 / LHV_ar', value: mass, unit: 'kg' },
    { label: 'eng.trace.fullLoadHours', formula: 'Q_useful / P_nom', value: fullLoad, unit: 'h' },
    { label: 'eng.trace.loadFactor', formula: 'Q_useful / (P_nom·8760)', value: loadFactor, unit: '%' },
    { label: 'eng.trace.operatingHours', formula: 'Σ h_op,m ; h_op,m = h_m (P_avg ≥ P_min) | Q_m/P_min', value: opH, unit: 'h' },
    { label: 'eng.trace.electricity', formula: 'P_el·h_op', value: elec, unit: 'kWh' },
  ];
  if (flow !== undefined) trace.push({ label: 'eng.trace.designFlow', formula: 'P / (ρ·cp·ΔT)·3600', value: flow, unit: 'm³/h' });

  return ok({
    usingDemoProfile: usingDemo, monthly,
    annualDemandMWh: sum((m) => m.demandMWh),
    annualRequiredBoilerOutputMWh: sum((m) => m.requiredBoilerOutputMWh),
    annualUsefulOutputMWh: useful, annualUnmetDemandMWh: sum((m) => m.unmetDemandMWh),
    annualFuelEnergyMWh: fuelE, annualFuelMassKg: mass, annualFuelVolumeM3Loose: sum((m) => m.fuelVolumeM3Loose),
    fullLoadHoursH: fullLoad, loadFactorPercent: loadFactor, estimatedOperatingHoursH: opH, annualElectricityKWh: elec,
    ...(flow !== undefined ? { designFlowM3PerH: flow } : {}),
    nominalBelowPeak, peakWithLossesKw, trace, limitations,
  });
}
