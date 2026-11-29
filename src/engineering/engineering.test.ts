import { describe, expect, it } from 'vitest';
import {
  accumulatorEnergyKwh, annuityFactor, computeEconomics, computeEnergy, computeFuel, computeStorage,
  designWaterFlowM3PerH, sensitivity, type Alternative, type EconomicsSettings, type EnergyInput,
} from './index';
import engLocale from '../i18n/locales/engineering';

const must = <T,>(c: { ok: true; result: T } | { ok: false; errors: string[] }): T => {
  if (!c.ok) throw new Error(c.errors.join(','));
  return c.result;
};

describe('fuel', () => {
  it('M=0 gives LHV_ar = LHV_dry', () => {
    const r = must(computeFuel({ moisturePercentWetBasis: 0, bulkDensityKgPerM3: 250 }));
    expect(r.lhvArKwhPerKg.value).toBeCloseTo(5.3, 10);
    expect(r.lhvDrySource).toBe('typical literature value');
  });
  it('M=40 % gives 2.909 kWh/kg and energy density', () => {
    const r = must(computeFuel({ moisturePercentWetBasis: 40, lhvDryKwhPerKg: 5.3, bulkDensityKgPerM3: 300 }));
    expect(r.lhvArKwhPerKg.value).toBeCloseTo(2.909, 3);
    expect(r.energyDensityKwhPerM3Loose.value).toBeCloseTo(2.90868 * 300, 3);
  });
  it('rejects invalid inputs', () => {
    expect(computeFuel({ moisturePercentWetBasis: 71, bulkDensityKgPerM3: 250 })).toEqual({ ok: false, errors: ['eng.err.moistureRange'] });
    expect(computeFuel({ moisturePercentWetBasis: -1, bulkDensityKgPerM3: 250 }).ok).toBe(false);
    expect(computeFuel({ moisturePercentWetBasis: 30, bulkDensityKgPerM3: -5 }).ok).toBe(false);
    expect(computeFuel({ moisturePercentWetBasis: 30, lhvDryKwhPerKg: -1, bulkDensityKgPerM3: 250 }).ok).toBe(false);
  });
});

describe('storage', () => {
  const base = { areaM2: 40, fillingHeightM: 3, fillFactor: 0.8, bulkDensityKgPerM3: 250, lhvArKwhPerKg: 3, averageFuelPowerKw: 200, peakFuelPowerKw: 500 };
  it('computes volume, mass, energy and autonomy', () => {
    const r = must(computeStorage(base));
    expect(r.usableVolumeM3.value).toBeCloseTo(96, 10);
    expect(r.fuelMassKg.value).toBeCloseTo(24000, 6);
    expect(r.storedEnergyMWh.value).toBeCloseTo(72, 6);
    expect(r.autonomyAtAverageH.value).toBeCloseTo(360, 6);
    expect(r.autonomyAtAverageDays.value).toBeCloseTo(15, 6);
    expect(r.autonomyAtPeakH.value).toBeCloseTo(144, 6);
  });
  it('dead volume reduces usable volume; flags alone do not', () => {
    expect(must(computeStorage({ ...base, deadVolumeM3: 6 })).usableVolumeM3.value).toBeCloseTo(90, 10);
    const f = must(computeStorage({ ...base, extraction: { screws: true } }));
    expect(f.usableVolumeM3.value).toBeCloseTo(96, 10);
    expect(f.limitations).toContain('eng.lim.storageExtractionNoDeadVolume');
  });
  it('validates', () => {
    expect(computeStorage({ ...base, fillFactor: 1.2 }).ok).toBe(false);
    expect(computeStorage({ ...base, areaM2: 0 }).ok).toBe(false);
    expect(computeStorage({ ...base, deadVolumeM3: -1 }).ok).toBe(false);
  });
});

