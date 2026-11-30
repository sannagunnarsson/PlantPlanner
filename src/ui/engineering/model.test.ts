import { describe, expect, it } from 'vitest';
import { EngineeringInputs } from '@/engineering/inputs';
import { createDemoProject } from '@/demo/demoProject';
import {
  altInputs, comparedAlternatives, decimalsFor, fallbacksFromResolved, fieldId, inputsUseDemo, matchMissingField,
  parseNumberText, shownValue, tagFor, textToSourced, withAlt, withField,
} from './model';
import { axisScale, cumulativeDiscounted, linear, niceTicks, tickDecimals } from './chartMath';

describe('text <-> SourcedNumber', () => {
  it('parses Swedish and English decimals with grouping spaces', () => {
    expect(parseNumberText('1 234,5')).toBe(1234.5);
    expect(parseNumberText('1 234,5')).toBe(1234.5);
    expect(parseNumberText('1234.5')).toBe(1234.5);
    expect(parseNumberText('−12')).toBe(-12);
    expect(parseNumberText('  ')).toBeNull();
    expect(parseNumberText('12a')).toBeNaN();
    expect(parseNumberText('1,2,3')).toBeNaN();
  });
  it('empty = missing, a value = user estimate, range enforced', () => {
    expect(textToSourced('', {})).toEqual({ ok: true, value: { value: null, source: 'unknown' } });
    expect(textToSourced('85,5', { min: 0, max: 100 })).toEqual({ ok: true, value: { value: 85.5, source: 'user-estimate' } });
    expect(textToSourced('120', { min: 0, max: 100 })).toEqual({ ok: false, reason: 'range' });
    expect(textToSourced('2,5', { integer: true })).toEqual({ ok: false, reason: 'range' });
    expect(textToSourced('x', {})).toEqual({ ok: false, reason: 'invalid' });
  });
  it('decimalsFor', () => {
    expect(decimalsFor(12)).toBe(0);
    expect(decimalsFor(0.25)).toBe(2);
    expect(decimalsFor(1 / 3)).toBe(4);
  });
});

describe('sources', () => {
  it('tags', () => {
    expect(tagFor('demo', true)).toBe('demo');
    expect(tagFor('user-estimate', true)).toBe('estimate');
    expect(tagFor('manufacturer', false)).toBe('missing');
    expect(tagFor('definition', true)).toBe('unknown');
  });
  it('fallbacks come from the values the engine resolved, only for empty fields', () => {
    const base = EngineeringInputs.parse({});
    const ai = altInputs(withField(base, { group: 'alt', altId: 'a', key: 'minOutputKw' }, { value: 40, source: 'user-estimate' }), 'a');
    const fb = fallbacksFromResolved([
      { labelKey: 'x', value: 92, unit: '%', source: 'demo', field: 'seasonalEfficiencyPercent' },
      { labelKey: 'x', value: 40, unit: 'kW', source: 'user-estimate', field: 'minOutputKw' },
      { labelKey: 'x', value: 0, unit: 'SEK', source: 'unknown', field: 'residualValueSek' },
      { labelKey: 'x', value: 150, unit: 'kW', source: 'definition', field: 'nominalPowerKw' },
    ], ai);
    expect(fb.seasonalEfficiencyPercent).toEqual({ value: 92, source: 'demo' });
    expect(fb.minOutputKw).toBeUndefined();
    expect(fb.residualValueSek?.assumed).toBe(true);
    expect(Object.keys(fb)).toHaveLength(2);
    expect(shownValue({ value: null, source: 'unknown' }, fb.seasonalEfficiencyPercent)).toEqual({ value: 92, source: 'demo', fromDefinition: true });
    expect(shownValue({ value: 88, source: 'user-estimate' }, fb.seasonalEfficiencyPercent).fromDefinition).toBe(false);
    expect(shownValue({ value: null, source: 'unknown' }).value).toBeNull();
  });
  it('compared alternatives fall back to one implicit entry', () => {
    const p = createDemoProject();
    expect(comparedAlternatives(p).map((a) => a.id)).toEqual(['demo-alt-a', 'demo-alt-b']);
    expect(comparedAlternatives({ ...p, alternatives: [] })[0]!.nameKey).toBe('eng.alt.wholeProject');
  });
});

