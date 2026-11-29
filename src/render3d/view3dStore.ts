/** Transient 3D view settings (not persisted, not undoable): sections, zones, camera requests. */
import { create } from 'zustand';
import type { SectionSettings, ViewPreset } from './sceneModel';

interface View3DState {
  section: SectionSettings;
  showZones: boolean;
  /** Bumped to ask the camera rig to fit; `preset` null keeps the current view direction. */
  cameraRequest: { nonce: number; preset: ViewPreset | null };
  setHorizontal: (h: Partial<SectionSettings['horizontal']>) => void;
  setVertical: (v: Partial<SectionSettings['vertical']>) => void;
  setShowZones: (on: boolean) => void;
  requestView: (preset: ViewPreset | null) => void;
}

export const useView3DStore = create<View3DState>((set, get) => ({
  section: {
    horizontal: { enabled: false, heightMm: 1500 },
    vertical: { enabled: false, axis: 'x', positionMm: 0, flip: false },
  },
  showZones: false,
  cameraRequest: { nonce: 0, preset: null },
  setHorizontal: (h) => set({ section: { ...get().section, horizontal: { ...get().section.horizontal, ...h } } }),
  setVertical: (v) => set({ section: { ...get().section, vertical: { ...get().section.vertical, ...v } } }),
  setShowZones: (showZones) => set({ showZones }),
  requestView: (preset) => set({ cameraRequest: { nonce: get().cameraRequest.nonce + 1, preset } }),
}));
