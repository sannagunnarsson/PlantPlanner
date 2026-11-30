/**
 * Shared command-line grammar for the drawing tools (pure, no React).
 *
 *   point   := geometry.parseCoordinateInput   "x;y", "@dx;dy", "@len<ang", "len<ang"
 *            | length                           plain length along the current direction
 *                                               (cursor direction from the anchor; else last
 *                                               segment direction; else +X)
 *   option  := key ws? value                     e.g. "t 250", "h3500", "z -1500"
 */
import { add, dist, normalize, parseCoordinateInput, parseLength, parseAngle, sub, type ParseError, type Vec2 } from '@/geometry';

export type PointInputResult = { ok: true; point: Vec2 } | { ok: false; error: ParseError };

/** Resolve typed point input. `cursor` is the last pointer position (for the plain-length direction). */
export function parsePointInput(text: string, anchor: Vec2 | null, cursor: Vec2 | null, fallbackDir?: Vec2): PointInputResult {
  const s = text.trim();
  // "6000,0" after a first point: Swedish decimal comma (a length of 6000.0 mm) or "x,y"? Never guess.
  if (anchor && /^[+-]?\d+,\d+$/.test(s)) return { ok: false, error: 'ambiguous-separator' };
  // With an anchor, a single length ("2,5 m") is direct distance entry, even though the
  // coordinate grammar would read "2,5" as the point (2; 5). Use ';' for coordinates.
  if (anchor && !/[;<@]/.test(s) && parseLength(s).ok) return lengthAlong(parseLength(s), anchor, cursor, fallbackDir);
  const c = parseCoordinateInput(s, anchor ?? undefined);
  if (c.ok) return { ok: true, point: c.value.point };
  if (c.error === 'no-reference-point') return c;
  const l = parseLength(s);
  if (!l.ok) return { ok: false, error: c.error === 'empty' ? l.error : c.error };
  if (!anchor) return { ok: false, error: 'no-reference-point' };
  return lengthAlong(l, anchor, cursor, fallbackDir);
}

function lengthAlong(l: { ok: true; value: number } | { ok: false; error: ParseError }, anchor: Vec2, cursor: Vec2 | null, fallbackDir?: Vec2): PointInputResult {
  if (!l.ok) return l;
  let dir = cursor && dist(cursor, anchor) > 1e-6 ? normalize(sub(cursor, anchor)) : null;
  if (!dir && fallbackDir && Math.hypot(fallbackDir.x, fallbackDir.y) > 1e-9) dir = normalize(fallbackDir);
  dir ??= { x: 1, y: 0 };
  return { ok: true, point: add(anchor, { x: dir.x * l.value, y: dir.y * l.value }) };
}

/** True when the text is meant as a coordinate/length (so a parse failure should be reported). */
export function looksLikePoint(text: string): boolean {
  const s = text.trim();
  return /^[@+\-.,\d]/.test(s) || s.includes(';') || s.includes('<');
}

/**
 * Match "key value" (or "keyvalue") where key is one of `keys` (case-insensitive).
 * Returns the raw value string, or null if the key does not match.
 */
export function matchOption(text: string, keys: readonly string[]): string | null {
  const s = text.trim().toLowerCase();
  for (const k of keys) {
    if (s === k) return '';
    if (s.startsWith(k)) {
      const rest = s.slice(k.length);
      if (/^\s/.test(rest) || /^[+\-.,\d]/.test(rest)) return rest.trim();
    }
  }
  return null;
}

export type OptionResult<T> = { ok: true; value: T } | { ok: false; error: ParseError } | null;

/** Length option, e.g. "t 250" → 250. Null if the key does not match. */
export function lengthOption(text: string, keys: readonly string[], positive = true): OptionResult<number> {
  const v = matchOption(text, keys);
  if (v === null) return null;
  const l = parseLength(v);
  if (!l.ok) return l;
  if (positive && !(l.value > 0)) return { ok: false, error: 'invalid-number' };
  return l;
}

/** Angle option, e.g. "r 30". */
export function angleOption(text: string, keys: readonly string[]): OptionResult<number> {
  const v = matchOption(text, keys);
  if (v === null) return null;
  return parseAngle(v);
}

/** Look a keyword up in a synonym table (case-insensitive, exact word). */
export function keyword<T extends string>(text: string, table: Readonly<Record<string, T>>): T | null {
  return table[text.trim().toLowerCase()] ?? null;
}
