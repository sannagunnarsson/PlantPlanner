/**
 * Shared helpers for the modify tools: selection gathering, typed-input parsing and ghost
 * previews. A ghost is produced by running the real command on a throw-away Immer copy of the
 * project, so the preview always matches what the command will do.
 */
import type { ReactNode } from 'react';
import { produce } from 'immer';
import type { Command } from '@/store/projectStore';
import type { Element, Id, Project, Vec2 } from '@/domain/schema';
import { dist, normalize, parseCoordinateInput, parseLength, sub, type ParseError } from '@/geometry';
import { isEditable } from '@/commands/elements';
import { expandGroups } from '@/commands/modify';
import { t } from '@/i18n';
import { elementShape } from '../../shapes';
import type { ToolContext } from '../types';

export const OVERLAY = 'var(--color-accent)';
export const NS = 'non-scaling-stroke' as const;

// ------------------------------------------------------------------ selection

/** Selected ids that still exist and are not openings (openings follow their host wall). */
export function selectedIds(ctx: ToolContext): Id[] {
  return ctx.selection.filter((id) => {
    const el = ctx.project.elements[id];
    return el && el.type !== 'opening';
  });
}

/** Editable subset of the selection; reports locked elements. Returns [] (and prints) if nothing can change. */
export function editableTargets(ctx: ToolContext): Id[] {
  const all = selectedIds(ctx);
  const ok = all.filter((id) => isEditable(ctx.project, ctx.project.elements[id]!));
  if (all.length && !ok.length) ctx.error(t('canvas.locked'));
  else if (ok.length < all.length) ctx.print(t('canvas.lockedSome', { n: all.length - ok.length }));
  return ok;
}

/** Click-to-toggle object picking used before a modify operation when nothing is selected. */
export function gatherClick(ctx: ToolContext, world: Vec2): void {
  const hit = ctx.pick(world);
  if (!hit) return;
  const ids = expandGroups(ctx.project, [hit.id]);
  const sel = new Set(ctx.selection);
  if (ids.every((i) => sel.has(i))) for (const i of ids) sel.delete(i);
  else for (const i of ids) sel.add(i);
  ctx.select(Array.from(sel));
}

// ------------------------------------------------------------------ typed input

export type PointText = { ok: true; point: Vec2 } | { ok: false; error: ParseError } | null;

/** True if the text is meant as a number/coordinate (so a parse failure should be reported). */
export const looksNumeric = (text: string): boolean => /^[@+\-.,\d]/.test(text.trim()) || /[;<]/.test(text);

/**
 * Typed point: "x;y", "@dx;dy", "@len<ang", or a plain length along the cursor direction from
 * `anchor`. Null when the text is not numeric at all.
 */
export function parsePointText(text: string, anchor: Vec2 | null, cursor: Vec2 | null): PointText {
  if (!looksNumeric(text)) return null;
  const c = parseCoordinateInput(text, anchor ?? undefined);
  if (c.ok) return { ok: true, point: c.value.point };
  if (c.error === 'no-reference-point') return c;
  const l = parseLength(text);
  if (!l.ok) return c;
  if (!anchor) return { ok: false, error: 'no-reference-point' };
  const dir = cursor && dist(cursor, anchor) > 1e-6 ? normalize(sub(cursor, anchor)) : { x: 1, y: 0 };
  return { ok: true, point: { x: anchor.x + dir.x * l.value, y: anchor.y + dir.y * l.value } };
}

export const parseErrorText = (e: ParseError): string => t(`mod.err.${e}`);

// ------------------------------------------------------------------ previews

export interface GhostItem {
  el: Element;
  doc: Project;
}

/** Run a command on a throw-away copy and return changed/new elements (+ openings of changed walls). */
export function previewElements(project: Project, command: Command): GhostItem[] {
  let next: Project;
  try {
    next = produce(project, (d) => command.apply(d));
  } catch {
    return [];
  }
  const out: GhostItem[] = [];
  const changedWalls = new Set<Id>();
  for (const el of Object.values(next.elements)) {
    if (project.elements[el.id] !== el) {
      out.push({ el, doc: next });
      if (el.type === 'wall') changedWalls.add(el.id);
    }
  }
  for (const el of Object.values(next.elements)) {
    if (el.type === 'opening' && changedWalls.has(el.hostWallId) && project.elements[el.id] === el) out.push({ el, doc: next });
  }
  return out;
}

const pts = (ps: Vec2[], close: boolean) => (ps.length ? `M${ps.map((p) => `${p.x} ${p.y}`).join('L')}${close ? 'Z' : ''}` : '');

/** Dashed accent outline of elements (as they would be after the command). */
export function Ghost({ elements, fill = true }: { elements: GhostItem[]; fill?: boolean }): ReactNode {
  let rings = '';
  let lines = '';
  for (const { el, doc } of elements) {
    const sh = elementShape(el, doc);
    if (!sh) continue;
    for (const r of sh.rings) rings += pts(r, true);
    for (const l of sh.lines) lines += pts(l.pts, false);
  }
  return (
    <g pointerEvents="none">
      {rings && <path d={rings} fill={fill ? OVERLAY : 'none'} fillOpacity={0.1} stroke={OVERLAY} strokeWidth={1.25} strokeDasharray="5 3" vectorEffect={NS} />}
      {lines && <path d={lines} fill="none" stroke={OVERLAY} strokeWidth={1.5} strokeDasharray="5 3" vectorEffect={NS} />}
    </g>
  );
}

/** Ghost of the result of `command` (empty if it changes nothing). */
export function CommandGhost({ ctx, command }: { ctx: ToolContext; command: Command }): ReactNode {
  return <Ghost elements={previewElements(ctx.project, command)} />;
}

export function Rubber({ a, b }: { a: Vec2; b: Vec2 }): ReactNode {
  return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={OVERLAY} strokeWidth={1} strokeDasharray="6 4" vectorEffect={NS} pointerEvents="none" />;
}

export function Dot({ p }: { p: Vec2 }): ReactNode {
  return <circle cx={p.x} cy={p.y} r={3} fill={OVERLAY} vectorEffect={NS} pointerEvents="none" />;
}

/** Outline highlight of the element under the cursor (pick stages). */
export function Hover({ ctx, at, accept }: { ctx: ToolContext; at: Vec2 | null; accept?: (el: Element) => boolean }): ReactNode {
  const el = at ? ctx.pick(at) : null;
  if (!el || (accept && !accept(el))) return null;
  return <Ghost elements={[{ el, doc: ctx.project }]} fill={false} />;
}
