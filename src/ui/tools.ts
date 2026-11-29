import { MousePointer2, Hand, BrickWall, SquareDashed, DoorOpen, Box, Spline, Ruler, RulerDimensionLine, Columns2 } from 'lucide-react';
import type { ComponentType } from 'react';
import { useUiStore, type ToolId } from '@/store/uiStore';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';
import { hasTool } from '@/render2d/tools/registry';
import '@/render2d/tools';

export interface ToolDef {
  id: ToolId;
  key: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  /** Legacy flag; availability is now decided by the tool registry (see isToolImplemented). */
  implemented: boolean;
  /** Milestone in which a not-yet-built tool lands (shown in the planned tooltip). Default 2. */
  plannedMilestone?: number;
}

/** Toolbar tools in display order; `key` is the single-letter hotkey. */
export const TOOLS: ToolDef[] = [
  { id: 'select', key: 'V', icon: MousePointer2, implemented: true },
  { id: 'pan', key: 'H', icon: Hand, implemented: true },
  { id: 'wall', key: 'W', icon: BrickWall, implemented: false },
  { id: 'room', key: 'R', icon: SquareDashed, implemented: false },
  { id: 'opening', key: 'O', icon: DoorOpen, implemented: false },
  { id: 'obstacle', key: 'B', icon: Columns2, implemented: false },
  { id: 'component', key: 'C', icon: Box, implemented: false },
  { id: 'route', key: 'P', icon: Spline, implemented: false, plannedMilestone: 3 },
  { id: 'measure', key: 'M', icon: Ruler, implemented: false },
  { id: 'dimension', key: 'D', icon: RulerDimensionLine, implemented: false },
];

export const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** select/pan are built into the viewport; every other tool is available once it registers an InteractiveTool. */
export function isToolImplemented(id: ToolId): boolean {
  return id === 'select' || id === 'pan' || hasTool(id);
}

/** Milestone a planned tool lands in (per ToolDef, default 2). */
export const plannedMilestoneOf = (id: ToolId): number => TOOLS.find((x) => x.id === id)?.plannedMilestone ?? 2;

/** Text for tooltips/notices: "<tool>: planerad – milstolpe N". */
export function plannedToolText(id: ToolId): string {
  return t('shell.toolPlanned', { name: t(`shell.tool.${id}`), m: plannedMilestoneOf(id) });
}

/** Activate a tool, or show the planned notice when it is not built yet. Returns whether it was activated. */
export function requestTool(id: ToolId): boolean {
  if (!isToolImplemented(id)) {
    useShellStore.getState().notify(plannedToolText(id));
    return false;
  }
  useUiStore.getState().setTool(id);
  return true;
}
