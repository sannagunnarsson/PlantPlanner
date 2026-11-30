/**
 * Fictional demo project: boiler room replacement. All dimensions, routes and
 * components are invented for demonstration and are not a real building.
 *
 * Plan frame: mm, X east, Y north. Boiler room spans x 0..9000, y 0..7000.
 */
import type { z } from 'zod';
import { createEmptyProject } from '@/domain/factory';
import { Element, type Phase, type Project, type RoomElement, type Vec2, type Vec3 } from '@/domain/schema';
import { findWorldPort } from '@/networks/ports';
import { builtinDefinitions } from '@/library/builtinDefinitions';
import { demoEngineeringInputs } from '@/engineering/demoInputs';

type ElementInput = z.input<typeof Element>;

const LEVEL_ID = 'level-0';

interface Meta {
  layerId: string;
  phase: Phase;
  locked?: boolean;
  alternativeIds?: string[];
  notes?: string;
}

function meta(id: string, name: string, m: Meta) {
  return {
    id,
    name,
    levelId: LEVEL_ID,
    layerId: m.layerId,
    phase: m.phase,
    alternativeIds: m.alternativeIds ?? [],
    locked: m.locked ?? false,
    hidden: false,
    notes: m.notes ?? '',
  };
}

/** Existing building fabric: phase existing and locked. */
const EXISTING_BUILDING: Meta = { layerId: 'layer-building', phase: 'existing', locked: true };

function v2(x: number, y: number): Vec2 {
  return { x, y };
}

function v3(x: number, y: number, h: number): Vec3 {
  return { x, y, z: h };
}

function wall(id: string, name: string, start: Vec2, end: Vec2, thicknessMm: number, material: string): ElementInput {
  return {
    ...meta(id, name, EXISTING_BUILDING),
    type: 'wall',
    start,
    end,
    thicknessMm,
    heightMm: 3500,
    baseElevationMm: 0,
    material,
  };
}

