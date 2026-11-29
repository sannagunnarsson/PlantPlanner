/**
 * Transient workspace state (not persisted in the project, not undoable):
 * selection, active tool, view camera, panel layout, snapping settings, language.
 */
import { create } from 'zustand';
import type { Id, Vec2 } from '@/domain/schema';

export type ToolId =
  | 'select'
  | 'pan'
  | 'wall'
  | 'room'
  | 'opening'
  | 'obstacle'
  | 'component'
  | 'route'
  | 'measure'
  | 'dimension'
  | 'calibrate'
  // Modify tools (operate on the selection; pick base points on canvas)
  | 'move'
  | 'copy'
  | 'rotate'
  | 'mirror'
  | 'offset'
  | 'trim'
  | 'extend'
  | 'align';

export type ViewMode = '2d' | '3d' | 'split';
export type BottomTab = 'issues' | 'analysis' | 'schedule' | 'history' | 'command';

export interface SnapSettings {
  enabled: boolean;
  grid: boolean;
  endpoint: boolean;
  midpoint: boolean;
  intersection: boolean;
  center: boolean;
  nearest: boolean;
  perpendicular: boolean;
  port: boolean;
  /** Orthogonal constraint (F8 in AutoCAD). */
  ortho: boolean;
  /** Angle snap increment in degrees; 0 = off. */
  angleStepDeg: number;
  gridSizeMm: number;
}

export interface Camera2D {
  /** World mm at the viewport centre. */
  center: Vec2;
  /** Screen pixels per world mm. */
  scale: number;
}

interface UiState {
  language: 'sv' | 'en';
  tool: ToolId;
  /** Component definition chosen in the library for the 'component' tool. */
  placingDefinitionId: Id | null;
  selection: Id[];
  hoverId: Id | null;
  viewMode: ViewMode;
  camera: Camera2D;
  cursorWorld: Vec2 | null;
  snap: SnapSettings;
  panels: { left: boolean; right: boolean; bottom: boolean; leftWidth: number; rightWidth: number; bottomHeight: number };
  bottomTab: BottomTab;
  /** Elements to highlight from the issue inspector. */
  highlightIds: Id[];
  /** When non-empty, only these elements are drawn and pickable (Isolate). */
  isolateIds: Id[];
  setIsolate: (ids: Id[]) => void;
  setLanguage: (l: 'sv' | 'en') => void;
  setTool: (t: ToolId) => void;
  setPlacingDefinition: (id: Id | null) => void;
  select: (ids: Id[], mode?: 'replace' | 'add' | 'toggle') => void;
  setHover: (id: Id | null) => void;
  setViewMode: (m: ViewMode) => void;
  setCamera: (c: Partial<Camera2D>) => void;
  setCursor: (p: Vec2 | null) => void;
  setSnap: (s: Partial<SnapSettings>) => void;
  setPanels: (p: Partial<UiState['panels']>) => void;
  setBottomTab: (t: BottomTab) => void;
  setHighlight: (ids: Id[]) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  language: (localStorage.getItem('pp.lang') as 'sv' | 'en' | null) ?? 'sv',
  tool: 'select',
  placingDefinitionId: null,
  selection: [],
  hoverId: null,
  viewMode: '2d',
  camera: { center: { x: 5000, y: 4000 }, scale: 0.08 },
  cursorWorld: null,
  snap: {
    enabled: true,
    grid: true,
    endpoint: true,
    midpoint: true,
    intersection: true,
    center: true,
    nearest: false,
    perpendicular: true,
    port: true,
    ortho: false,
    angleStepDeg: 15,
    gridSizeMm: 100,
  },
  panels: { left: true, right: true, bottom: true, leftWidth: 260, rightWidth: 300, bottomHeight: 200 },
  bottomTab: 'issues',
  highlightIds: [],
  isolateIds: [],
  setIsolate: (isolateIds) => set({ isolateIds }),
  setLanguage: (language) => {
    localStorage.setItem('pp.lang', language);
    set({ language });
  },
  setTool: (tool) => set({ tool }),
  setPlacingDefinition: (placingDefinitionId) => set({ placingDefinitionId }),
  select: (ids, mode = 'replace') => {
    const cur = get().selection;
    if (mode === 'replace') set({ selection: ids });
    else if (mode === 'add') set({ selection: Array.from(new Set([...cur, ...ids])) });
    else set({ selection: cur.filter((i) => !ids.includes(i)).concat(ids.filter((i) => !cur.includes(i))) });
  },
  setHover: (hoverId) => set({ hoverId }),
  setViewMode: (viewMode) => set({ viewMode }),
  setCamera: (c) => set({ camera: { ...get().camera, ...c } }),
  setCursor: (cursorWorld) => set({ cursorWorld }),
  setSnap: (s) => set({ snap: { ...get().snap, ...s } }),
  setPanels: (p) => set({ panels: { ...get().panels, ...p } }),
  setBottomTab: (bottomTab) => set({ bottomTab }),
  setHighlight: (highlightIds) => set({ highlightIds }),
}));
