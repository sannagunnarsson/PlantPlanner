/** Mirror: objects -> axis point 1 -> axis point 2. Type "k" to toggle keeping the originals. */
import type { Vec2 } from '@/domain/schema';
import { dist } from '@/geometry';
import { mirrorElements } from '@/commands/modify';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { CommandGhost, Dot, Rubber, editableTargets, gatherClick, parseErrorText, parsePointText } from './common';

type Phase = 'gather' | 'axis1' | 'axis2';

export function createMirrorTool(): InteractiveTool {
  let phase: Phase = 'axis1';
  let a: Vec2 | null = null;
  let cursor: Vec2 | null = null;
  let keep = false;
  const reset = (ctx: ToolContext) => {
    phase = ctx.selection.length ? 'axis1' : 'gather';
    a = null;
    cursor = null;
    keep = false;
  };

  const run = (ctx: ToolContext, b: Vec2) => {
    if (!a || dist(a, b) < 1e-6) return;
    const ids = editableTargets(ctx);
    if (ids.length) {
      const { command, newIds } = mirrorElements(ids, a, b, keep, ctx.project);
      ctx.execute(command);
      if (keep && newIds.length) ctx.select(newIds);
      ctx.print(t(keep ? 'mod.mirroredCopy' : 'mod.mirrored', { n: ids.length }));
    }
    ctx.exit();
  };

  return {
    id: 'mirror',
    prompt: () => t(phase === 'gather' ? 'mod.pickObjects' : phase === 'axis1' ? 'mod.axis1' : 'mod.axis2', { state: t(keep ? 'mod.keep.on' : 'mod.keep.off') }),
    anchor: () => (phase === 'axis2' ? a : null),
    onActivate: reset,
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (phase === 'gather') return gatherClick(ctx, p.world);
      if (phase === 'axis1') {
        a = p.world;
        phase = 'axis2';
        ctx.refresh();
      } else run(ctx, p.world);
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      if (phase === 'axis2') ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape') {
        ctx.exit();
        return true;
      }
      if (key === 'Enter' && phase === 'gather') {
        if (!ctx.selection.length) ctx.error(t('mod.nothingSelected'));
        else phase = 'axis1';
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      if (phase !== 'gather' && (s === 'k' || s === 'keep' || s === 'behåll')) {
        keep = !keep;
        ctx.print(t(keep ? 'mod.keep.onMsg' : 'mod.keep.offMsg'));
        ctx.refresh();
        return true;
      }
      if (phase === 'gather') return false;
      const r = parsePointText(text, phase === 'axis2' ? a : null, cursor);
      if (!r) return false;
      if (!r.ok) {
        ctx.error(parseErrorText(r.error));
        return true;
      }
      if (phase === 'axis1') {
        a = r.point;
        phase = 'axis2';
        ctx.refresh();
      } else run(ctx, r.point);
      return true;
    },
    preview: (ctx) => {
      if (!a) return null;
      const ids = ctx.selection.filter((i) => ctx.project.elements[i]);
      return (
        <g>
          <Dot p={a} />
          {cursor && phase === 'axis2' && dist(a, cursor) > 1e-6 && (
            <>
              <CommandGhost ctx={ctx} command={mirrorElements(ids, a, cursor, keep, ctx.project).command} />
              <Rubber a={a} b={cursor} />
            </>
          )}
        </g>
      );
    },
  };
}
