/**
 * Aligned linear dimension: two snapped points, then the offset by cursor click or typed distance.
 * Creates one DimensionElement on the annotation layer. Angular/radial dimensions are not in the
 * schema; use the measure tool for those (not stored).
 */
import { midpoint, type Vec2 } from '@/geometry';
import { parseLength } from '@/geometry';
import { addElements, newId } from '@/commands/elements';
import type { DimensionElement } from '@/domain/schema';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { applyTypedOffset, dimensionOffsetFromCursor, makeDimensionDraft } from './math';
import { Dot, OVERLAY, NS, Seg, Tag, fmtLen, parsePointText } from './common';
import { dimensionGeom } from '../../shapes';

export function createDimensionTool(): InteractiveTool {
  let a: Vec2 | null = null;
  let b: Vec2 | null = null;
  let cursor: Vec2 | null = null;

  const reset = () => { a = null; b = null; cursor = null; };

  function commit(offsetMm: number, ctx: ToolContext) {
    const d = a && b ? makeDimensionDraft(a, b, offsetMm) : null;
    if (!d) { ctx.error(t('meas.err.degenerate')); return; }
    const el: DimensionElement = {
      id: newId('dim'),
      type: 'dimension',
      name: '',
      levelId: ctx.levelId,
      layerId: ctx.layerFor('dimension'),
      phase: 'existing',
      alternativeIds: [],
      locked: false,
      hidden: false,
      notes: '',
      ...d,
    };
    ctx.execute(addElements([el]));
    ctx.print(t('meas.out.dimension', { len: fmtLen(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y)) }));
    reset();
    ctx.refresh();
  }

  function point(w: Vec2, ctx: ToolContext) {
    if (!a) a = w;
    else if (!b) {
      if (Math.hypot(w.x - a.x, w.y - a.y) < 1e-6) { ctx.error(t('meas.err.degenerate')); return; }
      b = w;
    }
    ctx.refresh();
  }

  return {
    id: 'dimension',
    prompt: () => (!a ? t('meas.dim.first') : !b ? t('meas.dim.second') : t('meas.dim.offset')),
    anchor: () => (a && !b ? a : null),
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (a && b) commit(dimensionOffsetFromCursor(a, b, p.raw), ctx);
      else point(p.world, ctx);
    },
    onPointerMove: (p, ctx) => { cursor = a && b ? p.raw : p.world; if (a) ctx.refresh(); },
    onKey: (key, ctx) => {
      if (key === 'Escape' && a) { reset(); ctx.refresh(); return true; }
      if (key === 'Backspace' && a) { if (b) b = null; else a = null; ctx.refresh(); return true; }
      return false;
    },
    onInput: (text, ctx) => {
      if (a && b) {
        const l = parseLength(text);
        if (!l.ok || l.value === 0) return false;
        commit(applyTypedOffset(a, b, cursor ?? midpoint(a, b), l.value), ctx);
        return true;
      }
      const pt = parsePointText(text, a);
      if (!pt) return false;
      point(pt, ctx);
      return true;
    },
    preview: () => {
      if (!a) return null;
      const end = b ?? cursor;
      if (!end) return <g pointerEvents="none"><Dot p={a} /></g>;
      if (!b) {
        return <g pointerEvents="none"><Seg a={a} b={end} dash /><Dot p={a} /><Tag at={midpoint(a, end)} text={fmtLen(Math.hypot(end.x - a.x, end.y - a.y))} /></g>;
      }
      const off = cursor ? dimensionOffsetFromCursor(a, b, cursor) : 500;
      const g = dimensionGeom({ a, b, offsetMm: off });
      return (
        <g pointerEvents="none" stroke={OVERLAY} strokeWidth={1.25} vectorEffect={NS}>
          <Seg a={a} b={g.a2} dash /><Seg a={b} b={g.b2} dash /><Seg a={g.a2} b={g.b2} />
          <Dot p={a} /><Dot p={b} />
          <Tag at={midpoint(g.a2, g.b2)} text={fmtLen(g.length)} />
        </g>
      );
    },
  };
}
