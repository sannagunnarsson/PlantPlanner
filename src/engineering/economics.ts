import { type Calc, type LimitationKeys, type TraceStep, fail, isFiniteNum, ok } from './types';

export type FuelPrice =
  | { basis: 'perMWhFuel'; sekPerMWh: number }
  | { basis: 'perM3Loose'; sekPerM3: number };

export interface EconomicsSettings {
  discountRatePercent: number;
  fuelEscalationPercentPerYear: number;
  electricityEscalationPercentPerYear: number;
  /** id of the baseline alternative for payback; optional. */
  baselineId?: string;
}

export interface Alternative {
  id: string;
  name: string;
  purchaseSek: number;
  installationSek: number;
  buildingModsSek: number;
  fuelFeedModsSek: number;
  /** From energy results. */
  annualUsefulHeatMWh: number;
  annualFuelEnergyMWh: number;
  annualFuelVolumeM3Loose: number;
  annualElectricityKWh: number;
  fuelPrice: FuelPrice;
  electricityPriceSekPerKWh: number;
  maintenanceSekPerYear: number;
  lifetimeYears: number;
  residualValueSek: number;
}

export interface CashflowRow {
  year: number; // 0..N
  capexSek: number;
  fuelSek: number;
  electricitySek: number;
  maintenanceSek: number;
  residualSek: number; // positive = income
  netCostSek: number;
  discountFactor: number;
  discountedNetCostSek: number;
  usefulHeatMWh: number;
  discountedHeatMWh: number;
}

export interface AlternativeResult {
  id: string;
  name: string;
  capexSek: number;
  year1OpexSek: number;
  cashflow: CashflowRow[];
  npvCostSek: number;
  discountedLifecycleCostSek: number;
  annuitySekPerYear: number;
  lcohSekPerMWh: number;
  simplePaybackYears: number | null;
  discountedPaybackYears: number | null;
  trace: TraceStep[];
  limitations: LimitationKeys;
}

export interface EconomicsResult {
  alternatives: AlternativeResult[];
  baselineId: string | null;
}

const pct = (v: number) => v / 100;

export function validateAlternative(a: Alternative, s: EconomicsSettings): string[] {
  const e: string[] = [];
  const nn = (v: number, k: string) => { if (!isFiniteNum(v) || v < 0) e.push(k); };
  [a.purchaseSek, a.installationSek, a.buildingModsSek, a.fuelFeedModsSek, a.maintenanceSekPerYear, a.residualValueSek].forEach((v) => nn(v, 'eng.err.moneyNegative'));
  [a.annualUsefulHeatMWh, a.annualFuelEnergyMWh, a.annualFuelVolumeM3Loose, a.annualElectricityKWh, a.electricityPriceSekPerKWh].forEach((v) => nn(v, 'eng.err.quantityNegative'));
  nn(a.fuelPrice.basis === 'perMWhFuel' ? a.fuelPrice.sekPerMWh : a.fuelPrice.sekPerM3, 'eng.err.priceNegative');
  if (!Number.isInteger(a.lifetimeYears) || a.lifetimeYears < 1 || a.lifetimeYears > 100) e.push('eng.err.lifetimeRange');
  if (!isFiniteNum(s.discountRatePercent) || s.discountRatePercent < 0 || s.discountRatePercent > 100) e.push('eng.err.discountRange');
  if (!isFiniteNum(s.fuelEscalationPercentPerYear) || !isFiniteNum(s.electricityEscalationPercentPerYear)) e.push('eng.err.escalationInvalid');
  return e;
}

export function annuityFactor(ratePercent: number, years: number): number {
  const r = pct(ratePercent);
  return r === 0 ? 1 / years : r / (1 - Math.pow(1 + r, -years));
}

export function fuelCostYear1Sek(a: Alternative): number {
  return a.fuelPrice.basis === 'perMWhFuel'
    ? a.annualFuelEnergyMWh * a.fuelPrice.sekPerMWh
    : a.annualFuelVolumeM3Loose * a.fuelPrice.sekPerM3;
}

