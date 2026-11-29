/**
 * Fictional demo project: boiler room replacement. All dimensions, routes and
 * components are invented for demonstration and are not a real building.
 *
 * Plan frame: mm, X east, Y north. Boiler room spans x 0..9000, y 0..7000.
 */
import type { z } from 'zod';
import { createEmptyProject } from '@/domain/factory';
import { Element, type Phase, type Project, type Vec2, type Vec3 } from '@/domain/schema';
import { builtinDefinitions } from '@/library/builtinDefinitions';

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

    // Door in the shared wall (offset measured from wall start (9000,0)).
    {
      ...meta('demo-door-shared', 'Dörr pannrum–lager', EXISTING_BUILDING),
      type: 'opening',
      hostWallId: 'demo-wall-shared',
      openingKind: 'door',
      offsetAlongMm: 2500,
      widthMm: 900,
      heightMm: 2100,
      sillHeightMm: 0,
      swing: 'right-in',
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
      points: [v3(500, 1300, 2500), v3(7800, 1300, 2500), v3(7800, 6300, 2500)],
      diameterMm: 100,
    },
    {
      ...meta('demo-route-ventilation', 'Befintlig ventilationskanal', { layerId: 'layer-ventilation', phase: 'existing', locked: true }),
      type: 'route',
      network: 'ventilation',
      points: [v3(4000, 6500, 3000), v3(8500, 6500, 3000)],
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
      diameterMm: 300,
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
      description: 'Panna B 200 kW roterad 90°. Bränslematning och rökgasrör behöver ritas om.',
    },
  ];
  project.activeAlternativeId = 'demo-alt-a';

  for (const el of buildElements()) project.elements[el.id] = el;

  for (const def of builtinDefinitions()) project.componentDefinitions[def.id] = def;

  return project;
}
