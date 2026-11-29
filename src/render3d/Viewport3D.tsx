/**
 * Synchronized 3D view (React Three Fiber). Generated from the same Project as the 2D plan via the
 * pure `buildSceneModel`; selection/hover/isolate live in the shared uiStore, so 2D and 3D stay in sync.
 * Loaded lazily from App.tsx so three.js stays out of the 2D bundle.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, events as createPointerEvents, useThree, type ThreeEvent } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { expandGroups } from '@/commands/modify';
import type { Id } from '@/domain/schema';
import { useT } from '@/i18n';
import {
  buildSceneModel, fitDistancePoints, keepPoint, sceneCornerPoints, presetDirection, sceneBounds, sectionPlanes, toThree,
  type SceneItem, type ThreePlane, type ViewPreset,
} from './sceneModel';
import { buildShape, shapeKey } from './threeShapes';
import { useView3DStore } from './view3dStore';
import { Toolbar3D } from './Toolbar3D';
import './view3d.css';

// ------------------------------------------------------------------ colours from tokens

const colorCache = new Map<string, THREE.Color>();
/** Resolve a CSS colour token (e.g. '--color-ink') from :root to a THREE.Color. */
function tokenColor(token: string): THREE.Color {
  let c = colorCache.get(token);
  if (c) return c;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  c = new THREE.Color();
  if (raw) {
    try { c.setStyle(raw); } catch { /* keep black */ }
  }
  colorCache.set(token, c);
  return c;
}
const GREY_TOKEN = '--color-ink-3';

function baseColor(item: SceneItem): THREE.Color {
  const c = tokenColor(item.style.token).clone();
  if (item.style.greyMix > 0) c.lerp(tokenColor('--color-rule-strong'), item.style.greyMix);
  return c;
}

// ------------------------------------------------------------------ clip state shared with the event filter

let activePlanes: ThreePlane[] = [];

// ------------------------------------------------------------------ one scene item

type ItemState = 'normal' | 'hover' | 'selected' | 'highlight';

const noRaycast = () => null;

const Item3D = memo(function Item3D({ item, state, capped }: { item: SceneItem; state: ItemState; capped: boolean }) {
  const key = shapeKey(item.shape);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const built = useMemo(() => buildShape(item.shape), [key]);
  const edges = useMemo(() => (item.style.edges ? new THREE.EdgesGeometry(built.geometry, 25) : null), [built, item.style.edges]);
  useEffect(() => () => { built.geometry.dispose(); edges?.dispose(); }, [built, edges]);

  const translucent = item.style.opacity < 1;
  const material = useMemo(() => {
    const c = baseColor(item);
    const sel = tokenColor('--color-select');
    // Selection reads as the app's select blue (not a mix with the element colour); hover lightens.
    if (state === 'selected') c.copy(sel).lerp(tokenColor('--color-paper'), 0.2);
    else if (state === 'hover') c.lerp(tokenColor('--color-paper'), 0.35);
    else if (state === 'highlight') c.lerp(tokenColor('--color-danger'), 0.45);
    return new THREE.MeshLambertMaterial({
      color: c,
      transparent: translucent,
      opacity: state === 'selected' && translucent ? Math.min(1, item.style.opacity + 0.25) : item.style.opacity,
      depthWrite: !translucent,
      side: translucent ? THREE.DoubleSide : THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
  }, [item, state, translucent]);
  const lineMaterial = useMemo(() => {
    const c =
      state === 'selected' || state === 'hover' ? tokenColor('--color-select')
        : state === 'highlight' ? tokenColor('--color-danger')
          : translucent ? baseColor(item)
            : item.phase === 'existing' ? tokenColor(GREY_TOKEN) : tokenColor('--color-ink-2');
    return new THREE.LineBasicMaterial({ color: c, transparent: translucent, opacity: translucent ? 0.7 : 1 });
  }, [item, state, translucent]);
  const capMaterial = useMemo(
    () => (capped && !translucent ? new THREE.MeshBasicMaterial({ color: tokenColor(state === 'selected' ? '--color-select' : '--color-ink-2'), side: THREE.BackSide }) : null),
    [capped, translucent, state],
  );
  useEffect(() => () => { material.dispose(); lineMaterial.dispose(); capMaterial?.dispose(); }, [material, lineMaterial, capMaterial]);

  const handlers = item.pickable
    ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (e.delta > 4) return; // orbit drag, not a click
          const ui = useUiStore.getState();
          const project = useProjectStore.getState().project;
          const ids = project ? expandGroups(project, [item.elementId]) : [item.elementId];
          const additive = e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey;
          ui.select(ids, additive ? 'toggle' : 'replace');
        },
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          if (useUiStore.getState().hoverId !== item.elementId) useUiStore.getState().setHover(item.elementId);
          document.body.style.cursor = 'pointer';
        },
        onPointerOut: () => {
          if (useUiStore.getState().hoverId === item.elementId) useUiStore.getState().setHover(null);
          document.body.style.cursor = '';
        },
      }
    : { raycast: noRaycast };

  return (
    <mesh
      geometry={built.geometry}
      material={material}
      position={built.position}
      quaternion={built.quaternion}
      scale={built.scale}
      renderOrder={translucent ? 1 : 0}
      userData={{ elementId: item.elementId }}
      {...handlers}
    >
      {edges && <lineSegments geometry={edges} material={lineMaterial} raycast={noRaycast} />}
      {capMaterial && <mesh geometry={built.geometry} material={capMaterial} raycast={noRaycast} />}
    </mesh>
  );
});

