import { describe, expect, it } from 'vitest';
import { formatLength, parseCoordinateInput, parseLength } from './units';

const val = (s: string) => {
  const r = parseLength(s);
  return r.ok ? r.value : r.error;
};

describe('parseLength', () => {
  it('parses units and Swedish decimal comma', () => {
    expect(val('1200')).toBe(1200);
    expect(val('1.2m')).toBe(1200);
    expect(val('120cm')).toBe(1200);
    expect(val('1200mm')).toBe(1200);
    expect(val('3,5 m')).toBe(3500);
    expect(val('  2,25M ')).toBe(2250);
    expect(val('-50')).toBe(-50);
    expect(val('1 200 mm')).toBe(1200);
    expect(val(',5m')).toBe(500);
  });
  it('rejects invalid input', () => {
    expect(val('')).toBe('empty');
    expect(val('abc')).toBe('invalid-number');
    expect(val('12km')).toBe('invalid-unit');
    expect(val('1,2,3')).toBe('invalid-number');
    expect(val('m')).toBe('invalid-number');
    expect(parseLength('1e3').ok).toBe(false);
  });
});

describe('formatLength', () => {
  it('formats mm and m', () => {
    expect(formatLength(1200, 'mm')).toBe('1200 mm');
    expect(formatLength(1234.6, 'mm')).toBe('1235 mm');
    expect(formatLength(3500, 'm')).toBe('3,5 m');
    expect(formatLength(3500, 'm', { decimalSeparator: '.', decimals: 2 })).toBe('3.50 m');
    expect(formatLength(-0.2, 'mm')).toBe('0 mm');
  });
});

describe('parseCoordinateInput', () => {
  const ref = { x: 1000, y: 1000 };
  it('absolute with ; and single ,', () => {
    const a = parseCoordinateInput('1200;800');
    expect(a.ok && a.value).toEqual({ point: { x: 1200, y: 800 }, mode: 'absolute' });
    const b = parseCoordinateInput('1,5m;2m');
    expect(b.ok && b.value.point).toEqual({ x: 1500, y: 2000 });
    const c = parseCoordinateInput('1200,800');
    expect(c.ok && c.value.point).toEqual({ x: 1200, y: 800 });
  });
  it('relative and polar', () => {
    const r = parseCoordinateInput('@500;-200', ref);
    expect(r.ok && r.value).toEqual({ point: { x: 1500, y: 800 }, mode: 'relative' });
    const p = parseCoordinateInput('@2000<90', ref);
    expect(p.ok && p.value).toEqual({ point: { x: 1000, y: 3000 }, mode: 'relative-polar' });
    const ap = parseCoordinateInput('1m<180');
    expect(ap.ok && ap.value.point).toEqual({ x: -1000, y: 0 });
  });
  it('errors', () => {
    expect(parseCoordinateInput('@1;2')).toEqual({ ok: false, error: 'no-reference-point' });
    expect(parseCoordinateInput('1,5,2')).toEqual({ ok: false, error: 'ambiguous-separator' });
    expect(parseCoordinateInput('100')).toEqual({ ok: false, error: 'invalid-number' });
    expect(parseCoordinateInput('1;2;3').ok).toBe(false);
    expect(parseCoordinateInput('x;2').ok).toBe(false);
    expect(parseCoordinateInput('').ok).toBe(false);
  });
});
