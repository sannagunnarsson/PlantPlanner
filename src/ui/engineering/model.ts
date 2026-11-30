/**
 * Pure helpers for the energy/economics workspace: field catalogue, text <-> SourcedNumber
 * mapping, definition fallbacks, boiler candidates and missing-input -> field matching.
 * No React or store imports.
 */
import type { Project } from '@/domain/schema';
import { IMPLICIT_ALTERNATIVE_ID, type ResolvedValue } from '@/engineering/compare';
import { AlternativeInputs, type EngineeringInputs, type SourcedNumber, type ValueSource } from '@/engineering/inputs';

export type SiteKey = 'annualHeatDemandMWh' | 'peakDemandKw' | 'distributionLossPercent' | 'supplyTempC' | 'returnTempC';
export type EconKey = 'discountRatePercent' | 'fuelEscalationPercentPerYear' | 'electricityEscalationPercentPerYear' | 'electricityPriceSekPerKWh' | 'fuelPrice';
export type FuelKey = 'moisturePercentWetBasis' | 'lhvDryKwhPerKg' | 'bulkDensityKgPerM3';
export type AltKey =
  | 'seasonalEfficiencyPercent' | 'minOutputKw' | 'electricalConsumptionKw' | 'maxOperatingHoursPerYear'
  | 'purchaseSek' | 'installationSek' | 'buildingModsSek' | 'fuelFeedModsSek' | 'maintenanceSekPerYear'
  | 'lifetimeYears' | 'residualValueSek';

export interface FieldDef<K extends string> {
  key: K;
  /** i18n key of the label. */
  label: string;
  unit: string;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Not required by the calculation (empty = not used, not 'missing'). */
  optional?: boolean;
}

export const SITE_FIELDS: FieldDef<SiteKey>[] = [
  { key: 'annualHeatDemandMWh', label: 'eng.label.annualDemand', unit: 'MWh', min: 0 },
  { key: 'peakDemandKw', label: 'eng.label.peakDemand', unit: 'kW', min: 0 },
  { key: 'distributionLossPercent', label: 'eng.label.distributionLoss', unit: '%', min: 0, max: 99 },
  { key: 'supplyTempC', label: 'econ.f.supplyTemp', unit: '°C', optional: true },
  { key: 'returnTempC', label: 'econ.f.returnTemp', unit: '°C', optional: true },
];

export const ECON_FIELDS: FieldDef<EconKey>[] = [
  { key: 'discountRatePercent', label: 'econ.f.discountRate', unit: '%', min: 0, max: 100 },
  { key: 'fuelEscalationPercentPerYear', label: 'econ.f.fuelEscalation', unit: 'econ.unit.pctYear' },
  { key: 'electricityEscalationPercentPerYear', label: 'econ.f.elEscalation', unit: 'econ.unit.pctYear' },
  { key: 'electricityPriceSekPerKWh', label: 'econ.f.elPrice', unit: 'econ.unit.sekPerKWh', min: 0 },
  { key: 'fuelPrice', label: 'econ.f.fuelPrice', unit: '', min: 0 },
];

export const FUEL_FIELDS: FieldDef<FuelKey>[] = [
  { key: 'moisturePercentWetBasis', label: 'eng.label.moisture', unit: '%', min: 0, max: 70 },
  { key: 'lhvDryKwhPerKg', label: 'eng.label.lhvDry', unit: 'econ.unit.kwhPerKgDry', min: 0 },
  { key: 'bulkDensityKgPerM3', label: 'eng.label.bulkDensity', unit: 'kg/m³', min: 0 },
];