function buildElements(): Element[] {
  const raw: ElementInput[] = [
    // Rooms
    {
      ...meta('demo-room-boiler', 'Pannrum', EXISTING_BUILDING),
      type: 'room',
      roomKind: 'room',
      // Six vertices; the edge (4000,7000)-(2500,5000) is the one angled wall.
      outline: [v2(0, 0), v2(9000, 0), v2(9000, 7000), v2(4000, 7000), v2(2500, 5000), v2(0, 5000)],
      floorElevationMm: 0,
      ceilingHeightMm: 3500,
    },
    {
      ...meta('demo-room-storage', 'Bränslelager', EXISTING_BUILDING),
      type: 'room',
      roomKind: 'storage',
      outline: [v2(9000, 0), v2(15000, 0), v2(15000, 7000), v2(9000, 7000)],
      floorElevationMm: 0,
      ceilingHeightMm: 3500,
      // Fictional demo values (not measured): see isDemo. Output sits on the shared wall towards the boiler room.
      storage: {
        usableFillingHeightMm: 2500,
        fillFactor: 0.8,
        deadVolumeM3: 8,
        fuel: { moisturePercentWetBasis: 35, lhvDryKwhPerKg: 5.3, bulkDensityKgPerM3: 250 },
        features: { pushFloor: true, screws: false, agitator: false, other: '' },
        outputs: [{ id: 'demo-storage-out-1', name: 'Utmatning mot pannrum', position: { x: 9400, y: 3500, z: 900 }, direction: { x: -1, y: 0, z: 0 } }],
        refillOpenings: [{ id: 'demo-storage-refill-1', name: 'Påfyllningslucka', position: { x: 15000, y: 3500 }, widthMm: 2000 }],
        averageFuelPowerKw: 100,
        peakFuelPowerKw: 170,
      },
    },
    {
      ...meta('demo-room-culvert', 'Kulvert (fiktiv)', EXISTING_BUILDING),
      type: 'room',
      roomKind: 'culvert',
      outline: [v2(500, -1800), v2(8500, -1800), v2(8500, -600), v2(500, -600)],
      floorElevationMm: -1500,
      ceilingHeightMm: 1800,
    },

    // Walls: one per outline edge; the boiler/storage shared wall is stored once.
    wall('demo-wall-boiler-south', 'Pannrum söder', v2(0, 0), v2(9000, 0), 300, 'betong'),
    wall('demo-wall-shared', 'Vägg pannrum–lager', v2(9000, 0), v2(9000, 7000), 200, 'betong'),
    wall('demo-wall-boiler-north', 'Pannrum norr', v2(9000, 7000), v2(4000, 7000), 300, 'betong'),
    wall('demo-wall-boiler-angled', 'Pannrum snedvägg', v2(4000, 7000), v2(2500, 5000), 250, 'betong'),
    wall('demo-wall-boiler-notch', 'Pannrum nisch', v2(2500, 5000), v2(0, 5000), 250, 'betong'),
    wall('demo-wall-boiler-west', 'Pannrum väst', v2(0, 5000), v2(0, 0), 300, 'betong'),
    wall('demo-wall-storage-south', 'Lager söder', v2(9000, 0), v2(15000, 0), 300, 'betong'),
    wall('demo-wall-storage-east', 'Lager öster', v2(15000, 0), v2(15000, 7000), 300, 'betong'),
    wall('demo-wall-storage-north', 'Lager norr', v2(15000, 7000), v2(9000, 7000), 300, 'betong'),

    // Door in the shared wall (offset measured from wall start (9000,0)), north of the fuel feed.
    {
      ...meta('demo-door-shared', 'Dörr pannrum–lager', EXISTING_BUILDING),
      type: 'opening',
      hostWallId: 'demo-wall-shared',
      openingKind: 'door',
      offsetAlongMm: 5600,
      widthMm: 900,
      heightMm: 2100,
      sillHeightMm: 0,
      swing: 'right-in',
    },

    // Fuel feed opening in the shared wall, centred on the feed line y = 3500 (conveyor and Alt B feed pass here).
    {
      ...meta('demo-fuel-opening', 'Genomföring bränslematning', EXISTING_BUILDING),
      type: 'opening',
      hostWallId: 'demo-wall-shared',
      openingKind: 'opening',
      offsetAlongMm: 3500,
      widthMm: 800,
      heightMm: 1000,
      sillHeightMm: 400,
    },

    // Existing wall penetration for the ventilation duct (y = 6500 crosses the angled wall 625 mm from its start).
    {
      ...meta('demo-vent-penetration', 'Genomföring ventilation', EXISTING_BUILDING),
      type: 'opening',
      hostWallId: 'demo-wall-boiler-angled',
      openingKind: 'opening',
      offsetAlongMm: 625,
      widthMm: 700, // the duct crosses the wall obliquely, so the cut along the wall is wider than Ø400
      heightMm: 600,
      sillHeightMm: 2700,
    },

    // Column obstacle inside the boiler room.
    {
      ...meta('demo-column', 'Pelare', EXISTING_BUILDING),
      type: 'obstacle',
      obstacleKind: 'column',
      position: v2(7000, 6000),
      rotationDeg: 0,
      widthMm: 400,
      depthMm: 400,
      heightMm: 3500,
      baseElevationMm: 0,
    },

    // Existing chimney instance.
    {
      ...meta('demo-chimney', 'Befintlig skorsten', { layerId: 'layer-flue', phase: 'existing', locked: true }),
      type: 'component',
      definitionId: 'demo-def-chimney',
      position: v2(1000, 1500),
      baseElevationMm: 0,
      rotationDeg: 0,
      mirrored: false,
      parameterOverrides: {},
    },

    // Existing technical routes.
    {
      ...meta('demo-route-water-supply', 'Befintlig framledning vatten', { layerId: 'layer-water', phase: 'existing', locked: true }),
      type: 'route',
      network: 'water-supply',
      points: [v3(500, 1000, 2500), v3(8000, 1000, 2500), v3(8000, 6000, 2500)],
      diameterMm: 100,
    },
    {
      ...meta('demo-route-water-return', 'Befintlig returledning vatten', { layerId: 'layer-water', phase: 'existing', locked: true }),
      type: 'route',
      network: 'water-return',
      points: [v3(1600, 1300, 2500), v3(7800, 1300, 2500), v3(7800, 6300, 2500)],
      diameterMm: 100,
    },
    {
      ...meta('demo-route-ventilation', 'Befintlig ventilationskanal', { layerId: 'layer-ventilation', phase: 'existing', locked: true }),
      type: 'route',
      network: 'ventilation',
      points: [v3(1000, 6500, 3000), v3(5000, 6500, 3000)],
      diameterMm: 400,
    },

    // Flue-gas route from the Alt A boiler to the existing chimney.
    {
      ...meta('demo-route-flue-gas', 'Rökgasrör till skorsten', {
        layerId: 'layer-flue',
        phase: 'proposed',
        alternativeIds: ['demo-alt-a'],
        notes: 'Ritas om för Alt B vid behov.',
      }),
      type: 'route',
      network: 'flue-gas',
      points: [v3(5250, 2900, 1900), v3(5250, 2300, 1900), v3(1200, 2300, 1900), v3(1200, 1500, 1000)],
      diameterMm: 400,
      fromPort: { elementId: 'demo-boiler-a', portId: 'flue-gas-out' },
      toPort: { elementId: 'demo-chimney', portId: 'flue-gas-in' },
    },

    // Proposed boilers. Both centred at (5250, 3500); Alt B rotated 90 degrees.
    {
      ...meta('demo-boiler-a', 'Panna A 150 kW', {
        layerId: 'layer-equipment',
        phase: 'proposed',
        alternativeIds: ['demo-alt-a'],
      }),
      type: 'component',
      definitionId: 'demo-def-boiler-a',
      position: v2(5250, 3500),
      baseElevationMm: 0,
      rotationDeg: 180,
      mirrored: false,
      parameterOverrides: {},
    },
    {
      ...meta('demo-boiler-b', 'Panna B 200 kW (roterad 90°)', {
        layerId: 'layer-equipment',
        phase: 'proposed',
        alternativeIds: ['demo-alt-b'],
      }),
      type: 'component',
      definitionId: 'demo-def-boiler-b',
      position: v2(5250, 3500),
      baseElevationMm: 0,
      rotationDeg: 90,
      mirrored: false,
      parameterOverrides: {},
    },

    // Screw conveyor from the storage output through the door into boiler A.
    // Fuel-out sits at x = 6150 mm, matching boiler A fuel-in; base 750 mm + port z 150 = 900 mm.
    {
      ...meta('demo-screw-conveyor', 'Skruvtransportör lager till panna', {
        layerId: 'layer-fuel',
        phase: 'proposed',
        alternativeIds: ['demo-alt-a'],
      }),
      type: 'component',
      definitionId: 'demo-def-screw-conveyor',
      position: v2(7650, 3500),
      baseElevationMm: 750,
      rotationDeg: 180,
      mirrored: false,
      parameterOverrides: {},
    },
  ];
  return raw.map((el) => Element.parse(el));
}

