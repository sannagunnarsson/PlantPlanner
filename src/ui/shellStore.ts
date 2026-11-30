/** Transient shell state: dialogs, left-panel tab, command log, notices. Not part of the project. */
import { create } from 'zustand';

export type DialogId = 'start' | 'open' | 'new' | 'saveVersion' | 'versions' | 'duplicate' | 'altNew' | 'altRename' | 'altDelete' | 'confirmDelete' | null;
export type LeftTab = 'project' | 'library' | 'layers';
export interface LogLine {
  id: number;
  kind: 'in' | 'out' | 'err';
  text: string;
}
export interface Notice {
  text: string;
  kind: 'info' | 'error';
}

interface ShellState {
  dialog: DialogId;
  /** Element ids waiting for the delete confirmation dialog. */
  pendingDelete: string[];
  leftTab: LeftTab;
  log: LogLine[];
  notice: Notice | null;
  openDialog: (d: Exclude<DialogId, null>) => void;
  confirmDelete: (ids: string[]) => void;
  closeDialog: () => void;
  setLeftTab: (t: LeftTab) => void;
  pushLog: (kind: LogLine['kind'], text: string) => void;
  clearLog: () => void;
  notify: (text: string, kind?: Notice['kind']) => void;
}

let logSeq = 0;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export const useShellStore = create<ShellState>((set) => ({
  dialog: null,
  pendingDelete: [],
  leftTab: 'project',
  log: [],
  notice: null,
  openDialog: (dialog) => set({ dialog }),
  confirmDelete: (ids) => set({ dialog: 'confirmDelete', pendingDelete: ids }),
  closeDialog: () => set({ dialog: null, pendingDelete: [] }),
  setLeftTab: (leftTab) => set({ leftTab }),
  pushLog: (kind, text) => set((s) => ({ log: [...s.log, { id: ++logSeq, kind, text }].slice(-300) })),
  clearLog: () => set({ log: [] }),
  notify: (text, kind = 'info') => {
    clearTimeout(noticeTimer);
    set({ notice: { text, kind } });
    noticeTimer = setTimeout(() => set({ notice: null }), kind === 'error' ? 9000 : 3500);
  },
}));
