/**
 * Alternative comparison (Milestone 5): project + engineering inputs -> energy, fuel, storage
 * autonomy and lifecycle economics per design alternative. Pure TypeScript (no React/stores).
 *
 * Provenance rule (highest priority first):
 *  1. A non-null value in `project.analysis.engineering` (inputs) wins; its own `source` is kept.
 *  2. A numeric instance override (`ComponentElement.parameterOverrides`) -> 'user-estimate'.
 *  3. A numeric definition parameter keeps its own source ('manufacturer' | 'demo' |
 *     'user-estimate'); a parameter whose source is 'unknown' is reported as 'definition'.
 *  4. Definition costs (purchaseCostSek / installationCostSek) have no own source: 'demo' when the
 *     definition is `isDemo`, otherwise 'definition'.
 * Missing required values are reported in `missing` (i18n keys) and never replaced by defaults.
 * The only assumption: an unset residual value is taken as 0 SEK (source 'unknown', flagged).
 */
import type { ComponentDefinition, ComponentElement, Element, Project, RoomElement } from '@/domain/schema';
import { computeEconomics, sensitivity, type Alternative as EconAlternative, type AlternativeResult, type EconomicsResult, type EconomicsSettings, type FuelPrice, type SensitivityPoint } from './economics';
import { computeEnergy, type EnergyResult } from './energy';
import { computeFuel, type FuelInput, type FuelResult } from './fuel';
import { AlternativeInputs, readEngineeringInputs, type SourcedNumber, type ValueSource } from './inputs';
import { computeStorage } from './storage';
import type { TraceStep } from './types';

export type ResolvedSource = ValueSource | 'definition' | 'storage' | 'computed';

/** One resolved input value with where it came from (for the input/trace tables). */
export interface ResolvedValue {
  /** i18n key of the field label. */
  labelKey: string;
  value: number | null;
  unit: string;
  source: ResolvedSource;
  /** Input field name (e.g. 'seasonalEfficiencyPercent'), for mapping to editors. */
  field?: string;
}

export interface MissingEntry { key: string; vars?: Record<string, string | number> }

export interface AlternativeComparison {
  alternativeId: string;
  name: string;
  /** i18n key for the name when the alternative is implicit (no project alternatives); name is '' then. */
  nameKey?: string;
  /** Boiler component used (null when none could be resolved). */
  boilerComponentId: string | null;
  boilerName: string | null;
  /** Values actually used, with provenance. */
  resolved: ResolvedValue[];
  /** i18n keys (+vars) of missing/invalid inputs that prevent a result. */
  missing: MissingEntry[];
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
  /** This alternative's row of the combined economics (null when not complete). */
  economics: AlternativeResult | null;
  trace: TraceStep[];
  limitations: string[];
}

export interface ComparisonResult {
  fuel: FuelResult | null;
  /** Where fuel properties came from. */
  fuelSource: 'storage' | 'fallback' | 'missing';
  /** The storage room used for fuel + autonomy (null unless exactly one storage room exists). */
  storageRoomId: string | null;
  /** Project-level values used (fuel, site, economics), with provenance. */
  resolved: ResolvedValue[];
  alternatives: AlternativeComparison[];
  /** Combined economics over every alternative that has complete inputs (null if none). */
  economics: EconomicsResult | null;
  /** Project-level missing inputs (site, economics, fuel). */
  missing: MissingEntry[];
  /** True when the site demand profile is the fictional demo profile. */
  usingDemoProfile: boolean;
  limitations: string[];
}

export const SENSITIVITY_STEPS_PERCENT = [-20, -10, 10, 20];

/** Id used for the single implicit comparison when the project has no alternatives. */
export const IMPLICIT_ALTERNATIVE_ID = '__project__';

export interface BoilerCandidate {
  componentId: string;
  /** Instance name, falling back to the definition name. */
  name: string;
  definitionId: string;
  definitionName: string;
  nominalPowerKw: number;
  nominalPowerSource: ResolvedSource;
  isDemo: boolean;
}

// ---------------------------------------------------------------------------------------------
// Helpers

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const inAlternative = (el: Element, altId: string | null): boolean =>
  altId === null || el.alternativeIds.length === 0 || el.alternativeIds.includes(altId);

const memberId = (project: Project, alternativeId: string | null): string | null =>
  alternativeId === null || alternativeId === IMPLICIT_ALTERNATIVE_ID || project.alternatives.length === 0 ? null : alternativeId;

