/** Selection-level modify actions shared by the Modify menu, the canvas context menu and the command line. */
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable } from '@/commands/elements';
import {
  alignElements, distributeElements, expandGroups, groupElements, rotateSelection90, ungroupElements, type AlignMode,
} from '@/commands/modify';
import { t } from '@/i18n';
import { useShellStore } from './shellStore';

const notify = (text: string) => useShellStore.getState().notify(text);

/** Selected element ids that exist (openings excluded: they follow their host wall). */
function selected() {
  const project = useProjectStore.getState().project;
  const sel = useUiStore.getState().selection;
  if (!project) return null;
  const ids = sel.filter((id) => project.elements[id] && project.elements[id]!.type !== 'opening');
  return { project, ids, editable: ids.filter((id) => isEditable(project, project.elements[id]!)) };
}

export function rotateSelectionBy(deg: number): void {
  const s = selected();
  if (!s || !s.ids.length) return;
  if (!s.editable.length) return notify(t('canvas.locked'));
  const cmd = rotateSelection90(s.project, s.editable, deg);
  if (cmd) useProjectStore.getState().execute(cmd);
  if (s.editable.length < s.ids.length) notify(t('canvas.lockedSome', { n: s.ids.length - s.editable.length }));
}

export function groupSelection(): void {
  const s = selected();
  if (!s) return;
  if (s.editable.length < 2) return notify(t('mod.needTwo'));
  useProjectStore.getState().execute(groupElements(s.editable));
}

export function ungroupSelection(): void {
  const s = selected();
  if (!s || !s.ids.length) return;
  useProjectStore.getState().execute(ungroupElements(s.ids));
}

export function selectionHasGroup(): boolean {
  const s = selected();
  return !!s && s.ids.some((id) => s.project.elements[id]!.groupId);
}

export function alignSelection(mode: AlignMode): void {
  const s = selected();
  if (!s) return;
  if (s.editable.length < 2) return notify(t('mod.needTwo'));
  useProjectStore.getState().execute(alignElements(s.editable, mode, 'selection-bounds'));
}

export function distributeSelection(axis: 'x' | 'y'): void {
  const s = selected();
  if (!s) return;
  if (s.editable.length < 3) return notify(t('mod.needThree'));
  useProjectStore.getState().execute(distributeElements(s.editable, axis));
}

export function toggleIsolate(): void {
  const ui = useUiStore.getState();
  const project = useProjectStore.getState().project;
  if (ui.isolateIds.length) return ui.setIsolate([]);
  if (!project || !ui.selection.length) return;
  const ids = new Set(expandGroups(project, ui.selection));
  for (const el of Object.values(project.elements)) if (el.type === 'opening' && ids.has(el.hostWallId)) ids.add(el.id);
  ui.setIsolate(Array.from(ids));
}
