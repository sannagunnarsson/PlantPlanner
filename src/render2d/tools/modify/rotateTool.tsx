/** Rotate: objects -> pivot -> reference (click / Enter for 0°) -> target direction or typed angle. */
import type { Vec2 } from '@/domain/schema';
import { angleDeg, dist, normalizeAngleDeg, parseAngle, sub } from '@/geometry';
import { rotateElements } from '@/commands/modify';
import { t } from '@/i18n';
import { Label } from '../../ElementViews';
import type { InteractiveTool, ToolContext } from '../types';
import { CommandGhost, Dot, OVERLAY, Rubber, editableTargets, gatherClick, parseErrorText, parsePointText } from './common';

type Phase = 'gather' | 'pivot' | 'ref' | 'target';

/** Smallest signed rotation in (-180, 180]. */
const wrap = (d: number) => {
  const n = normalizeAngleDeg(d);
  return n > 180 ? n - 360 : n;
};
const angleOf = (from: Vec2, to: Vec2) => angleDeg(sub(to, from));

export function createRotateTool(): InteractiveTool {
  let phase: Phase = 'pivot';
  let pivot: Vec2 | null = null;
  let refDeg = 0;
  let cursor: Vec2 | null = null;
  const reset = (ctx: ToolContext) => {
    phase = ctx.selection.length ? 'pivot' : 'gather';
    pivot = null;
    refDeg = 0;
    cursor = null;
  };

  const run = (ctx: ToolContext, deg: number) => {
    const ids = editableTargets(ctx);
    if (ids.length && pivot && Math.abs(deg) > 1e-9) {
      ctx.execute(rotateElements(ids, pivot, deg));
      ctx.print(t('mod.rotated', { n: ids.length, deg: Math.round(deg * 100) / 100 }));
    }
    ctx.exit();
  };
  const currentDelta = () => (pivot && cursor && dist(pivot, cursor) > 1e-6 ? wrap(angleOf(pivot, cursor) - refDeg) : 0);

  return {
    id: 'rotate',
    prompt: () => t(phase === 'gather' ? 'mod.pickObjects' : phase === 'pivot' ? 'mod.pivot' : phase === 'ref' ? 'mod.refAngle' : 'mod.rotTarget', { ref: Math.round(refDeg * 100) / 100 }),
    anchor: () => (phase === 'ref' || phase === 'target' ? pivot : null),
    onActivate: reset,
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (phase === 'gather') return gatherClick(ctx, p.world);
      if (phase === 'pivot') {
        pivot = p.world;
        phase = 'ref';
      } else if (phase === 'ref' && pivot) {
        if (dist(pivot, p.world) < 1e-6) return;
        refDeg = angleOf(pivot, p.world);
        phase = 'target';
      } else if (phase === 'target' && pivot) {
        if (dist(pivot, p.world) < 1e-6) return;
        run(ctx, wrap(angleOf(pivot, p.world) - refDeg));
        return;
      }
      ctx.refresh();
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      if (phase === 'ref' || phase === 'target') ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape') {
        ctx.exit();
        return true;
      }
      if (key === 'Enter') {
        if (phase === 'gather') {
          if (!ctx.selection.length) ctx.error(t('mod.nothingSelected'));
          else phase = 'pivot';
        } else if (phase === 'ref') {
          refDeg = 0;
          phase = 'target';
        } else ctx.exit();
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      if (phase === 'gather') return false;
      if (phase === 'pivot') {
        const r = parsePointText(text, null, null);
        if (!r) return false;
        if (!r.ok) ctx.error(parseErrorText(r.error));
        else {
          pivot = r.point;
          phase = 'ref';
          ctx.refresh();
        }
        return true;
      }
      // After the pivot a typed angle (degrees) rotates directly; at the target step it is the new angle.
      const a = parseAngle(text);
      if (!a.ok) return false;
      run(ctx, phase === 'target' ? a.value - refDeg : a.value);
      return true;
    },
    preview: (ctx) => {
      if (!pivot) return null;
      const ids = ctx.selection.filter((i) => ctx.project.elements[i]);
      const delta = phase === 'target' ? currentDelta() : 0;
      return (
        <g>
          <Dot p={pivot} />
          {cursor && phase !== 'pivot' && <Rubber a={pivot} b={cursor} />}
          {phase === 'target' && Math.abs(delta) > 1e-9 && <CommandGhost ctx={ctx} command={rotateElements(ids, pivot, delta)} />}
          {phase === 'target' && cursor && <Label at={cursor} text={`${Math.round(delta * 10) / 10}°`} color={OVERLAY} weight={600} dy={-12} />}
        </g>
      );
    },
  };
}
