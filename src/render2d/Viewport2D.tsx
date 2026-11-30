/**
 * 2D plan viewport (SVG, decision #1). World geometry sits in one <g transform> (mm, Y up);
 * overlays that must stay pixel-sized (grips, snap marker, selection box) are drawn in screen space.
 */
import { StorageOverlay } from './StorageOverlay';
import { IssueOverlay } from './IssueOverlay';
import { PlacementPreview } from './PlacementPreview';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Element, Id, OpeningElement, Vec2, WallElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { isEditable, moveElements, setHidden, setLocked } from '@/commands/elements';
import { deleteSelection } from '@/ui/selectionActions';
import { expandGroups } from '@/commands/modify';
import {
  add, angleDeg, applyOrthoAndAngle, buildSnapCandidates, dist, findSnap, gripsFor, nearestSegment, outlineProblem, pickGrip,
  removeRoomVertexOutline, sub, wallEndsAt,
  type Grip, type SnapCandidates, type SnapResult,
} from '@/geometry';
import { flipSwing, insertRoomVertex, insertRoutePoint, removeRoomVertex, removeRoutePoint } from '@/commands/geometryEdit';
import { computeGripEdit, type GripEdit } from './gripEdit';
import { Grips } from './Grips';
import { registerCommandHandler } from '@/ui/commandLine';
import { useShellStore } from '@/ui/shellStore';
import { formatNumber, t } from '@/i18n';
import { getToolFactory } from './tools/registry';
import type { InteractiveTool, ToolContext, ToolPoint } from './tools/types';
import { useToolPrompt } from './tools/promptStore';
import { HELP_KEYS, isHelpCommand } from './tools/draw/help';
import { moveReference, snappedMoveDelta } from './moveSnap';
import { Grid } from './Grid';
import { wallJointFills } from '@/geometry';
import { floatAt, labelObstacles, roomLabelPoint } from './labels';
import { phaseStyle } from './drawStyle';
import {
  ComponentView, DimensionView, ObstacleView, OpeningView, ReferenceImageView, RoomView, RouteView, WallView,
} from './ElementViews';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { SnapMarker, snapLabel } from './SnapMarker';
import { boxSelect, pickAt, rectFrom } from './hitTest';
import { elementShape } from './shapes';
import { pathOf } from './drawStyle';
import { fitToExtents, setViewportSize } from './fit';
import { inActiveAlternative, isElementVisible } from '@/commands/visibility';
import { panByScreen, screenToWorld, worldMatrix, worldToScreen, zoomAbout, type ViewSize } from './viewTransform';

export { fitToExtents } from './fit';

const DRAG_PX = 4;
const PICK_PX = 6;
const SNAP_PX = 10;
/** Draw tools: smaller object-snap aperture, capped in world units when zoomed out. */
const DRAW_SNAP_PX = 8;
const DRAW_SNAP_MAX_MM = 100;
const DRAW_TOOLS: ReadonlySet<string> = new Set(['wall', 'room', 'opening', 'obstacle', 'component', 'route']);

// ---- command line: `zoom fit|extents`, `zooma` ------------------------------------------------
const FIT_WORDS = new Set(['fit', 'extents', 'e', 'all', 'a', 'alla', 'allt']);
function registerZoomCommands() {
  return registerCommandHandler((input, ctx) => {
    const [head = '', arg] = input.trim().toLowerCase().split(/\s+/);
    const isFit = (head === 'zoom' || head === 'z') && arg !== undefined && FIT_WORDS.has(arg);
    if (!(isFit || head === 'zooma' || head === 'zoome')) return false;
    if (fitToExtents()) ctx.print(t('canvas.zoomFit'));
    else ctx.print(t('shell.cmd.nothing'));
    return true;
  });
}
let unregisterZoom: (() => void) | null = null;
if (!unregisterZoom) unregisterZoom = registerZoomCommands();
if (import.meta.hot) import.meta.hot.dispose(() => unregisterZoom?.());

// ---- interactive tool host --------------------------------------------------------------------
/** The active InteractiveTool and a fresh-context factory, set by the mounted viewport. */
const toolHost: { current: { tool: InteractiveTool; ctx: () => ToolContext } | null } = { current: null };

/** Forward a key (Enter/Escape/Backspace/Tab/' ') to the active tool. Returns true if handled. */
export function forwardToolKey(key: string): boolean {
  const h = toolHost.current;
  if (!h?.tool.onKey) return false;
  const ctx = h.ctx();
  const handled = h.tool.onKey(key, ctx);
  ctx.refresh();
  return handled;
}

/** True while a registered interactive tool is active in the viewport. */
export const hasActiveTool = (): boolean => !!toolHost.current;

// Command line: `hjälp`/`help`, then the active tool's typed input (coordinates, options).
let unregisterTool: (() => void) | null = null;
if (!unregisterTool) {
  unregisterTool = registerCommandHandler((input, cctx) => {
    if (isHelpCommand(input)) {
      for (const k of HELP_KEYS) cctx.print(t(k));
      return true;
    }
    const h = toolHost.current;
    if (!h?.tool.onInput) return false;
    const ctx = h.ctx();
    const used = h.tool.onInput(input, ctx);
    if (used) ctx.refresh();
    return used;
  });
}
if (import.meta.hot) import.meta.hot.dispose(() => unregisterTool?.());

const LAYER_FOR: Record<Element['type'], string> = {
  wall: 'layer-building', room: 'layer-building', opening: 'layer-building', obstacle: 'layer-building',
  component: 'layer-equipment', dimension: 'layer-annotation', 'reference-image': 'layer-reference', route: 'layer-equipment',
};

function inField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

