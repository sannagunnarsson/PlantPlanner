import { describe, expect, it } from 'vitest';
import { createDemoProject } from '@/demo/demoProject';
import type { ComponentElement, Project, RoomElement } from '@/domain/schema';
import { compareAlternatives, IMPLICIT_ALTERNATIVE_ID, resolveBoilerCandidates, type ComparisonResult } from './compare';
import { demoEngineeringInputs } from './demoInputs';
import { ENGINEERING_KEY, type EngineeringInputs } from './inputs';
import { lhvAsReceived } from './fuel';
import engLocale from '../i18n/locales/engineering';

const withInputs = (p: Project, i: EngineeringInputs): Project => {
  p.analysis = { ...p.analysis, [ENGINEERING_KEY]: i };
  return p;
};
const demo = (): Project => withInputs(createDemoProject(), demoEngineeringInputs());
const alt = (r: ComparisonResult, id: string) => r.alternatives.find((a) => a.alternativeId === id)!;
const storageRoom = (p: Project) => p.elements['demo-room-storage'] as RoomElement;
const keys = (m: { key: string }[]) => m.map((x) => x.key);

describe('compareAlternatives: fuel source', () => {
  it('uses the single storage room', () => {
    const r = compareAlternatives(demo());
    expect(r.fuelSource).toBe('storage');
    expect(r.storageRoomId).toBe('demo-room-storage');
    expect(r.fuel?.lhvArKwhPerKg.value).toBeCloseTo(lhvAsReceived(5.3, 0.35), 10);
  });
  it('falls back when there is no storage room, and reports missing when no fallback', () => {
    const p = demo();
    delete p.elements['demo-room-storage'];
    const r = compareAlternatives(p);
    expect(r.fuelSource).toBe('fallback');
    expect(r.storageRoomId).toBeNull();
    expect(alt(r, 'demo-alt-a').storage).toBeNull();
    expect(alt(r, 'demo-alt-a').limitations).toContain('eng.lim.storageNoRoom');

    const i = demoEngineeringInputs();
    i.fuelFallback.lhvDryKwhPerKg = { value: null, source: 'unknown' };
    const r2 = compareAlternatives(withInputs(p, i));
    expect(r2.fuelSource).toBe('missing');
    expect(r2.fuel).toBeNull();
    expect(keys(r2.missing)).toEqual(expect.arrayContaining(['eng.missing.fuel', 'eng.missing.lhvDry']));
    expect(r2.alternatives.every((a) => a.energy === null)).toBe(true);
    expect(r2.economics).toBeNull();
  });
  it('two storage rooms -> fallback (no storage autonomy)', () => {
    const p = demo();
    p.elements['s2'] = { ...storageRoom(p), id: 's2' };
    const r = compareAlternatives(p);
    expect(r.fuelSource).toBe('fallback');
    expect(r.storageRoomId).toBeNull();
  });
});

describe('compareAlternatives: boiler resolution', () => {
  it('auto-resolves the single proposed boiler per alternative', () => {
    const p = demo();
    expect(resolveBoilerCandidates(p, 'demo-alt-a').map((c) => c.componentId)).toEqual(['demo-boiler-a']);
    expect(resolveBoilerCandidates(p, 'demo-alt-b')[0]).toMatchObject({ componentId: 'demo-boiler-b', nominalPowerKw: 200, nominalPowerSource: 'demo' });
    const r = compareAlternatives(p);
    expect(alt(r, 'demo-alt-a').boilerComponentId).toBe('demo-boiler-a');
    expect(alt(r, 'demo-alt-b').boilerName).toBe('Panna B 200 kW (roterad 90°)');
  });
  it('reports ambiguity instead of picking one', () => {
    const p = demo();
    const b = p.elements['demo-boiler-b'] as ComponentElement;
    b.alternativeIds = ['demo-alt-a', 'demo-alt-b'];
    const r = compareAlternatives(p);
    const a = alt(r, 'demo-alt-a');
    expect(a.boilerComponentId).toBeNull();
    expect(a.missing).toContainEqual({ key: 'eng.missing.boilerAmbiguous', vars: { count: 2 } });
    expect(a.energy).toBeNull();
    // explicit choice resolves it
    const i = demoEngineeringInputs();
    i.alternatives[0]!.boilerComponentId = 'demo-boiler-b';
    const r2 = compareAlternatives(withInputs(p, i));
    expect(alt(r2, 'demo-alt-a').boilerComponentId).toBe('demo-boiler-b');
    expect(alt(r2, 'demo-alt-a').energy).not.toBeNull();
  });
  it('explicit boiler not in the alternative -> missing', () => {
    const i = demoEngineeringInputs();
    i.alternatives[0]!.boilerComponentId = 'demo-boiler-b';
    const r = compareAlternatives(withInputs(createDemoProject(), i));
    expect(keys(alt(r, 'demo-alt-a').missing)).toContain('eng.missing.boilerNotFound');
  });
  it('no alternatives -> one implicit whole-project comparison', () => {
    const p = demo();
    p.alternatives = [];
    delete p.elements['demo-boiler-b'];
    const i = demoEngineeringInputs();
    i.alternatives[0]!.alternativeId = IMPLICIT_ALTERNATIVE_ID;
    i.economics.baselineAlternativeId = null;
    const r = compareAlternatives(withInputs(p, i));
    expect(r.alternatives).toHaveLength(1);
    expect(r.alternatives[0]).toMatchObject({ alternativeId: IMPLICIT_ALTERNATIVE_ID, nameKey: 'eng.alt.wholeProject', boilerComponentId: 'demo-boiler-a' });
    expect(r.economics?.alternatives).toHaveLength(1);
  });
});

