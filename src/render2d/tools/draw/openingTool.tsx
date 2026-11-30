/**
 * Opening tool: hover highlights the host wall, click places the opening centred at the
 * projected cursor (stored as offsetAlongMm). Typed: "b 900"/"w 900" width, "h 2100" height,
 * kind keyword (dörr/fönster/öppning/lucka), plain length = offset from the wall start on the
 * highlighted wall, "x;y" = place at the wall nearest that point. Space/Tab flips the door swing.
 */
import type { Vec2, WallElement } from '@/domain/schema';
import { openingWorld } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { isElementVisible } from '@/commands/visibility';
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { keyword, lengthOption, looksLikePoint, parsePointInput } from './input';
import { findHostWall, nameSequentially, overlappingOpening, nextSwing, OPENING_DEFAULTS, offsetAlongWall, placeOpening, type OpeningKind, type OpeningPlacement, type Swing } from './logic';
import { BAD, PGroup, PWallBand } from './preview';
import { OpeningView } from '../../ElementViews';
import { pts } from '../../drawStyle';

export const OPENING_KINDS: Record<string, OpeningKind> = {
  door: 'door', dörr: 'door', dorr: 'door',
  window: 'window', fönster: 'window', fonster: 'window',
  opening: 'opening', öppning: 'opening', oppning: 'opening', hål: 'opening', hal: 'opening',
  hatch: 'hatch', lucka: 'hatch',
};
const HOVER_PX = 8;
/** A click repeating the last placement within this time/distance is the second half of a double-click. */
const REPEAT_MS = 500;
const REPEAT_PX = 6;

