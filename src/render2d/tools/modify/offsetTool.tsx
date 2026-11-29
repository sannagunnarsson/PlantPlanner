/** Offset a wall (parallel copy) or room: distance (typed or two clicks) -> pick element -> pick side. */
import type { Element, Id, Vec2 } from '@/domain/schema';
import { cross, dist, parseLength, pointPolygonRelation, sub, wallDirection } from '@/geometry';
import { canOffset, offsetElement, offsetResult, type OffsetSide } from '@/commands/modify';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { CommandGhost, Dot, Hover, Rubber } from './common';

type Phase = 'dist' | 'dist2' | 'pick' | 'side';

/** Which side of `el` the point lies on, in offsetElement terms. */
function sideOf(el: Element, p: Vec2): OffsetSide | null {
  if (el.type === 'wall') {
    const c = cross(wallDirection(el), sub(p, el.start));
    return c === 0 ? null : c > 0 ? 'left' : 'right';
  }
  if (el.type === 'room') {
    const r = pointPolygonRelation(p, el.outline);
    return r === 'boundary' ? null : r === 'inside' ? 'left' : 'right';
  }
  return null;
}

export function createOffsetTool(): InteractiveTool {
  let phase: Phase = 'dist';
  let distance = 0;
  let first: Vec2 | null = null;
  let target: Id | null = null;
  let cursor: Vec2 | null = null;
  const reset = () => {
    phase = distance > 0 ? 'pick' : 'dist';
    first = null;
    target = null;
    cursor = null;
  };

  const setDistance = (ctx: ToolContext, mm: number) => {
    if (!(mm > 0)) return ctx.error(t('mod.err.invalid-number'));
    distance = mm;
    phase = 'pick';
    ctx.print(t('mod.offsetDistSet', { d: Math.round(mm * 100) / 100 }));
    ctx.refresh();
  };

  return {
    id: 'offset',
    prompt: () => t(phase === 'dist' ? 'mod.offsetDist' : phase === 'dist2' ? 'mod.offsetDist2' : phase === 'pick' ? 'mod.offsetPick' : 'mod.offsetSide', { d: Math.round(distance * 100) / 100 }),
    anchor: () => (phase === 'dist2' ? first : null),
    onActivate: () => {
      distance = 0;
      reset();
    },
    onDeactivate: () => {
      distance = 0;
      reset();
    },
    onPointerDown: (p, ctx) => {
      if (phase === 'dist') {
        first = p.world;
        phase = 'dist2';
      } else if (phase === 'dist2' && first) {
        const d = dist(first, p.world);
        first = null;
        setDistance(ctx, d);
        return;
      } else if (phase === 'pick') {
        const el = ctx.pick(p.world);
        if (!el || !canOffset(el)) return ctx.error(t('mod.offsetNeedWallRoom'));
        target = el.id;
        phase = 'side';
      } else if (phase === 'side' && target) {
        const el = ctx.project.elements[target];
        const side = el && sideOf(el, p.world);
        if (!el || !side) return;
        if (!offsetResult(el, distance, side)) return ctx.error(t('mod.offsetInvalid'));
        const { command, newId } = offsetElement(target, distance, side);
        ctx.execute(command);
        ctx.select([newId]);
        target = null;
        phase = 'pick';
      }
      ctx.refresh();
    },
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onKey: (key, ctx) => {
      if (key === 'Escape' || key === 'Enter') {
        if (phase === 'side') {
          target = null;
          phase = 'pick';
          ctx.refresh();
        } else ctx.exit();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      if (phase === 'dist' || phase === 'pick') {
        if (!/^\s*[\d.,]/.test(text)) return false;
        const l = parseLength(text);
        if (!l.ok) {
          ctx.error(t(`mod.err.${l.error}`));
          return true;
        }
        setDistance(ctx, l.value);
        return true;
      }
      return false;
    },
    preview: (ctx) => {
      const el = target ? ctx.project.elements[target] : null;
      if (phase === 'dist2' && first && cursor) return <g><Dot p={first} /><Rubber a={first} b={cursor} /></g>;
      if (phase === 'pick') return <Hover ctx={ctx} at={cursor} accept={canOffset} />;
      if (phase === 'side' && el && cursor) {
        const side = sideOf(el, cursor);
        if (!side) return null;
        return <CommandGhost ctx={ctx} command={offsetElement(el.id, distance, side).command} />;
      }
      return null;
    },
  };
}