/** Demo project with fictional data only. Ids are deterministic. */
export function createDemoProject(): Project {
  const project = createEmptyProject('Demoprojekt – pannbyte (fiktiva data)');
  project.id = 'demo-project';
  project.name = 'Demoprojekt – pannbyte (fiktiva data)';
  project.description =
    'Fiktivt demoprojekt. Alla dimensioner, rutter, komponenter och kostnader är påhittade och ' +
    'saknar koppling till verklig byggnad eller verkliga leverantörer.';
  project.isDemo = true;

  project.alternatives = [
    {
      id: 'demo-alt-a',
      name: 'Alt A – Panna A',
      description: 'Panna A 150 kW i ursprunglig orientering med skruvtransportör från lagret.',
    },
    {
      id: 'demo-alt-b',
      name: 'Alt B – Panna B (roterad 90°)',
      description: 'Panna B 200 kW roterad 90° med egen bränsleledning och eget rökgasrör.',
    },
  ];
  project.activeAlternativeId = 'demo-alt-a';
  // Alt B fuel feed + flue route, and the Alt A storage-to-conveyor feed, are generated from
  // the actual port positions (see addDemoRoutes) so they attach exactly.

  for (const el of buildElements()) project.elements[el.id] = el;

  for (const def of builtinDefinitions()) project.componentDefinitions[def.id] = def;

  addDemoRoutes(project);
  project.analysis.engineering = demoEngineeringInputs();
  return project;
}

