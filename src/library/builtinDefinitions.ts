/**
 * Built-in FICTIONAL demo component definitions.
 *
 * Every dimension, parameter, port and cost below is invented for demonstration only and
 * must never be read as manufacturer data. All definitions carry isDemo: true, the
 * manufacturer "Demo (fiktiv)" and parameter source 'demo'. Values we do not know are
 * null with source 'unknown' rather than guessed.
 *
 * Local frame (see schema.ts): origin = footprint centre, z = 0 at base, mm.
 */
import type { z } from 'zod';
import {
  ComponentDefinition,
  PortDef,
  ZoneDef,
  type SourcedValue,
  type Vec2,
  type Vec3,
} from '@/domain/schema';

type DefInput = z.input<typeof ComponentDefinition>;
type PortInput = z.input<typeof PortDef>;
type ZoneInput = z.input<typeof ZoneDef>;

const MANUFACTURER = 'Demo (fiktiv)';
const DEMO_NOTE = 'Fiktiv demodefinition. Fiktiva demovärden, ingen koppling till verklig produkt.';
const COST_NOTE = 'Fiktiva demovärden för kostnad.';

function v3(x: number, y: number, h: number): Vec3 {
  return { x, y, z: h };
}

function v2(x: number, y: number): Vec2 {
  return { x, y };
}

function demo(value: number | string, unit = ''): SourcedValue {
  return { value, unit, source: 'demo' };
}

function unknownValue(unit = ''): SourcedValue {
  return { value: null, unit, source: 'unknown' };
}

function zone(
  id: string,
  name: string,
  kind: ZoneInput['kind'],
  center: Vec2,
  widthMm: number,
  depthMm: number,
  maxZMm: number,
): ZoneInput {
  return { id, name, kind, center, widthMm, depthMm, minZMm: 0, maxZMm };
}

interface BoilerSpec {
  id: string;
  name: string;
  model: string;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  weightKg: number | null;
  nominalPowerKw: number;
  minPowerKw: number;
  efficiencyPct: number;
  fuelMoistureMaxPct: number;
  purchaseCostSek: number | null;
  installationCostSek: number | null;
}

