/**
 * 2D plan viewport (SVG, decision #1). World geometry sits in one <g transform> (mm, Y up);
 * overlays that must stay pixel-sized (grips, snap marker, selection box) are drawn in screen space.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Element, Id, OpeningElement, Vec2, WallElement } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { isEditable, moveElements, setHidden, setLocked } from '@/commands/elements';
import { deleteSelection } from '@/ui/selectionActions';
import { buildSnapCandidates, findSnap, type SnapCandidates, type SnapResult } from '@/geometry';
import { registerCommandHandler } from '@/ui/commandLine';
import { t } from '@/i18n';
import { Grid } from './Grid';
import {
  ComponentView, DimensionView, ObstacleView, OpeningView, ReferenceImageView, RoomView, RouteView, WallView,
} from './ElementViews';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { SnapMarker, snapLabel } from './SnapMarker';
import { boxSelect, pickAt, rectFrom } from './hitTest';
import { elementShape } from './shapes';
import { pathOf } from './drawStyle';
import { fitToExtents, setViewportSize } from './fit';
import { isElementVisible } from '@/commands/visibility';
import { panByScreen, screenToWorld, worldMatrix, worldToScreen, zoomAbout, type ViewSize } from './viewTransform';

export { fitToExtents } from './fit';

const DRAG_PX = 4;
const PICK_PX = 6;
const SNAP_PX = 10;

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

// ---- layers -----------------------------------------------------------------------------------
const ElementLayers = memo(function ElementLayers({ els, openingsByWall, hostWalls }: {
  els: readonly Element[];
  openingsByWall: ReadonlyMap<Id, OpeningElement[]>;
  hostWalls: Readonly<Record<Id, Element>>;
}) {
  const project = useProjectStore((s) => s.project);
  if (!project) return null;
  const of = <K extends Element['type']>(type: K) => els.filter((e): e is Extract<Element, { type: K }> => e.type === type);
  return (
    <>
      {of('reference-image').map((e) => <ReferenceImageView key={e.id} el={e} asset={project.assets[e.assetId]} />)}
      {of('room').map((e) => <RoomView key={e.id} el={e} />)}
      {of('wall').map((e) => <WallView key={e.id} el={e} openings={openingsByWall.get(e.id) ?? EMPTY} />)}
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
  | { kind: 'box'; startScreen: Vec2; startWorld: Vec2; additive: boolean };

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
    const visible = Object.values(project.elements).filter((e) => isElementVisible(project, e));
    const openingsByWall = new Map<Id, OpeningElement[]>();
    for (const e of visible) {
      if (e.type === 'opening') {
        const list = openingsByWall.get(e.hostWallId);
        if (list) list.push(e);
        else openingsByWall.set(e.hostWallId, [e]);
      }
    }
    return { visible, openingsByWall };
  }, [project?.elements, project?.layers, project?.activeAlternativeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fullCands = useMemo(
    () => (project ? buildSnapCandidates(scene?.visible ?? [], project.componentDefinitions) : null),
    [project, scene],
  );

  const movingSet = useMemo(() => {
    const s = new Set(movingIds);
    if (project) for (const e of Object.values(project.elements)) if (e.type === 'opening' && s.has(e.hostWallId)) s.add(e.id);
    return s;
  }, [movingIds, project]);

  const [staticEls, movingEls] = useMemo(() => {
    const all = scene?.visible ?? [];
    if (!moveDelta) return [all, [] as Element[]] as const;
    return [all.filter((e) => !movingSet.has(e.id)), all.filter((e) => movingSet.has(e.id))] as const;
  }, [scene, moveDelta, movingSet]);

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
    setMoveDelta(null);
    setMovingIds([]);
    setBox(null);
    setPanning(false);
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
      drag.current = { kind: 'pan', last: sp };
      setSnapHit(null);
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (ui.tool !== 'select') return; // drawing tools arrive in milestone 2
    e.currentTarget.setPointerCapture(e.pointerId);
    const w = toWorld(sp);
    const hit = pick(w);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit && additive) {
      ui.select([hit], 'toggle');
      drag.current = null;
      return;
    }
    // Rooms / reference images are backdrops: dragging from one starts a box select, a click selects it.
    const type = hit ? project.elements[hit]?.type : undefined;
    const backdrop = !!hit && (type === 'room' || type === 'reference-image') && !ui.selection.includes(hit);
    if (hit && !backdrop && !ui.selection.includes(hit)) ui.select([hit]);
    drag.current = { kind: 'pending', startScreen: sp, startWorld: w, hit, additive, backdrop };
  };

  const startMove = (d: Extract<Drag, { kind: 'pending' }>): boolean => {
    const ui = useUiStore.getState();
    const p = useProjectStore.getState().project;
    if (!p) return false;
    const ids = movableOf(ui.selection);
    if (ids.length === 0) {
      flash(t('canvas.locked'));
      return false;
    }
    if (ids.length < ui.selection.filter((i) => p.elements[i]?.type !== 'opening').length) {
      flash(t('canvas.lockedSome', { n: ui.selection.length - ids.length }));
    }
    const exclude = new Set(ids);
    for (const e of Object.values(p.elements)) if (e.type === 'opening' && exclude.has(e.hostWallId)) exclude.add(e.id);
    const cands = buildSnapCandidates(scene?.visible ?? [], p.componentDefinitions, { excludeIds: [...exclude] });
    // Reference point: nearest vertex/centre of the moving set to the grab point, else the grab point itself.
    const own = buildSnapCandidates(
      (scene?.visible ?? []).filter((e) => exclude.has(e.id)),
      p.componentDefinitions,
    );
    const scale = ui.camera.scale;
    let ref = d.startWorld;
    let best = (12 / scale) ** 2;
    for (const c of [...own.endpoints, ...own.centers]) {
      const dd = (c.point.x - d.startWorld.x) ** 2 + (c.point.y - d.startWorld.y) ** 2;
      if (dd < best) {
        best = dd;
        ref = c.point;
      }
    }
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
      const target = { x: cur.ref.x + (w.x - cur.grab.x), y: cur.ref.y + (w.y - cur.grab.y) };
      let res: SnapResult | null = null;
      if (ui.snap.enabled) res = findSnap(target, cur.cands, { ...ui.snap, from: undefined }, SNAP_PX / ui.camera.scale);
      const p = res?.point ?? target;
      cur.delta = { x: p.x - cur.ref.x, y: p.y - cur.ref.y };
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
      const h = pick(w);
      if (h !== ui.hoverId) ui.setHover(h);
    }
  };

  const onPointerUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d) return;
    const ui = useUiStore.getState();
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
        if ((ui.selection.length > 1 || d.backdrop) && !d.additive) ui.select([d.hit]);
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

  const onPointerLeave = () => {
    setSnapHit(null);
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
    for (const id of ids) {
      const el = project.elements[id];
      if (!el || !isElementVisible(project, el)) continue;
      if (moved !== movingSet.has(id)) continue;
      const sh = elementShape(el, project);
      if (!sh) continue;
      rings += pathOf(sh.rings, true);
      lines += sh.lines.map((l) => pathOf([l.pts], false)).join('');
    }
    return { rings, lines };
  };
  const selStatic = useMemo(() => outlineOf(selection, false), [selection, project, movingSet]); // eslint-disable-line react-hooks/exhaustive-deps
  const selMoved = moveDelta ? outlineOf(selection, true) : NO_OUTLINE;
  const hoverD = hoverId && !selection.includes(hoverId) ? outlineOf([hoverId], false) : NO_OUTLINE;
  const hiD = highlightIds.length ? outlineOf(highlightIds, false) : NO_OUTLINE;

  const grips = useMemo(() => {
    if (!project || selection.length === 0 || selection.length > 30) return [];
    const out: Array<{ p: Vec2; moved: boolean }> = [];
    for (const id of selection) {
      const el = project.elements[id];
      if (!el || !isElementVisible(project, el)) continue;
      const sh = elementShape(el, project);
      if (!sh) continue;
      for (const g of sh.grips) out.push({ p: g, moved: movingSet.has(id) });
    }
    return out.slice(0, 300);
  }, [project, selection, movingSet]);

  const cursor = panning ? 'grabbing' : spaceHeld || tool === 'pan' ? 'grab' : moveDelta ? 'move' : 'default';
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
              <ElementLayers els={staticEls} openingsByWall={scene.openingsByWall} hostWalls={project.elements} />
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
          {selMoved.rings + selMoved.lines && (
            <g transform={`translate(${delta.x} ${delta.y})`}>
              <OutlinePaths o={selMoved} color="var(--color-select)" fillOpacity={0.12} strokeWidth={2} />
            </g>
          )}
        </g>
        {/* screen-space overlays */}
        <g pointerEvents="none">
          {grips.map((g, i) => {
            const s = worldToScreen(cam, size, g.moved ? { x: g.p.x + delta.x, y: g.p.y + delta.y } : g.p);
            return <rect key={i} x={s.x - 3.5} y={s.y - 3.5} width={7} height={7} fill="var(--color-paper)" stroke="var(--color-select)" strokeWidth={1.5} />;
          })}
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
