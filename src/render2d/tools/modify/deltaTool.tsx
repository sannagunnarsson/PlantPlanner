/** Move and copy: pick objects, base point, target point (or typed displacement). Copy repeats until Enter. */
import type { Vec2 } from '@/domain/schema';
import { dist } from '@/geometry';
import { moveElements } from '@/commands/elements';
import { copyElements } from '@/commands/modify';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { CommandGhost, Dot, Rubber, editableTargets, gatherClick, parseErrorText, parsePointText } from './common';

type Phase = 'gather' | 'base' | 'target';

function createDeltaTool(id: 'move' | 'copy'): InteractiveTool {
  let phase: Phase = 'base';
  let base: Vec2 | null = null;
  let cursor: Vec2 | null = null;
  let copies = 0;
  const reset = (ctx: ToolContext) => {
    phase = ctx.selection.length ? 'base' : 'gather';
    base = null;
    cursor = null;
    copies = 0;
  };

  const run = (ctx: ToolContext, delta: Vec2) => {
    const ids = editableTargets(ctx);
    if (!ids.length || (delta.x === 0 && delta.y === 0)) {
      if (!ids.length) ctx.exit();
      return;
    }
    if (id === 'move') {
      ctx.execute(moveElements(ids, delta));
      ctx.print(t('mod.moved', { n: ids.length }));
      ctx.exit();
    } else {
      const { command, newIds } = copyElements(ids, delta, ctx.project);
      ctx.execute(command);
      copies += 1;
      ctx.print(t('mod.copied', { n: newIds.length }));
    }
  };

  const finish = (ctx: ToolContext) => {
    if (id === 'copy' && copies > 0) ctx.print(t('mod.copyDone', { n: copies }));
    ctx.exit();
  };

  return {
    id,
    prompt: () => (phase === 'gather' ? t('mod.pickObjects') : phase === 'base' ? t('mod.base') : t(id === 'copy' ? 'mod.copyTarget' : 'mod.target')),
    anchor: () => (phase === 'target' ? base : null),
    onActivate: reset,
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (phase === 'gather') return gatherClick(ctx, p.world);
      if (phase === 'base') {
        base = p.world;
        phase = 'target';
        ctx.refresh();
      } else if (base) run(ctx, { x: p.world.x - base.x, y: p.world.y - base.y });
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      if (phase === 'target') ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape') {
        finish(ctx);
        return true;
      }
      if (key === 'Enter') {
        if (phase === 'gather') {
          if (!ctx.selection.length) ctx.error(t('mod.nothingSelected'));
          else {
            phase = 'base';
            ctx.refresh();
          }
        } else finish(ctx);
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      if (phase === 'gather') return false;
      // "@dx;dy" before a base point is a direct displacement.
      if (phase === 'base' && text.trim().startsWith('@')) {
        const r = parsePointText(text, { x: 0, y: 0 }, null);
        if (r?.ok) run(ctx, r.point);
        else if (r) ctx.error(parseErrorText(r.error));
        return true;
      }
      const r = parsePointText(text, phase === 'target' ? base : null, cursor);
      if (!r) return false;
      if (!r.ok) {
        ctx.error(parseErrorText(r.error));
        return true;
      }
      if (phase === 'base') {
        base = r.point;
        phase = 'target';
        ctx.refresh();
      } else if (base) run(ctx, { x: r.point.x - base.x, y: r.point.y - base.y });
      return true;
    },
    preview: (ctx) => {
      if (phase !== 'target' || !base || !cursor || dist(base, cursor) < 1e-6) return base ? <Dot p={base} /> : null;
      const ids = ctx.selection.filter((i) => ctx.project.elements[i]);
      const delta = { x: cursor.x - base.x, y: cursor.y - base.y };
      const command = id === 'move' ? moveElements(ids, delta) : copyElements(ids, delta, ctx.project).command;
      return (
        <g>
          <CommandGhost ctx={ctx} command={command} />
          <Rubber a={base} b={cursor} />
          <Dot p={base} />
        </g>
      );
    },
  };
}

export const createMoveTool = () => createDeltaTool('move');
export const createCopyTool = () => createDeltaTool('copy');
