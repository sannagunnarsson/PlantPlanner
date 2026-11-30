/**
 * Obstacle tool (column / beam / obstacle / stair / slope). Default: two opposite corners
 * (in the frame rotated by the current angle). "s 400;400" switches to centre mode with that
 * size (next point = centre). "r 30" sets the rotation, "h 3000" the height, kind by keyword.
 */
import type { Vec2 } from '@/domain/schema';
import { dist, parseLength, rectanglePolygon } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { angleOption, keyword, lengthOption, looksLikePoint, matchOption, parsePointInput } from './input';
import { buildObstacle, nextRoomNumber, OBSTACLE_DEFAULTS, rectFromCorners, type ObstacleKind } from './logic';
import { PGroup, PPolyline, PVertex } from './preview';
import { RectSizeLabel } from './sizeLabel';

export const OBSTACLE_KINDS: Record<string, ObstacleKind> = {
  column: 'column', pelare: 'column',
  beam: 'beam', balk: 'beam',
  obstacle: 'obstacle', hinder: 'obstacle',
  stair: 'stair', trappa: 'stair',
  slope: 'slope', ramp: 'slope',
};

const SAME_PX = 4;
const DRAG_PX = 6;

export function createObstacleTool(): InteractiveTool {
  let kind: ObstacleKind = 'obstacle';
  let first: Vec2 | null = null;
  let cursor: Vec2 | null = null;
  let rotationDeg = 0;
  let heightMm: number | null = null;
  let size: { w: number; d: number } | null = null;

  const lang = () => useUiStore.getState().language;
  const f = (n: number) => formatNumber(lang(), n, 0);
  const kindName = () => t(`shell.obstacleKind.${kind}`);

  const rectFor = (p: Vec2) =>
    size ? { position: p, widthMm: size.w, depthMm: size.d } : first ? rectFromCorners(first, p, rotationDeg) : null;

  const create = (p: Vec2, ctx: ToolContext) => {
    const rect = rectFor(p);
    if (!rect || !(rect.widthMm > 0) || !(rect.depthMm > 0)) {
      ctx.error(t('canvas.obstacle.zero'));
      return;
    }
    const d = OBSTACLE_DEFAULTS[kind];
    const el = buildObstacle(kind, rect, {
      rotationDeg, heightMm: heightMm ?? d.heightMm, baseElevationMm: d.baseElevationMm, levelId: ctx.levelId, layerId: ctx.layerFor('obstacle'),
      name: `${kindName()} ${nextRoomNumber(ctx.project.elements, kindName(), 'obstacle')}`,
    });
    ctx.execute(addElements([el]));
    ctx.select([el.id]);
    ctx.print(t('canvas.obstacle.created', { kind: kindName(), w: f(el.widthMm), d: f(el.depthMm) }));
    first = null;
    ctx.refresh();
  };

  const point = (p: Vec2, ctx: ToolContext) => {
    if (size || first) create(p, ctx);
    else {
      first = { x: p.x, y: p.y };
      ctx.refresh();
    }
  };

  /**
   * Pointer variant: a second click on the first corner (the second half of a double-click, or a
   * click without moving) is ignored instead of reporting a zero size; a press-drag-release
   * draws the rectangle in one gesture.
   */
  let pressedFirst = false;
  const pointerPoint = (p: { world: Vec2; raw: Vec2 }, ctx: ToolContext) => {
    pressedFirst = false;
    if (!size && first && dist(p.raw, first) <= SAME_PX / ctx.scale) return;
    const hadFirst = !!first || !!size;
    point(p.world, ctx);
    pressedFirst = !hadFirst;
  };

  return {
    id: 'obstacle',
    prompt: () => {
      const vars = { kind: kindName(), r: f(rotationDeg), h: f(heightMm ?? OBSTACLE_DEFAULTS[kind].heightMm), w: f(size?.w ?? 0), d: f(size?.d ?? 0) };
      if (size) return t('canvas.obstacle.center', vars);
      return t(first ? 'canvas.obstacle.second' : 'canvas.obstacle.first', vars);
    },
    anchor: () => first,
    ownLabel: () => !!first,
    freePoint: () => !!first,
    onDeactivate: () => {
      first = null;
    },
    onPointerDown: (p, ctx) => pointerPoint(p, ctx),
    onPointerUp: (p, ctx) => {
      if (!pressedFirst) return;
      pressedFirst = false;
      if (first && dist(p.raw, first) > DRAG_PX / ctx.scale) create(p.world, ctx);
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape' || key === 'Backspace') {
        if (first) first = null;
        else if (size && key === 'Escape') size = null;
        else return false;
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      const k = keyword(s, OBSTACLE_KINDS);
      if (k) {
        kind = k;
        ctx.print(t('canvas.opt.obstacleKind', { v: kindName() }));
        ctx.refresh();
        return true;
      }
      const sz = matchOption(s, ['storlek', 'size', 's']);
      if (sz !== null) {
        if (sz === '' || sz === 'off' || sz === 'av') size = null;
        else {
          const [a = '', b = ''] = sz.split(';');
          const w = parseLength(a);
          const d = parseLength(b);
          if (!w.ok || !d.ok || !(w.value > 0) || !(d.value > 0)) {
            ctx.error(t('canvas.obstacle.sizeErr'));
            return true;
          }
          size = { w: w.value, d: d.value };
          first = null;
        }
        ctx.refresh();
        return true;
      }
      const r = angleOption(s, ['rotation', 'vinkel', 'r']);
      if (r) {
        if (!r.ok) ctx.error(t(`canvas.err.${r.error}`));
        else {
          rotationDeg = r.value;
          ctx.print(t('canvas.opt.rotation', { v: f(r.value) }));
          ctx.refresh();
        }
        return true;
      }
      const h = lengthOption(s, ['höjd', 'hojd', 'height', 'h']);
      if (h) {
        if (!h.ok) ctx.error(t(`canvas.err.${h.error}`));
        else {
          heightMm = h.value;
          ctx.print(t('canvas.opt.height', { v: f(h.value) }));
          ctx.refresh();
        }
        return true;
      }
      if (!looksLikePoint(s)) return false;
      const res = parsePointInput(s, first, cursor);
      if (!res.ok) {
        ctx.error(t(`canvas.err.${res.error}`));
        return true;
      }
      point(res.point, ctx);
      return true;
    },
    preview: () => {
      if (!cursor) return null;
      const rect = size || first ? rectFor(cursor) : null;
      return (
        <PGroup testId="tool-preview-obstacle">
          {rect && <PPolyline points={rectanglePolygon(rect.position, rect.widthMm, rect.depthMm, rotationDeg)} closed fill="var(--color-accent)" />}
          {first && <PVertex at={first} />}
          {first && !size && <RectSizeLabel a={first} b={cursor} rotationDeg={rotationDeg} />}
        </PGroup>
      );
    },
  };
}

registerTool('obstacle', createObstacleTool);