/** Years until cumulative savings cover the extra investment; linear interpolation within the year. null = never within lifetime. */
function payback(extraCapex: number, savings: number[]): number | null {
  if (extraCapex <= 0) return 0;
  let cum = -extraCapex;
  for (let t = 0; t < savings.length; t++) {
    const next = cum + savings[t]!;
    if (next >= 0) return t + (savings[t]! === 0 ? 0 : -cum / savings[t]!);
    cum = next;
  }
  return null;
}

function buildCashflow(a: Alternative, s: EconomicsSettings): CashflowRow[] {
  const capex = a.purchaseSek + a.installationSek + a.buildingModsSek + a.fuelFeedModsSek;
  const r = pct(s.discountRatePercent);
  const rows: CashflowRow[] = [{
    year: 0, capexSek: capex, fuelSek: 0, electricitySek: 0, maintenanceSek: 0, residualSek: 0,
    netCostSek: capex, discountFactor: 1, discountedNetCostSek: capex, usefulHeatMWh: 0, discountedHeatMWh: 0,
  }];
  const fuel1 = fuelCostYear1Sek(a);
  const el1 = a.annualElectricityKWh * a.electricityPriceSekPerKWh;
  for (let t = 1; t <= a.lifetimeYears; t++) {
    const fuel = fuel1 * Math.pow(1 + pct(s.fuelEscalationPercentPerYear), t - 1);
    const el = el1 * Math.pow(1 + pct(s.electricityEscalationPercentPerYear), t - 1);
    const residual = t === a.lifetimeYears ? a.residualValueSek : 0;
    const net = fuel + el + a.maintenanceSekPerYear - residual;
    const df = Math.pow(1 + r, -t);
    rows.push({
      year: t, capexSek: 0, fuelSek: fuel, electricitySek: el, maintenanceSek: a.maintenanceSekPerYear, residualSek: residual,
      netCostSek: net, discountFactor: df, discountedNetCostSek: net * df, usefulHeatMWh: a.annualUsefulHeatMWh, discountedHeatMWh: a.annualUsefulHeatMWh * df,
    });
  }
  return rows;
}

export function computeEconomics(alts: Alternative[], s: EconomicsSettings): Calc<EconomicsResult> {
  const e: string[] = [];
  if (alts.length === 0) e.push('eng.err.noAlternatives');
  if (new Set(alts.map((a) => a.id)).size !== alts.length) e.push('eng.err.duplicateIds');
  if (s.baselineId !== undefined && !alts.some((a) => a.id === s.baselineId)) e.push('eng.err.baselineMissing');
  alts.forEach((a) => e.push(...validateAlternative(a, s)));
  if (e.length) return fail([...new Set(e)]);

  const rows = alts.map((a) => ({ a, cf: buildCashflow(a, s) }));
  const base = s.baselineId ? rows.find((r) => r.a.id === s.baselineId) : undefined;

  const alternatives = rows.map(({ a, cf }): AlternativeResult => {
    const capex = cf[0]!.capexSek;
    const npv = cf.reduce((acc, r) => acc + r.discountedNetCostSek, 0);
    const dHeat = cf.reduce((acc, r) => acc + r.discountedHeatMWh, 0);
    const lcoh = dHeat > 0 ? npv / dHeat : NaN;
    let simple: number | null = null;
    let disc: number | null = null;
    if (base && base.a.id !== a.id) {
      const n = Math.min(a.lifetimeYears, base.a.lifetimeYears);
      const extra = capex - base.cf[0]!.capexSek;
      const sav = (t: number) => base.cf[t]!.netCostSek - cf[t]!.netCostSek;
      const savings = Array.from({ length: n }, (_, k) => sav(k + 1));
      const dsav = savings.map((v, k) => v * cf[k + 1]!.discountFactor);
      simple = payback(extra, savings);
      disc = payback(extra, dsav);
    }
    const limitations = ['eng.lim.econReal', 'eng.lim.econEstimate'];
    if (!(dHeat > 0)) limitations.push('eng.lim.econNoHeat');
    if (base && base.a.lifetimeYears !== a.lifetimeYears) limitations.push('eng.lim.econUnequalLifetimes');
    return {
      id: a.id, name: a.name, capexSek: capex, year1OpexSek: cf[1]!.fuelSek + cf[1]!.electricitySek + cf[1]!.maintenanceSek,
      cashflow: cf, npvCostSek: npv, discountedLifecycleCostSek: npv,
      annuitySekPerYear: npv * annuityFactor(s.discountRatePercent, a.lifetimeYears),
      lcohSekPerMWh: lcoh, simplePaybackYears: simple, discountedPaybackYears: disc,
      trace: [
        { label: 'eng.trace.capex', formula: 'purchase + installation + building + fuel feed', value: capex, unit: 'SEK' },
        { label: 'eng.trace.npvCost', formula: 'Σ cost_t / (1+r)^t − residual', value: npv, unit: 'SEK' },
        { label: 'eng.trace.annuity', formula: 'NPV · r / (1 − (1+r)^−N)', value: npv * annuityFactor(s.discountRatePercent, a.lifetimeYears), unit: 'SEK/yr' },
        { label: 'eng.trace.lcoh', formula: 'NPV_cost / Σ Q_t/(1+r)^t', value: lcoh, unit: 'SEK/MWh' },
      ],
      limitations,
    };
  });
  return ok({ alternatives, baselineId: s.baselineId ?? null });
}

