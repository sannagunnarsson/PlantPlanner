/**
 * Component placement: places uiStore.placingDefinitionId centred at the cursor. Space/Tab
 * rotates +90°, a typed angle ("90", "r 90", "<90") sets the rotation, "x;y" places exactly.
 * New instances are 'proposed' and belong to the active alternative (if any). The tool stays
 * active for repeated placement.
 */
import type { ComponentDefinition, Vec2 } from '@/domain/schema';
import { normalizeAngleDeg, parseAngle } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { angleOption, looksLikePoint, parsePointInput } from './input';
import { buildComponent } from './logic';
import { PGroup } from './preview';
import { ComponentView } from '../../ElementViews';

export function createComponentTool(): InteractiveTool {
  let rotationDeg = 0;
  let cursor: Vec2 | null = null;

  const def = (ctx: ToolContext): ComponentDefinition | null => {
    const id = useUiStore.getState().placingDefinitionId;
    return (id && ctx.project.componentDefinitions[id]) || null;
  };
  const f = (n: number) => formatNumber(useUiStore.getState().language, n, 0);

  const place = (p: Vec2, ctx: ToolContext) => {
    const d = def(ctx);
    if (!d) {
      ctx.error(t('canvas.component.pick'));
      return;
    }
    const el = buildComponent(d, p, rotationDeg, { levelId: ctx.levelId, layerId: ctx.layerFor('component'), activeAlternativeId: ctx.activeAlternativeId });
    ctx.execute(addElements([el]));
    ctx.select([el.id]);
    ctx.print(t('canvas.component.created', { name: d.name, r: f(el.rotationDeg) }));
    ctx.refresh();
  };

  const rotate = (deg: number, ctx: ToolContext) => {
    rotationDeg = normalizeAngleDeg(deg);
    ctx.refresh();
  };

  return {
    id: 'component',
    prompt: (ctx) => {
      const d = def(ctx);
      return d ? t('canvas.component.place', { name: d.name, r: f(rotationDeg) }) : t('canvas.component.pick');
    },
    anchor: () => null,
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      ctx.refresh();
    },
    onPointerDown: (p, ctx) => place(p.world, ctx),
    onKey: (key, ctx) => {
      // Esc leaves the tool but keeps the just placed component selected (the global Esc would clear it).
      if (key === 'Escape') {
        ctx.exit();
        return true;
      }
      if (key === ' ' || key === 'Tab') {
        rotate(rotationDeg + 90, ctx);
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      const r = angleOption(s, ['rotation', 'vinkel', 'r']) ?? (s.startsWith('<') ? parseAngle(s.slice(1)) : null);
      if (r) {
        if (!r.ok) ctx.error(t(`canvas.err.${r.error}`));
        else rotate(r.value, ctx);
        return true;
      }
      if (!looksLikePoint(s)) return false;
      if (!s.includes(';') && !s.includes('<') && !s.startsWith('@')) {
        const a = parseAngle(s);
        if (!a.ok) ctx.error(t(`canvas.err.${a.error}`));
        else rotate(a.value, ctx);
        return true;
      }
      const res = parsePointInput(s, null, cursor);
      if (!res.ok) {
        ctx.error(t(`canvas.err.${res.error}`));
        return true;
      }
      place(res.point, ctx);
      return true;
    },
    preview: (ctx) => {
      const d = def(ctx);
      if (!d || !cursor) return null;
      const el = buildComponent(d, cursor, rotationDeg, { levelId: ctx.levelId, layerId: ctx.layerFor('component'), activeAlternativeId: null });
      return (
        <PGroup testId="tool-preview-component">
          <g opacity={0.65}>
            <ComponentView el={{ ...el, id: 'preview' }} def={d} />
          </g>
        </PGroup>
      );
    },
  };
}

registerTool('component', createComponentTool);
