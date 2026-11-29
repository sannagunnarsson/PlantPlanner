/**
 * Registry of interactive tools. Each tool module registers its factory here:
 *   registerTool('wall', createWallTool)
 * and is imported once in ./index.ts. The UI treats a ToolId as implemented when a
 * factory is registered (see src/ui/tools.ts isToolImplemented).
 */
import type { ToolId } from '@/store/uiStore';
import type { ToolFactory } from './types';

const factories = new Map<ToolId, ToolFactory>();

export function registerTool(id: ToolId, factory: ToolFactory) {
  factories.set(id, factory);
}

export function getToolFactory(id: ToolId): ToolFactory | undefined {
  return factories.get(id);
}

export function hasTool(id: ToolId): boolean {
  return factories.has(id);
}
