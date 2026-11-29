import { describe, expect, it } from 'vitest';
import { ComponentDefinition } from '@/domain/schema';
import { directionFrom, directionToForm, fromForm, portWarnings, toForm, validateForm, withBoilerParams } from './editorModel';

const def = ComponentDefinition.parse({ id: 'a', category: 'boiler', name: 'A', widthMm: 2000, depthMm: 1000, heightMm: 1500 });

describe('editor model', () => {
  it('maps directions to unit vectors and back', () => {
    expect(directionFrom(90, 'horizontal')).toEqual({ x: 0, y: 1, z: 0 });
    expect(directionFrom(10, 'up')).toEqual({ x: 0, y: 0, z: 1 });
    expect(directionToForm({ x: 0, y: -1, z: 0 })).toEqual({ angleDeg: -90, vertical: 'horizontal' });
    expect(directionToForm({ x: 0, y: 0, z: -1 }).vertical).toBe('down');
  });
  it('stores empty weight and costs as null and round-trips', () => {
    const r = validateForm(toForm(def));
    expect(r.errors).toEqual({});
    expect(r.def?.weightKg).toBeNull();
    expect(r.def?.purchaseCostSek).toBeNull();
  });
  it('reports field errors', () => {
    const f = toForm(def);
    f.widthMm = '';
    f.name = ' ';
    const r = validateForm(f);
    expect(r.def).toBeNull();
    expect(Object.keys(r.errors).sort()).toEqual(['name', 'widthMm']);
  });
  it('boiler keys are listed empty with source unknown and saved as null', () => {
    const f = toForm(def);
    f.params = withBoilerParams(f.params);
    const raw = fromForm(f) as { parameters: Record<string, { value: unknown; source: string }> };
    expect(raw.parameters['nominalPowerKw']).toMatchObject({ value: null, source: 'unknown' });
  });
  it('warns softly for ports outside the footprint', () => {
    const f = toForm(def);
    const p = { id: 'p', name: 'p', network: 'fuel' as const, flow: 'in' as const, x: '1100', y: '0', z: '2000', angleDeg: '0', vertical: 'horizontal' as const, diameterMm: '', compatibleWith: [], parameters: {} };
    expect(portWarnings(p, f)).toEqual(['outsideXY', 'outsideZ']);
    expect(portWarnings({ ...p, x: '1050', z: '100' }, f)).toEqual([]);
  });
});
