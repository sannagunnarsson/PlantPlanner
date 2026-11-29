import { describe, expect, it } from 'vitest';
import type { WorldPort } from '@/networks/types';
import {
  buildRoute, decideAttach, findPortAt, initialDiameter, initialZ, isRiser, isSameXyWord, layerForNetwork, parseNetworkKeyword,
  phaseForAttachments, pushPoint3, segmentReadout, DEFAULT_Z_MM,
} from './logic';

const port = (over: Partial<WorldPort> = {}): WorldPort => ({
  elementId: 'boiler', portId: 'out', name: 'Out', network: 'water-supply',
  position: { x: 1000, y: 2000, z: 1200 }, direction: { x: 1, y: 0, z: 0 }, flow: 'out', diameterMm: 80, compatibleWith: [], ...over,
});

describe('network keywords', () => {
  it('maps Swedish and English words', () => {
    expect(parseNetworkKeyword('bränsle')).toBe('fuel');
    expect(parseNetworkKeyword('Framledning')).toBe('water-supply');
    expect(parseNetworkKeyword('retur')).toBe('water-return');
    expect(parseNetworkKeyword('vent')).toBe('ventilation');
    expect(parseNetworkKeyword('rökgas')).toBe('flue-gas');
    expect(parseNetworkKeyword('elec')).toBe('electrical');
    expect(parseNetworkKeyword('egen')).toBe('custom');
    expect(parseNetworkKeyword('1000;2000')).toBeNull();
  });
  it('picks the layer per network with fallback', () => {
    const ids = new Set(['layer-fuel', 'layer-water', 'layer-equipment']);
    expect(layerForNetwork('fuel', ids, 'x')).toBe('layer-fuel');
    expect(layerForNetwork('water-return', ids, 'x')).toBe('layer-water');
    expect(layerForNetwork('custom', ids, 'x')).toBe('layer-equipment');
    expect(layerForNetwork('flue-gas', ids, 'x')).toBe('x');
  });
});

describe('port attach decision', () => {
  const ok = () => true;
  const no = () => false;
  it('finds the nearest port within tolerance, preferring snap owners then z hint', () => {
    const a = port({ portId: 'a', position: { x: 0, y: 0, z: 100 } });
    const b = port({ portId: 'b', position: { x: 0, y: 0, z: 2000 } });
    const c = port({ portId: 'c', elementId: 'other', position: { x: 5, y: 0, z: 0 } });
    expect(findPortAt([a, b], { x: 3, y: 0 }, 10, { zHint: 1900 })?.portId).toBe('b');
    expect(findPortAt([a, c], { x: 4, y: 0 }, 10)?.portId).toBe('c');
    expect(findPortAt([a, c], { x: 4, y: 0 }, 10, { sourceIds: ['boiler'] })?.portId).toBe('a');
    expect(findPortAt([a], { x: 50, y: 0 }, 10)).toBeNull();
  });
  it('attaches compatible, rejects incompatible, none without port', () => {
    const p = port();
    expect(decideAttach(null, 'fuel', ok)).toEqual({ kind: 'none' });
    expect(decideAttach(p, 'water-supply', ok)).toEqual({ kind: 'attach', port: p });
    expect(decideAttach(p, 'fuel', no)).toEqual({ kind: 'reject', port: p });
    expect(decideAttach(p, null, no).kind).toBe('attach');
  });
});

describe('z and diameter handling', () => {
  it('start port z wins, then typed z, then default', () => {
    expect(initialZ(port(), 3000)).toBe(1200);
    expect(initialZ(null, 3000)).toBe(3000);
    expect(initialZ(null, null)).toBe(DEFAULT_Z_MM);
    expect(initialDiameter(port(), null)).toBe(80);
    expect(initialDiameter(port(), 100)).toBe(100);
    expect(initialDiameter(null, null)).toBe(50);
  });
});

describe('risers and points', () => {
  it('detects riser = same XY, different z; dedupes identical points', () => {
    const a = { x: 100, y: 100, z: 2500 };
    const b = { x: 100, y: 100, z: 3500 };
    expect(isRiser(a, b)).toBe(true);
    expect(isRiser(a, { ...a })).toBe(false);
    expect(isRiser(a, { x: 200, y: 100, z: 3500 })).toBe(false);
    expect(pushPoint3([a], { ...a })).toEqual([a]);
    expect(pushPoint3([a], b)).toEqual([a, b]);
    expect(isSameXyWord(' = ')).toBe(true);
    expect(isSameXyWord('=1')).toBe(false);
  });
  it('segment readout: length, inclination', () => {
    const r = segmentReadout({ x: 0, y: 0, z: 0 }, { x: 3000, y: 0, z: 4000 });
    expect(r.lengthMm).toBeCloseTo(5000, 6);
    expect(r.inclinationDeg).toBeCloseTo(53.13, 2);
    expect(segmentReadout({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -500 }).inclinationDeg).toBeCloseTo(-90, 6);
  });
});

describe('phase and build', () => {
  const elements = { boiler: { phase: 'proposed' }, wall: { phase: 'existing' } } as never;
  it('proposed when attached to a proposed component, with active alternative', () => {
    expect(phaseForAttachments({ elements }, [{ elementId: 'boiler', portId: 'o' }], 'alt-a')).toEqual({ phase: 'proposed', alternativeIds: ['alt-a'] });
    expect(phaseForAttachments({ elements }, [{ elementId: 'boiler', portId: 'o' }], null)).toEqual({ phase: 'proposed', alternativeIds: [] });
    expect(phaseForAttachments({ elements }, [{ elementId: 'wall', portId: 'o' }, undefined], 'alt-a')).toEqual({ phase: 'existing', alternativeIds: [] });
    expect(phaseForAttachments({ elements }, [], 'alt-a').phase).toBe('existing');
  });
  it('builds a schema-shaped route and omits absent ports', () => {
    const r = buildRoute({
      network: 'fuel', points: [{ x: 0, y: 0, z: 1 }, { x: 1000.00049, y: 0, z: 1 }], diameterMm: 80, levelId: 'l', layerId: 'layer-fuel',
      phase: 'existing', alternativeIds: [], fromPort: { elementId: 'a', portId: 'p' },
    });
    expect(r.type).toBe('route');
    expect(r.points[1]!.x).toBe(1000);
    expect(r.fromPort).toEqual({ elementId: 'a', portId: 'p' });
    expect('toPort' in r).toBe(false);
  });
});