/** Parameter of a component: instance override, then definition parameter (see provenance rule). */
function componentParam(c: ComponentElement, d: ComponentDefinition, key: string): { value: number; source: ResolvedSource } | null {
  const o = num(c.parameterOverrides[key]);
  if (o !== null) return { value: o, source: 'user-estimate' };
  const p = d.parameters[key];
  const v = num(p?.value);
  if (v === null || !p) return null;
  return { value: v, source: p.source === 'unknown' ? 'definition' : p.source };
}

const costSource = (d: ComponentDefinition): ResolvedSource => (d.isDemo ? 'demo' : 'definition');

const componentName = (c: ComponentElement, d: ComponentDefinition | undefined): string => c.name || d?.name || c.id;

/** Proposed components in the alternative whose definition (or instance) has a numeric nominalPowerKw. */
export function resolveBoilerCandidates(project: Project, alternativeId: string | null): BoilerCandidate[] {
  const alt = memberId(project, alternativeId);
  const out: BoilerCandidate[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type !== 'component' || el.phase !== 'proposed' || !inAlternative(el, alt)) continue;
    const d = project.componentDefinitions[el.definitionId];
    if (!d) continue;
    const p = componentParam(el, d, 'nominalPowerKw');
    if (!p) continue;
    out.push({
      componentId: el.id, name: componentName(el, d), definitionId: d.id, definitionName: d.name,
      nominalPowerKw: p.value, nominalPowerSource: p.source, isDemo: d.isDemo,
    });
  }
  return out.sort((a, b) => a.componentId.localeCompare(b.componentId));
}

/** Storage rooms that count for fuel/autonomy (roomKind 'storage' with config, not demolished). */
export function storageRooms(project: Project): RoomElement[] {
  return Object.values(project.elements).filter(
    (e): e is RoomElement => e.type === 'room' && e.roomKind === 'storage' && !!e.storage && e.phase !== 'demolish',
  );
}