describe('energy', () => {
  const base: EnergyInput = {
    annualHeatDemandMWh: 1000, peakDemandKw: 500, boilerNominalKw: 800, boilerMinOutputKw: 200,
    seasonalEfficiencyPercent: 80, distributionLossPercent: 0, electricalConsumptionKw: 5, lhvArKwhPerKg: 3, bulkDensityKgPerM3: 250,
    supplyTempC: 80, returnTempC: 60,
  };
  it('flow 100 kW dT 20 K = 4.30 m3/h', () => {
    expect(designWaterFlowM3PerH(100, 20)).toBeCloseTo(4.3, 2);
  });
  it('accumulator energy: 1 m3, 40 K = 46.5 kWh', () => {
    expect(accumulatorEnergyKwh(1, 40)).toBeCloseTo(46.51, 2);
  });
  it('balances annual energy, fuel and load factor', () => {
    const r = must(computeEnergy(base));
    expect(r.usingDemoProfile).toBe(true);
    expect(r.annualUsefulOutputMWh).toBeCloseTo(1000, 6);
    expect(r.annualUnmetDemandMWh).toBeCloseTo(0, 9);
    expect(r.annualFuelEnergyMWh).toBeCloseTo(1250, 6);
    expect(r.annualFuelMassKg).toBeCloseTo(1250000 / 3, 3);
    expect(r.annualFuelVolumeM3Loose).toBeCloseTo(1250000 / 3 / 250, 3);
    expect(r.fullLoadHoursH).toBeCloseTo(1250, 6);
    expect(r.loadFactorPercent).toBeCloseTo((1000000 / (800 * 8760)) * 100, 6);
    expect(r.designFlowM3PerH).toBeCloseTo(800 / (4.186 * 20) * 3.6, 6);
    expect(r.monthly).toHaveLength(12);
    expect(r.monthly[0]!.demandMWh).toBeCloseTo(160, 6);
  });
  it('flags unmet demand when nominal power is too small', () => {
    const r = must(computeEnergy({ ...base, boilerNominalKw: 100, boilerMinOutputKw: 30 }));
    expect(r.annualUnmetDemandMWh).toBeGreaterThan(0);
    expect(r.annualUsefulOutputMWh + r.annualUnmetDemandMWh).toBeCloseTo(1000, 6);
    expect(r.monthly[0]!.usefulOutputMWh).toBeCloseTo((100 * 744) / 1000, 6);
    expect(r.limitations).toContain('eng.lim.energyUnmet');
    expect(r.nominalBelowPeak).toBe(true);
  });
  it('applies distribution losses and custom profile (MWh normalised)', () => {
    const r = must(computeEnergy({ ...base, distributionLossPercent: 20, monthlyProfile: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }));
    expect(r.usingDemoProfile).toBe(false);
    expect(r.monthly[0]!.demandMWh).toBeCloseTo(500, 6);
    expect(r.monthly[0]!.requiredBoilerOutputMWh).toBeCloseTo(625, 6);
  });
  it('treats low-load months as cycling', () => {
    const r = must(computeEnergy(base));
    const jul = r.monthly[6]!;
    expect(jul.cycling).toBe(true);
    expect(jul.operatingHours).toBeCloseTo((jul.usefulOutputMWh * 1000) / 200, 6);
    expect(r.monthly[0]!.cycling).toBe(false);
    expect(r.annualElectricityKWh).toBeCloseTo(5 * r.estimatedOperatingHoursH, 6);
  });
  it('validates', () => {
    expect(computeEnergy({ ...base, monthlyProfile: [1, 2] }).ok).toBe(false);
    expect(computeEnergy({ ...base, seasonalEfficiencyPercent: 0 }).ok).toBe(false);
    expect(computeEnergy({ ...base, boilerMinOutputKw: 900 }).ok).toBe(false);
    expect(computeEnergy({ ...base, supplyTempC: 50 }).ok).toBe(false);
  });
});