// ---- layers -----------------------------------------------------------------------------------
const ElementLayers = memo(function ElementLayers({ els, openingsByWall, hostWalls }: {
  els: readonly Element[];
  openingsByWall: ReadonlyMap<Id, OpeningElement[]>;
  hostWalls: Readonly<Record<Id, Element>>;
}) {
  const project = useProjectStore((s) => s.project);
  if (!project) return null;
  const of = <K extends Element['type']>(type: K) => els.filter((e): e is Extract<Element, { type: K }> => e.type === type);
  const footprints = labelObstacles(els, project.componentDefinitions);
  return (
    <>
      {of('reference-image').map((e) => <ReferenceImageView key={e.id} el={e} asset={project.assets[e.assetId]} />)}
      {of('room').map((e) => {
        const at = roomLabelPoint(e.outline, footprints);
        return <RoomView key={e.id} el={e} labelX={at.x} labelY={at.y} />;
      })}
      {of('wall').map((e) => <WallView key={e.id} el={e} openings={openingsByWall.get(e.id) ?? EMPTY} />)}
      {(['existing', 'proposed'] as const).flatMap((phase) => wallJointFills(of('wall').filter((w) => w.phase === phase)).map((j, i) => (
        <polygon key={`${phase}:${j.wallId}:${i}`} points={j.polygon.map((p) => `${p.x},${p.y}`).join(' ')} pointerEvents="none"
          fill={phaseStyle(phase, 'var(--color-draw-building)').stroke} stroke={phaseStyle(phase, 'var(--color-draw-building)').stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      )))}
      {of('opening').map((e) => {
        const host = hostWalls[e.hostWallId] as WallElement | undefined;
        return host?.type === 'wall' ? <OpeningView key={e.id} el={e} host={host} /> : null;
      })}
      {of('obstacle').map((e) => <ObstacleView key={e.id} el={e} />)}
      {of('route').map((e) => <RouteView key={e.id} el={e} />)}
      {of('component').map((e) => <ComponentView key={e.id} el={e} def={project.componentDefinitions[e.definitionId]} />)}
      {of('dimension').map((e) => <DimensionView key={e.id} el={e} />)}
    </>
  );
});
const EMPTY: OpeningElement[] = [];

function OutlinePaths({ o, color, fillOpacity, strokeOpacity, strokeWidth, round, testId }: {
  o: Outline; testId?: string; color: string; fillOpacity: number; strokeOpacity?: number; strokeWidth: number; round?: boolean;
}) {
  const common = { stroke: color, strokeOpacity, strokeWidth, vectorEffect: 'non-scaling-stroke' as const, strokeLinejoin: round ? ('round' as const) : undefined };
  return (
    <>
      {o.rings && <path data-testid={testId} d={o.rings} fill={color} fillOpacity={fillOpacity} {...common} />}
      {o.lines && <path data-testid={testId && `${testId}-lines`} d={o.lines} fill="none" {...common} />}
    </>
  );
}

// ---- drag state -------------------------------------------------------------------------------
type Drag =
  | { kind: 'pan'; last: Vec2 }
  | { kind: 'pending'; startScreen: Vec2; startWorld: Vec2; hit: Id | null; additive: boolean; backdrop?: boolean }
  | { kind: 'move'; grab: Vec2; ref: Vec2; ids: Id[]; cands: SnapCandidates; delta: Vec2 }
  | { kind: 'box'; startScreen: Vec2; startWorld: Vec2; additive: boolean }
  | { kind: 'grip'; elId: Id; grip: Grip; startScreen: Vec2; startWorld: Vec2; started: boolean; cands: SnapCandidates; edit: GripEdit | null; alt: boolean; ctrl: boolean }
  | { kind: 'tool' };

/** Grip pick tolerance (screen px). */
const GRIP_PX = 8;

const ZERO: Vec2 = { x: 0, y: 0 };

/** Selection/hover outline: closed rings may be filled; open polylines (routes, dimensions) are stroke only. */
interface Outline { rings: string; lines: string }
const NO_OUTLINE: Outline = { rings: '', lines: '' };

export function Viewport2D() {
  const project = useProjectStore((s) => s.project);
  const camera = useUiStore((s) => s.camera);
  const selection = useUiStore((s) => s.selection);
  const hoverId = useUiStore((s) => s.hoverId);
  const highlightIds = useUiStore((s) => s.highlightIds);
  const gridMm = useUiStore((s) => s.snap.gridSizeMm);
  const tool = useUiStore((s) => s.tool);
  const isolateIds = useUiStore((s) => s.isolateIds);
  useUiStore((s) => s.placingDefinitionId); // component tool preview/prompt
  useUiStore((s) => s.language); // re-render labels on language change

  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<ViewSize>({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const drag = useRef<Drag | null>(null);
  const spaceDown = useRef(false);
  const lastMidClick = useRef<{ t: number; x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [moveDelta, setMoveDelta] = useState<Vec2 | null>(null);
  const [movingIds, setMovingIds] = useState<Id[]>([]);
  const [box, setBox] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [snapHit, setSnapHit] = useState<SnapResult | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const statusTimer = useRef<number>(0);
  const activeTool = useRef<InteractiveTool | null>(null);
  const lastToolPoint = useRef<ToolPoint | null>(null);
  const spaceUsedForPan = useRef(false);
  const [, setToolTick] = useState(0);
  /** Live grip drag result (preview overrides + label) and the grip under the cursor. */
  const [gripEdit, setGripEdit] = useState<{ key: string; edit: GripEdit; at: Vec2 } | null>(null);
  const [hoverGripKey, setHoverGripKey] = useState<string | null>(null);

  const flash = useCallback((text: string) => {
    setStatus(text);
    window.clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => setStatus(null), 2800);
  }, []);

  // ---- size
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const apply = () => {
      const s = { w: el.clientWidth, h: el.clientHeight };
      setSize(s);
      setViewportSize(s);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- fit on project load (id change)
  const fittedFor = useRef<string | null>(null);
  const projectId = project?.id ?? null;
  useEffect(() => {
    if (!projectId) {
      fittedFor.current = null;
      return;
    }
    if (fittedFor.current === projectId || size.w < 10) return;
    if (fitToExtents(size)) fittedFor.current = projectId;
  }, [projectId, size]);

  // ---- wheel zoom (non-passive)
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const f = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      const ui = useUiStore.getState();
      const next = zoomAbout(ui.camera, sizeRef.current, { x: e.clientX - r.left, y: e.clientY - r.top }, f);
      ui.setCamera(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ---- derived scene
  const scene = useMemo(() => {
    if (!project) return null;
    const iso = isolateIds.length ? new Set(isolateIds) : null;
    const visible = Object.values(project.elements).filter(
      (e) => isElementVisible(project, e) && (!iso || iso.has(e.id) || (e.type === 'opening' && iso.has(e.hostWallId))),
    );
    const openingsByWall = new Map<Id, OpeningElement[]>();
    for (const e of visible) {
      if (e.type === 'opening') {
        const list = openingsByWall.get(e.hostWallId);
        if (list) list.push(e);
        else openingsByWall.set(e.hostWallId, [e]);
      }
    }
    return { visible, openingsByWall };
  }, [project?.elements, project?.layers, project?.activeAlternativeId, isolateIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const fullCands = useMemo(
    () => (project ? buildSnapCandidates(scene?.visible ?? [], project.componentDefinitions) : null),
    [project, scene],
  );

  const movingSet = useMemo(() => {
    const s = new Set(movingIds);
    if (project) for (const e of Object.values(project.elements)) if (e.type === 'opening' && s.has(e.hostWallId)) s.add(e.id);
    return s;
  }, [movingIds, project]);

  // Grip drag preview: changed copies of the edited element(s) replace the stored ones in the view.
  const overrides = gripEdit && Object.keys(gripEdit.edit.overrides).length ? gripEdit.edit.overrides : null;
  const viewElements = useMemo(
    () => (project ? (overrides ? { ...project.elements, ...overrides } : project.elements) : null),
    [project, overrides],
  );

  const [staticEls, movingEls, openingsByWall] = useMemo(() => {
    let all = scene?.visible ?? [];
    let obw = scene?.openingsByWall ?? new Map<Id, OpeningElement[]>();
    if (overrides) {
      all = all.map((e) => overrides[e.id] ?? e);
      obw = new Map<Id, OpeningElement[]>();
      for (const e of all) if (e.type === 'opening') obw.set(e.hostWallId, [...(obw.get(e.hostWallId) ?? []), e]);
    }
    if (!moveDelta) return [all, [] as Element[], obw] as const;
    return [all.filter((e) => !movingSet.has(e.id)), all.filter((e) => movingSet.has(e.id)), obw] as const;
  }, [scene, moveDelta, movingSet, overrides]);

  // Grips: exactly one editable, visible element selected in the Select tool.
  const gripTargetId = useMemo(() => {
    if (!project || !scene || tool !== 'select' || selection.length !== 1 || moveDelta) return null;
    const el = project.elements[selection[0]!];
    if (!el || !isEditable(project, el) || !inActiveAlternative(project, el) || !scene.visible.includes(el)) return null;
    return el.id;
  }, [project, scene, tool, selection, moveDelta]);
  const currentGrips = useMemo(() => {
    const el = gripTargetId && viewElements ? viewElements[gripTargetId] : undefined;
    if (!el || !project) return [] as Grip[];
    return gripsFor(el, { elements: viewElements!, componentDefinitions: project.componentDefinitions }, camera.scale);
  }, [gripTargetId, viewElements, project, camera.scale]);

  // ---- helpers
  const pointer = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = hostRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (s: Vec2) => screenToWorld(useUiStore.getState().camera, sizeRef.current, s);

  const pick = (w: Vec2): Id | null => {
    const p = useProjectStore.getState().project;
    if (!p || !scene) return null;
    return pickAt(scene.visible, p, w, PICK_PX / useUiStore.getState().camera.scale);
  };

  const movableOf = (ids: readonly Id[]): Id[] => {
    const p = useProjectStore.getState().project;
    if (!p) return [];
    return ids.filter((id) => {
      const el = p.elements[id];
      return el && el.type !== 'opening' && isEditable(p, el);
    });
  };

  const cancelDrag = () => {
    drag.current = null;
    setGripEdit(null);
    setMoveDelta(null);
    setMovingIds([]);
    setBox(null);
    setPanning(false);
  };

  // ---- interactive tools
  const makeCtx = (): ToolContext => {
    const p = useProjectStore.getState().project!;
    const ui = useUiStore.getState();
    const layerIds = new Set(p.layers.map((l) => l.id));
    return {
      project: p,
      scale: ui.camera.scale,
      selection: ui.selection,
      levelId: p.levels[0]!.id,
      layerFor: (type) => (layerIds.has(LAYER_FOR[type]) ? LAYER_FOR[type] : p.layers[0]!.id),
      activeAlternativeId: p.activeAlternativeId,
      execute: (c) => useProjectStore.getState().execute(c),
      select: (ids) => useUiStore.getState().select(ids),
      print: (text) => useShellStore.getState().pushLog('out', text),
      error: (text) => {
        useShellStore.getState().pushLog('err', text);
        flash(text);
      },
      refresh: () => setToolTick((n) => n + 1),
      exit: () => useUiStore.getState().setTool('select'),
      pick: (w) => {
        const id = pick(w);
        return id ? (useProjectStore.getState().project?.elements[id] ?? null) : null;
      },
    };
  };
  const makeCtxRef = useRef(makeCtx);
  makeCtxRef.current = makeCtx;

  useEffect(() => {
    if (!projectId) return;
    const factory = getToolFactory(tool);
    if (!factory) return;
    const inst = factory();
    activeTool.current = inst;
    toolHost.current = { tool: inst, ctx: () => makeCtxRef.current() };
    const ui = useUiStore.getState();
    ui.setHover(null);
    if (ui.bottomTab !== 'command') ui.setBottomTab('command');
    inst.onActivate?.(makeCtxRef.current());
    setToolTick((n) => n + 1);
    return () => {
      if (useProjectStore.getState().project) inst.onDeactivate?.(makeCtxRef.current());
      if (activeTool.current === inst) activeTool.current = null;
      if (toolHost.current?.tool === inst) toolHost.current = null;
      lastToolPoint.current = null;
      useToolPrompt.getState().setPrompt(null);
      setToolTick((n) => n + 1);
    };
  }, [tool, projectId]);

  // Prompt for the command line, after every render (tool state changes call ctx.refresh()).
  useEffect(() => {
    const inst = activeTool.current;
    useToolPrompt.getState().setPrompt(inst && useProjectStore.getState().project ? inst.prompt(makeCtxRef.current()) : null);
  });

  // Enter / Escape / Backspace / Tab / Space go to the tool wherever focus is (except text fields).
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (!activeTool.current || useShellStore.getState().dialog) return;
      // Ctrl/Cmd+Z with a draft removes its last point (like Backspace) instead of undoing the previous
      // command. Also from the empty command line; with text there it stays the field's own undo.
      const emptyCmd = e.target instanceof HTMLInputElement && e.target.hasAttribute('data-command-input') && e.target.value === '';
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && (emptyCmd || !inField(e.target))) {
        if (forwardToolKey('Backspace')) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (inField(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          spaceDown.current = true;
          spaceUsedForPan.current = false;
          setSpaceHeld(true);
        }
        return;
      }
      // Single letters go to the tool first (e.g. 'c' closes a wall/room draft instead of switching tools).
      if (e.key.length === 1 && /\p{L}/u.test(e.key)) {
        if (forwardToolKey(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (e.key !== 'Enter' && e.key !== 'Escape' && e.key !== 'Backspace' && e.key !== 'Tab') return;
      const handled = forwardToolKey(e.key);
      // Unhandled Escape falls through to the global shortcut (back to Select); Backspace never deletes the selection while drawing.
      if (handled || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !activeTool.current || !spaceDown.current) return;
      e.preventDefault();
      e.stopPropagation();
      spaceDown.current = false;
      setSpaceHeld(false);
      if (!spaceUsedForPan.current) forwardToolKey(' ');
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
    };
  }, []);

  const excludeCache = useRef<{ key: string; base: SnapCandidates | null; cands: SnapCandidates } | null>(null);
  const toolPoint = (e: { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }, inst: InteractiveTool, ctx: ToolContext): ToolPoint => {
    const raw = toWorld(pointer(e));
    const ui = useUiStore.getState();
    const anchor = inst.anchor(ctx);
    const excl = inst.excludeFromSnap?.(ctx) ?? [];
    let cands = fullCands;
    if (excl.length && project) {
      const key = excl.join('|');
      const c = excludeCache.current;
      if (c && c.key === key && c.base === fullCands) cands = c.cands;
      else {
        cands = buildSnapCandidates(scene?.visible ?? [], project.componentDefinitions, { excludeIds: excl });
        excludeCache.current = { key, base: fullCands, cands };
      }
    }
    const ortho = ui.snap.ortho !== e.shiftKey; // Shift temporarily toggles ortho
    let snap: SnapResult | null = null;
    const free = inst.freePoint?.() ?? false;
    const drawing = DRAW_TOOLS.has(inst.id);
    const tol = drawing ? Math.min(DRAW_SNAP_PX / ui.camera.scale, DRAW_SNAP_MAX_MM) : SNAP_PX / ui.camera.scale;
    if (ui.snap.enabled && cands) {
      snap = findSnap(raw, cands, {
        ...ui.snap, drawing, preferFaceCorners: inst.preferFaceCorners?.() ?? false,
        ortho: ortho && !free, from: free ? undefined : anchor ?? undefined,
      }, tol);
      // Grid finer than the aperture does not pull, but drawn points still land on whole mm.
      if (!snap && drawing && ui.snap.grid) return { world: { x: Math.round(raw.x), y: Math.round(raw.y) }, raw, snap: null, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
    } else if (anchor && ortho && !free) snap = { point: applyOrthoAndAngle(anchor, raw, true, 0), kind: 'ortho', sourceIds: [] };
    return { world: snap?.point ?? raw, raw, snap, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
  };

  // ---- pointer
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    hostRef.current?.focus({ preventScroll: true });
    if (!project) return;
    const sp = pointer(e);
    const ui = useUiStore.getState();
    if (e.button === 1) {
      e.preventDefault();
      const prev = lastMidClick.current;
      const now = performance.now();
      if (prev && now - prev.t < 350 && Math.hypot(prev.x - sp.x, prev.y - sp.y) < 5) {
        lastMidClick.current = null;
        fitToExtents(sizeRef.current);
        return;
      }
      lastMidClick.current = { t: now, x: sp.x, y: sp.y };
      drag.current = { kind: 'pan', last: sp };
      setSnapHit(null);
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    setMenu(null);
    if (spaceDown.current || ui.tool === 'pan') {
      spaceUsedForPan.current = true;
      drag.current = { kind: 'pan', last: sp };
      setSnapHit(null);
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    const inst = activeTool.current;
    if (inst) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const ctx = makeCtx();
      const tp = toolPoint(e, inst, ctx);
      lastToolPoint.current = tp;
      drag.current = { kind: 'tool' };
      inst.onPointerDown(tp, ctx);
      setToolTick((n) => n + 1);
      return;
    }
    if (ui.tool !== 'select') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const w = toWorld(sp);
    const g = gripTargetId ? pickGrip(currentGrips, w, GRIP_PX / ui.camera.scale) : null;
    const gel = gripTargetId ? project.elements[gripTargetId] : undefined;
    if (g && gel) {
      const exclude = new Set<Id>([gel.id]);
      if (gel.type === 'wall') for (const r of [...wallEndsAt(project.elements, gel.start), ...wallEndsAt(project.elements, gel.end)]) exclude.add(r.wallId);
      for (const x of Object.values(project.elements)) if (x.type === 'opening' && exclude.has(x.hostWallId)) exclude.add(x.id);
      const cands = buildSnapCandidates(scene?.visible ?? [], project.componentDefinitions, { excludeIds: [...exclude] });
      drag.current = { kind: 'grip', elId: gel.id, grip: g, startScreen: sp, startWorld: w, started: false, cands, edit: null, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
      return;
    }
    const hit = pick(w);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit && additive) {
      ui.select(expandGroups(project, [hit]), 'toggle');
      drag.current = null;
      return;
    }
    // Rooms / reference images are backdrops: dragging from one starts a box select, a click selects it.
    const type = hit ? project.elements[hit]?.type : undefined;
    const backdrop = !!hit && (type === 'room' || type === 'reference-image') && !ui.selection.includes(hit);
    if (hit && !backdrop && !ui.selection.includes(hit)) ui.select(expandGroups(project, [hit]));
    drag.current = { kind: 'pending', startScreen: sp, startWorld: w, hit, additive, backdrop };
  };

  const startMove = (d: Extract<Drag, { kind: 'pending' }>): boolean => {
    const ui = useUiStore.getState();
    const p = useProjectStore.getState().project;
    if (!p) return false;
    const ids = movableOf(ui.selection);
    const lockedCount = ui.selection.filter((i) => p.elements[i] && !isEditable(p, p.elements[i]!)).length;
    // Same status-bar notice as Delete, plus the canvas message. (An unlocked opening is moved by its grips.)
    const tell = (text: string) => {
      flash(text);
      useShellStore.getState().notify(text);
    };
    if (ids.length === 0) {
      if (lockedCount) tell(t('canvas.locked'));
      return false;
    }
    if (lockedCount) tell(t('canvas.lockedSome', { n: lockedCount }));
    const exclude = new Set(ids);
    for (const e of Object.values(p.elements)) if (e.type === 'opening' && exclude.has(e.hostWallId)) exclude.add(e.id);
    const cands = buildSnapCandidates(scene?.visible ?? [], p.componentDefinitions, { excludeIds: [...exclude] });
    // Reference point: nearest vertex/centre of the moving set to the grab point, else the grab point itself.
    const own = buildSnapCandidates(
      (scene?.visible ?? []).filter((e) => exclude.has(e.id)),
      p.componentDefinitions,
    );
    // Snap the grabbed geometry's nearest grip (vertex/endpoint/midpoint/centre/port), never the raw cursor.
    const ref = moveReference([...own.endpoints, ...own.faceCorners, ...own.midpoints, ...own.centers, ...own.ports].map((c) => c.point), d.startWorld);
    drag.current = { kind: 'move', grab: d.startWorld, ref, ids, cands, delta: ZERO };
    setMovingIds(ids);
    return true;
  };

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!project) return;
    const sp = pointer(e);
    const ui = useUiStore.getState();
    const d = drag.current;
    const w = toWorld(sp);

    if (d?.kind === 'pan') {
      ui.setCamera(panByScreen(ui.camera, sp.x - d.last.x, sp.y - d.last.y));
      d.last = sp;
      return;
    }
    if (d?.kind === 'grip') {
      if (!d.started) {
        if (d.grip.kind === 'opening-swing' || Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) <= DRAG_PX) return;
        d.started = true;
        setHoverGripKey(null);
      }
      const p = useProjectStore.getState().project;
      const el = p?.elements[d.elId];
      if (!p || !el) return;
      const rawT = add(d.grip.pos, sub(w, d.startWorld));
      const snap = gripSnap(d, el, rawT, e.shiftKey);
      const target = snap?.point ?? rawT;
      const edit = computeGripEdit({ project: p, el, grip: d.grip, target, raw: rawT, snap, scale: ui.camera.scale, shift: e.shiftKey, alt: e.altKey, lang: ui.language, sizeStepMm: ui.snap.enabled && ui.snap.grid ? ui.snap.gridSizeMm : undefined });
      d.edit = edit;
      setGripEdit({ key: d.grip.key, edit, at: sp });
      setSnapHit(snap && snap.kind !== 'grid' && snap.kind !== 'angle' && snap.kind !== 'ortho' ? snap : null);
      ui.setCursor(target);
      return;
    }
    const inst = activeTool.current;
    if (inst) {
      const ctx = makeCtx();
      const tp = toolPoint(e, inst, ctx);
      lastToolPoint.current = tp;
      inst.onPointerMove(tp, ctx);
      ui.setCursor(tp.world);
      setSnapHit(tp.snap && tp.snap.kind !== 'grid' ? tp.snap : null);
      setToolTick((n) => n + 1);
      return;
    }
    if (d?.kind === 'pending' && Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) > DRAG_PX) {
      if (d.hit && !d.backdrop) {
        if (!startMove(d)) {
          drag.current = null;
          return;
        }
      } else {
        drag.current = { kind: 'box', startScreen: d.startScreen, startWorld: d.startWorld, additive: d.additive };
        setSnapHit(null);
      }
    }
    const cur = drag.current;
    if (cur?.kind === 'move') {
      const { delta: md, snap: res } = snappedMoveDelta(cur.ref, cur.grab, w, cur.cands, ui.snap, SNAP_PX / ui.camera.scale);
      cur.delta = md;
      setMoveDelta(cur.delta);
      setSnapHit(res && res.kind !== 'grid' ? res : null);
      ui.setCursor(w);
      return;
    }
    if (cur?.kind === 'box') {
      setBox({ a: cur.startScreen, b: sp });
      ui.setCursor(w);
      return;
    }

    // idle hover
    let res: SnapResult | null = null;
    if (ui.snap.enabled && fullCands) res = findSnap(w, fullCands, { ...ui.snap, from: undefined }, SNAP_PX / ui.camera.scale);
    ui.setCursor(res?.point ?? w);
    setSnapHit(res && res.kind !== 'grid' ? res : null);
    if (ui.tool === 'select' && !spaceDown.current) {
      const hg = gripTargetId ? pickGrip(currentGrips, w, GRIP_PX / ui.camera.scale) : null;
      if ((hg?.key ?? null) !== hoverGripKey) setHoverGripKey(hg?.key ?? null);
      const h = pick(w);
      if (h !== ui.hoverId) ui.setHover(h);
    }
  };

  /** Ortho/angle anchor of a point grip (other wall end, previous route point / room vertex). */
  const gripAnchor = (el: Element, g: Grip): Vec2 | null => {
    if (el.type === 'wall' && g.kind === 'wall-end') return g.index === 1 ? el.start : el.end;
    if (el.type === 'route' && g.kind === 'route-point' && g.index !== undefined) {
      const q = el.points[g.index === 0 ? 1 : g.index - 1];
      return q ? { x: q.x, y: q.y } : null;
    }
    if (el.type === 'room' && g.kind === 'room-vertex' && g.index !== undefined) {
      const n = el.outline.length;
      return el.outline[(g.index - 1 + n) % n] ?? null;
    }
    return null;
  };

  /** Snap a grip target with the user's snap settings (grid, object snaps, ortho, angle step). */
  const gripSnap = (d: Extract<Drag, { kind: 'grip' }>, el: Element, rawT: Vec2, shift: boolean): SnapResult | null => {
    const ui = useUiStore.getState();
    const k = d.grip.kind;
    if (k === 'rotate' || k === 'opening-swing') return null;
    const rectKind = k === 'rect-side' || k === 'rect-corner';
    const anchor = gripAnchor(el, d.grip);
    const ortho = !rectKind && !!anchor && ui.snap.ortho !== shift;
    const angle = (k === 'wall-end' || k === 'route-point') && anchor ? ui.snap.angleStepDeg : 0;
    const from = anchor && (ortho || angle > 0) ? anchor : undefined;
    if (ui.snap.enabled) return findSnap(rawT, d.cands, { ...ui.snap, ortho, angleStepDeg: angle, from }, SNAP_PX / ui.camera.scale);
    if (from && ortho) return { point: applyOrthoAndAngle(from, rawT, true, 0), kind: 'ortho', sourceIds: [] };
    return null;
  };

  /** Remove a room vertex / route point, with feedback when it is not allowed. */
  const removeGripPoint = (id: Id, g: Grip): boolean => {
    const p = useProjectStore.getState().project;
    const el = p?.elements[id];
    if (!el || g.index === undefined) return false;
    const exec = useProjectStore.getState().execute;
    if (el.type === 'room' && g.kind === 'room-vertex') {
      if (el.outline.length <= 3) flash(t('canvas.grip.minVertices', { n: 3 }));
      else {
        const prob = outlineProblem(removeRoomVertexOutline(el.outline, g.index));
        if (prob) flash(t(`canvas.grip.outline.${prob}`));
        else exec(removeRoomVertex(id, g.index));
      }
      return true;
    }
    if (el.type === 'route' && g.kind === 'route-point') {
      if (el.points.length <= 2) flash(t('canvas.grip.minPoints', { n: 2 }));
      else exec(removeRoutePoint(id, g.index));
      return true;
    }
    return false;
  };

  const finishGrip = (d: Extract<Drag, { kind: 'grip' }>) => {
    setGripEdit(null);
    setSnapHit(null);
    const exec = useProjectStore.getState().execute;
    if (d.started) {
      const ed = d.edit;
      if (!ed) return;
      if (ed.error || !ed.command) {
        if (ed.error) flash(ed.error);
        return;
      }
      exec(ed.command);
      if (ed.warning) flash(ed.warning);
      return;
    }
    // Click on a grip (no drag).
    const g = d.grip;
    if (g.kind === 'opening-swing') exec(flipSwing(d.elId));
    else if (d.alt && (g.kind === 'room-vertex' || g.kind === 'route-point')) removeGripPoint(d.elId, g);
    else if (d.ctrl && g.kind === 'room-edge' && g.index !== undefined) exec(insertRoomVertex(d.elId, g.index, g.pos));
  };

  const onPointerUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d) return;
    const ui = useUiStore.getState();
    if (d.kind === 'grip') {
      finishGrip(d);
      return;
    }
    if (d.kind === 'tool') {
      const inst = activeTool.current;
      if (inst?.onPointerUp) {
        const ctx = makeCtx();
        const tp = toolPoint(e, inst, ctx);
        inst.onPointerUp(tp, ctx);
        setToolTick((n) => n + 1);
      }
      return;
    }
    if (d.kind === 'pan') {
      setPanning(false);
    } else if (d.kind === 'move') {
      if (d.delta.x !== 0 || d.delta.y !== 0) useProjectStore.getState().execute(moveElements(d.ids, d.delta));
      setMoveDelta(null);
      setMovingIds([]);
      setSnapHit(null);
    } else if (d.kind === 'pending') {
      // plain click
      if (d.hit) {
        if ((ui.selection.length > 1 || d.backdrop) && !d.additive) {
          const proj = useProjectStore.getState().project;
          ui.select(proj ? expandGroups(proj, [d.hit]) : [d.hit]);
        }
      } else if (!d.additive) ui.select([]);
    } else if (d.kind === 'box') {
      const sp = pointer(e);
      const p = useProjectStore.getState().project;
      if (p && scene) {
        const a = d.startWorld;
        const b = toWorld(sp);
        const ids = boxSelect(scene.visible, p, rectFrom(a, b), sp.x >= d.startScreen.x ? 'window' : 'crossing');
        ui.select(ids, d.additive ? 'add' : 'replace');
      }
      setBox(null);
    }
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const inst = activeTool.current;
    if (!inst && e.button === 0 && project && gripTargetId) {
      // Double-click on a room edge grip inserts a vertex; on a route segment inserts a point.
      const el = project.elements[gripTargetId];
      const w = toWorld(pointer(e));
      const scale = useUiStore.getState().camera.scale;
      const g = pickGrip(currentGrips, w, GRIP_PX / scale);
      const exec = useProjectStore.getState().execute;
      if (el?.type === 'room' && g?.kind === 'room-edge' && g.index !== undefined) exec(insertRoomVertex(el.id, g.index, g.pos));
      else if (el?.type === 'route' && g?.kind !== 'route-point') {
        const seg = nearestSegment(el.points, w, PICK_PX / scale + el.diameterMm / 2);
        if (seg) exec(insertRoutePoint(el.id, seg.index, seg.point));
      }
      return;
    }
    if (!inst?.onDoubleClick || e.button !== 0 || !project) return;
    const ctx = makeCtx();
    inst.onDoubleClick(toolPoint(e, inst, ctx), ctx);
    setToolTick((n) => n + 1);
  };

  const onPointerLeave = () => {
    setSnapHit(null);
    if (lastToolPoint.current) {
      lastToolPoint.current = null;
      setToolTick((n) => n + 1);
    }
    if (drag.current) return;
    const ui = useUiStore.getState();
    ui.setCursor(null);
    if (ui.hoverId) ui.setHover(null);
    setSnapHit(null);
  };

  // ---- keyboard
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
      spaceDown.current = true;
      setSpaceHeld(true);
      return;
    }
    if (e.key === 'Escape' && drag.current?.kind === 'grip') {
      // Cancel the grip drag and restore; do not also clear the selection.
      cancelDrag();
      setSnapHit(null);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !drag.current && gripTargetId && hoverGripKey) {
      const g = currentGrips.find((x) => x.key === hoverGripKey);
      if (g && removeGripPoint(gripTargetId, g)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    if (e.key === 'Escape') {
      if (drag.current) cancelDrag();
      setMenu(null);
      return;
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    const ui = useUiStore.getState();
    if (ui.selection.length === 0) return;
    const ids = movableOf(ui.selection);
    if (ids.length === 0) {
      flash(t('canvas.locked'));
      return;
    }
    const step = ui.snap.gridSizeMm * (e.shiftKey ? 10 : 1);
    useProjectStore.getState().execute(moveElements(ids, { x: dir[0]! * step, y: dir[1]! * step }));
  };
  const onKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') {
      spaceDown.current = false;
      setSpaceHeld(false);
    }
  };

  // ---- context menu
  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (activeTool.current) {
      forwardToolKey('Enter'); // right-click = Enter (finish) while a tool is active
      return;
    }
    if (!project || drag.current) return;
    const sp = pointer(e);
    const ui = useUiStore.getState();
    const hit = pick(toWorld(sp));
    if (hit && !ui.selection.includes(hit)) ui.select([hit]);
    setMenu(sp);
  };

  const menuItems = (): MenuItem[] => {
    const ui = useUiStore.getState();
    const p = useProjectStore.getState().project;
    const sel = ui.selection.filter((id) => p?.elements[id]);
    const allLocked = sel.length > 0 && sel.every((id) => p!.elements[id]!.locked);
    const exec = useProjectStore.getState().execute;
    return [
      { key: 'fit', icon: 'fit', label: t('canvas.menu.fit'), onSelect: () => void fitToExtents(sizeRef.current) },
      {
        key: 'lock', icon: allLocked ? 'unlock' : 'lock', label: t(allLocked ? 'canvas.menu.unlock' : 'canvas.menu.lock'),
        disabled: sel.length === 0, onSelect: () => exec(setLocked(sel, !allLocked)),
      },
      {
        key: 'hide', icon: 'hide', label: t('canvas.menu.hide'), disabled: sel.length === 0,
        onSelect: () => {
          exec(setHidden(sel, true));
          ui.select([]);
        },
      },
      {
        key: 'delete', icon: 'delete', label: t('canvas.menu.delete'), disabled: sel.length === 0,
        onSelect: () => deleteSelection(),
      },
    ];
  };

  // ---- overlays
  const delta = moveDelta ?? ZERO;
  const outlineOf = (ids: readonly Id[], moved: boolean): Outline => {
    if (!project) return NO_OUTLINE;
    let rings = '';
    let lines = '';
    const doc = { ...project, elements: viewElements ?? project.elements };
    for (const id of ids) {
      const el = doc.elements[id];
      if (!el || !isElementVisible(project, el)) continue;
      if (moved !== movingSet.has(id)) continue;
      const sh = elementShape(el, doc);
      if (!sh) continue;
      rings += pathOf(sh.rings, true);
      lines += sh.lines.map((l) => pathOf([l.pts], false)).join('');
    }
    return { rings, lines };
  };
  const selStatic = useMemo(() => outlineOf(selection, false), [selection, project, movingSet, viewElements]); // eslint-disable-line react-hooks/exhaustive-deps
  const gripInvalid = !!gripEdit?.edit.error;
  const invalidD = gripInvalid && gripTargetId ? outlineOf([gripTargetId], false) : NO_OUTLINE;
  const selMoved = moveDelta ? outlineOf(selection, true) : NO_OUTLINE;
  const hoverD = hoverId && !selection.includes(hoverId) ? outlineOf([hoverId], false) : NO_OUTLINE;
  const hiD = highlightIds.length ? outlineOf(highlightIds, false) : NO_OUTLINE;

  const grips = useMemo(() => {
    if (!project || selection.length === 0 || selection.length > 30 || gripTargetId) return [];
    const out: Array<{ p: Vec2; moved: boolean }> = [];
    for (const id of selection) {
      const el = project.elements[id];
      if (!el || !isElementVisible(project, el)) continue;
      const sh = elementShape(el, project);
      if (!sh) continue;
      for (const g of sh.grips) out.push({ p: g, moved: movingSet.has(id) });
    }
    return out.slice(0, 300);
  }, [project, selection, movingSet, gripTargetId]);

  const inst = activeTool.current;
  const toolCtx = inst && project ? makeCtx() : null;
  const toolPreview = inst && toolCtx ? inst.preview?.(toolCtx) : null;
  const toolPrompt = inst && toolCtx ? inst.prompt(toolCtx) : null;
  const anchor = inst && toolCtx ? inst.anchor(toolCtx) : null;
  const ltp = lastToolPoint.current;
  const dyn = inst && toolCtx && !inst.ownLabel?.(toolCtx) && anchor && ltp && dist(anchor, ltp.world) > 0
    ? { at: worldToScreen(camera, size, ltp.world), len: dist(anchor, ltp.world), ang: angleDeg({ x: ltp.world.x - anchor.x, y: ltp.world.y - anchor.y }) }
    : null;
  const lang = useUiStore.getState().language;
  const hotGrip = !gripEdit && hoverGripKey ? currentGrips.find((g) => g.key === hoverGripKey) ?? null : null;
  const hotGripAt = hotGrip ? worldToScreen(camera, size, hotGrip.pos) : null;
  const gripTargetEl = gripTargetId && viewElements ? viewElements[gripTargetId] : undefined;
  const attachedEnds = gripTargetEl?.type === 'route'
    ? new Set<number>([...(gripTargetEl.fromPort ? [0] : []), ...(gripTargetEl.toPort ? [gripTargetEl.points.length - 1] : [])])
    : undefined;
  const cursor = gripEdit ? 'grabbing' : hotGrip ? (hotGrip.kind === 'opening-swing' ? 'pointer' : 'grab') : panning ? 'grabbing' : spaceHeld || tool === 'pan' ? 'grab' : moveDelta ? 'move' : inst ? 'crosshair' : 'default';
  const cam = camera;
  const marker = snapHit ? worldToScreen(cam, size, snapHit.point) : null;
  const boxRect = box && {
    x: Math.min(box.a.x, box.b.x), y: Math.min(box.a.y, box.b.y), w: Math.abs(box.a.x - box.b.x), h: Math.abs(box.a.y - box.b.y),
    crossing: box.b.x < box.a.x,
  };

  return (
    <div
      ref={hostRef}
      className="pp-canvas"
      data-testid="canvas"
      tabIndex={0}
      role="application"
      aria-label={t('canvas.aria')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancelDrag}
      onPointerLeave={onPointerLeave}
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => {
        spaceDown.current = false;
        setSpaceHeld(false);
      }}
      onPointerEnter={() => {
        const a = document.activeElement;
        if (!a || a === document.body) hostRef.current?.focus({ preventScroll: true });
      }}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: 'var(--color-paper)', cursor, touchAction: 'none', userSelect: 'none' }}
    >
      <svg width={size.w} height={size.h} style={{ display: 'block' }}>
        <defs>
          <pattern id="pp-hatch" patternUnits="userSpaceOnUse" width="260" height="260" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="260" stroke="var(--color-ink-3)" strokeWidth="10" strokeOpacity="0.55" />
          </pattern>
        </defs>
        <Grid cam={cam} size={size} gridMm={gridMm} />
        <g transform={worldMatrix(cam, size)} style={{ ['--zs' as string]: cam.scale, pointerEvents: 'none' }}>
          {scene && project && (
            <>
              <ElementLayers els={staticEls} openingsByWall={openingsByWall} hostWalls={viewElements ?? project.elements} />
              <StorageOverlay project={project} scale={cam.scale} isolateIds={isolateIds} />
              <IssueOverlay project={project} scale={cam.scale} />
              <PlacementPreview project={project} scale={cam.scale} />
              {movingEls.length > 0 && (
                <g transform={`translate(${delta.x} ${delta.y})`}>
                  <ElementLayers els={movingEls} openingsByWall={scene.openingsByWall} hostWalls={project.elements} />
                </g>
              )}
            </>
          )}
          {/* overlays that follow geometry */}
          <OutlinePaths o={hoverD} color="var(--color-select)" fillOpacity={0.05} strokeOpacity={0.55} strokeWidth={2} />
          <OutlinePaths o={hiD} color="var(--color-warn)" fillOpacity={0.12} strokeWidth={3.5} round />
          <OutlinePaths testId="sel-outline" o={selStatic} color="var(--color-select)" fillOpacity={0.12} strokeWidth={2} />
          <OutlinePaths testId="grip-invalid" o={invalidD} color="var(--color-danger)" fillOpacity={0.12} strokeWidth={2.5} />
          {selMoved.rings + selMoved.lines && (
            <g transform={`translate(${delta.x} ${delta.y})`}>
              <OutlinePaths o={selMoved} color="var(--color-select)" fillOpacity={0.12} strokeWidth={2} />
            </g>
          )}
          {toolPreview && <g data-testid="tool-preview">{toolPreview}</g>}
        </g>
        {/* screen-space overlays */}
        <g pointerEvents="none">
          {grips.map((g, i) => {
            const s = worldToScreen(cam, size, g.moved ? { x: g.p.x + delta.x, y: g.p.y + delta.y } : g.p);
            return <rect key={i} x={s.x - 3.5} y={s.y - 3.5} width={7} height={7} fill="var(--color-paper)" stroke="var(--color-select)" strokeWidth={1.5} />;
          })}
          {currentGrips.length > 0 && (
            <Grips
              grips={currentGrips} cam={cam} size={size} hotKey={hoverGripKey} activeKey={gripEdit?.key ?? null} invalid={gripInvalid}
              attachedEnds={attachedEnds}
            />
          )}
          {boxRect && (
            <rect
              x={boxRect.x} y={boxRect.y} width={boxRect.w} height={boxRect.h}
              fill={boxRect.crossing ? 'var(--color-ok)' : 'var(--color-select)'} fillOpacity={0.08}
              stroke={boxRect.crossing ? 'var(--color-ok)' : 'var(--color-select)'} strokeWidth={1}
              strokeDasharray={boxRect.crossing ? '5 3' : undefined}
            />
          )}
          {marker && snapHit && <SnapMarker x={marker.x} y={marker.y} kind={snapHit.kind} />}
        </g>
      </svg>
      {marker && snapHit && (
        <div
          style={{
            position: 'absolute', left: marker.x + 12, top: marker.y + 10, pointerEvents: 'none', padding: '1px 5px',
            background: 'var(--color-ink)', color: 'var(--color-paper)', fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)', whiteSpace: 'nowrap',
          }}
        >
          {snapLabel(snapHit.kind)}
        </div>
      )}
      {isolateIds.length > 0 && (
        <div
          data-testid="isolate-bar"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute', left: '50%', top: toolPrompt ? 34 : 8, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 8,
            padding: '2px 4px 2px 10px', background: 'var(--color-paper)', color: 'var(--color-ink)', border: '1px solid var(--color-accent)',
            fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)', whiteSpace: 'nowrap', zIndex: 5,
          }}
        >
          <span>{t('shell.isolate.bar', { n: isolateIds.length })}</span>
          <span aria-hidden>—</span>
          <button type="button" className="pp-btn pp-bordered" style={{ height: 20 }} onClick={() => useUiStore.getState().setIsolate([])}>{t('shell.isolate.end')}</button>
        </div>
      )}
      {project && !toolPrompt && Object.keys(project.elements).length === 0 && (
        <div
          data-testid="canvas-empty"
          style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', color: 'var(--color-ink-2)', fontSize: 'var(--text-sm)', textAlign: 'center', padding: 24 }}
        >
          {t('canvas.emptyHint')}
        </div>
      )}
      {toolPrompt && (
        <div
          data-testid="tool-prompt"
          style={{
            position: 'absolute', left: 8, top: 8, maxWidth: 'calc(100% - 16px)', padding: '2px 8px', pointerEvents: 'none',
            background: 'var(--color-paper)', color: 'var(--color-ink-2)', border: '1px solid var(--color-rule)',
            fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)',
          }}
        >
          {toolPrompt}
        </div>
      )}
      {dyn && (
        <div
          data-testid="dyn-input"
          style={{
            ...floatAt(dyn.at, size, 14, -30), pointerEvents: 'none', padding: '1px 5px',
            background: 'var(--color-paper)', color: 'var(--color-ink)', border: '1px solid var(--color-accent)',
            fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
          }}
        >
          {t('canvas.dyn.length', { v: formatNumber(lang, dyn.len, 0) })}  {t('canvas.dyn.angle', { v: formatNumber(lang, dyn.ang, 1) })}
        </div>
      )}
      {gripEdit && (gripEdit.edit.label || gripEdit.edit.error) && (
        <div
          data-testid="grip-label"
          data-invalid={gripInvalid ? 'true' : undefined}
          style={{
            ...floatAt(gripEdit.at, size, 16, 14), pointerEvents: 'none', padding: '1px 6px',
            background: 'var(--color-paper)', color: gripInvalid ? 'var(--color-danger)' : 'var(--color-ink)',
            border: `1px solid ${gripInvalid ? 'var(--color-danger)' : 'var(--color-accent)'}`,
            fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)', fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div>{gripEdit.edit.label}</div>
          {gripEdit.edit.error && <div>{gripEdit.edit.error}</div>}
          {gripEdit.edit.warning && <div style={{ color: 'var(--color-warn)' }}>{gripEdit.edit.warning}</div>}
        </div>
      )}
      {hotGrip && hotGripAt && (
        <div
          data-testid="grip-hint"
          style={{
            ...floatAt(hotGripAt, size, 12, 10), pointerEvents: 'none', padding: '1px 5px',
            background: 'var(--color-ink)', color: 'var(--color-paper)', fontSize: 'var(--text-xs)', borderRadius: 'var(--radius-sm)',
          }}
        >
          {t(`canvas.grip.hint.${hotGrip.kind}`)}
        </div>
      )}
      {status && (
        <div
          role="status"
          style={{
            position: 'absolute', left: 12, bottom: 12, padding: '4px 8px', background: 'var(--color-ink)', color: 'var(--color-paper)',
            fontSize: 'var(--text-sm)', borderRadius: 'var(--radius-md)', pointerEvents: 'none',
          }}
        >
          {status}
        </div>
      )}
      {menu && <ContextMenu x={Math.min(menu.x, size.w - 176)} y={Math.min(menu.y, size.h - 150)} items={menuItems()} onClose={() => setMenu(null)} />}
    </div>
  );
}