// ------------------------------------------------------------------ scene

function useSceneItems(): SceneItem[] {
  const project = useProjectStore((s) => s.project);
  const isolateIds = useUiStore((s) => s.isolateIds);
  const showZones = useView3DStore((s) => s.showZones);
  return useMemo(
    () => (project ? buildSceneModel(project, { isolateIds, showZones }) : []),
    // Rebuild only when the document parts that affect 3D change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project?.elements, project?.layers, project?.activeAlternativeId, project?.componentDefinitions, isolateIds, showZones],
  );
}

function SceneContent({ items }: { items: SceneItem[] }) {
  const selection = useUiStore((s) => s.selection);
  const hoverId = useUiStore((s) => s.hoverId);
  const highlightIds = useUiStore((s) => s.highlightIds);
  const section = useView3DStore((s) => s.section);
  const capped = section.horizontal.enabled || section.vertical.enabled;
  const sel = useMemo(() => new Set(selection), [selection]);
  const hi = useMemo(() => new Set(highlightIds), [highlightIds]);
  const stateOf = (id: Id): ItemState => (sel.has(id) ? 'selected' : hi.has(id) ? 'highlight' : hoverId === id ? 'hover' : 'normal');
  return (
    <group>
      {items.map((it) => (
        <Item3D key={it.key} item={it} state={stateOf(it.elementId)} capped={capped} />
      ))}
    </group>
  );
}

/** Applies section clipping planes globally on the renderer. */
function ClipManager() {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const section = useView3DStore((s) => s.section);
  useLayoutEffect(() => {
    const planes = sectionPlanes(section);
    activePlanes = planes;
    gl.clippingPlanes = planes.map((p) => new THREE.Plane(new THREE.Vector3(...p.normal), p.constant));
    invalidate();
    return () => { gl.clippingPlanes = []; activePlanes = []; };
  }, [gl, section, invalidate]);
  return null;
}