export const ALT_FIELDS: FieldDef<AltKey>[] = [
  { key: 'seasonalEfficiencyPercent', label: 'econ.f.efficiency', unit: '%', min: 0, max: 100 },
  { key: 'minOutputKw', label: 'eng.label.boilerMin', unit: 'kW', min: 0 },
  { key: 'electricalConsumptionKw', label: 'econ.f.elConsumption', unit: 'kW', min: 0 },
  { key: 'maxOperatingHoursPerYear', label: 'econ.f.maxHours', unit: 'econ.unit.hYear', min: 0, max: 8760, optional: true },
  { key: 'purchaseSek', label: 'econ.f.purchase', unit: 'econ.unit.sek', min: 0 },
  { key: 'installationSek', label: 'econ.f.installation', unit: 'econ.unit.sek', min: 0 },
  { key: 'buildingModsSek', label: 'econ.f.buildingMods', unit: 'econ.unit.sek', min: 0 },
  { key: 'fuelFeedModsSek', label: 'econ.f.fuelFeedMods', unit: 'econ.unit.sek', min: 0 },
  { key: 'maintenanceSekPerYear', label: 'econ.f.maintenance', unit: 'econ.unit.sekYear', min: 0 },
  { key: 'lifetimeYears', label: 'econ.f.lifetime', unit: 'econ.unit.years', min: 1, max: 100, integer: true },
  { key: 'residualValueSek', label: 'econ.f.residual', unit: 'econ.unit.sek', min: 0 },
];

/* ---------- field ids (used for focus + missing-input links) ---------- */

export type FieldRef =
  | { group: 'site'; key: SiteKey }
  | { group: 'econ'; key: EconKey }
  | { group: 'fuel'; key: FuelKey }
  | { group: 'profile' }
  | { group: 'alt'; altId: string; key: AltKey | 'boiler' };

export function fieldId(r: FieldRef): string {
  if (r.group === 'alt') return `alt.${r.altId}.${r.key}`;
  if (r.group === 'profile') return 'site.monthlyProfile';
  return `${r.group}.${r.key}`;
}

/** Engine unit strings (English) -> econ.unit.* keys; other units are shown as they are. */
export const ENGINE_UNITS: Record<string, string> = {
  'SEK': 'econ.unit.sek', 'SEK/yr': 'econ.unit.sekYear', 'SEK/MWh': 'econ.unit.sekPerMWh', 'SEK/kWh': 'econ.unit.sekPerKWh',
  'SEK/m³': 'econ.unit.sekPerM3', 'yr': 'econ.unit.years', '%/yr': 'econ.unit.pctYear', 'h/yr': 'econ.unit.hYear',
};
export const unitKey = (u: string): string => ENGINE_UNITS[u] ?? u;

/* ---------- text <-> number ---------- */

/** Parse user text (Swedish or English decimals, spaces/thin spaces as grouping). '' -> null, junk -> NaN. */
export function parseNumberText(text: string): number | null {
  const s = text.replace(/[\s   ]/g, '').replace(/−/g, '-');
  if (s === '') return null;
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return Number.NaN;
  return Number(s.replace(',', '.'));
}

/** Decimals needed to show v without losing precision (0..4). */
export function decimalsFor(v: number): number {
  for (let d = 0; d < 4; d++) if (Math.abs(Math.round(v * 10 ** d) - v * 10 ** d) < 1e-6) return d;
  return 4;
}

export type ParseOutcome = { ok: true; value: SourcedNumber } | { ok: false; reason: 'invalid' | 'range' };

/**
 * Map an edited text to a SourcedNumber: empty -> missing (null, 'unknown'), a number -> the
 * user's own estimate ('user-estimate'). Values outside [min, max] or non-integers for integer
 * fields are rejected.
 */
export function textToSourced(text: string, f: Pick<FieldDef<string>, 'min' | 'max' | 'integer'>): ParseOutcome {
  const n = parseNumberText(text);
  if (n === null) return { ok: true, value: { value: null, source: 'unknown' } };
  if (!Number.isFinite(n)) return { ok: false, reason: 'invalid' };
  if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max) || (f.integer && !Number.isInteger(n))) return { ok: false, reason: 'range' };
  return { ok: true, value: { value: n, source: 'user-estimate' } };
}