describe('compareAlternatives: provenance and missing values', () => {
  it('definition values carry their source; input overrides win', () => {
    const r = compareAlternatives(demo());
    const eff = alt(r, 'demo-alt-a').resolved.find((v) => v.field === 'seasonalEfficiencyPercent')!;
    expect(eff).toMatchObject({ value: 92, source: 'demo' });
    expect(alt(r, 'demo-alt-a').resolved.find((v) => v.field === 'purchaseSek')).toMatchObject({ value: 780000, source: 'demo' });

    const i = demoEngineeringInputs();
    i.alternatives[0]!.seasonalEfficiencyPercent = { value: 85, source: 'user-estimate' };
    const r2 = compareAlternatives(withInputs(createDemoProject(), i));
    const a = alt(r2, 'demo-alt-a');
    expect(a.resolved.find((v) => v.field === 'seasonalEfficiencyPercent')).toMatchObject({ value: 85, source: 'user-estimate' });
    expect(a.energy!.annualFuelEnergyMWh).toBeCloseTo(a.energy!.annualUsefulOutputMWh / 0.85, 6);
  });
  it('instance parameter override -> user-estimate; unknown-source definition parameter -> definition', () => {
    const p = demo();
    (p.elements['demo-boiler-a'] as ComponentElement).parameterOverrides = { nominalPowerKw: 140 };
    p.componentDefinitions['demo-def-boiler-b']!.parameters.minPowerKw = { value: 55, unit: 'kW', source: 'unknown' };
    const r = compareAlternatives(p);
    expect(alt(r, 'demo-alt-a').resolved.find((v) => v.field === 'nominalPowerKw')).toMatchObject({ value: 140, source: 'user-estimate' });
    expect(alt(r, 'demo-alt-b').resolved.find((v) => v.field === 'minOutputKw')).toMatchObject({ value: 55, source: 'definition' });
  });
  it('missing values are reported, not invented; economics includes only complete alternatives', () => {
    const i = demoEngineeringInputs();
    i.alternatives[1]!.installationSek = { value: null, source: 'unknown' }; // definition B has none
    i.alternatives[1]!.lifetimeYears = { value: null, source: 'unknown' };
    const r = compareAlternatives(withInputs(createDemoProject(), i));
    const b = alt(r, 'demo-alt-b');
    expect(keys(b.missing)).toEqual(expect.arrayContaining(['eng.missing.installation', 'eng.missing.lifetime']));
    expect(b.resolved.some((v) => v.field === 'installationSek')).toBe(false);
    expect(b.energy).not.toBeNull(); // technical result still available
    expect(b.economics).toBeNull();
    expect(b.sensitivity).toBeNull();
    expect(r.economics?.alternatives.map((x) => x.id)).toEqual(['demo-alt-a']);
  });
  it('missing site and economics inputs are project-level missing', () => {
    const bare = createDemoProject();
    delete (bare.analysis as Record<string, unknown>).engineering;
    const r = compareAlternatives(bare);
    expect(keys(r.missing)).toEqual(expect.arrayContaining([
      'eng.missing.annualDemand', 'eng.missing.peakDemand', 'eng.missing.distributionLoss',
      'eng.missing.discountRate', 'eng.missing.fuelPrice', 'eng.missing.electricityPrice',
    ]));
    expect(r.economics).toBeNull();
    expect(keys(alt(r, 'demo-alt-a').missing)).toContain('eng.missing.electricalConsumption');
  });
  it('incomplete baseline -> no payback, reported', () => {
    const i = demoEngineeringInputs();
    i.alternatives[0]!.maintenanceSekPerYear = { value: null, source: 'unknown' };
    const r = compareAlternatives(withInputs(createDemoProject(), i));
    expect(keys(r.missing)).toContain('eng.missing.baselineIncomplete');
    expect(r.economics?.baselineId).toBeNull();
  });
});