describe('economics', () => {
  const settings: EconomicsSettings = { discountRatePercent: 0, fuelEscalationPercentPerYear: 0, electricityEscalationPercentPerYear: 0 };
  const alt = (o: Partial<Alternative> = {}): Alternative => ({
    id: 'a', name: 'A', purchaseSek: 600000, installationSek: 200000, buildingModsSek: 100000, fuelFeedModsSek: 100000,
    annualUsefulHeatMWh: 1000, annualFuelEnergyMWh: 1250, annualFuelVolumeM3Loose: 500,
    fuelPrice: { basis: 'perMWhFuel', sekPerMWh: 400 }, annualElectricityKWh: 10000, electricityPriceSekPerKWh: 1,
    maintenanceSekPerYear: 40000, lifetimeYears: 10, residualValueSek: 50000, ...o,
  });

  it('0 % discount: NPV = simple sum, LCOH, annuity', () => {
    const r = must(computeEconomics([alt()], settings)).alternatives[0]!;
    expect(r.capexSek).toBe(1000000);
    expect(r.year1OpexSek).toBeCloseTo(500000 + 10000 + 40000, 6);
    expect(r.npvCostSek).toBeCloseTo(1000000 + 10 * 550000 - 50000, 6);
    expect(r.annuitySekPerYear).toBeCloseTo(r.npvCostSek / 10, 6);
    expect(r.lcohSekPerMWh).toBeCloseTo(r.npvCostSek / 10000, 6);
    expect(r.cashflow).toHaveLength(11);
  });
  it('discounting and annuity factor', () => {
    expect(annuityFactor(5, 10)).toBeCloseTo(0.129505, 5);
    const r = must(computeEconomics([alt({ purchaseSek: 0, installationSek: 0, buildingModsSek: 0, fuelFeedModsSek: 0, residualValueSek: 0, lifetimeYears: 2 })], { ...settings, discountRatePercent: 10 })).alternatives[0]!;
    expect(r.npvCostSek).toBeCloseTo(550000 / 1.1 + 550000 / 1.21, 4);
  });
  it('escalation and per-m3 fuel price', () => {
    const r = must(computeEconomics([alt({ fuelPrice: { basis: 'perM3Loose', sekPerM3: 1000 }, lifetimeYears: 2, residualValueSek: 0 })], { ...settings, fuelEscalationPercentPerYear: 10 })).alternatives[0]!;
    expect(r.cashflow[1]!.fuelSek).toBeCloseTo(500000, 6);
    expect(r.cashflow[2]!.fuelSek).toBeCloseTo(550000, 6);
  });
  it('payback vs baseline, null if never', () => {
    const baseline = alt({ id: 'b', purchaseSek: 0, installationSek: 0, buildingModsSek: 0, fuelFeedModsSek: 0, fuelPrice: { basis: 'perMWhFuel', sekPerMWh: 600 }, maintenanceSekPerYear: 40000, residualValueSek: 0 });
    // alt saves 1250*200 = 250000/yr vs 1M extra capex (residual ignored) -> 4 years
    const res = must(computeEconomics([baseline, alt()], { ...settings, baselineId: 'b' }));
    expect(res.alternatives[1]!.simplePaybackYears).toBeCloseTo(4, 6);
    expect(res.alternatives[0]!.simplePaybackYears).toBeNull();
    const d = must(computeEconomics([baseline, alt()], { ...settings, discountRatePercent: 5, baselineId: 'b' }));
    expect(d.alternatives[1]!.discountedPaybackYears!).toBeGreaterThan(4);
    const never = must(computeEconomics([baseline, alt({ lifetimeYears: 3 })], { ...settings, baselineId: 'b' }));
    expect(never.alternatives[1]!.simplePaybackYears).toBeNull();
    expect(never.alternatives[1]!.discountedPaybackYears).toBeNull();
  });
  it('sensitivity moves LCOH in the expected direction', () => {
    const pts = must(sensitivity(alt(), settings, [-10, 10]));
    expect(pts).toHaveLength(6);
    const fp = pts.find((p) => p.parameter === 'fuelPrice' && p.deltaPercent === 10)!;
    expect(fp.npvCostDeltaSek).toBeCloseTo(0.1 * 500000 * 10, 4);
    const ef = pts.find((p) => p.parameter === 'efficiency' && p.deltaPercent === 10)!;
    expect(ef.lcohDeltaSekPerMWh).toBeLessThan(0);
  });
  it('validates', () => {
    expect(computeEconomics([], settings).ok).toBe(false);
    expect(computeEconomics([alt({ lifetimeYears: 0 })], settings).ok).toBe(false);
    expect(computeEconomics([alt({ purchaseSek: -1 })], settings).ok).toBe(false);
    expect(computeEconomics([alt()], { ...settings, baselineId: 'zzz' }).ok).toBe(false);
  });
});

describe('locale', () => {
  it('sv and en have the same eng.* keys', () => {
    expect(Object.keys(engLocale.sv).sort()).toEqual(Object.keys(engLocale.en).sort());
  });
  it('covers every i18n key used by results', () => {
    const r = must(computeEnergy({
      annualHeatDemandMWh: 100, peakDemandKw: 500, boilerNominalKw: 50, boilerMinOutputKw: 10, seasonalEfficiencyPercent: 80,
      distributionLossPercent: 5, electricalConsumptionKw: 1, lhvArKwhPerKg: 3, bulkDensityKgPerM3: 250, supplyTempC: 80, returnTempC: 60,
    }));
    for (const k of [...r.limitations, ...r.trace.map((t) => t.label)]) expect(engLocale.sv[k], k).toBeDefined();
  });
});