/* ---------- sources ---------- */

export type TagKind = 'demo' | 'estimate' | 'manufacturer' | 'missing' | 'unknown' | 'storage' | 'computed' | 'assumed' | 'optional';

/** Tag shown next to a value: what it is based on. A null value is always 'missing'. */
export function tagFor(source: ValueSource | 'definition' | 'storage' | 'computed', hasValue: boolean): TagKind {
  if (!hasValue) return 'missing';
  switch (source) {
    case 'demo': return 'demo';
    case 'user-estimate': return 'estimate';
    case 'manufacturer': return 'manufacturer';
    case 'storage': return 'storage';
    case 'computed': return 'computed';
    default: return 'unknown';
  }
}

export interface Fallback { value: number; source: ValueSource | 'definition' | 'storage' | 'computed'; assumed?: boolean }

/**
 * Values the calculation used for per-alternative fields the user left empty (boiler definition
 * parameters/costs, or the residual-value assumption). Taken from compareAlternatives' resolved
 * list so the UI shows exactly what the engine used.
 */
export function fallbacksFromResolved(resolved: ResolvedValue[], ai: AlternativeInputs): Partial<Record<AltKey, Fallback>> {
  const out: Partial<Record<AltKey, Fallback>> = {};
  const keys = new Set<string>(ALT_FIELDS.map((f) => f.key));
  for (const r of resolved) {
    if (!r.field || !keys.has(r.field) || r.value === null) continue;
    const k = r.field as AltKey;
    if (ai[k].value !== null) continue;
    out[k] = { value: r.value, source: r.source, ...(k === 'residualValueSek' && r.source === 'unknown' ? { assumed: true } : {}) };
  }
  return out;
}

export interface Shown { value: number | null; source: Fallback['source']; fromDefinition: boolean }

/** What a field shows: its own value, else the fallback (as placeholder), else missing. */
export function shownValue(sn: SourcedNumber, fb?: Fallback): Shown {
  if (sn.value !== null) return { value: sn.value, source: sn.source, fromDefinition: false };
  if (fb) return { value: fb.value, source: fb.source, fromDefinition: true };
  return { value: null, source: 'unknown', fromDefinition: false };
}

/** Alternatives the comparison runs over: the project's, or one implicit "whole project" entry. */
export function comparedAlternatives(project: Project): { id: string; name: string; nameKey?: string }[] {
  return project.alternatives.length
    ? project.alternatives.map((a) => ({ id: a.id, name: a.name }))
    : [{ id: IMPLICIT_ALTERNATIVE_ID, name: '', nameKey: 'eng.alt.wholeProject' }];
}

/* ---------- immutable input edits (pass to updateEngineeringInputs) ---------- */

export function altInputs(inputs: EngineeringInputs, altId: string): AlternativeInputs {
  return inputs.alternatives.find((a) => a.alternativeId === altId) ?? AlternativeInputs.parse({ alternativeId: altId });
}

export function withAlt(inputs: EngineeringInputs, altId: string, patch: Partial<AlternativeInputs>): EngineeringInputs {
  const cur = altInputs(inputs, altId);
  const next = { ...cur, ...patch, alternativeId: altId };
  const exists = inputs.alternatives.some((a) => a.alternativeId === altId);
  return { ...inputs, alternatives: exists ? inputs.alternatives.map((a) => (a.alternativeId === altId ? next : a)) : [...inputs.alternatives, next] };
}

export function withField(inputs: EngineeringInputs, r: FieldRef, value: SourcedNumber): EngineeringInputs {
  switch (r.group) {
    case 'site': return { ...inputs, site: { ...inputs.site, [r.key]: value } };
    case 'econ': return { ...inputs, economics: { ...inputs.economics, [r.key]: value } };
    case 'fuel': return { ...inputs, fuelFallback: { ...inputs.fuelFallback, [r.key]: value } };
    case 'alt': return r.key === 'boiler' ? inputs : withAlt(inputs, r.altId, { [r.key]: value });
    default: return inputs;
  }
}

