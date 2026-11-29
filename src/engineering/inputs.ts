/**
 * Engineering/economic inputs stored in `project.analysis.engineering` (the schema keeps
 * `analysis` free-form, so no project migration is needed; this module validates on read).
 * Every number that is not a physical constant carries its source, so missing or fictional
 * data is never presented as manufacturer data.
 */
import { z } from 'zod';

export const ENGINEERING_KEY = 'engineering';
export const ENGINEERING_INPUTS_VERSION = 1;

export const ValueSource = z.enum(['manufacturer', 'user-estimate', 'demo', 'unknown']);
export type ValueSource = z.infer<typeof ValueSource>;

/** A number with provenance; `value: null` = not provided (results report it as missing). */
export const SourcedNumber = z.object({
  value: z.number().nullable(),
  source: ValueSource.default('unknown'),
});
export type SourcedNumber = z.infer<typeof SourcedNumber>;

const sn = (value: number | null = null, source: ValueSource = 'unknown') => SourcedNumber.default({ value, source });

export const SiteInputs = z.object({
  annualHeatDemandMWh: sn(),
  peakDemandKw: sn(),
  /** 12 monthly fractions (normalised on use); null = fictional demo profile, flagged in results. */
  monthlyProfile: z.array(z.number().nonnegative()).length(12).nullable().default(null),
  distributionLossPercent: sn(),
  supplyTempC: sn(),
  returnTempC: sn(),
});

export const EconomicInputs = z.object({
  discountRatePercent: sn(),
  fuelEscalationPercentPerYear: sn(),
  electricityEscalationPercentPerYear: sn(),
  electricityPriceSekPerKWh: sn(),
  /** Fuel price either per MWh fuel energy or per m³ loose volume. */
  fuelPriceBasis: z.enum(['perMWhFuel', 'perM3Loose']).default('perMWhFuel'),
  fuelPrice: sn(),
  /** Alternative used as payback baseline; null = none. */
  baselineAlternativeId: z.string().nullable().default(null),
});

/**
 * Per design alternative. Boiler technical values default to the boiler component's definition
 * parameters (nominalPowerKw, minPowerKw, efficiencyPct); a non-null override here wins.
 */
export const AlternativeInputs = z.object({
  alternativeId: z.string(),
  /** Component id of the boiler in this alternative; null = auto (the single proposed component with nominalPowerKw). */
  boilerComponentId: z.string().nullable().default(null),
  seasonalEfficiencyPercent: sn(),
  minOutputKw: sn(),
  electricalConsumptionKw: sn(),
  maxOperatingHoursPerYear: sn(),
  /** Overrides of the definition costs (purchaseCostSek / installationCostSek). */
  purchaseSek: sn(),
  installationSek: sn(),
  buildingModsSek: sn(),
  fuelFeedModsSek: sn(),
  maintenanceSekPerYear: sn(),
  lifetimeYears: sn(),
  residualValueSek: sn(),
});
export type AlternativeInputs = z.infer<typeof AlternativeInputs>;

export const EngineeringInputs = z.object({
  version: z.literal(ENGINEERING_INPUTS_VERSION).default(ENGINEERING_INPUTS_VERSION),
  site: SiteInputs.default(SiteInputs.parse({})),
  economics: EconomicInputs.default(EconomicInputs.parse({})),
  /**
   * Fuel properties come from the storage room's StorageConfig.fuel when exactly one storage
   * room exists; this fallback is used otherwise.
   */
  fuelFallback: z.object({
    moisturePercentWetBasis: sn(),
    lhvDryKwhPerKg: sn(),
    bulkDensityKgPerM3: sn(),
  }).default({ moisturePercentWetBasis: { value: null, source: 'unknown' }, lhvDryKwhPerKg: { value: null, source: 'unknown' }, bulkDensityKgPerM3: { value: null, source: 'unknown' } }),
  alternatives: z.array(AlternativeInputs).default([]),
});
export type EngineeringInputs = z.infer<typeof EngineeringInputs>;
export type SiteInputs = z.infer<typeof SiteInputs>;
export type EconomicInputs = z.infer<typeof EconomicInputs>;

/** Read (and default) the inputs from a project's free-form analysis record. Invalid data -> defaults + error flag. */
export function readEngineeringInputs(analysis: Record<string, unknown>): { inputs: EngineeringInputs; invalid: boolean } {
  const raw = analysis[ENGINEERING_KEY];
  const parsed = EngineeringInputs.safeParse(raw ?? {});
  return parsed.success ? { inputs: parsed.data, invalid: false } : { inputs: EngineeringInputs.parse({}), invalid: true };
}
