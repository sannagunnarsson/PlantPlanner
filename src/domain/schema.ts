/**
 * Authoritative project domain model.
 *
 * Conventions (see docs/ARCHITECTURE.md):
 * - All lengths, coordinates and elevations are millimetres (mm).
 * - World frame: X east, Y north (plan, Y-up), Z up. Plan views flip Y for screen only.
 * - Angles are degrees, counter-clockwise positive, 0° = +X.
 * - Engineering quantities carry their unit in the field name (e.g. powerKw, energyKwh).
 * - Types are inferred from these Zod schemas; the schemas are also used to validate
 *   persisted and imported projects.
 */
import { z } from 'zod';

export const SCHEMA_VERSION = 1;

export const Vec2 = z.object({ x: z.number(), y: z.number() });
export type Vec2 = z.infer<typeof Vec2>;
export const Vec3 = z.object({ x: z.number(), y: z.number(), z: z.number() });
export type Vec3 = z.infer<typeof Vec3>;

export const Id = z.string().min(1);
export type Id = z.infer<typeof Id>;

/** Existing elements are typically locked; proposed ones belong to alternatives. */
export const Phase = z.enum(['existing', 'proposed', 'demolish']);
export type Phase = z.infer<typeof Phase>;

export const NetworkKind = z.enum([
  'fuel',
  'water-supply',
  'water-return',
  'ventilation',
  'flue-gas',
  'electrical',
  'custom',
]);
export type NetworkKind = z.infer<typeof NetworkKind>;

/** Fields common to every element in the model. */
const ElementBase = z.object({
  id: Id,
  name: z.string().default(''),
  levelId: Id,
  layerId: Id,
  phase: Phase.default('existing'),
  /** Empty = present in every alternative; otherwise only in the listed alternatives. */
  alternativeIds: z.array(Id).default([]),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  groupId: Id.optional(),
  notes: z.string().default(''),
});

/**
 * Fuel storage configuration for a room with roomKind 'storage'. Every field is a user input;
 * none of them is inferred. Storage outputs act as connection ports (network 'fuel') so routes
 * can attach to them: RouteElement.fromPort = { elementId: roomId, portId: output.id }.
 */
export const StorageConfig = z.object({
  usableFillingHeightMm: z.number().positive().default(2500),
  /** Share of the gross volume that is actually filled (0–1). */
  fillFactor: z.number().min(0).max(1).default(0.8),
  /** Volume not reachable by the extraction system (m³). */
  deadVolumeM3: z.number().min(0).default(0),
  fuel: z
    .object({
      moisturePercentWetBasis: z.number().min(0).max(70).default(35),
      /** Dry-basis lower heating value, kWh/kg dry matter. */
      lhvDryKwhPerKg: z.number().positive().default(5.3),
      bulkDensityKgPerM3: z.number().positive().default(250),
    })
    .default({ moisturePercentWetBasis: 35, lhvDryKwhPerKg: 5.3, bulkDensityKgPerM3: 250 }),
  /** Which extraction features the existing storage has. None is required. */
  features: z
    .object({
      pushFloor: z.boolean().default(false),
      screws: z.boolean().default(false),
      agitator: z.boolean().default(false),
      other: z.string().default(''),
    })
    .default({ pushFloor: false, screws: false, agitator: false, other: '' }),
  /** Fuel output points (world mm; z = elevation of the output). */
  outputs: z
    .array(z.object({ id: Id, name: z.string(), position: Vec3, direction: Vec3.default({ x: 1, y: 0, z: 0 }) }))
    .default([]),
  /** Refilling access (hatches, openings) in plan, world mm. */
  refillOpenings: z.array(z.object({ id: Id, name: z.string(), position: Vec2, widthMm: z.number().positive() })).default([]),
  /** Boiler fuel input power used for autonomy (kW). Link to boiler data arrives in Milestone 5. */
  averageFuelPowerKw: z.number().positive().default(100),
  peakFuelPowerKw: z.number().positive().default(170),
});
export type StorageConfig = z.infer<typeof StorageConfig>;

/** Closed polygon space (room, storage room, culvert, shaft). Outline in world mm. */
export const RoomElement = ElementBase.extend({
  type: z.literal('room'),
  roomKind: z.enum(['room', 'storage', 'culvert', 'shaft', 'outdoor']).default('room'),
  outline: z.array(Vec2).min(3),
  floorElevationMm: z.number().default(0),
  ceilingHeightMm: z.number().positive().default(3000),
  /** Only meaningful for roomKind 'storage'. Optional and additive: no schema bump needed. */
  storage: StorageConfig.optional(),
});
export type RoomElement = z.infer<typeof RoomElement>;