/**
 * Fictional demo routes attached to real port positions: storage output -> conveyor (Alt A),
 * storage output -> boiler B fuel-in and boiler B flue-out -> chimney (Alt B). Orthogonal paths.
 */
export function addDemoRoutes(project: Project): void {
  const port = (elementId: string, portId: string) => {
    const p = findWorldPort(project, { elementId, portId });
    if (!p) throw new Error(`Demo port ${elementId}/${portId} missing`);
    return p.position;
  };
  const storage = project.elements['demo-room-storage'] as RoomElement | undefined;
  const storeOut = port('demo-room-storage', storage?.storage?.outputs[0]?.id ?? '');
  const conveyorIn = port('demo-screw-conveyor', 'fuel-in');
  const bFuel = port('demo-boiler-b', 'fuel-in');
  const bFlue = port('demo-boiler-b', 'flue-gas-out');
  const chimney = port('demo-chimney', 'flue-gas-in');
  const base = (id: string, name: string, layerId: string, alt: string) => ({
    id, name, levelId: 'level-0', layerId, phase: 'proposed' as const, alternativeIds: [alt],
    locked: false, hidden: false, notes: 'Fiktiv demoledning.',
  });
  // Drop consecutive duplicate points (e.g. when two ports already share an elevation).
  const dedupe = (pts: Vec3[]) => pts.filter((q, i) => i === 0 || Math.hypot(q.x - pts[i - 1]!.x, q.y - pts[i - 1]!.y, q.z - pts[i - 1]!.z) > 0.5);
  // Flue path: rise from the boiler outlet, run level, then climb the last leg into the chimney
  // inlet so the flue never descends toward the chimney.
  const fluePath = (from: Vec3): Vec3[] => {
    const run = Math.min(from.z + 200, chimney.z - 100);
    return dedupe([from, { x: from.x, y: from.y, z: run }, { x: from.x, y: chimney.y, z: run }, { x: chimney.x + 300, y: chimney.y, z: run }, chimney]);
  };
  const aFlue = port('demo-boiler-a', 'flue-gas-out');
  const flueA = project.elements['demo-route-flue-gas'];
  if (flueA?.type === 'route') flueA.points = fluePath(aFlue);
  const routes: Element[] = [
    {
      ...base('demo-route-fuel-a', 'Bränsle lager till skruv (Alt A)', 'layer-fuel', 'demo-alt-a'),
      type: 'route', network: 'fuel', diameterMm: 300,
      points: dedupe([storeOut, { x: conveyorIn.x, y: storeOut.y, z: storeOut.z }, conveyorIn]),
      fromPort: { elementId: 'demo-room-storage', portId: 'demo-storage-out-1' },
      toPort: { elementId: 'demo-screw-conveyor', portId: 'fuel-in' },
    },
    {
      ...base('demo-route-fuel-b', 'Bränsle lager till panna B (Alt B)', 'layer-fuel', 'demo-alt-b'),
      type: 'route', network: 'fuel', diameterMm: 300,
      points: dedupe([storeOut, { x: bFuel.x, y: storeOut.y, z: storeOut.z }, { x: bFuel.x, y: storeOut.y, z: bFuel.z }, bFuel]),
      fromPort: { elementId: 'demo-room-storage', portId: 'demo-storage-out-1' },
      toPort: { elementId: 'demo-boiler-b', portId: 'fuel-in' },
    },
    {
      ...base('demo-route-flue-b', 'Rökgasrör panna B till skorsten (Alt B)', 'layer-flue', 'demo-alt-b'),
      type: 'route', network: 'flue-gas', diameterMm: 400,
      points: fluePath(bFlue),
      fromPort: { elementId: 'demo-boiler-b', portId: 'flue-gas-out' },
      toPort: { elementId: 'demo-chimney', portId: 'flue-gas-in' },
    },
  ].map((r) => Element.parse(r));
  for (const r of routes) project.elements[r.id] = r;
}
