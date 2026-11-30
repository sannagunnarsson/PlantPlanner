import type { Id } from '@/domain/schema';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { deleteElements, deletionImpact } from '@/commands/elements';
import { visibleElements } from '@/commands/visibility';
import { duplicateElements } from '@/commands/duplicate';
import { fitToElements } from '@/render2d/fit';
import { t, translate } from '@/i18n';
import { useShellStore } from './shellStore';

export type DeleteOutcome = 'deleted' | 'blocked' | 'pending' | 'nothing';

function notifyLocked(total: number, blocked: number): void {
  const notify = useShellStore.getState().notify;
  if (blocked === total) notify(t('canvas.locked'));
  else if (blocked) notify(t('canvas.lockedSome', { n: blocked }));
}

/** Select every visible element (Edit menu, Ctrl/Cmd+A). */
export function selectAllVisible(): void {
  const { project } = useProjectStore.getState();
  useUiStore.getState().select(project ? visibleElements(project).map((e) => e.id) : []);
}

/** Perform the delete (no confirmation). Locked elements are kept, stay selected and trigger the "locked" notice. */
export function performDelete(ids: readonly Id[]): DeleteOutcome {
  const { project, execute } = useProjectStore.getState();
  if (!project) return 'nothing';
  const impact = deletionImpact(project, ids);
  const total = impact.direct.length + impact.lockedSkipped.length;
  if (total === 0) return 'nothing';
  if (impact.direct.length) execute(deleteElements(impact.direct));
  const ui = useUiStore.getState();
  const after = useProjectStore.getState().project;
  ui.select(ui.selection.filter((id) => !!after?.elements[id]));
  if (impact.direct.length) useShellStore.getState().pushLog('out', t('shell.log.deleted', { n: impact.direct.length }));
  notifyLocked(total, impact.lockedSkipped.length);
  return impact.direct.length ? 'deleted' : 'blocked';
}

/**
 * Single entry point for every delete (Delete key, canvas menu, tree menu/icon, menu bar, command line).
 * Plain deletes run at once; deletes with consequences beyond the selected objects (hosted openings,
 * detached routes) open the confirmation dialog first. Defaults to the current selection.
 */
export function deleteSelection(ids?: readonly Id[]): DeleteOutcome {
  const { project } = useProjectStore.getState();
  const target = ids ?? useUiStore.getState().selection;
  if (!project || target.length === 0) return 'nothing';
  const impact = deletionImpact(project, target);
  if (impact.direct.length && (impact.cascadedOpenings.length || impact.detachedRoutes.length)) {
    useShellStore.getState().confirmDelete([...target]);
    return 'pending';
  }
  return performDelete(target);
}

/** Duplicate (offset 500 mm), select the copies. */
export function duplicateSelection(ids?: readonly Id[]): boolean {
  const { project, execute } = useProjectStore.getState();
  const target = ids ?? useUiStore.getState().selection;
  if (!project) return false;
  const { command, newIds } = duplicateElements(target.filter((id) => project.elements[id]), project);
  if (!newIds.length) return false;
  execute(command);
  useUiStore.getState().select(newIds);
  useShellStore.getState().pushLog('out', t('shell.log.duplicated', { n: newIds.length }));
  return true;
}

/** Zoom the 2D view to the selection (or the given ids). */
export function zoomToSelection(ids?: readonly Id[]): boolean {
  const target = ids ?? useUiStore.getState().selection;
  const ok = fitToElements(target);
  if (!ok) useShellStore.getState().notify(t('shell.zoomSel.none'));
  return ok;
}

/** Show the right panel and put the cursor in the property grid's name field. */
export function focusPropertyName(): void {
  const ui = useUiStore.getState();
  if (!ui.panels.right) ui.setPanels({ right: true });
  const tryFocus = (n: number) => {
    const el = document.querySelector<HTMLInputElement>('[data-prop="name"]');
    if (el && !el.disabled) { el.focus(); el.select(); } else if (n > 0) setTimeout(() => tryFocus(n - 1), 30);
  };
  setTimeout(() => tryFocus(5), 0);
}

/** Undo / redo with a one-line trace in the command log ("Ångra: Flytta 2 objekt"). */
function stepWithLog(kind: 'undo' | 'redo'): void {
  const st = useProjectStore.getState();
  const stack = kind === 'undo' ? st.undoStack : st.redoStack;
  const top = stack[stack.length - 1];
  if (!top) return;
  const label = top.labelKey ? translate(useUiStore.getState().language, top.labelKey, top.labelVars) : top.label;
  if (kind === 'undo') st.undo(); else st.redo();
  useShellStore.getState().pushLog('out', t(kind === 'undo' ? 'shell.log.undo' : 'shell.log.redo', { label }));
}
export const undoWithLog = (): void => stepWithLog('undo');
export const redoWithLog = (): void => stepWithLog('redo');

/** Dynamic input: show the command line and type `ch` into it (digits, '-', '@', '<' while a draw tool is active). */
export function focusCommandInput(ch: string): void {
  const ui = useUiStore.getState();
  if (!ui.panels.bottom) ui.setPanels({ bottom: true });
  if (ui.bottomTab !== 'command') ui.setBottomTab('command');
  const go = (n: number) => {
    const input = document.querySelector<HTMLInputElement>('[data-command-input]');
    if (!input) { if (n > 0) setTimeout(() => go(n - 1), 30); return; }
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, input.value + ch);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.setSelectionRange(input.value.length, input.value.length);
  };
  go(5);
}
