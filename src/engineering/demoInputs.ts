/**
 * FICTIONAL engineering inputs for the demo project (source 'demo' everywhere). Not measured,
 * not quoted by any supplier. Boiler technical data and most costs come from the demo boiler
 * definitions; only values the definitions lack are given here.
 */
import { EngineeringInputs, type SourcedNumber } from './inputs';

const d = (value: number): SourcedNumber => ({ value, source: 'demo' });
const none: SourcedNumber = { value: null, source: 'unknown' };

export const DEMO_ALT_A_ID = 'demo-alt-a';
export const DEMO_ALT_B_ID = 'demo-alt-b';

export function demoEngineeringInputs(): EngineeringInputs {
  return EngineeringInputs.parse({
    site: {
      annualHeatDemandMWh: d(420),
      peakDemandKw: d(160),
      monthlyProfile: null, // fictional demo profile, flagged in results
      distributionLossPercent: d(5),
      supplyTempC: d(80),
      returnTempC: d(60),
    },
    economics: {
      discountRatePercent: d(4),
      fuelEscalationPercentPerYear: d(2),
      electricityEscalationPercentPerYear: d(1),
      electricityPriceSekPerKWh: d(1.5),
      fuelPriceBasis: 'perMWhFuel',
      fuelPrice: d(250),
      baselineAlternativeId: DEMO_ALT_A_ID,
    },
    // Only used when the project does not have exactly one storage room.
    fuelFallback: { moisturePercentWetBasis: d(35), lhvDryKwhPerKg: d(5.3), bulkDensityKgPerM3: d(250) },
    alternatives: [
      {
        // Alt A: 150 kW boiler fed by a screw conveyor from the storage.
        alternativeId: DEMO_ALT_A_ID,
        boilerComponentId: null,
        seasonalEfficiencyPercent: none, // from definition
        minOutputKw: none, // from definition
        electricalConsumptionKw: d(2.5),
        maxOperatingHoursPerYear: none,
        purchaseSek: none, // from definition
        installationSek: none, // from definition
        buildingModsSek: d(150000),
        fuelFeedModsSek: d(210000), // conveyor 145k + install 35k + adaption 30k (fictional)
        maintenanceSekPerYear: d(25000),
        lifetimeYears: d(20),
        residualValueSek: d(0),
      },
      {
        // Alt B: 200 kW boiler rotated 90°, direct fuel feed, larger building changes.
        alternativeId: DEMO_ALT_B_ID,
        boilerComponentId: null,
        seasonalEfficiencyPercent: none,
        minOutputKw: none,
        electricalConsumptionKw: d(3),
        maxOperatingHoursPerYear: none,
        purchaseSek: none,
        installationSek: d(260000), // definition has no installation cost
        buildingModsSek: d(320000),
        fuelFeedModsSek: d(90000),
        maintenanceSekPerYear: d(28000),
        lifetimeYears: d(20),
        residualValueSek: d(0),
      },
    ],
  });
}
