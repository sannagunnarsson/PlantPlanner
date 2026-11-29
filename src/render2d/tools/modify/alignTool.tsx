/** Align: objects -> choose mode by keyword on the command line ("left", "höger", "cx" ...; "first" toggles the reference). */
import { alignElements, type AlignMode } from '@/commands/modify';
import { t } from '@/i18n';
import type { InteractiveTool, ToolContext } from '../types';
import { editableTargets, gatherClick } from './common';

export const ALIGN_KEYWORDS: Record<string, AlignMode> = {
  left: 'left', vänster: 'left', vanster: 'left', l: 'left',
  right: 'right', höger: 'right', hoger: 'right', r: 'right',
  top: 'top', topp: 'top', överkant: 'top', overkant: 'top', t: 'top',
  bottom: 'bottom', botten: 'bottom', underkant: 'bottom', b: 'bottom',
  centerx: 'centerX', cx: 'centerX', mittx: 'centerX', 'centrera-x': 'centerX',
  centery: 'centerY', cy: 'centerY', mitty: 'centerY', 'centrera-y': 'centerY',
};

export function createAlignTool(): InteractiveTool {
  let gathering = false;
  let first = false;
  const reset = (ctx: ToolContext) => {
    gathering = ctx.selection.length < 2;
    first = false;
  };
  return {
    id: 'align',
    prompt: () => t(gathering ? 'mod.pickObjects' : 'mod.alignMode', { ref: t(first ? 'mod.ref.first' : 'mod.ref.bounds') }),
    anchor: () => null,
    onActivate: reset,
    onDeactivate: reset,
    onPointerDown: (p, ctx) => {
      if (gathering) gatherClick(ctx, p.world);
    },
    onPointerMove: () => {},
    onKey: (key, ctx) => {
      if (key === 'Escape') {
        ctx.exit();
        return true;
      }
      if (key === 'Enter' && gathering) {
        if (ctx.selection.length < 2) ctx.error(t('mod.needTwo'));
        else gathering = false;
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      if (gathering) return false;
      const s = text.trim().toLowerCase();
      if (s === 'first' || s === 'första' || s === 'forsta' || s === 'f') {
        first = !first;
        ctx.print(t(first ? 'mod.ref.first' : 'mod.ref.bounds'));
        ctx.refresh();
        return true;
      }
      const mode = ALIGN_KEYWORDS[s];
      if (!mode) return false;
      const ids = editableTargets(ctx);
      if (ids.length) {
        ctx.execute(alignElements(ctx.selection.filter((i) => ctx.project.elements[i]), mode, first ? 'first' : 'selection-bounds'));
        ctx.print(t('mod.aligned', { n: ids.length }));
      }
      ctx.exit();
      return true;
    },
    preview: () => null,
  };
}