export function createOpeningTool(): InteractiveTool {
  let kind: OpeningKind = 'door';
  let widthMm: number | null = null;
  let heightMm: number | null = null;
  let swing: Swing = 'left-in';
  let hostId: string | null = null;
  let offset = 0;
  let lastPlaced: { hostId: string; offset: number; t: number } | null = null;

  const lang = () => useUiStore.getState().language;
  const draft = () => {
    const d = OPENING_DEFAULTS[kind];
    return { openingKind: kind, widthMm: widthMm ?? d.widthMm, heightMm: heightMm ?? d.heightMm, sillHeightMm: d.sillHeightMm, swing };
  };
  const walls = (ctx: ToolContext): WallElement[] =>
    Object.values(ctx.project.elements).filter((e): e is WallElement => e.type === 'wall' && isElementVisible(ctx.project, e));
  const host = (ctx: ToolContext): WallElement | null => {
    const w = hostId ? ctx.project.elements[hostId] : undefined;
    return w?.type === 'wall' ? w : null;
  };
  const placement = (ctx: ToolContext): OpeningPlacement | null => {
    const w = host(ctx);
    return w ? placeOpening(w, offset, draft(), ctx.layerFor('opening')) : null;
  };
  const kindName = () => t(`shell.openingKind.${kind}`);

  const hover = (p: Vec2, ctx: ToolContext, tolMm: number) => {
    const w = findHostWall(walls(ctx), p, tolMm);
    hostId = w?.id ?? null;
    if (w) offset = offsetAlongWall(w, p);
  };

  const place = (ctx: ToolContext) => {
    const pl = placement(ctx);
    if (!pl) {
      ctx.error(t('canvas.opening.noWall'));
      return;
    }
    if (!pl.ok) {
      ctx.error(t('canvas.opening.invalid', { kind: kindName(), reason: t(`canvas.fit.${pl.reason}`) }));
      return;
    }
    // A double-click (or a second click on the just placed opening) must not stack a duplicate.
    const now = performance.now();
    const last = lastPlaced;
    if (last && last.hostId === pl.opening.hostWallId && now - last.t < REPEAT_MS && Math.abs(last.offset - pl.opening.offsetAlongMm) <= REPEAT_PX / ctx.scale) return;
    const clash = overlappingOpening(ctx.project.elements, pl.opening);
    if (clash) {
      ctx.error(t('canvas.opening.overlap', { kind: kindName(), other: clash.name || t(`shell.openingKind.${clash.openingKind}`) }));
      return;
    }
    const [opening] = nameSequentially([pl.opening], ctx.project.elements, kindName());
    ctx.execute(addElements([opening!]));
    ctx.select([opening!.id]);
    lastPlaced = { hostId: opening!.hostWallId, offset: opening!.offsetAlongMm, t: now };
    ctx.print(t('canvas.opening.created', { kind: kindName(), off: formatNumber(lang(), pl.opening.offsetAlongMm, 0) }));
    ctx.refresh();
  };

  return {
    id: 'opening',
    prompt: (ctx) => {
      const pl = placement(ctx);
      const vars = { kind: kindName(), w: formatNumber(lang(), draft().widthMm, 0), off: formatNumber(lang(), offset, 0) };
      if (!pl) return t('canvas.opening.hover', vars);
      if (!pl.ok) return t('canvas.opening.invalid', { kind: kindName(), reason: t(`canvas.fit.${pl.reason}`) });
      return t('canvas.opening.place', vars);
    },
    anchor: () => null,
    onPointerMove: (p, ctx) => {
      hover(p.world, ctx, HOVER_PX / ctx.scale);
      ctx.refresh();
    },
    onPointerDown: (p, ctx) => {
      hover(p.world, ctx, HOVER_PX / ctx.scale);
      place(ctx);
    },
    onKey: (key, ctx) => {
      if (key === ' ' || key === 'Tab') {
        if (kind !== 'door') return key === 'Tab';
        swing = nextSwing(swing);
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      const k = keyword(s, OPENING_KINDS);
      if (k) {
        kind = k;
        widthMm = null;
        heightMm = null;
        ctx.print(t('canvas.opt.openingKind', { v: kindName() }));
        ctx.refresh();
        return true;
      }
      if (s === 'flip' || s === 'vänd' || s === 'vand') {
        swing = nextSwing(swing);
        ctx.refresh();
        return true;
      }
      const w = lengthOption(s, ['bredd', 'width', 'b', 'w']);
      if (w) {
        if (!w.ok) ctx.error(t(`canvas.err.${w.error}`));
        else {
          widthMm = w.value;
          ctx.print(t('canvas.opt.width', { v: formatNumber(lang(), w.value, 0) }));
          ctx.refresh();
        }
        return true;
      }
      const h = lengthOption(s, ['höjd', 'hojd', 'height', 'h']);
      if (h) {
        if (!h.ok) ctx.error(t(`canvas.err.${h.error}`));
        else {
          heightMm = h.value;
          ctx.print(t('canvas.opt.height', { v: formatNumber(lang(), h.value, 0) }));
          ctx.refresh();
        }
        return true;
      }
      if (!looksLikePoint(s)) return false;
      if (!s.includes(';') && !s.includes('<') && !s.startsWith('@')) {
        // plain length: offset along the highlighted wall
        const wall = host(ctx);
        if (!wall) {
          ctx.error(t('canvas.opening.noWall'));
          return true;
        }
        const r = lengthOption(`o ${s}`, ['o'], false);
        if (!r || !r.ok) {
          ctx.error(t(`canvas.err.${r && !r.ok ? r.error : 'invalid-number'}`));
          return true;
        }
        offset = r.value;
        place(ctx);
        return true;
      }
      const r = parsePointInput(s, null, null);
      if (!r.ok) {
        ctx.error(t(`canvas.err.${r.error}`));
        return true;
      }
      hover(r.point, ctx, 1);
      place(ctx);
      return true;
    },
    preview: (ctx) => {
      const wall = host(ctx);
      if (!wall) return null;
      const pl = placement(ctx)!;
      const ow = openingWorld(pl.opening, wall);
      return (
        <PGroup testId="tool-preview-opening">
          <PWallBand a={wall.start} b={wall.end} thicknessMm={wall.thicknessMm} />
          {pl.ok ? (
            <OpeningView el={pl.opening} host={wall} />
          ) : (
            <polygon points={pts(ow.polygon)} fill={BAD} fillOpacity={0.35} stroke={BAD} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          )}
        </PGroup>
      );
    },
  };
}

registerTool('opening', createOpeningTool);
