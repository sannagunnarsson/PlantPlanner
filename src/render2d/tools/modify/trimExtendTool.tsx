/** Trim / extend walls: pick the boundary wall, then click walls to trim (piece you click is removed) or extend. */
import type { Id, Vec2 } from '@/domain/schema';
import { extendWall, extendWallResult, trimWall, trimWallResult } from '@/commands/modify';
import { isEditable } from '@/commands/elements';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { CommandGhost, Ghost, Hover } from './common';

function createTrimExtendTool(id: 'trim' | 'extend'): InteractiveTool {
  let boundary: Id | null = null;
  let cursor: Vec2 | null = null;
  const reset = () => {
    boundary = null;
    cursor = null;
  };

  /** The wall under `p`, if it is a different editable wall and the operation has an effect. */
  const candidate = (ctx: ToolContext, p: Vec2) => {
    const w = ctx.pick(p);
    const b = boundary ? ctx.project.elements[boundary] : null;
    if (!w || w.type !== 'wall' || b?.type !== 'wall' || w.id === b.id) return null;
    const ok = id === 'trim' ? trimWallResult(w, b, p) : extendWallResult(w, b);
    return ok ? { wall: w, boundary: b } : null;
  };

  return {
    id,
    prompt: () => t(boundary ? (id === 'trim' ? 'mod.trimTarget' : 'mod.extTarget') : id === 'trim' ? 'mod.trimBoundary' : 'mod.extBoundary'),
    anchor: () => null,
    onActivate: reset,
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (!boundary) {
        const el = ctx.pick(p.world);
        if (!el || el.type !== 'wall') return ctx.error(t('mod.needWall'));
        boundary = el.id;
        ctx.refresh();
        return;
      }
      const w = ctx.pick(p.world);
      if (w?.type === 'wall' && !isEditable(ctx.project, w)) return ctx.error(t('canvas.locked'));
      const c = candidate(ctx, p.world);
      if (!c) return ctx.error(t(id === 'trim' ? 'mod.trimNoCross' : 'mod.extNoReach'));
      ctx.execute(id === 'trim' ? trimWall(c.wall.id, c.boundary.id, p.world) : extendWall(c.wall.id, c.boundary.id, p.world));
      ctx.print(t(id === 'trim' ? 'mod.trimmed' : 'mod.extended'));
      ctx.refresh();
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape' || key === 'Enter') {
        if (boundary && key === 'Enter') {
          boundary = null; // Enter: choose a new boundary
          ctx.refresh();
        } else ctx.exit();
        return true;
      }
      return false;
    },
    preview: (ctx) => {
      if (!boundary) return <Hover ctx={ctx} at={cursor} accept={(e) => e.type === 'wall'} />;
      const b = ctx.project.elements[boundary];
      const c = cursor ? candidate(ctx, cursor) : null;
      return (
        <g>
          {b && <Ghost elements={[{ el: b, doc: ctx.project }]} fill={false} />}
          {c && cursor && (
            <CommandGhost ctx={ctx} command={id === 'trim' ? trimWall(c.wall.id, c.boundary.id, cursor) : extendWall(c.wall.id, c.boundary.id, cursor)} />
          )}
        </g>
      );
    },
  };
}

export const createTrimTool = () => createTrimExtendTool('trim');
export const createExtendTool = () => createTrimExtendTool('extend');
