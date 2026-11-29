/**
 * Project document store. The ONLY way to mutate the project is `execute(command)`,
 * which records Immer patches so every change is undoable and logged in history.
 */
import { create } from 'zustand';
import { enablePatches, produceWithPatches, applyPatches, type Patch } from 'immer';
import type { Project } from '@/domain/schema';

enablePatches();

export interface Command {
  /** Short human-readable label shown in command history, e.g. "Move 2 objects". */
  label: string;
  /** i18n key for `label` (commands stay pure; the History tab translates it, falling back to `label`). */
  labelKey?: string;
  labelVars?: Record<string, string | number>;
  /** Mutates the Immer draft. Must be deterministic and must not touch anything else. */
  apply: (draft: Project) => void;
}

export interface HistoryEntry {
  label: string;
  labelKey?: string;
  labelVars?: Record<string, string | number>;
  at: string;
  patches: Patch[];
  inverse: Patch[];
}

interface ProjectState {
  project: Project | null;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** Incremented on every change; used by autosave. */
  revision: number;
  /** True when there are changes since the last explicit or automatic save. */
  dirty: boolean;
  load: (project: Project) => void;
  close: () => void;
  execute: (command: Command) => void;
  undo: () => void;
  redo: () => void;
  markSaved: () => void;
}

const HISTORY_LIMIT = 200;

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: null,
  undoStack: [],
  redoStack: [],
  revision: 0,
  dirty: false,

  load: (project) => set({ project, undoStack: [], redoStack: [], revision: get().revision + 1, dirty: false }),

  close: () => set({ project: null, undoStack: [], redoStack: [], dirty: false }),

  execute: (command) => {
    const { project, undoStack, revision } = get();
    if (!project) return;
    const [next, patches, inverse] = produceWithPatches(project, (draft) => {
      command.apply(draft);
      draft.updatedAt = new Date().toISOString();
    });
    // Only the timestamp changed -> no-op command, do not pollute history.
    if (patches.length <= 1 && patches.every((p) => p.path[0] === 'updatedAt')) return;
    const entry: HistoryEntry = { label: command.label, labelKey: command.labelKey, labelVars: command.labelVars, at: new Date().toISOString(), patches, inverse };
    set({
      project: next,
      undoStack: [...undoStack, entry].slice(-HISTORY_LIMIT),
      redoStack: [],
      revision: revision + 1,
      dirty: true,
    });
  },

  undo: () => {
    const { project, undoStack, redoStack, revision } = get();
    const entry = undoStack[undoStack.length - 1];
    if (!project || !entry) return;
    set({
      project: applyPatches(project, entry.inverse),
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, entry],
      revision: revision + 1,
      dirty: true,
    });
  },

  redo: () => {
    const { project, undoStack, redoStack, revision } = get();
    const entry = redoStack[redoStack.length - 1];
    if (!project || !entry) return;
    set({
      project: applyPatches(project, entry.patches),
      undoStack: [...undoStack, entry],
      redoStack: redoStack.slice(0, -1),
      revision: revision + 1,
      dirty: true,
    });
  },

  markSaved: () => set({ dirty: false }),
}));
