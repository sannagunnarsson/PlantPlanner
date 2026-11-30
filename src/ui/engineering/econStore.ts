/** Transient UI state of the energy/economics workspace sheet (not part of the project). */
import { create } from 'zustand';

export type EconTab = 'inputs' | 'energy' | 'economy' | 'sensitivity' | 'trace';
export const ECON_TABS: EconTab[] = ['inputs', 'energy', 'economy', 'sensitivity', 'trace'];

interface EconState {
  open: boolean;
  tab: EconTab;
  /** Field id (see fieldIds in model.ts) to focus on the Indata tab; cleared once focused. */
  focusField: string | null;
  openSheet: (tab?: EconTab) => void;
  close: () => void;
  setTab: (tab: EconTab) => void;
  /** Jump to an input field on the Indata tab. */
  goToField: (fieldId: string) => void;
  clearFocus: () => void;
}

export const useEconStore = create<EconState>((set) => ({
  open: false,
  tab: 'inputs',
  focusField: null,
  openSheet: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  close: () => set({ open: false, focusField: null }),
  setTab: (tab) => set({ tab }),
  goToField: (focusField) => set({ open: true, tab: 'inputs', focusField }),
  clearFocus: () => set({ focusField: null }),
}));
