import { inActiveAlternative } from '@/commands/visibility';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';

/**
 * Keeps the selection inside the active alternative however it changes (picker, undo, redo,
 * command line), so Delete can never remove an element the user cannot see.
 */
export function setupSelectionSync(): () => void {
  return useProjectStore.subscribe((s, prev) => {
    const p = s.project;
    if (!p || p.activeAlternativeId === prev.project?.activeAlternativeId) return;
    const ui = useUiStore.getState();
    const keep = ui.selection.filter((id) => { const el = p.elements[id]; return !!el && inActiveAlternative(p, el); });
    if (keep.length !== ui.selection.length) ui.select(keep);
  });
}
