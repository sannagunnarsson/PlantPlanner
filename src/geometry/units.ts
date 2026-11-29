/**
 * Length parsing/formatting and CAD coordinate entry.
 *
 * LENGTH GRAMMAR (case-insensitive, surrounding whitespace ignored):
 *   length  := sign? number ws? unit?
 *   sign    := '+' | '-'
 *   number  := digits ( ('.' | ',') digits )?          e.g. 1200, 1.2, 3,5, .5 / ,5
 *            | group3 ( ' ' ddd )+ ( ('.'|',') digits )?   Swedish thousands: "1 200"
 *   unit    := 'mm' | 'cm' | 'dm' | 'm'                 default: mm
 * A comma is ALWAYS a decimal separator in a length ("3,5 m" = 3500 mm). No exponent notation.
 *
 * COORDINATE GRAMMAR (whitespace around tokens ignored):
 *   coord     := absolute | relative | polar | relPolar
 *   absolute  := length SEP length                 "1200;800", "1,2m;0,8m", "1200,800"
 *   relative  := '@' length SEP length             "@500;0"   (relative to reference point)
 *   relPolar  := '@' length '<' angle               "@1500<90" (relative, polar)
 *   polar     := length '<' angle                   "1500<45"  (absolute polar, from origin)
 *   angle     := sign? number ( 'd' | '°' )?         degrees CCW, 0° = +X
 *   SEP       := ';'  — preferred, since ',' is the Swedish decimal comma.
 *              | ','  — accepted only when the input contains no ';' and exactly one ','.
 *                       "1,5,2" is ambiguous and rejected; write "1,5;2".
 */
import { fromAngleDeg, add, type Vec2 } from './vec';

export type LengthUnit = 'mm' | 'cm' | 'dm' | 'm';

export type ParseError = 'empty' | 'invalid-number' | 'invalid-unit' | 'ambiguous-separator' | 'no-reference-point';

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: ParseError };

const UNIT_FACTOR: Record<LengthUnit, number> = { mm: 1, cm: 10, dm: 100, m: 1000 };

const NUMBER_RE = /^([+-])?\s*((?:\d{1,3}(?:[   ]\d{3})+|\d+)?(?:[.,]\d+)?)\s*([a-zA-Z°]*)$/;

function parseNumberWithSuffix(raw: string): { value: number; suffix: string } | ParseError {
  const s = raw.trim();
  if (s === '') return 'empty';
  const m = NUMBER_RE.exec(s);
  if (!m) return 'invalid-number';
  const body = m[2] ?? '';
  if (body === '' || !/\d/.test(body)) return 'invalid-number';
  const normalized = body.replace(/[   ]/g, '').replace(',', '.');
  const v = Number(normalized);
  if (!Number.isFinite(v)) return 'invalid-number';
  return { value: m[1] === '-' ? -v : v, suffix: (m[3] ?? '').toLowerCase() };
}

/** Parse a user length to mm. Unitless input uses `defaultUnit` (mm). */
export function parseLength(input: string, defaultUnit: LengthUnit = 'mm'): ParseResult<number> {
  const r = parseNumberWithSuffix(input);
  if (typeof r === 'string') return { ok: false, error: r };
  const unit = r.suffix === '' ? defaultUnit : r.suffix;
  if (!(unit in UNIT_FACTOR)) return { ok: false, error: 'invalid-unit' };
  return { ok: true, value: r.value * UNIT_FACTOR[unit as LengthUnit] };
}

/** Parse an angle in degrees (optional 'd' or '°' suffix). */
export function parseAngle(input: string): ParseResult<number> {
  const r = parseNumberWithSuffix(input);
  if (typeof r === 'string') return { ok: false, error: r };
  if (r.suffix !== '' && r.suffix !== 'd' && r.suffix !== '°') return { ok: false, error: 'invalid-unit' };
  return { ok: true, value: r.value };
}

export interface FormatLengthOptions {
  /** Decimal places; default 0 for mm, 3 for m (trailing zeros trimmed). */
  decimals?: number;
  /** Default ',' (Swedish UI default). */
  decimalSeparator?: ',' | '.';
  /** Append unit symbol (default true). */
  withUnit?: boolean;
}

export function formatLength(mm: number, unit: 'mm' | 'm', opts: FormatLengthOptions = {}): string {
  const sep = opts.decimalSeparator ?? ',';
  const value = unit === 'm' ? mm / 1000 : mm;
  const decimals = opts.decimals ?? (unit === 'm' ? 3 : 0);
  let s = value.toFixed(decimals);
  if (opts.decimals === undefined && s.includes('.')) s = s.replace(/\.?0+$/, '');
  if (/^-0(\.0*)?$/.test(s)) s = s.slice(1);
  s = s.replace('.', sep);
  return opts.withUnit === false ? s : `${s} ${unit}`;
}

export type CoordinateMode = 'absolute' | 'relative' | 'polar' | 'relative-polar';

export interface ParsedCoordinate {
  point: Vec2;
  mode: CoordinateMode;
}

/**
 * Parse CAD coordinate entry (see grammar above). `reference` is the last point, required for
 * '@' forms. Unitless lengths are mm.
 */
export function parseCoordinateInput(input: string, reference?: Vec2): ParseResult<ParsedCoordinate> {
  let s = input.trim();
  if (s === '') return { ok: false, error: 'empty' };
  const relative = s.startsWith('@');
  if (relative) s = s.slice(1).trim();
  if (relative && !reference) return { ok: false, error: 'no-reference-point' };
  const base: Vec2 = relative && reference ? reference : { x: 0, y: 0 };

  if (s.includes('<')) {
    const parts = s.split('<');
    if (parts.length !== 2) return { ok: false, error: 'invalid-number' };
    const l = parseLength(parts[0]!);
    if (!l.ok) return l;
    const a = parseAngle(parts[1]!);
    if (!a.ok) return a;
    return {
      ok: true,
      value: { point: add(base, fromAngleDeg(a.value, l.value)), mode: relative ? 'relative-polar' : 'polar' },
    };
  }

  let parts: string[];
  if (s.includes(';')) {
    parts = s.split(';');
  } else {
    const commas = (s.match(/,/g) ?? []).length;
    if (commas === 0) return { ok: false, error: 'invalid-number' };
    if (commas > 1) return { ok: false, error: 'ambiguous-separator' };
    parts = s.split(',');
  }
  if (parts.length !== 2) return { ok: false, error: 'ambiguous-separator' };
  const x = parseLength(parts[0]!);
  if (!x.ok) return x;
  const y = parseLength(parts[1]!);
  if (!y.ok) return y;
  return {
    ok: true,
    value: { point: { x: base.x + x.value, y: base.y + y.value }, mode: relative ? 'relative' : 'absolute' },
  };
}
