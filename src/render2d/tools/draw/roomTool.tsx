/**
 * Room tool: polygon by points (same grammar as walls). Closes by clicking the first vertex,
 * "c" or Enter (>= 3 points). Self-intersecting outlines are rejected. Options: "v"/"w" toggles
 * walls along the outline (same command), room kind keyword, "z -1500" floor elevation.
 */
import type { Vec2 } from '@/domain/schema';
import { area, dist, sub } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { keyword, lengthOption, looksLikePoint, matchOption, parsePointInput } from './input';
import { buildRoom, buildWallChain, checkRoomOutline, nameSequentially, nextRoomNumber, pushPoint, type RoomKind } from './logic';
import { BAD, PGroup, PLine, PPolyline, PVertex } from './preview';

const CLOSE_WORDS = new Set(['c', 'close', 'stäng', 'stang']);
const WALL_TOGGLE = new Set(['v', 'w', 'väggar', 'vaggar', 'walls']);
export const ROOM_KINDS: Record<string, RoomKind> = {
  room: 'room', rum: 'room',
  storage: 'storage', lager: 'storage', förråd: 'storage', forrad: 'storage', bränslelager: 'storage', branslelager: 'storage',
  culvert: 'culvert', kulvert: 'culvert',
  shaft: 'shaft', schakt: 'shaft',
  outdoor: 'outdoor', ute: 'outdoor', utomhus: 'outdoor',
};
const CLOSE_PX = 8;
const WALL_THICKNESS = 200;

export function createRoomTool(): InteractiveTool {
  let points: Vec2[] = [];
  let cursor: Vec2 | null = null;
  let withWalls = false;
  let roomKind: RoomKind = 'room';
  let floorZ = 0;
  let ceiling = 3000;
  let invalid = false;

  const lang = () => useUiStore.getState().language;
  const reset = () => {
    points = [];
    invalid = false;
  };

  const commit = (ctx: ToolContext): boolean => {
    const r = checkRoomOutline(points);
    if (!r.ok) {
      invalid = r.reason === 'self-intersecting';
      ctx.error(r.reason === 'too-few' ? t('canvas.err.tooFew', { n: 3 }) : t(`canvas.room.${r.reason}`));
      ctx.refresh();
      return false;
    }
    const prefix = t('canvas.room.prefix');
    const room = buildRoom(r.outline, {
      name: `${prefix} ${nextRoomNumber(ctx.project.elements, prefix)}`,
      roomKind,
      floorElevationMm: floorZ,
      ceilingHeightMm: ceiling,
      levelId: ctx.levelId,
      layerId: ctx.layerFor('room'),
    });
    const walls = withWalls
      ? nameSequentially(buildWallChain(r.outline, true, { thicknessMm: WALL_THICKNESS, heightMm: ceiling, baseElevationMm: floorZ, levelId: ctx.levelId, layerId: ctx.layerFor('wall') }), ctx.project.elements, t('shell.type.wall'))
      : [];
    ctx.execute(addElements([room, ...walls]));
    ctx.select([room.id]);
    ctx.print(t('canvas.room.created', { name: room.name, a: formatNumber(lang(), area(r.outline) / 1e6, 2) }));
    reset();
    ctx.refresh();
    return true;
  };

  const add = (p: Vec2, ctx: ToolContext) => {
    points = pushPoint(points, p);
    invalid = false;
    ctx.refresh();
  };

  const opts = () => ({
    kind: t(`shell.roomKind.${roomKind}`),
    walls: t(withWalls ? 'shell.cmd.on' : 'shell.cmd.off'),
    z: formatNumber(lang(), floorZ, 0),
  });

  return {
    id: 'room',
    prompt: () => t(points.length === 0 ? 'canvas.room.first' : 'canvas.room.next', opts()),
    anchor: () => points[points.length - 1] ?? null,
    onDeactivate: () => reset(),
    onPointerDown: (p, ctx) => {
      const first = points[0];
      if (first && points.length >= 3 && dist(p.raw, first) <= CLOSE_PX / ctx.scale) {
        commit(ctx);
        return;
      }
      add(p.world, ctx);
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onDoubleClick: (_p, ctx) => {
      if (points.length >= 3) commit(ctx);
    },
    onKey: (key, ctx) => {
      if (key === 'Enter') {
        if (points.length === 0) return false;
        commit(ctx);
        return true;
      }
      if (key === 'Escape') {
        if (points.length === 0) return false;
        reset();
        ctx.refresh();
        return true;
      }
      if (key === 'Backspace') {
        if (points.length === 0) return false;
        points = points.slice(0, -1);
        invalid = false;
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      if (CLOSE_WORDS.has(s)) {
        commit(ctx);
        return true;
      }
      const wallsArg = matchOption(s, ['väggar', 'vaggar', 'walls']);
      if (WALL_TOGGLE.has(s) || (wallsArg !== null && wallsArg !== '')) {
        if (wallsArg === 'on' || wallsArg === 'på' || wallsArg === 'pa') withWalls = true;
        else if (wallsArg === 'off' || wallsArg === 'av') withWalls = false;
        else withWalls = !withWalls;
        ctx.print(t('canvas.opt.walls', { v: opts().walls }));
        ctx.refresh();
        return true;
      }
      const kind = keyword(s, ROOM_KINDS);
      if (kind) {
        roomKind = kind;
        ctx.print(t('canvas.opt.roomKind', { v: opts().kind }));
        ctx.refresh();
        return true;
      }
      const z = lengthOption(s, ['z'], false);
      if (z) {
        if (!z.ok) ctx.error(t(`canvas.err.${z.error}`));
        else {
          floorZ = z.value;
          ctx.print(t('canvas.opt.floorZ', { v: formatNumber(lang(), z.value, 0) }));
          ctx.refresh();
        }
        return true;
      }
      const h = lengthOption(s, ['höjd', 'hojd', 'height', 'h']);
      if (h) {
        if (!h.ok) ctx.error(t(`canvas.err.${h.error}`));
        else {
          ceiling = h.value;
          ctx.print(t('canvas.opt.height', { v: formatNumber(lang(), h.value, 0) }));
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
      add(r.point, ctx);
      return true;
    },
    preview: (ctx) => {
      if (points.length === 0) return null;
      const last = points[points.length - 1]!;
      const color = invalid ? BAD : undefined;
      const nearFirst = !!cursor && points.length >= 3 && dist(cursor, points[0]!) <= CLOSE_PX / ctx.scale;
      return (
        <PGroup testId="tool-preview-room">
          {points.length >= 2 && <PPolyline points={cursor ? [...points, cursor] : points} closed fill={color ?? 'var(--color-accent)'} color="transparent" />}
          <PPolyline points={points} color={color} />
          {cursor && <PLine a={last} b={cursor} color={color} />}
          {cursor && points.length >= 2 && <PLine a={cursor} b={points[0]!} dashed width={1} color={color} />}
          {points.map((p, i) => <PVertex key={i} at={p} hot={i === 0 && nearFirst} color={color} />)}
        </PGroup>
      );
    },
  };
}

registerTool('room', createRoomTool);
