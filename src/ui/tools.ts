import { MousePointer2, Hand, BrickWall, SquareDashed, DoorOpen, Box, Spline, Ruler, RulerDimensionLine } from 'lucide-react';
import type { ComponentType } from 'react';
import { useUiStore, type ToolId } from '@/store/uiStore';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';

export interface ToolDef {
  id: ToolId;
  key: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  /** False = drawing tool not built yet (milestone 2): shown disabled and never activated. Flip to enable. */
  implemented: boolean;
}

/** Toolbar tools in display order; `key` is the single-letter hotkey. */
export const TOOLS: ToolDef[] = [
  { id: 'select', key: 'V', icon: MousePointer2, implemented: true },
  { id: 'pan', key: 'H', icon: Hand, implemented: true },
  { id: 'wall', key: 'W', icon: BrickWall, implemented: false },
  { id: 'room', key: 'R', icon: SquareDashed, implemented: false },
  { id: 'opening', key: 'O', icon: DoorOpen, implemented: false },
  { id: 'component', key: 'C', icon: Box, implemented: false },
  { id: 'route', key: 'P', icon: Spline, implemented: false },
  { id: 'measure', key: 'M', icon: Ruler, implemented: false },
  { id: 'dimension', key: 'D', icon: RulerDimensionLine, implemented: false },
];

export const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** Tools not listed in TOOLS (obstacle, calibrate) count as not implemented. */
export function isToolImplemented(id: ToolId): boolean {
  return TOOLS.find((x) => x.id === id)?.implemented ?? false;
}

/** Text for tooltips/notices: "<tool>: Planerad – milstolpe 2". */
export function plannedToolText(id: ToolId): string {
  return t('shell.toolPlanned', { name: t(`shell.tool.${id}`) });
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