describe('input edits', () => {
  it('withField / withAlt keep other values and add missing alternatives', () => {
    const base = EngineeringInputs.parse({});
    const s = withField(base, { group: 'site', key: 'annualHeatDemandMWh' }, { value: 500, source: 'user-estimate' });
    expect(s.site.annualHeatDemandMWh.value).toBe(500);
    expect(s.site.peakDemandKw.value).toBeNull();
    const a = withField(s, { group: 'alt', altId: 'x', key: 'lifetimeYears' }, { value: 20, source: 'user-estimate' });
    expect(a.alternatives).toHaveLength(1);
    expect(EngineeringInputs.safeParse(a).success).toBe(true);
    const a2 = withAlt(a, 'x', { boilerComponentId: 'b1' });
    expect(a2.alternatives[0]!.lifetimeYears.value).toBe(20);
    expect(a2.alternatives[0]!.boilerComponentId).toBe('b1');
    expect(inputsUseDemo(a2)).toBe(false);
    expect(inputsUseDemo(withField(a2, { group: 'econ', key: 'fuelPrice' }, { value: 1, source: 'demo' }))).toBe(true);
  });
  it('matches missing-input messages to fields', () => {
    expect(fieldId(matchMissingField('eng.missing.annualHeatDemandMWh', undefined, null)!)).toBe('site.annualHeatDemandMWh');
    expect(fieldId(matchMissingField('eng.missing.annualDemand', undefined, null)!)).toBe('site.annualHeatDemandMWh');
    expect(fieldId(matchMissingField('eng.missing.efficiency', undefined, 'a1')!)).toBe('alt.a1.seasonalEfficiencyPercent');
    expect(fieldId(matchMissingField('eng.missing.input', { field: 'fuelPrice' }, null)!)).toBe('econ.fuelPrice');
    expect(fieldId(matchMissingField('eng.missing.boilerAmbiguous', { count: 2 }, 'a1')!)).toBe('alt.a1.boiler');
    expect(fieldId(matchMissingField('eng.missing.nominalPower', undefined, 'a1')!)).toBe('alt.a1.boiler');
    // Every missing key the engine emits for inputs resolves to a field.
    for (const k of ['annualDemand', 'peakDemand', 'distributionLoss', 'discountRate', 'fuelEscalation', 'electricityEscalation', 'electricityPrice', 'fuelPrice', 'moisture', 'lhvDry', 'bulkDensity']) {
      expect(matchMissingField(`eng.missing.${k}`, undefined, null), k).not.toBeNull();
    }
    for (const k of ['efficiency', 'minOutput', 'electricalConsumption', 'purchase', 'installation', 'buildingMods', 'fuelFeedMods', 'maintenance', 'lifetime', 'boilerNone']) {
      expect(matchMissingField(`eng.missing.${k}`, undefined, 'a')?.group, k).toBe('alt');
    }
    expect(fieldId(matchMissingField('eng.missing.electricityEscalation', undefined, null)!)).toBe('econ.electricityEscalationPercentPerYear');
    expect(fieldId(matchMissingField('eng.missing.electricalConsumption', undefined, 'a')!)).toBe('alt.a.electricalConsumptionKw');
    expect(fieldId(matchMissingField('eng.missing.fuelEscalation', undefined, null)!)).toBe('econ.fuelEscalationPercentPerYear');
    expect(matchMissingField('eng.missing.somethingElse', undefined, null)).toBeNull();
  });
});

describe('chart maths', () => {
  it('nice ticks', () => {
    expect(niceTicks(0, 97, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(-30, 45, 4)).toContain(0);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
    const t = niceTicks(0, 1.1, 5);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(1.1);
  });
  it('linear, axis scale, tick decimals', () => {
    const f = linear(0, 10, 100, 0);
    expect(f(5)).toBe(50);
    expect(axisScale(2_500_000)).toEqual({ div: 1e3, suffix: 'k' });
    expect(axisScale(8_000_000)).toEqual({ div: 1e6, suffix: 'M' });
    expect(tickDecimals([0, 0.25, 0.5])).toBe(2);
    expect(tickDecimals([0, 2e6, 4e6], 1e6)).toBe(0);
  });
  it('cumulative discounted cost', () => {
    const row = (year: number, d: number) => ({ year, capexSek: 0, fuelSek: 0, electricitySek: 0, maintenanceSek: 0, residualSek: 0, netCostSek: d, discountFactor: 1, discountedNetCostSek: d, usefulHeatMWh: 0, discountedHeatMWh: 0 });
    expect(cumulativeDiscounted([row(0, 100), row(1, 10), row(2, 5)]).map((p) => p.value)).toEqual([100, 110, 115]);
  });
});