/** Fits the camera on first content and on toolbar requests (fit / view presets). */
function CameraRig({ items }: { items: SceneItem[] }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as OrbitControlsImpl | null;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const request = useView3DStore((s) => s.cameraRequest);
  const projectId = useProjectStore((s) => s.project?.id);
  const fittedFor = useRef<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const fit = (preset: ViewPreset | null) => {
    if (!controls || size.width < 10 || size.height < 10) return false;
    const b = sceneBounds(itemsRef.current);
    if (!b) return false;
    const lo = new THREE.Vector3(...toThree(b.min));
    const hi = new THREE.Vector3(...toThree(b.max));
    const center = lo.clone().add(hi).multiplyScalar(0.5);
    const radius = lo.distanceTo(hi) / 2;
    const dir = preset
      ? new THREE.Vector3(...presetDirection(preset))
      : camera.position.clone().sub(controls.target).normalize();
    if (dir.lengthSq() < 1e-9) dir.set(...presetDirection('iso'));
    const dist = fitDistancePoints(sceneCornerPoints(itemsRef.current), center.toArray(), dir.toArray(), camera.fov, size.width / size.height);
    camera.position.copy(center.clone().add(dir.multiplyScalar(dist)));
    camera.near = Math.max(0.01, dist / 500);
    camera.far = dist + radius * 20;
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.update();
    invalidate();
    return true;
  };

  // Initial fit per project (once content and size are known).
  useEffect(() => {
    if (!projectId || fittedFor.current === projectId) return;
    if (fit('iso')) fittedFor.current = projectId;
  }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (request.nonce > 0) fit(request.preset);
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching 3D <-> split changes the pane width a lot: refit once the new size is known.
  const viewMode = useUiStore((s) => s.viewMode);
  const refitPending = useRef(false);
  useEffect(() => { refitPending.current = true; }, [viewMode]);
  useEffect(() => {
    if (refitPending.current && fittedFor.current && fit(null)) refitPending.current = false;
  }, [size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Keeps pointer hits on the visible (unclipped) side of section planes. */
function createEvents(store: Parameters<typeof createPointerEvents>[0]) {
  const ev = createPointerEvents(store);
  return {
    ...ev,
    filter: (hits: THREE.Intersection[]) => hits.filter((h) => keepPoint(activePlanes, [h.point.x, h.point.y, h.point.z], 1e-4)),
  };
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function Viewport3D() {
  const t = useT();
  const items = useSceneItems();
  const [webgl] = useState(hasWebGL);
  // WebGL context creation + first frame take a moment; show a loading note until then.
  const [ready, setReady] = useState(false);
  const down = useRef<{ x: number; y: number } | null>(null);
  const paper = useMemo(() => tokenColor('--color-paper'), []);
  const gridMinor = useMemo(() => tokenColor('--color-draw-grid-major'), []);
  const gridMajor = useMemo(() => tokenColor('--color-rule-strong'), []);

  useEffect(() => () => { document.body.style.cursor = ''; }, []);

  return (
    <div
      className="pp-v3d"
      data-testid="viewport-3d"
      aria-label={t('v3d.label')}
      onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {webgl && !ready && <div className="pp-v3d-loading" data-testid="v3d-loading">{t('v3d.loading')}</div>}
      {webgl ? (
        <Canvas
          frameloop="demand"
          onCreated={() => requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)))}
          dpr={[1, 2]}
          gl={{ antialias: true, localClippingEnabled: false }}
          camera={{ fov: 40, near: 0.05, far: 2000, position: [20, 15, 20] }}
          events={createEvents}
          onPointerMissed={(e) => {
            const d = down.current;
            if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
            if (e.shiftKey || e.ctrlKey || e.metaKey) return;
            if (e.button !== 0) return;
            useUiStore.getState().select([]);
          }}
        >
          <color attach="background" args={[paper]} />
          <hemisphereLight args={[tokenColor('--color-paper'), tokenColor('--color-rule'), 1.6]} />
          <directionalLight position={[30, 50, 20]} intensity={1.1} />
          <directionalLight position={[-25, 20, -30]} intensity={0.35} />
          <Grid
            position={[0, -0.155, 0]}
            infiniteGrid
            cellSize={1}
            sectionSize={5}
            cellColor={gridMinor}
            sectionColor={gridMajor}
            cellThickness={0.6}
            sectionThickness={1}
            fadeDistance={120}
            fadeStrength={1.5}
          />
          <SceneContent items={items} />
          <ClipManager />
          <OrbitControls makeDefault enableDamping={false} screenSpacePanning />
          <CameraRig items={items} />
        </Canvas>
      ) : (
        <div className="pp-v3d-msg">{t('v3d.noWebgl')}</div>
      )}
      {webgl && <Toolbar3D items={items} />}
      {webgl && items.length === 0 && <div className="pp-v3d-msg">{t('v3d.empty')}</div>}
      <div className="pp-v3d-help">{t('v3d.help')}</div>
    </div>
  );
}
