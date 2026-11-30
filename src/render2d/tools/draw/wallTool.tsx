/**
 * Wall tool: chained centreline segments. Click or type points; Enter / right-click / double-click
 * ends the chain, "c" closes it to the first point, Backspace removes the last point.
 * Options: "t 250" thickness, "h 3500" height. Each chain = one command adding all walls.
 */
import type { Vec2 } from '@/domain/schema';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { dist, sub } from '@/geometry';
const CLOSE_PX = 8;
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { lengthOption, looksLikePoint, parsePointInput } from './input';
import { buildWallChain, nameSequentially, pushPoint } from './logic';
import { PGroup, PLine, PVertex, PWallBand } from './preview';

const CLOSE_WORDS = new Set(['c', 'close', 'stäng', 'stang', 'st']);
const fmt = (n: number) => formatNumber(useUiStore.getState().language, n, 0);

export function createWallTool(): InteractiveTool {
  let points: Vec2[] = [];
  let cursor: Vec2 | null = null;
  let thicknessMm = 200;
  let heightMm = 3000;

  const reset = () => {
    points = [];
  };

  const commit = (ctx: ToolContext, closed: boolean): boolean => {
    if (points.length < 2 || (closed && points.length < 3)) {
      ctx.error(t('canvas.err.tooFew', { n: closed ? 3 : 2 }));
      return false;
    }
    const walls = nameSequentially(buildWallChain(points, closed, { thicknessMm, heightMm, levelId: ctx.levelId, layerId: ctx.layerFor('wall') }), ctx.project.elements, t('shell.type.wall'));
    if (walls.length === 0) return false;
    ctx.execute(addElements(walls));
    ctx.select(walls.map((w) => w.id));
    ctx.print(t('canvas.wall.created', { n: walls.length }));
    reset();
    ctx.refresh();
    return true;
  };

  const addPoint = (p: Vec2, ctx: ToolContext) => {
    points = pushPoint(points, p);
    ctx.refresh();
  };

  return {
    id: 'wall',
    prompt: () =>
      t(points.length === 0 ? 'canvas.wall.start' : 'canvas.wall.next', { t: fmt(thicknessMm), h: fmt(heightMm) }),
    anchor: () => points[points.length - 1] ?? null,
    onDeactivate: () => reset(),
    onPointerDown: (p, ctx) => {
      // Clicking the first point again closes the chain.
      const first = points[0];
      if (first && points.length >= 3 && dist(p.raw, first) <= CLOSE_PX / ctx.scale) {
        commit(ctx, true);
        return;
      }
      addPoint(p.world, ctx);
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onDoubleClick: (_p, ctx) => {
      if (points.length >= 2) commit(ctx, false);
    },
    onKey: (key, ctx) => {
      // 'c' closes the chain while a draft is active (and must not switch tools).
      if (key.toLowerCase() === 'c' && points.length > 0) {
        commit(ctx, true);
        return true;
      }
      if (key === 'Enter') {
        if (points.length === 0) return false;
        if (points.length === 1) {
          reset();
          ctx.refresh();
          return true;
        }
        return commit(ctx, false) || true;
      }
      if (key === 'Escape') {
        if (points.length === 0) return false;
        // Like CAD polylines: Esc keeps the segments already drawn and only drops the rubber band.
        if (points.length >= 2) return commit(ctx, false) || true;
        reset();
        ctx.refresh();
        return true;
      }
      if (key === 'Backspace') {
        if (points.length === 0) return false;
        points = points.slice(0, -1);
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      if (CLOSE_WORDS.has(s)) {
        commit(ctx, true);
        return true;
      }
      if (s === 'e' || s === 'end' || s === 'klar' || s === 'slut') {
        if (points.length >= 2) commit(ctx, false);
        else reset();
        ctx.refresh();
        return true;
      }
      const th = lengthOption(s, ['tjocklek', 'thickness', 't']);
      if (th) {
        if (!th.ok) ctx.error(t(`canvas.err.${th.error}`));
        else {
          thicknessMm = th.value;
          ctx.print(t('canvas.opt.thickness', { v: fmt(th.value) }));
          ctx.refresh();
        }
        return true;
      }
      const h = lengthOption(s, ['höjd', 'hojd', 'height', 'h']);
      if (h) {
        if (!h.ok) ctx.error(t(`canvas.err.${h.error}`));
        else {
          heightMm = h.value;
          ctx.print(t('canvas.opt.height', { v: fmt(h.value) }));
          ctx.refresh();
        }
        return true;
      }
      if (!looksLikePoint(s)) return false;
      const last = points[points.length - 1] ?? null;
      const prev = points[points.length - 2];
      const r = parsePointInput(s, last, cursor, last && prev ? sub(last, prev) : undefined);
      if (!r.ok) {
        ctx.error(t(`canvas.err.${r.error}`));
        return true;
      }
      addPoint(r.point, ctx);
      return true;
    },
    preview: () => {
      if (points.length === 0) return null;
      const last = points[points.length - 1]!;
      return (
        <PGroup testId="tool-preview-wall">
          {points.slice(1).map((p, i) => <PWallBand key={i} a={points[i]!} b={p} thicknessMm={thicknessMm} />)}
          {points.slice(1).map((p, i) => <PLine key={`c${i}`} a={points[i]!} b={p} />)}
          {cursor && <PWallBand a={last} b={cursor} thicknessMm={thicknessMm} />}
          {cursor && <PLine a={last} b={cursor} />}
          {cursor && points.length >= 2 && <PLine a={cursor} b={points[0]!} dashed width={1} />}
          {points.map((p, i) => <PVertex key={`v${i}`} at={p} />)}
        </PGroup>
      );
    },
  };
}

registerTool('wall', createWallTool);
