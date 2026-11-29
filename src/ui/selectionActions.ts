import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { deleteElements, isEditable } from '@/commands/elements';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';

/**
 * Delete the current selection. Locked elements (or elements on locked layers) are kept, stay selected
 * and trigger the same "locked" notice as drag/nudge.
 */
export function deleteSelection(): void {
  const ui = useUiStore.getState();
  const { project, execute } = useProjectStore.getState();
  if (!project || ui.selection.length === 0) return;
  const ids = ui.selection.filter((id) => project.elements[id]);
  const deletable = ids.filter((id) => isEditable(project, project.elements[id]!));
  const blocked = ids.filter((id) => !deletable.includes(id));
  if (deletable.length) execute(deleteElements(deletable));
  ui.select(blocked);
  if (blocked.length === ids.length) useShellStore.getState().notify(t('canvas.locked'));
  else if (blocked.length) useShellStore.getState().notify(t('canvas.lockedSome', { n: blocked.length }));
}