/** Straight wall segment defined by its centreline. */
export const WallElement = ElementBase.extend({
  type: z.literal('wall'),
  start: Vec2,
  end: Vec2,
  thicknessMm: z.number().positive().default(200),
  heightMm: z.number().positive().default(3000),
  baseElevationMm: z.number().default(0),
  material: z.string().default(''),
});
export type WallElement = z.infer<typeof WallElement>;

/** Door, window or plain opening hosted by a wall. Position is parametric along the host. */
export const OpeningElement = ElementBase.extend({
  type: z.literal('opening'),
  hostWallId: Id,
  openingKind: z.enum(['door', 'window', 'opening', 'hatch']),
  /** Distance from wall start to opening centre, along the wall centreline. */
  offsetAlongMm: z.number(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  sillHeightMm: z.number().min(0).default(0),
  swing: z.enum(['none', 'left-in', 'right-in', 'left-out', 'right-out']).default('none'),
});
export type OpeningElement = z.infer<typeof OpeningElement>;

/** Column, beam, or generic structural obstacle as an extruded box. */
export const ObstacleElement = ElementBase.extend({
  type: z.literal('obstacle'),
  obstacleKind: z.enum(['column', 'beam', 'obstacle', 'stair', 'slope']),
  position: Vec2,
  rotationDeg: z.number().default(0),
  widthMm: z.number().positive(),
  depthMm: z.number().positive(),
  heightMm: z.number().positive(),
  baseElevationMm: z.number().default(0),
});
export type ObstacleElement = z.infer<typeof ObstacleElement>;

/** Placed instance of a ComponentDefinition. Ports are transformed from definition-local frame. */
export const ComponentElement = ElementBase.extend({
  type: z.literal('component'),
  definitionId: Id,
  /** Plan position of the footprint centre. */
  position: Vec2,
  baseElevationMm: z.number().default(0),
  rotationDeg: z.number().default(0),
  mirrored: z.boolean().default(false),
  /**
   * Per-instance size (mm) overriding the definition's width/depth/height; absent or null = type size.
   * Optional and additive: no schema bump needed. Read it only through geometry.effectiveComponentSize.
   */
  sizeOverride: z
    .object({ widthMm: z.number().positive(), depthMm: z.number().positive(), heightMm: z.number().positive() })
    .nullable()
    .optional(),
  /** Instance overrides of definition parameters (same keys as definition.parameters). */
  parameterOverrides: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
});
export type ComponentElement = z.infer<typeof ComponentElement>;

/** Polyline route of a technical network, drawn manually, optionally attached to ports. */
export const RouteElement = ElementBase.extend({
  type: z.literal('route'),
  network: NetworkKind,
  points: z.array(Vec3).min(2),
  diameterMm: z.number().positive().default(50),
  fromPort: z.object({ elementId: Id, portId: Id }).optional(),
  toPort: z.object({ elementId: Id, portId: Id }).optional(),
});
export type RouteElement = z.infer<typeof RouteElement>;

/** Linear dimension annotation between two points. */
export const DimensionElement = ElementBase.extend({
  type: z.literal('dimension'),
  a: Vec2,
  b: Vec2,
  offsetMm: z.number().default(500),
});
export type DimensionElement = z.infer<typeof DimensionElement>;

/** Imported raster reference (scanned drawing). Image bytes live in project.assets. */
export const ReferenceImageElement = ElementBase.extend({
  type: z.literal('reference-image'),
  assetId: Id,
  /** World position of the image's bottom-left corner. */
  position: Vec2,
  rotationDeg: z.number().default(0),
  /** World millimetres per image pixel, set by two-point calibration. */
  mmPerPixel: z.number().positive(),
  opacity: z.number().min(0).max(1).default(0.5),
  calibrated: z.boolean().default(false),
});
export type ReferenceImageElement = z.infer<typeof ReferenceImageElement>;

export const Element = z.discriminatedUnion('type', [
  RoomElement,
  WallElement,
  OpeningElement,
  ObstacleElement,
  ComponentElement,
  RouteElement,
  DimensionElement,
  ReferenceImageElement,
]);
export type Element = z.infer<typeof Element>;
export type ElementType = Element['type'];

/** Connection point on a component definition, in definition-local mm (origin = footprint centre, base). */
export const PortDef = z.object({
  id: Id,
  name: z.string(),
  network: NetworkKind,
  local: Vec3,
  /** Outward direction in local frame (unit vector). */
  direction: Vec3,
  flow: z.enum(['in', 'out', 'bidirectional']),
  diameterMm: z.number().positive().optional(),
  compatibleWith: z.array(NetworkKind).default([]),
  parameters: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
});
export type PortDef = z.infer<typeof PortDef>;

/** Rectangular zone relative to the footprint (maintenance clearance or hatch/door swing). */
export const ZoneDef = z.object({
  id: Id,
  name: z.string(),
  kind: z.enum(['maintenance', 'hatch', 'door-swing', 'access']),
  /** Rectangle in local mm: centre + size. Height range in mm above component base. */
  center: Vec2,
  widthMm: z.number().positive(),
  depthMm: z.number().positive(),
  minZMm: z.number().default(0),
  maxZMm: z.number().default(2000),
});
export type ZoneDef = z.infer<typeof ZoneDef>;

/** A value plus where it came from, so missing manufacturer data is never silently invented. */
export const SourcedValue = z.object({
  value: z.union([z.number(), z.string(), z.boolean(), z.null()]),
  unit: z.string().default(''),
  source: z.enum(['manufacturer', 'user-estimate', 'demo', 'unknown']).default('unknown'),
});
export type SourcedValue = z.infer<typeof SourcedValue>;

export const ComponentCategory = z.enum([
  'boiler',
  'fuel-storage',
  'screw-conveyor',
  'hydraulic-feed',
  'fuel-extraction',
  'accumulator-tank',
  'pump',
  'pipe',
  'valve',
  'ventilation-duct',
  'chimney',
  'electrical-cabinet',
  'custom',
]);
export type ComponentCategory = z.infer<typeof ComponentCategory>;

/** User-editable reusable component type. Data only — no code needed to add new ones. */
export const ComponentDefinition = z.object({
  id: Id,
  category: ComponentCategory,
  name: z.string(),
  manufacturer: z.string().default(''),
  model: z.string().default(''),
  widthMm: z.number().positive(),
  depthMm: z.number().positive(),
  heightMm: z.number().positive(),
  weightKg: z.number().nonnegative().nullable().default(null),
  shape: z.enum(['box', 'cylinder']).default('box'),
  ports: z.array(PortDef).default([]),
  zones: z.array(ZoneDef).default([]),
  /** Technical specification, keyed by parameter name (e.g. nominalPowerKw). */
  parameters: z.record(z.string(), SourcedValue).default({}),
  purchaseCostSek: z.number().nonnegative().nullable().default(null),
  installationCostSek: z.number().nonnegative().nullable().default(null),
  documentation: z.array(z.object({ title: z.string(), url: z.string() })).default([]),
  notes: z.string().default(''),
  isDemo: z.boolean().default(false),
});
export type ComponentDefinition = z.infer<typeof ComponentDefinition>;

export const Level = z.object({ id: Id, name: z.string(), elevationMm: z.number() });
export type Level = z.infer<typeof Level>;

export const Layer = z.object({
  id: Id,
  name: z.string(),
  color: z.string(),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
});
export type Layer = z.infer<typeof Layer>;

/** A layout alternative (e.g. "Boiler A, rotated"). Elements opt in via alternativeIds. */
export const Alternative = z.object({ id: Id, name: z.string(), description: z.string().default('') });
export type Alternative = z.infer<typeof Alternative>;

export const Asset = z.object({
  id: Id,
  name: z.string(),
  mimeType: z.string(),
  /** Base64 data URL. */
  dataUrl: z.string(),
  widthPx: z.number().positive(),
  heightPx: z.number().positive(),
});
export type Asset = z.infer<typeof Asset>;

/** Free-form engineering/economic inputs; typed per module in src/engineering. */
export const AnalysisInputs = z.record(z.string(), z.unknown()).default({});

export const Project = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: Id,
  name: z.string(),
  description: z.string().default(''),
  isDemo: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
  levels: z.array(Level).min(1),
  layers: z.array(Layer).min(1),
  alternatives: z.array(Alternative).default([]),
  activeAlternativeId: Id.nullable().default(null),
  elements: z.record(Id, Element),
  componentDefinitions: z.record(Id, ComponentDefinition),
  assets: z.record(Id, Asset).default({}),
  analysis: AnalysisInputs,
});
export type Project = z.infer<typeof Project>;
