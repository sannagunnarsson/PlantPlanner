import { MousePointer2, Hand, BrickWall, SquareDashed, DoorOpen, Box, Spline, Ruler, RulerDimensionLine } from 'lucide-react';
import type { ComponentType } from 'react';
import type { ToolId } from '@/store/uiStore';

export interface ToolDef {
  id: ToolId;
  key: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
}

/** Toolbar tools in display order; `key` is the single-letter hotkey. */
export const TOOLS: ToolDef[] = [
  { id: 'select', key: 'V', icon: MousePointer2 },
  { id: 'pan', key: 'H', icon: Hand },
  { id: 'wall', key: 'W', icon: BrickWall },
  { id: 'room', key: 'R', icon: SquareDashed },
  { id: 'opening', key: 'O', icon: DoorOpen },
  { id: 'component', key: 'C', icon: Box },
  { id: 'route', key: 'P', icon: Spline },
  { id: 'measure', key: 'M', icon: Ruler },
  { id: 'dimension', key: 'D', icon: RulerDimensionLine },
];

export const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