/** True when any stored input is marked as demo data. */
export function inputsUseDemo(inputs: EngineeringInputs): boolean {
  const vals: SourcedNumber[] = [
    ...Object.values(inputs.site).filter((v): v is SourcedNumber => !!v && typeof v === 'object' && 'source' in v),
    ...Object.values(inputs.economics).filter((v): v is SourcedNumber => !!v && typeof v === 'object' && 'source' in v),
    ...Object.values(inputs.fuelFallback),
    ...inputs.alternatives.flatMap((a) => Object.values(a).filter((v): v is SourcedNumber => !!v && typeof v === 'object' && 'source' in v)),
  ];
  return vals.some((v) => v.value !== null && v.source === 'demo');
}

/* ---------- missing inputs -> field ---------- */

const UNIT_SUFFIX = /(PercentPerYear|PercentWetBasis|Percent|SekPerKWh|SekPerYear|Sek|MWh|Kw|KwhPerKg|KgPerM3|PerYear|Years|C)$/;

/** Extra names the engineering messages may use for a field. */
const ALIASES: Record<string, string[]> = {
  annualHeatDemandMWh: ['annualDemand'], seasonalEfficiencyPercent: ['efficiency'], minOutputKw: ['minPower', 'boilerMin'],
  electricalConsumptionKw: ['electricalConsumption', 'elConsumption'], maxOperatingHoursPerYear: ['maxHours', 'operatingHoursMax'],
  discountRatePercent: ['discount'], lhvDryKwhPerKg: ['lhvDry', 'lhv'], moisturePercentWetBasis: ['moisture'],
  bulkDensityKgPerM3: ['bulkDensity'], electricityPriceSekPerKWh: ['electricityPrice', 'elPrice'], lifetimeYears: ['lifetime'],
  distributionLossPercent: ['distributionLoss', 'loss'], residualValueSek: ['residual'], maintenanceSekPerYear: ['maintenance'],
  boiler: ['boiler', 'nominalPower'],
};

function stems(key: string): string[] {
  const s = [key.toLowerCase(), ...(ALIASES[key] ?? []).map((a) => a.toLowerCase())];
  const stripped = key.replace(UNIT_SUFFIX, '');
  if (stripped && stripped !== key) s.push(stripped.toLowerCase());
  return s;
}

/**
 * Best-effort link from a missing-input message (i18n key + vars) to an Indata field. Matches the
 * input field name (with or without its unit suffix) inside the key or a `field` var; the longest
 * match wins. Returns null when nothing matches (the message is still shown, without a link).
 */
export function matchMissingField(key: string, vars: Record<string, string | number> | undefined, altId: string | null): FieldRef | null {
  const hay = `${key} ${vars?.field ?? ''}`.toLowerCase();
  let best: { r: FieldRef; len: number } | null = null;
  const consider = (r: FieldRef, k: string) => {
    for (const st of stems(k)) if (st.length >= 4 && hay.includes(st) && (!best || st.length > best.len)) best = { r, len: st.length };
  };
  SITE_FIELDS.forEach((f) => consider({ group: 'site', key: f.key }, f.key));
  ECON_FIELDS.forEach((f) => consider({ group: 'econ', key: f.key }, f.key));
  FUEL_FIELDS.forEach((f) => consider({ group: 'fuel', key: f.key }, f.key));
  if (hay.includes('profile')) consider({ group: 'profile' }, 'monthlyProfile');
  if (altId) {
    ALT_FIELDS.forEach((f) => consider({ group: 'alt', altId, key: f.key }, f.key));
    consider({ group: 'alt', altId, key: 'boiler' }, 'boiler');
  }
  return (best as { r: FieldRef } | null)?.r ?? null;
}