describe('compareAlternatives: storage autonomy', () => {
  it('matches hand calculation for Alt A', () => {
    const r = compareAlternatives(demo());
    const a = alt(r, 'demo-alt-a');
    // 6 m × 7 m × 2.5 m × 0.8 − 8 m³ = 76 m³; × 250 kg/m³ × LHV_ar
    const lhv = 5.3 * 0.65 - 0.6783 * 0.35;
    const eKwh = 76 * 250 * lhv;
    expect(a.storage!.usableEnergyMWh).toBeCloseTo(eKwh / 1000, 6);
    expect(a.storage!.nominalFuelPowerKw).toBeCloseTo(150 / 0.92, 6);
    expect(a.storage!.autonomyAtNominalH).toBeCloseTo(eKwh / (150 / 0.92), 6);
    const avg = (a.energy!.annualFuelEnergyMWh * 1000) / a.energy!.estimatedOperatingHoursH;
    expect(a.storage!.averageFuelPowerKw).toBeCloseTo(avg, 6);
    expect(a.storage!.autonomyAtAverageH).toBeCloseTo(eKwh / avg, 6);
  });
});

describe('compareAlternatives: demo inputs', () => {
  it('produce complete, plausible results for both demo alternatives', () => {
    const r = compareAlternatives(demo());
    expect(r.missing).toEqual([]);
    expect(r.usingDemoProfile).toBe(true);
    expect(r.limitations).toContain('eng.lim.demoData');
    expect(r.economics?.baselineId).toBe('demo-alt-a');
    const rows: Record<string, unknown>[] = []; // inspect with a debugger or log if needed
    for (const id of ['demo-alt-a', 'demo-alt-b']) {
      const a = alt(r, id);
      expect(a.missing).toEqual([]);
      expect(a.limitations).toContain('eng.lim.demoData');
      expect(a.sensitivity).toHaveLength(12);
      const e = a.energy!, x = a.economics!;
      expect(e.annualFuelEnergyMWh).toBeGreaterThan(420);
      expect(e.annualFuelEnergyMWh).toBeLessThan(520);
      expect(x.lcohSekPerMWh).toBeGreaterThan(300);
      expect(x.lcohSekPerMWh).toBeLessThan(1200);
      rows.push({
        id, fuelMWh: +e.annualFuelEnergyMWh.toFixed(1), fuelM3: +e.annualFuelVolumeM3Loose.toFixed(0), unmetMWh: +e.annualUnmetDemandMWh.toFixed(2),
        capex: x.capexSek, npv: Math.round(x.npvCostSek), lcoh: +x.lcohSekPerMWh.toFixed(1),
        payback: x.simplePaybackYears, autNomH: +a.storage!.autonomyAtNominalH.toFixed(1), autAvgH: +a.storage!.autonomyAtAverageH.toFixed(1),
      });
    }
    expect(alt(r, 'demo-alt-a').economics!.capexSek).toBe(780000 + 220000 + 150000 + 210000);
    expect(alt(r, 'demo-alt-b').economics!.capexSek).toBe(990000 + 260000 + 320000 + 90000);
  });
});

describe('compare i18n', () => {
  it('every eng.* key produced by the demo comparison exists in sv and en', () => {
    const r = compareAlternatives(demo());
    const used = new Set<string>([
      ...r.limitations, ...r.resolved.map((v) => v.labelKey),
      ...r.alternatives.flatMap((a) => [...a.limitations, ...a.resolved.map((v) => v.labelKey), ...a.trace.map((s) => s.label)]),
      ...compareAlternatives(createDemoProject()).missing.map((m) => m.key),
      ...compareAlternatives(createDemoProject()).alternatives.flatMap((a) => a.missing.map((m) => m.key)),
    ]);
    for (const k of used) {
      expect(engLocale.sv[k], k).toBeTruthy();
      expect(engLocale.en[k], k).toBeTruthy();
    }
  });
});
