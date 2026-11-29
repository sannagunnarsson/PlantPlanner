/** Pure helpers: fuel + storage calculation for a storage room, and config edit helpers. */
import { area } from '@/geometry';
import { StorageConfig, type RoomElement } from '@/domain/schema';
import { computeFuel, computeStorage, type Calc, type FuelResult, type StorageResult } from '@/engineering';

export const mm2ToM2 = (mm2: number): number => mm2 / 1e6;
export const mmToM = (mm: number): number => mm / 1000;
export const kgToTonnes = (kg: number): number => kg / 1000;

export interface RoomStorageResult {
  fuel: FuelResult;
  storage: StorageResult;
}

/** Runs computeFuel then computeStorage (areaM2 = outline area / 1e6). Null when the room has no storage config. */
export function calcRoomStorage(room: RoomElement): Calc<RoomStorageResult> | null {
  const s = room.storage;
  if (!s) return null;
  const fuel = computeFuel({
    moisturePercentWetBasis: s.fuel.moisturePercentWetBasis,
    lhvDryKwhPerKg: s.fuel.lhvDryKwhPerKg,
    bulkDensityKgPerM3: s.fuel.bulkDensityKgPerM3,
  });
  if (!fuel.ok) return fuel;
  const storage = computeStorage({
    areaM2: mm2ToM2(area(room.outline)),
    fillingHeightM: mmToM(s.usableFillingHeightMm),
    fillFactor: s.fillFactor,
    bulkDensityKgPerM3: s.fuel.bulkDensityKgPerM3,
    lhvArKwhPerKg: fuel.result.lhvArKwhPerKg.value,
    averageFuelPowerKw: s.averageFuelPowerKw,
    peakFuelPowerKw: s.peakFuelPowerKw,
    deadVolumeM3: s.deadVolumeM3,
    extraction: { pushFloor: s.features.pushFloor, screws: s.features.screws, agitator: s.features.agitator },
  });
  if (!storage.ok) return storage;
  return { ok: true, result: { fuel: fuel.result, storage: storage.result } };
}

export const defaultStorage = (): StorageConfig => StorageConfig.parse({});

type Output = StorageConfig['outputs'][number];
type Refill = StorageConfig['refillOpenings'][number];

export const directionFromAngleDeg = (deg: number): { x: number; y: number; z: number } => {
  const r = (deg * Math.PI) / 180;
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return { x: round(Math.cos(r)), y: round(Math.sin(r)), z: 0 };
};
export const angleDegFromDirection = (d: { x: number; y: number }): number => {
  const a = (Math.atan2(d.y, d.x) * 180) / Math.PI;
  return Math.round((a + 360) % 360 * 100) / 100;
};

export function addOutput(s: StorageConfig, id: string, room: RoomElement): StorageConfig {
  const xs = room.outline.map((p) => p.x), ys = room.outline.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const o: Output = { id, name: `Utmatning ${s.outputs.length + 1}`, position: { x: cx, y: cy, z: 600 }, direction: { x: 1, y: 0, z: 0 } };
  return { ...s, outputs: [...s.outputs, o] };
}
export const patchOutput = (s: StorageConfig, id: string, patch: Partial<Output>): StorageConfig =>
  ({ ...s, outputs: s.outputs.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
export const removeOutput = (s: StorageConfig, id: string): StorageConfig => ({ ...s, outputs: s.outputs.filter((o) => o.id !== id) });

export function addRefill(s: StorageConfig, id: string, room: RoomElement): StorageConfig {
  const xs = room.outline.map((p) => p.x), ys = room.outline.map((p) => p.y);
  const r: Refill = { id, name: `Påfyllning ${s.refillOpenings.length + 1}`, position: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) }, widthMm: 1500 };
  return { ...s, refillOpenings: [...s.refillOpenings, r] };
}
export const patchRefill = (s: StorageConfig, id: string, patch: Partial<Refill>): StorageConfig =>
  ({ ...s, refillOpenings: s.refillOpenings.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
export const removeRefill = (s: StorageConfig, id: string): StorageConfig => ({ ...s, refillOpenings: s.refillOpenings.filter((r) => r.id !== id) });
