/**
 * Transient UI state of the placement optimiser panel (not part of the project).
 * The run is chunked (createPlacementRun.step with a small time budget per macrotask) so the
 * UI stays responsive; `cancel` stops it between chunks.
 */
import { create } from 'zustand';
import type { ComponentElement, Id, Project, RoomElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { isElementVisible } from '@/commands/visibility';
import { isEditable } from '@/commands/elements';
import {
  DEFAULT_MAX_RESULTS, DEFAULT_PLACEMENT_WEIGHTS, DEFAULT_STEP_MM, PLACEMENT_ROTATIONS, createPlacementRun, defaultRoomFor,
  type PlacementError, type PlacementProgress, type PlacementResultOk, type PlacementWeights,
} from '@/optimisation/placement';

/** Proposed, editable components visible in the active alternative (boilers first). */
export function eligibleComponents(project: Project): ComponentElement[] {
  return Object.values(project.elements)
    .filter((e): e is ComponentElement => e.type === 'component' && e.phase === 'proposed' && isElementVisible(project, e) && isEditable(project, e))
    .sort((a, b) => {
      const ba = project.componentDefinitions[a.definitionId]?.category === 'boiler' ? 0 : 1;
      const bb = project.componentDefinitions[b.definitionId]?.category === 'boiler' ? 0 : 1;
      return ba - bb || (a.name || a.id).localeCompare(b.name || b.id);
    });
}

/** Visible rooms on a level. */
export function roomsOnLevel(project: Project, levelId: Id): RoomElement[] {
  return Object.values(project.elements)
    .filter((e): e is RoomElement => e.type === 'room' && e.levelId === levelId && isElementVisible(project, e))
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
}

interface OptimState {
  open: boolean;
  componentId: Id | null;
  roomId: Id | null;
  stepMm: number;
  rotationsDeg: number[];
  weights: PlacementWeights;
  maxResults: number;
  running: boolean;
  progress: PlacementProgress | null;
  result: PlacementResultOk | null;
  /** Project the result was computed on (stale when the current project differs). */
  resultProject: Project | null;
  error: { key: PlacementError | 'exception'; msg?: string } | null;
  cancelled: boolean;
  /** Hovered row (preview). */
  previewIndex: number | null;
  /** Clicked row (details + preview when nothing is hovered). */
  selectedIndex: number | null;
  close: () => void;
  setComponent: (id: Id | null) => void;
  setRoom: (id: Id | null) => void;
  setStep: (mm: number) => void;
  toggleRotation: (deg: number) => void;
  setWeight: (key: keyof PlacementWeights, value: number) => void;
  resetWeights: () => void;
  setMaxResults: (n: number) => void;
  run: () => void;
  cancel: () => void;
  setPreview: (i: number | null) => void;
  setSelected: (i: number | null) => void;
}

let runToken = 0;
const CHUNK_MS = 12;

export const useOptimStore = create<OptimState>((set, get) => ({
  open: false,
  componentId: null,
  roomId: null,
  stepMm: DEFAULT_STEP_MM,
  rotationsDeg: [...PLACEMENT_ROTATIONS],
  weights: { ...DEFAULT_PLACEMENT_WEIGHTS },
  maxResults: DEFAULT_MAX_RESULTS,
  running: false,
  progress: null,
  result: null,
  resultProject: null,
  error: null,
  cancelled: false,
  previewIndex: null,
  selectedIndex: null,

  close: () => {
    runToken++;
    set({ open: false, running: false, previewIndex: null });
  },
  setComponent: (componentId) => {
    const project = useProjectStore.getState().project;
    const roomId = project && componentId ? defaultRoomFor(project, componentId) : null;
    set({ componentId, roomId, result: null, resultProject: null, error: null, previewIndex: null, selectedIndex: null });
  },
  setRoom: (roomId) => set({ roomId }),
  setStep: (stepMm) => set({ stepMm }),
  toggleRotation: (deg) => set((s) => ({
    rotationsDeg: s.rotationsDeg.includes(deg) ? s.rotationsDeg.filter((r) => r !== deg) : [...s.rotationsDeg, deg].sort((a, b) => a - b),
  })),
  setWeight: (key, value) => set((s) => ({ weights: { ...s.weights, [key]: value } })),
  resetWeights: () => set({ weights: { ...DEFAULT_PLACEMENT_WEIGHTS } }),
  setMaxResults: (maxResults) => set({ maxResults }),

  run: () => {
    const project = useProjectStore.getState().project;
    const s = get();
    if (!project || !s.componentId || !s.roomId || s.running) return;
    const token = ++runToken;
    let runner;
    try {
      runner = createPlacementRun(project, {
        componentId: s.componentId, roomId: s.roomId, stepMm: s.stepMm, rotationsDeg: s.rotationsDeg, weights: s.weights, maxResults: s.maxResults,
      });
    } catch (e) {
      set({ error: { key: 'exception', msg: e instanceof Error ? e.message : String(e) } });
      return;
    }
    set({ running: true, cancelled: false, error: null, result: null, resultProject: null, previewIndex: null, selectedIndex: null, progress: runner.progress });
    const tick = () => {
      if (token !== runToken) return;
      let finished: boolean;
      try {
        finished = runner.step(CHUNK_MS);
      } catch (e) {
        set({ running: false, progress: null, error: { key: 'exception', msg: e instanceof Error ? e.message : String(e) } });
        return;
      }
      if (!finished) {
        set({ progress: runner.progress });
        setTimeout(tick, 0);
        return;
      }
      const r = runner.result!;
      if (r.ok) set({ running: false, progress: null, result: r, resultProject: project, selectedIndex: r.candidates.length ? 0 : null });
      else set({ running: false, progress: null, error: { key: r.error } });
    };
    setTimeout(tick, 0);
  },
  cancel: () => {
    runToken++;
    set({ running: false, progress: null, cancelled: true });
  },
  setPreview: (previewIndex) => set({ previewIndex }),
  setSelected: (selectedIndex) => set({ selectedIndex }),
}));

/**
 * Open the optimiser. Component defaults to `componentId`, else the selected eligible component,
 * else the first eligible one; the room defaults to the smallest room containing it.
 */
export function openOptimiser(componentId?: string): void {
  const project = useProjectStore.getState().project;
  const s = useOptimStore.getState();
  if (!project) {
    useOptimStore.setState({ open: true });
    return;
  }
  const eligible = eligibleComponents(project);
  const ids = new Set(eligible.map((c) => c.id));
  const selected = useUiStore.getState().selection.find((id) => ids.has(id));
  const keep = s.componentId && ids.has(s.componentId) ? s.componentId : null;
  const pick = (componentId && ids.has(componentId) ? componentId : null) ?? selected ?? keep ?? eligible[0]?.id ?? null;
  if (pick !== s.componentId || !s.roomId) s.setComponent(pick);
  useOptimStore.setState({ open: true });
}
