/** Calibrate a reference image: pick two raw points on it, type the real distance. */
import { parseLength, type Vec2 } from '@/geometry';
import type { Id, ReferenceImageElement } from '@/domain/schema';
import type { Command } from '@/store/projectStore';
import { isEditable } from '@/commands/elements';
import { calibrateReferenceImage } from '@/import/calibrate';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { Dot, Seg, Tag, fmtLen, fmtNum, parsePointText } from './common';

export function createCalibrateTool(): InteractiveTool {
  let imageId: Id | null = null;
  let p1: Vec2 | null = null;
  let p2: Vec2 | null = null;
  let cursor: Vec2 | null = null;

  const reset = () => { p1 = null; p2 = null; cursor = null; };

  const image = (ctx: ToolContext): ReferenceImageElement | null => {
    const el = imageId ? ctx.project.elements[imageId] : undefined;
    return el && el.type === 'reference-image' ? el : null;
  };

  function adopt(ctx: ToolContext): void {
    const sel = ctx.selection.map((id) => ctx.project.elements[id]).find((e) => e?.type === 'reference-image');
    if (sel) imageId = sel.id;
  }

  function point(w: Vec2, ctx: ToolContext) {
    if (!image(ctx)) {
      const hit = ctx.pick(w);
      if (hit?.type === 'reference-image') { imageId = hit.id; ctx.select([hit.id]); ctx.refresh(); }
      else ctx.error(t('meas.cal.needImage'));
      return;
    }
    if (!p1) p1 = w;
    else if (!p2) {
      if (Math.hypot(w.x - p1.x, w.y - p1.y) < 1e-6) { ctx.error(t('meas.err.degenerate')); return; }
      p2 = w;
    }
    ctx.refresh();
  }

  return {
    id: 'calibrate',
    prompt: (ctx) => (!image(ctx) ? t('meas.cal.pick') : !p1 ? t('meas.cal.first') : !p2 ? t('meas.cal.second') : t('meas.cal.distance')),
    anchor: () => null,
    onActivate: (ctx) => {
      adopt(ctx);
      const el = image(ctx);
      if (el && !isEditable(ctx.project, el)) { ctx.error(t('meas.cal.locked')); imageId = null; }
    },
    onDeactivate: () => { reset(); imageId = null; },
    onPointerDown: (p, ctx) => point(p.raw, ctx),
    onPointerMove: (p, ctx) => { cursor = p.raw; if (p1) ctx.refresh(); },
    onKey: (key, ctx) => {
      if (key === 'Escape' && p1) { reset(); ctx.refresh(); return true; }
      return false;
    },
    onInput: (text, ctx) => {
      const el = image(ctx);
      if (el && p1 && p2) {
        const l = parseLength(text, 'mm');
        if (!l.ok || !(l.value > 0)) { ctx.error(t('meas.cal.badDistance')); return true; }
        const asset = ctx.project.assets[el.assetId];
        if (!asset) { ctx.error(t('meas.cal.noAsset')); return true; }
        if (!isEditable(ctx.project, el)) { ctx.error(t('meas.cal.locked')); return true; }
        const res = calibrateReferenceImage(el, asset, p1, p2, l.value);
        const cmd: Command = {
          label: 'Calibrate reference image',
          labelKey: 'cmd.calibrate',
          apply: (d) => {
            const e = d.elements[el.id];
            if (e?.type !== 'reference-image') return;
            e.mmPerPixel = res.mmPerPixel;
            e.position = res.position;
            e.calibrated = true;
          },
        };
        ctx.execute(cmd);
        ctx.print(t('meas.out.calibrated', {
          before: fmtNum(el.mmPerPixel, 4), after: fmtNum(res.mmPerPixel, 4),
          measured: fmtLen(res.measuredMm), real: fmtLen(l.value),
        }));
        ctx.print(t('meas.cal.verify'));
        reset();
        ctx.refresh();
        return true;
      }
      const pt = parsePointText(text, p1);
      if (!pt) return false;
      point(pt, ctx);
      return true;
    },
    preview: () => {
      if (!p1) return null;
      const end = p2 ?? cursor;
      return (
        <g pointerEvents="none">
          <Dot p={p1} />
          {end && <Seg a={p1} b={end} />}
          {p2 && <Dot p={p2} />}
          {end && <Tag at={{ x: (p1.x + end.x) / 2, y: (p1.y + end.y) / 2 }} text={fmtLen(Math.hypot(end.x - p1.x, end.y - p1.y))} />}
        </g>
      );
    },
  };
}
