/** Project lifecycle: open/new/save/versions/import/export/autosave. UI calls these functions. */
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import {
  listProjects, loadProject, saveProject, saveVersion, loadVersion, deleteProject, duplicateProject, type ProjectSummary,
} from '@/persistence/db';
import { deserializeProject, exportProjectFile } from '@/persistence/fileIO';
import { createEmptyProject } from '@/domain/factory';
import { newId } from '@/commands/elements';
import type { Project } from '@/domain/schema';
import { t } from '@/i18n';
import { useShellStore } from '@/ui/shellStore';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const notify = (text: string, kind: 'info' | 'error' = 'info') => useShellStore.getState().notify(text, kind);

export async function saveNow(silent = false): Promise<void> {
  const { project, revision } = useProjectStore.getState();
  if (!project) return;
  try {
    await saveProject(project);
    if (useProjectStore.getState().revision === revision) useProjectStore.getState().markSaved();
    if (!silent) notify(t('shell.notice.saved'));
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

/** Replace the open project with `project`, persisting it first. */
async function adopt(project: Project, persist = true): Promise<void> {
  if (useProjectStore.getState().dirty) await saveNow(true);
  if (persist) await saveProject(project);
  useProjectStore.getState().load(project);
  const ui = useUiStore.getState();
  ui.select([]);
  ui.setTool('select');
  ui.setPlacingDefinition(null);
  useShellStore.getState().closeDialog();
}

export async function newProject(name: string): Promise<void> {
  try {
    await adopt(createEmptyProject(name.trim() || t('shell.dlg.newDefault')));
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function openProject(id: string): Promise<boolean> {
  try {
    const p = await loadProject(id);
    if (!p) throw new Error('Not found');
    await adopt(p, false);
    return true;
  } catch (e) {
    notify(t('shell.notice.openError', { msg: msg(e) }), 'error');
    return false;
  }
}

export async function duplicateCurrent(name: string): Promise<void> {
  const p = useProjectStore.getState().project;
  if (!p) return;
  try {
    if (useProjectStore.getState().dirty) await saveNow(true);
    const copy = await duplicateProject(useProjectStore.getState().project!, name.trim() || p.name);
    await adopt(copy, false);
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function duplicateById(id: string): Promise<void> {
  try {
    const p = await loadProject(id);
    if (!p) return;
    const copy = await duplicateProject(p, t('shell.dlg.copySuffix', { name: p.name }));
    await adopt(copy, false);
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function deleteById(id: string): Promise<void> {
  try {
    await deleteProject(id);
    if (useProjectStore.getState().project?.id === id) {
      useProjectStore.getState().close();
      useShellStore.getState().openDialog('start');
    }
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function saveNamedVersion(name: string): Promise<void> {
  const p = useProjectStore.getState().project;
  if (!p) return;
  try {
    const rec = await saveVersion(p, name);
    await saveNow(true);
    useShellStore.getState().closeDialog();
    notify(t('shell.notice.versionSaved', { name: rec.name }));
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function restoreVersion(versionId: string, name: string): Promise<void> {
  try {
    const p = await loadVersion(versionId);
    if (!p) throw new Error('Not found');
    await adopt(p); // overwrites the working copy with the restored version
    notify(t('shell.notice.restored', { name }));
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export function exportCurrent(): void {
  const p = useProjectStore.getState().project;
  if (p) exportProjectFile(p);
}

export interface ImportError { message: string; detail: string }

/** Import a project JSON text. Returns a translated error (plus technical detail) or null. */
export async function importText(text: string): Promise<ImportError | null> {
  try {
    let p = deserializeProject(text);
    const existing = await listProjects();
    if (existing.some((x) => x.id === p.id)) p = { ...p, id: newId('prj') };
    await adopt(p);
    notify(t('shell.notice.imported', { name: p.name }));
    return null;
  } catch (e) {
    return { message: t('shell.notice.importError'), detail: msg(e) };
  }
}

/** Open a file picker and import the chosen JSON. `onError` receives the message (defaults to a notice). */
export function pickAndImport(onError?: (e: ImportError) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const err = await importText(await file.text());
    if (err) (onError ?? ((e) => notify(`${e.message} (${e.detail})`, 'error')))(err);
  };
  input.click();
}

const demoModules = import.meta.glob<{ createDemoProject: () => Project }>('/src/demo/demoProject.ts');

export async function loadDemo(): Promise<void> {
  const loader = demoModules['/src/demo/demoProject.ts'];
  if (!loader) {
    notify(t('shell.notice.demoMissing'), 'error');
    return;
  }
  try {
    const m = await loader();
    const demo = m.createDemoProject();
    // Never overwrite a demo the user has edited: open a fresh copy beside it instead.
    if (useProjectStore.getState().dirty) await saveNow(true); // unsaved edits count as edits too
    const stored = await loadProject(demo.id);
    const edited = !!stored && stored.updatedAt !== stored.createdAt;
    await adopt(edited ? { ...demo, id: newId('prj') } : demo);
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

/** Open the built-in fictional example as a new project (fresh id, so existing work is never overwritten). */
export async function loadExample(): Promise<void> {
  try {
    const m = await import('@/demo/exampleProject');
    await adopt(m.createExampleProject(newId('prj')));
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
}

export async function listAll(): Promise<ProjectSummary[]> {
  return listProjects();
}

/** Called once at startup: open the most recent project or show the start dialog. */
export async function initSession(): Promise<void> {
  try {
    const list = await listProjects();
    const first = list[0];
    if (first && (await openProject(first.id))) return;
  } catch (e) {
    notify(t('shell.notice.error', { msg: msg(e) }), 'error');
  }
  useShellStore.getState().openDialog('start');
}

/** Debounced autosave (2 s after the last revision change while dirty). Returns a disposer. */
export function setupAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsub = useProjectStore.subscribe((s, prev) => {
    if (s.revision === prev.revision) return;
    clearTimeout(timer);
    if (s.dirty && s.project) timer = setTimeout(() => void saveNow(true), 2000);
  });
  return () => {
    clearTimeout(timer);
    unsub();
  };
}