/** Polygon area (mm²), shoelace, absolute. */
function polygonAreaMm2(poly: { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

class Collector {
  resolved: ResolvedValue[] = [];
  missing: MissingEntry[] = [];
  /** Required sourced input; null -> missing. */
  req(sn: SourcedNumber, field: string, labelKey: string, unit: string, missingKey: string): number | null {
    if (sn.value === null || !Number.isFinite(sn.value)) { this.missing.push({ key: missingKey }); return null; }
    this.resolved.push({ labelKey, value: sn.value, unit, source: sn.source, field });
    return sn.value;
  }
  /** Optional sourced input; null -> undefined, not reported. */
  opt(sn: SourcedNumber, field: string, labelKey: string, unit: string): number | undefined {
    if (sn.value === null || !Number.isFinite(sn.value)) return undefined;
    this.resolved.push({ labelKey, value: sn.value, unit, source: sn.source, field });
    return sn.value;
  }
  /** Input override, else fallback (definition), else missing. */
  pick(sn: SourcedNumber, fallback: { value: number; source: ResolvedSource } | null, field: string, labelKey: string, unit: string, missingKey: string): number | null {
    if (sn.value !== null && Number.isFinite(sn.value)) return this.req(sn, field, labelKey, unit, missingKey);
    if (fallback) { this.resolved.push({ labelKey, value: fallback.value, unit, source: fallback.source, field }); return fallback.value; }
    this.missing.push({ key: missingKey });
    return null;
  }
}

// ---------------------------------------------------------------------------------------------

export function compareAlternatives(project: Project): ComparisonResult {
  const { inputs, invalid } = readEngineeringInputs(project.analysis as Record<string, unknown>);
  const pc = new Collector();
  const limitations = new Set<string>();
  if (invalid) pc.missing.push({ key: 'eng.missing.inputsInvalid' });

  // --- Fuel ---------------------------------------------------------------------------------
  const rooms = storageRooms(project);
  const storageRoom = rooms.length === 1 ? rooms[0]! : null;
  let fuelSource: ComparisonResult['fuelSource'] = 'missing';
  let fuelInput: FuelInput | null = null;
  if (storageRoom) {
    const f = storageRoom.storage!.fuel;
    fuelSource = 'storage';
    fuelInput = { moisturePercentWetBasis: f.moisturePercentWetBasis, lhvDryKwhPerKg: f.lhvDryKwhPerKg, bulkDensityKgPerM3: f.bulkDensityKgPerM3 };
    pc.resolved.push(
      { labelKey: 'eng.label.moisture', value: f.moisturePercentWetBasis, unit: '%', source: 'storage', field: 'moisturePercentWetBasis' },
      { labelKey: 'eng.label.lhvDry', value: f.lhvDryKwhPerKg, unit: 'kWh/kg', source: 'storage', field: 'lhvDryKwhPerKg' },
      { labelKey: 'eng.label.bulkDensity', value: f.bulkDensityKgPerM3, unit: 'kg/m³', source: 'storage', field: 'bulkDensityKgPerM3' },
    );
  } else {
    const fb = inputs.fuelFallback;
    const fc = new Collector();
    const m = fc.req(fb.moisturePercentWetBasis, 'moisturePercentWetBasis', 'eng.label.moisture', '%', 'eng.missing.moisture');
    const l = fc.req(fb.lhvDryKwhPerKg, 'lhvDryKwhPerKg', 'eng.label.lhvDry', 'kWh/kg', 'eng.missing.lhvDry');
    const b = fc.req(fb.bulkDensityKgPerM3, 'bulkDensityKgPerM3', 'eng.label.bulkDensity', 'kg/m³', 'eng.missing.bulkDensity');
    pc.resolved.push(...fc.resolved);
    if (m !== null && l !== null && b !== null) {
      fuelSource = 'fallback';
      fuelInput = { moisturePercentWetBasis: m, lhvDryKwhPerKg: l, bulkDensityKgPerM3: b };
    } else {
      if (rooms.length > 1) pc.missing.push({ key: 'eng.missing.multipleStorageRooms', vars: { count: rooms.length } });
      else pc.missing.push({ key: 'eng.missing.fuel' });
      pc.missing.push(...fc.missing);
    }
  }
  let fuel: FuelResult | null = null;
  if (fuelInput) {
    const fr = computeFuel(fuelInput);
    if (fr.ok) { fuel = fr.result; fr.result.limitations.forEach((k) => limitations.add(k)); }
    else pc.missing.push(...fr.errors.map((key) => ({ key })));
  }

  // --- Site ---------------------------------------------------------------------------------
  const site = inputs.site;
  const demand = pc.req(site.annualHeatDemandMWh, 'annualHeatDemandMWh', 'eng.label.annualDemand', 'MWh', 'eng.missing.annualDemand');
  const peak = pc.req(site.peakDemandKw, 'peakDemandKw', 'eng.label.peakDemand', 'kW', 'eng.missing.peakDemand');
  const loss = pc.req(site.distributionLossPercent, 'distributionLossPercent', 'eng.label.distributionLoss', '%', 'eng.missing.distributionLoss');
  const supply = pc.opt(site.supplyTempC, 'supplyTempC', 'eng.label.supplyTemp', '°C');
  const ret = pc.opt(site.returnTempC, 'returnTempC', 'eng.label.returnTemp', '°C');
  const usingDemoProfile = site.monthlyProfile === null;
  if (usingDemoProfile) limitations.add('eng.lim.energyDemoProfile');

  // --- Economics settings ---------------------------------------------------------------------
  const ec = inputs.economics;
  const discount = pc.req(ec.discountRatePercent, 'discountRatePercent', 'eng.label.discountRate', '%', 'eng.missing.discountRate');
  const fuelEsc = pc.req(ec.fuelEscalationPercentPerYear, 'fuelEscalationPercentPerYear', 'eng.label.fuelEscalation', '%/yr', 'eng.missing.fuelEscalation');
  const elEsc = pc.req(ec.electricityEscalationPercentPerYear, 'electricityEscalationPercentPerYear', 'eng.label.electricityEscalation', '%/yr', 'eng.missing.electricityEscalation');
  const elPrice = pc.req(ec.electricityPriceSekPerKWh, 'electricityPriceSekPerKWh', 'eng.label.electricityPrice', 'SEK/kWh', 'eng.missing.electricityPrice');
  const fuelPriceVal = pc.req(ec.fuelPrice, 'fuelPrice', ec.fuelPriceBasis === 'perMWhFuel' ? 'eng.label.fuelPricePerMWh' : 'eng.label.fuelPricePerM3',
    ec.fuelPriceBasis === 'perMWhFuel' ? 'SEK/MWh' : 'SEK/m³', 'eng.missing.fuelPrice');
  const settings: EconomicsSettings | null = discount !== null && fuelEsc !== null && elEsc !== null
    ? { discountRatePercent: discount, fuelEscalationPercentPerYear: fuelEsc, electricityEscalationPercentPerYear: elEsc }
    : null;
  const fuelPrice: FuelPrice | null = fuelPriceVal === null ? null
    : ec.fuelPriceBasis === 'perMWhFuel' ? { basis: 'perMWhFuel', sekPerMWh: fuelPriceVal } : { basis: 'perM3Loose', sekPerM3: fuelPriceVal };

  // --- Alternatives ---------------------------------------------------------------------------
  const altList: { id: string; name: string; nameKey?: string; member: string | null }[] = project.alternatives.length
    ? project.alternatives.map((a) => ({ id: a.id, name: a.name, member: a.id }))
    : [{ id: IMPLICIT_ALTERNATIVE_ID, name: '', nameKey: 'eng.alt.wholeProject', member: null }];

  const econInputs: EconAlternative[] = [];
  const comparisons: AlternativeComparison[] = altList.map((alt) => {
    const ai = inputs.alternatives.find((x) => x.alternativeId === alt.id) ?? AlternativeInputs.parse({ alternativeId: alt.id });
    const c = new Collector();
    const altLims = new Set<string>();
    const trace: TraceStep[] = [];

    // Boiler
    let boiler: { el: ComponentElement; def: ComponentDefinition } | null = null;
    if (ai.boilerComponentId) {
      const el = project.elements[ai.boilerComponentId];
      const def = el?.type === 'component' ? project.componentDefinitions[el.definitionId] : undefined;
      if (el?.type === 'component' && def && el.phase !== 'demolish' && inAlternative(el, alt.member)) boiler = { el, def };
      else c.missing.push({ key: 'eng.missing.boilerNotFound' });
    } else {
      const cands = resolveBoilerCandidates(project, alt.member);
      if (cands.length === 0) c.missing.push({ key: 'eng.missing.boilerNone' });
      else if (cands.length > 1) c.missing.push({ key: 'eng.missing.boilerAmbiguous', vars: { count: cands.length } });
      else {
        const el = project.elements[cands[0]!.componentId] as ComponentElement;
        boiler = { el, def: project.componentDefinitions[el.definitionId]! };
      }
    }
    const bp = (key: string) => (boiler ? componentParam(boiler.el, boiler.def, key) : null);
    const bcost = (v: number | null | undefined) => (boiler && v !== null && v !== undefined ? { value: v, source: costSource(boiler.def) } : null);

    let nominal: number | null = null;
    if (boiler) {
      const p = bp('nominalPowerKw');
      if (p) { c.resolved.push({ labelKey: 'eng.label.boilerNominal', value: p.value, unit: 'kW', source: p.source, field: 'nominalPowerKw' }); nominal = p.value; }
      else c.missing.push({ key: 'eng.missing.nominalPower' });
    }
    // Boiler-dependent values are only resolved/reported once a boiler is known.
    const pickB = (sn: SourcedNumber, key: string | null, field: string, label: string, unit: string, miss: string, fallback?: { value: number; source: ResolvedSource } | null) =>
      boiler || (sn.value !== null) ? c.pick(sn, fallback !== undefined ? fallback : key ? bp(key) : null, field, label, unit, miss) : null;
    const eff = pickB(ai.seasonalEfficiencyPercent, 'efficiencyPct', 'seasonalEfficiencyPercent', 'eng.label.efficiency', '%', 'eng.missing.efficiency');
    const minOut = pickB(ai.minOutputKw, 'minPowerKw', 'minOutputKw', 'eng.label.boilerMin', 'kW', 'eng.missing.minOutput');
    const elec = pickB(ai.electricalConsumptionKw, 'electricalConsumptionKw', 'electricalConsumptionKw', 'eng.label.electricalConsumption', 'kW', 'eng.missing.electricalConsumption');
    const purchase = pickB(ai.purchaseSek, null, 'purchaseSek', 'eng.label.purchase', 'SEK', 'eng.missing.purchase', bcost(boiler?.def.purchaseCostSek));
    const install = pickB(ai.installationSek, null, 'installationSek', 'eng.label.installation', 'SEK', 'eng.missing.installation', bcost(boiler?.def.installationCostSek));
    const maxHours = c.opt(ai.maxOperatingHoursPerYear, 'maxOperatingHoursPerYear', 'eng.label.maxOperatingHours', 'h/yr');
    const building = c.req(ai.buildingModsSek, 'buildingModsSek', 'eng.label.buildingMods', 'SEK', 'eng.missing.buildingMods');
    const feed = c.req(ai.fuelFeedModsSek, 'fuelFeedModsSek', 'eng.label.fuelFeedMods', 'SEK', 'eng.missing.fuelFeedMods');
    const maint = c.req(ai.maintenanceSekPerYear, 'maintenanceSekPerYear', 'eng.label.maintenance', 'SEK/yr', 'eng.missing.maintenance');
    const life = c.req(ai.lifetimeYears, 'lifetimeYears', 'eng.label.lifetime', 'yr', 'eng.missing.lifetime');
    let residual = c.opt(ai.residualValueSek, 'residualValueSek', 'eng.label.residual', 'SEK');
    if (residual === undefined) {
      residual = 0;
      c.resolved.push({ labelKey: 'eng.label.residual', value: 0, unit: 'SEK', source: 'unknown', field: 'residualValueSek' });
      altLims.add('eng.lim.residualAssumedZero');
    }

    // Moisture vs boiler limit (informational).
    const moistMax = bp('fuelMoistureMaxPct');
    if (fuel && moistMax && fuel.moisturePercentWetBasis.value > moistMax.value) altLims.add('eng.lim.moistureAboveBoilerMax');

    // Energy
    let energy: EnergyResult | null = null;
    if (boiler && fuel && demand !== null && peak !== null && loss !== null && nominal !== null && eff !== null && minOut !== null && elec !== null) {
      const er = computeEnergy({
        annualHeatDemandMWh: demand, peakDemandKw: peak, distributionLossPercent: loss,
        ...(site.monthlyProfile ? { monthlyProfile: site.monthlyProfile } : {}),
        boilerNominalKw: nominal, boilerMinOutputKw: minOut, seasonalEfficiencyPercent: eff, electricalConsumptionKw: elec,
        ...(maxHours !== undefined ? { maxOperatingHoursPerYear: maxHours } : {}),
        lhvArKwhPerKg: fuel.lhvArKwhPerKg.value, bulkDensityKgPerM3: fuel.bulkDensityKgPerM3.value,
        ...(supply !== undefined && ret !== undefined ? { supplyTempC: supply, returnTempC: ret } : {}),
      });
      if (er.ok) { energy = er.result; trace.push(...er.result.trace); er.result.limitations.forEach((k) => altLims.add(k)); }
      else c.missing.push(...er.errors.map((key) => ({ key })));
    }

    // Storage autonomy with this boiler
    let storage: AlternativeComparison['storage'] = null;
    if (energy && storageRoom && fuel && nominal !== null && eff !== null) {
      const s = storageRoom.storage!;
      const nominalFuelKw = nominal / (eff / 100);
      const opH = energy.estimatedOperatingHoursH;
      const avgFuelKw = opH > 0 ? (energy.annualFuelEnergyMWh * 1000) / opH : NaN;
      if (Number.isFinite(avgFuelKw) && avgFuelKw > 0) {
        const sr = computeStorage({
          areaM2: polygonAreaMm2(storageRoom.outline) / 1e6, fillingHeightM: s.usableFillingHeightMm / 1000, fillFactor: s.fillFactor,
          bulkDensityKgPerM3: fuel.bulkDensityKgPerM3.value, lhvArKwhPerKg: fuel.lhvArKwhPerKg.value,
          averageFuelPowerKw: avgFuelKw, peakFuelPowerKw: nominalFuelKw, deadVolumeM3: s.deadVolumeM3,
          extraction: { pushFloor: s.features.pushFloor, screws: s.features.screws, agitator: s.features.agitator },
        });
        if (sr.ok) {
          storage = {
            autonomyAtNominalH: sr.result.autonomyAtPeakH.value, autonomyAtAverageH: sr.result.autonomyAtAverageH.value,
            usableEnergyMWh: sr.result.storedEnergyMWh.value, nominalFuelPowerKw: nominalFuelKw, averageFuelPowerKw: avgFuelKw,
          };
          trace.push(
            { label: 'eng.trace.nominalFuelPower', formula: 'P_nom / η', value: nominalFuelKw, unit: 'kW' },
            { label: 'eng.trace.averageFuelPower', formula: 'E_fuel·1000 / h_op', value: avgFuelKw, unit: 'kW' },
            { label: 'eng.trace.storedEnergy', formula: 'V_usable·ρ_bulk·LHV_ar / 1000', value: sr.result.storedEnergyMWh.value, unit: 'MWh' },
            { label: 'eng.trace.autonomyNominal', formula: 'E / P_fuel,nom', value: storage.autonomyAtNominalH, unit: 'h' },
            { label: 'eng.trace.autonomyAvg', formula: 'E / P_fuel,avg', value: storage.autonomyAtAverageH, unit: 'h' },
          );
          sr.result.limitations.forEach((k) => altLims.add(k));
        }
      } else altLims.add('eng.lim.storageNoAverage');
    } else if (energy && !storageRoom) altLims.add('eng.lim.storageNoRoom');

    // Economics input
    let econ: EconAlternative | null = null;
    if (energy && settings && fuelPrice && elPrice !== null && purchase !== null && install !== null && building !== null && feed !== null && maint !== null && life !== null) {
      econ = {
        id: alt.id, name: alt.name || alt.nameKey || alt.id,
        purchaseSek: purchase, installationSek: install, buildingModsSek: building, fuelFeedModsSek: feed,
        annualUsefulHeatMWh: energy.annualUsefulOutputMWh, annualFuelEnergyMWh: energy.annualFuelEnergyMWh,
        annualFuelVolumeM3Loose: energy.annualFuelVolumeM3Loose, annualElectricityKWh: energy.annualElectricityKWh,
        fuelPrice, electricityPriceSekPerKWh: elPrice, maintenanceSekPerYear: maint, lifetimeYears: life, residualValueSek: residual,
      };
    }
    let sens: SensitivityPoint[] | null = null;
    if (econ && settings) {
      const sr = sensitivity(econ, settings, SENSITIVITY_STEPS_PERCENT);
      if (sr.ok) { sens = sr.result; econInputs.push(econ); }
      else c.missing.push(...sr.errors.map((key) => ({ key })));
    }

    if (c.resolved.some((r) => r.source === 'demo') || boiler?.def.isDemo) altLims.add('eng.lim.demoData');

    return {
      alternativeId: alt.id, name: alt.name, ...(alt.nameKey ? { nameKey: alt.nameKey } : {}),
      boilerComponentId: boiler?.el.id ?? null, boilerName: boiler ? componentName(boiler.el, boiler.def) : null,
      resolved: c.resolved, missing: dedupe(c.missing), energy, storage, sensitivity: sens, economics: null,
      trace, limitations: [...altLims],
    };
  });

  // --- Combined economics -----------------------------------------------------------------------
  let economics: EconomicsResult | null = null;
  if (settings && econInputs.length) {
    let baselineId: string | undefined;
    const b = ec.baselineAlternativeId;
    if (b !== null) {
      if (!altList.some((a) => a.id === b)) pc.missing.push({ key: 'eng.err.baselineMissing' });
      else if (!econInputs.some((a) => a.id === b)) pc.missing.push({ key: 'eng.missing.baselineIncomplete' });
      else baselineId = b;
    }
    const er = computeEconomics(econInputs, { ...settings, ...(baselineId ? { baselineId } : {}) });
    if (er.ok) {
      economics = er.result;
      for (const cmp of comparisons) {
        const row = er.result.alternatives.find((r) => r.id === cmp.alternativeId) ?? null;
        cmp.economics = row;
        if (row) { cmp.trace.push(...row.trace); row.limitations.forEach((k) => { if (!cmp.limitations.includes(k)) cmp.limitations.push(k); }); }
      }
    } else pc.missing.push(...er.errors.map((key) => ({ key })));
  }

  if (project.isDemo || pc.resolved.some((r) => r.source === 'demo') || comparisons.some((c) => c.limitations.includes('eng.lim.demoData'))) {
    limitations.add('eng.lim.demoData');
  }

  return {
    fuel, fuelSource, storageRoomId: storageRoom?.id ?? null, resolved: pc.resolved,
    alternatives: comparisons, economics, missing: dedupe(pc.missing), usingDemoProfile, limitations: [...limitations],
  };
}

function dedupe(m: MissingEntry[]): MissingEntry[] {
  const seen = new Set<string>();
  return m.filter((x) => { const k = x.key + JSON.stringify(x.vars ?? {}); if (seen.has(k)) return false; seen.add(k); return true; });
}