/** Wood-chip boiler: fuel in on left side, water and flue on top/back, electrical on right. */
function boilerDefinition(s: BoilerSpec): DefInput {
  const hw = s.widthMm / 2;
  const hd = s.depthMm / 2;
  const h = s.heightMm;
  const ports: PortInput[] = [
    {
      id: 'fuel-in',
      name: 'Bränsleinmatning (flis)',
      network: 'fuel',
      local: v3(-hw, 0, 900),
      direction: v3(-1, 0, 0),
      flow: 'in',
      diameterMm: 300,
    },
    {
      id: 'water-supply-out',
      name: 'Framledning vatten',
      network: 'water-supply',
      local: v3(-hw * 0.5, 0, h),
      direction: v3(0, 0, 1),
      flow: 'out',
      diameterMm: 80,
    },
    {
      id: 'water-return-in',
      name: 'Retur vatten',
      network: 'water-return',
      local: v3(hw * 0.5, 0, h),
      direction: v3(0, 0, 1),
      flow: 'in',
      diameterMm: 80,
    },
    {
      id: 'flue-gas-out',
      name: 'Rökgasutlopp (bak, upptill)',
      network: 'flue-gas',
      local: v3(0, hd, h - 200),
      direction: v3(0, 1, 0),
      flow: 'out',
      diameterMm: 300,
    },
    {
      id: 'electrical-in',
      name: 'Elmatning',
      network: 'electrical',
      local: v3(hw, 0, 1500),
      direction: v3(1, 0, 0),
      flow: 'in',
    },
  ];
  const zones: ZoneInput[] = [
    zone('maintenance-front', 'Serviceyta framför pannan', 'maintenance', v2(0, -hd - 400), s.widthMm, 800, h),
    zone('hatch-front', 'Luckas svängområde', 'hatch', v2(-hw / 2, -hd - 400), 900, 800, h),
    zone('side-clearance', 'Sidoutrymme (höger)', 'access', v2(hw + 500, 0), 1000, s.depthMm, h),
  ];
  return {
    id: s.id,
    category: 'boiler',
    name: s.name,
    manufacturer: MANUFACTURER,
    model: s.model,
    widthMm: s.widthMm,
    depthMm: s.depthMm,
    heightMm: s.heightMm,
    weightKg: s.weightKg,
    shape: 'box',
    ports,
    zones,
    parameters: {
      nominalPowerKw: demo(s.nominalPowerKw, 'kW'),
      minPowerKw: demo(s.minPowerKw, 'kW'),
      efficiencyPct: demo(s.efficiencyPct, '%'),
      fuelMoistureMaxPct: demo(s.fuelMoistureMaxPct, '%'),
      fuelType: demo('flis'),
      maxFuelFlowKgPerH: unknownValue('kg/h'),
    },
    purchaseCostSek: s.purchaseCostSek,
    installationCostSek: s.installationCostSek,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function screwConveyor(): DefInput {
  return {
    id: 'demo-def-screw-conveyor',
    category: 'screw-conveyor',
    name: 'Demo Skruvtransportör 3000 mm',
    manufacturer: MANUFACTURER,
    model: 'DEMO-SKR-3000',
    widthMm: 3000,
    depthMm: 300,
    heightMm: 300,
    weightKg: 650,
    shape: 'box',
    ports: [
      {
        id: 'fuel-in',
        name: 'Inmatning',
        network: 'fuel',
        local: v3(-1500, 0, 150),
        direction: v3(-1, 0, 0),
        flow: 'in',
        diameterMm: 300,
      },
      {
        id: 'fuel-out',
        name: 'Utmatning mot panna',
        network: 'fuel',
        local: v3(1500, 0, 150),
        direction: v3(1, 0, 0),
        flow: 'out',
        diameterMm: 300,
      },
    ],
    zones: [zone('service-side', 'Serviceyta', 'maintenance', v2(300, -400), 2400, 800, 1500)],
    parameters: {
      capacityM3PerH: demo(12, 'm³/h'),
      lengthMm: demo(3000, 'mm'),
    },
    purchaseCostSek: 145000,
    installationCostSek: 35000,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function pushFloor(): DefInput {
  return {
    id: 'demo-def-push-floor',
    category: 'hydraulic-feed',
    name: 'Demo Hydraulisk pushgolv',
    manufacturer: MANUFACTURER,
    model: 'DEMO-PG-1600',
    widthMm: 1600,
    depthMm: 1200,
    heightMm: 900,
    weightKg: null,
    shape: 'box',
    ports: [
      {
        id: 'fuel-out',
        name: 'Utmatning till skruv',
        network: 'fuel',
        local: v3(800, 0, 300),
        direction: v3(1, 0, 0),
        flow: 'out',
        diameterMm: 300,
      },
      {
        id: 'electrical-in',
        name: 'Elmatning',
        network: 'electrical',
        local: v3(0, -600, 450),
        direction: v3(0, -1, 0),
        flow: 'in',
      },
    ],
    zones: [zone('service-front', 'Serviceyta', 'maintenance', v2(0, -1000), 1600, 800, 1500)],
    parameters: {
      strokeMm: demo(400, 'mm'),
      hydraulicPressureBar: unknownValue('bar'),
    },
    purchaseCostSek: 320000,
    installationCostSek: null,
    documentation: [],
    notes: `${DEMO_NOTE} Installationskostnad saknas.`,
    isDemo: true,
  };
}

function accumulatorTank(): DefInput {
  return {
    id: 'demo-def-accumulator',
    category: 'accumulator-tank',
    name: 'Demo Ackumulatortank 2200 mm',
    manufacturer: MANUFACTURER,
    model: 'DEMO-ACK-2200',
    widthMm: 1200,
    depthMm: 1200,
    heightMm: 2200,
    weightKg: 1100,
    shape: 'cylinder',
    ports: [
      {
        id: 'water-supply-out',
        name: 'Framledning',
        network: 'water-supply',
        local: v3(0, 0, 2200),
        direction: v3(0, 0, 1),
        flow: 'out',
        diameterMm: 80,
      },
      {
        id: 'water-return-in',
        name: 'Returledning',
        network: 'water-return',
        local: v3(0, 0, 0),
        direction: v3(0, 0, -1),
        flow: 'in',
        diameterMm: 80,
      },
    ],
    zones: [zone('service-front', 'Serviceyta', 'maintenance', v2(0, -1000), 1200, 800, 2200)],
    parameters: {
      volumeLiters: unknownValue('l'),
      maxPressureBar: demo(6, 'bar'),
    },
    purchaseCostSek: 95000,
    installationCostSek: 25000,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function circulationPump(): DefInput {
  return {
    id: 'demo-def-pump',
    category: 'pump',
    name: 'Demo Cirkulationspump',
    manufacturer: MANUFACTURER,
    model: 'DEMO-CP-600',
    widthMm: 600,
    depthMm: 400,
    heightMm: 500,
    weightKg: 75,
    shape: 'box',
    ports: [
      {
        id: 'water-return-in',
        name: 'Sug från retur',
        network: 'water-return',
        local: v3(-300, 0, 250),
        direction: v3(-1, 0, 0),
        flow: 'in',
        diameterMm: 80,
      },
      {
        id: 'water-supply-out',
        name: 'Tryck till framledning',
        network: 'water-supply',
        local: v3(300, 0, 250),
        direction: v3(1, 0, 0),
        flow: 'out',
        diameterMm: 80,
      },
    ],
    zones: [zone('service-front', 'Serviceyta', 'maintenance', v2(0, -600), 600, 800, 500)],
    parameters: {
      powerKw: demo(0.75, 'kW'),
      flowM3PerH: unknownValue('m³/h'),
    },
    purchaseCostSek: 18500,
    installationCostSek: 4000,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function shutValve(): DefInput {
  return {
    id: 'demo-def-valve',
    category: 'valve',
    name: 'Demo Shutventil DN80',
    manufacturer: MANUFACTURER,
    model: 'DEMO-SV-80',
    widthMm: 200,
    depthMm: 200,
    heightMm: 300,
    weightKg: 12,
    shape: 'box',
    ports: [
      {
        id: 'water-side-a',
        name: 'Sida A',
        network: 'water-supply',
        local: v3(-100, 0, 150),
        direction: v3(-1, 0, 0),
        flow: 'bidirectional',
        diameterMm: 80,
      },
      {
        id: 'water-side-b',
        name: 'Sida B',
        network: 'water-supply',
        local: v3(100, 0, 150),
        direction: v3(1, 0, 0),
        flow: 'bidirectional',
        diameterMm: 80,
      },
    ],
    zones: [],
    parameters: {
      nominalDiameterDn: demo('DN80'),
      pressureRatingBar: unknownValue('bar'),
    },
    purchaseCostSek: 4200,
    installationCostSek: 1500,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function chimney(): DefInput {
  return {
    id: 'demo-def-chimney',
    category: 'chimney',
    name: 'Demo Skorsten Ø400',
    manufacturer: MANUFACTURER,
    model: 'DEMO-SK-400',
    widthMm: 400,
    depthMm: 400,
    heightMm: 8000,
    weightKg: 900,
    shape: 'cylinder',
    ports: [
      {
        id: 'flue-gas-in',
        name: 'Rökgasinlopp',
        network: 'flue-gas',
        local: v3(200, 0, 2400),
        direction: v3(1, 0, 0),
        flow: 'in',
        diameterMm: 400,
      },
    ],
    zones: [zone('base-access', 'Åtkomst vid stomfot', 'access', v2(0, -400), 800, 800, 2000)],
    parameters: {
      innerDiameterMm: demo(350, 'mm'),
      materialType: demo('stål'),
    },
    purchaseCostSek: 130000,
    installationCostSek: 45000,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function electricalCabinet(): DefInput {
  return {
    id: 'demo-def-electrical-cabinet',
    category: 'electrical-cabinet',
    name: 'Demo Elskåp',
    manufacturer: MANUFACTURER,
    model: 'DEMO-EL-800',
    widthMm: 800,
    depthMm: 600,
    heightMm: 2000,
    weightKg: 180,
    shape: 'box',
    ports: [
      {
        id: 'electrical-bus',
        name: 'Elanslutning',
        network: 'electrical',
        local: v3(0, -300, 1000),
        direction: v3(0, -1, 0),
        flow: 'bidirectional',
      },
    ],
    zones: [zone('service-front', 'Serviceyta', 'maintenance', v2(0, -400), 800, 800, 2000)],
    parameters: {
      supplyVoltageV: demo(400, 'V'),
      ipRating: demo('IP54'),
    },
    purchaseCostSek: 60000,
    installationCostSek: 15000,
    documentation: [],
    notes: `${DEMO_NOTE} ${COST_NOTE}`,
    isDemo: true,
  };
}

function ventilationDuct(): DefInput {
  return {
    id: 'demo-def-vent-duct',
    category: 'ventilation-duct',
    name: 'Demo Ventilationskanal 1000 mm',
    manufacturer: MANUFACTURER,
    model: 'DEMO-VK-1000',
    widthMm: 1000,
    depthMm: 400,
    heightMm: 400,
    weightKg: 40,
    shape: 'box',
    ports: [
      {
        id: 'vent-in',
        name: 'Inlopp',
        network: 'ventilation',
        local: v3(-500, 0, 200),
        direction: v3(-1, 0, 0),
        flow: 'in',
        diameterMm: 400,
      },
      {
        id: 'vent-out',
        name: 'Utlopp',
        network: 'ventilation',
        local: v3(500, 0, 200),
        direction: v3(1, 0, 0),
        flow: 'out',
        diameterMm: 400,
      },
    ],
    zones: [],
    parameters: {
      diameterMm: demo(400, 'mm'),
      airflowM3PerH: unknownValue('m³/h'),
    },
    purchaseCostSek: 2800,
    installationCostSek: null,
    documentation: [],
    notes: `${DEMO_NOTE} Installationskostnad saknas.`,
    isDemo: true,
  };
}

function genericObstacle(): DefInput {
  return {
    id: 'demo-def-obstacle',
    category: 'custom',
    name: 'Demo Generiskt hinder',
    manufacturer: MANUFACTURER,
    model: 'DEMO-HINDER',
    widthMm: 1000,
    depthMm: 500,
    heightMm: 1000,
    weightKg: null,
    shape: 'box',
    ports: [],
    zones: [],
    parameters: {},
    purchaseCostSek: null,
    installationCostSek: null,
    documentation: [],
    notes: `${DEMO_NOTE} Ingen kostnad angiven.`,
    isDemo: true,
  };
}

/** All built-in fictional definitions, validated and with schema defaults applied. */
export function builtinDefinitions(): ComponentDefinition[] {
  const raw: DefInput[] = [
    boilerDefinition({
      id: 'demo-def-boiler-a',
      name: 'Demo Panna A 150 kW',
      model: 'DEMO-A150',
      widthMm: 1800,
      depthMm: 1200,
      heightMm: 2100,
      weightKg: 3200,
      nominalPowerKw: 150,
      minPowerKw: 45,
      efficiencyPct: 92,
      fuelMoistureMaxPct: 45,
      purchaseCostSek: 780000,
      installationCostSek: 220000,
    }),
    boilerDefinition({
      id: 'demo-def-boiler-b',
      name: 'Demo Panna B 200 kW',
      model: 'DEMO-B200',
      widthMm: 2200,
      depthMm: 1400,
      heightMm: 2300,
      weightKg: null,
      nominalPowerKw: 200,
      minPowerKw: 60,
      efficiencyPct: 91,
      fuelMoistureMaxPct: 50,
      purchaseCostSek: 990000,
      installationCostSek: null,
    }),
    screwConveyor(),
    pushFloor(),
    accumulatorTank(),
    circulationPump(),
    shutValve(),
    chimney(),
    electricalCabinet(),
    ventilationDuct(),
    genericObstacle(),
  ];
  return raw.map((d) => ComponentDefinition.parse(d));
}