export type SensitivityParameter = 'fuelPrice' | 'efficiency' | 'demand';

export interface SensitivityPoint {
  parameter: SensitivityParameter;
  deltaPercent: number;
  lcohSekPerMWh: number;
  npvCostSek: number;
  lcohDeltaSekPerMWh: number;
  npvCostDeltaSek: number;
}

/**
 * Vary one parameter of one alternative by ±steps (e.g. [-20,-10,10,20] %) and report LCOH / NPV deltas vs base.
 * fuelPrice: price × (1+d). efficiency: fuel energy and volume ÷ (1+d). demand: heat, fuel and electricity × (1+d).
 */
export function sensitivity(
  alt: Alternative, s: EconomicsSettings, stepsPercent: number[],
  parameters: SensitivityParameter[] = ['fuelPrice', 'efficiency', 'demand'],
): Calc<SensitivityPoint[]> {
  const baseCalc = computeEconomics([alt], { ...s, baselineId: undefined });
  if (!baseCalc.ok) return baseCalc;
  const base = baseCalc.result.alternatives[0]!;
  const out: SensitivityPoint[] = [];
  for (const parameter of parameters) {
    for (const d of stepsPercent) {
      const f = 1 + d / 100;
      if (!(f > 0)) return fail(['eng.err.stepInvalid']);
      const v: Alternative = { ...alt };
      if (parameter === 'fuelPrice') {
        v.fuelPrice = alt.fuelPrice.basis === 'perMWhFuel'
          ? { basis: 'perMWhFuel', sekPerMWh: alt.fuelPrice.sekPerMWh * f }
          : { basis: 'perM3Loose', sekPerM3: alt.fuelPrice.sekPerM3 * f };
      } else if (parameter === 'efficiency') {
        v.annualFuelEnergyMWh = alt.annualFuelEnergyMWh / f;
        v.annualFuelVolumeM3Loose = alt.annualFuelVolumeM3Loose / f;
      } else {
        v.annualUsefulHeatMWh = alt.annualUsefulHeatMWh * f;
        v.annualFuelEnergyMWh = alt.annualFuelEnergyMWh * f;
        v.annualFuelVolumeM3Loose = alt.annualFuelVolumeM3Loose * f;
        v.annualElectricityKWh = alt.annualElectricityKWh * f;
      }
      const c = computeEconomics([v], { ...s, baselineId: undefined });
      if (!c.ok) return c;
      const r = c.result.alternatives[0]!;
      out.push({
        parameter, deltaPercent: d, lcohSekPerMWh: r.lcohSekPerMWh, npvCostSek: r.npvCostSek,
        lcohDeltaSekPerMWh: r.lcohSekPerMWh - base.lcohSekPerMWh, npvCostDeltaSek: r.npvCostSek - base.npvCostSek,
      });
    }
  }
  return ok(out);
}
