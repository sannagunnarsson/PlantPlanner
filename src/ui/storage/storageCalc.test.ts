import { describe, expect, it } from 'vitest';
import { RoomElement } from '@/domain/schema';
import { addOutput, addRefill, angleDegFromDirection, calcRoomStorage, defaultStorage, directionFromAngleDeg, patchOutput, removeOutput, mm2ToM2 } from './storageCalc';

const room = (storage?: unknown): RoomElement =>
  RoomElement.parse({
    id: 'r', levelId: 'l', layerId: 'y', type: 'room', roomKind: 'storage',
    outline: [{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 7000 }, { x: 0, y: 7000 }],
    storage,
  });

describe('storageCalc', () => {
  it('converts mm² to m²', () => expect(mm2ToM2(42e6)).toBe(42));
  it('returns null without storage config', () => expect(calcRoomStorage(room())).toBeNull());
  it('computes volumes from the outline area', () => {
    const r = calcRoomStorage(room(defaultStorage()));
    expect(r?.ok).toBe(true);
    if (!r?.ok) return;
    expect(r.result.storage.grossVolumeM3.value).toBeCloseTo(42 * 2.5, 6);
    expect(r.result.storage.usableVolumeM3.value).toBeCloseTo(42 * 2.5 * 0.8, 6);
    expect(r.result.fuel.lhvArKwhPerKg.value).toBeGreaterThan(0);
  });
  it('dead volume reduces usable volume', () => {
    const r = calcRoomStorage(room({ deadVolumeM3: 10 }));
    expect(r?.ok && r.result.storage.usableVolumeM3.value).toBeCloseTo(84 - 10, 6);
  });
  it('reports engine errors', () => {
    const r = calcRoomStorage({ ...room(), storage: { ...defaultStorage(), fillFactor: 1.5 } });
    expect(r && !r.ok && r.errors).toContain('eng.err.fillFactorRange');
  });
  it('angle/direction round trip', () => {
    for (const a of [0, 45, 90, 180, 270]) expect(angleDegFromDirection(directionFromAngleDeg(a))).toBeCloseTo(a, 1);
  });
  it('add/patch/remove outputs and refills', () => {
    let s = addOutput(defaultStorage(), 'o1', room());
    expect(s.outputs[0]!.position).toEqual({ x: 3000, y: 3500, z: 600 });
    s = patchOutput(s, 'o1', { name: 'X' });
    expect(s.outputs[0]!.name).toBe('X');
    s = removeOutput(s, 'o1');
    expect(s.outputs).toHaveLength(0);
    s = addRefill(s, 'f1', room());
    expect(s.refillOpenings[0]!.position.y).toBe(7000);
  });
});
