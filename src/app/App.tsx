import { lazy, Suspense, useEffect } from 'react';
import { Viewport2D } from '@/render2d/Viewport2D';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { useT } from '@/i18n';
import { MenuBar } from '@/ui/MenuBar';
import { Toolbar } from '@/ui/Toolbar';
import { LeftPanel } from '@/ui/LeftPanel';
import { PropertyGrid } from '@/ui/PropertyGrid';
import { BottomPanel } from '@/ui/BottomPanel';
import { StatusBar } from '@/ui/StatusBar';
import { Splitter } from '@/ui/Splitter';
import { Dialogs } from '@/ui/Dialogs';
import { EconWorkspace } from '@/ui/engineering/EconWorkspace';
import { ExportDialog } from '@/ui/export';
import { OptimiserPanel } from '@/ui/optimisation/OptimiserPanel';
import { initSession, setupAutosave } from './projectSession';
import { setupSelectionSync } from './selectionSync';
import { useShortcuts } from './useShortcuts';

/** Page-view statistics, only in Vercel builds (GitHub Pages and localhost send nothing). */
const Analytics = __ON_VERCEL__ ? lazy(() => import('@vercel/analytics/react').then((m) => ({ default: m.Analytics }))) : null;

/** 3D view is code-split so three.js stays out of the 2D bundle. */
const Viewport3D = lazy(() => import('@/render3d/Viewport3D'));

export function App() {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const panels = useUiStore((s) => s.panels);
  const setPanels = useUiStore((s) => s.setPanels);
  const viewMode = useUiStore((s) => s.viewMode);
  const projectName = useProjectStore((s) => s.project?.name);
  const dirty = useProjectStore((s) => s.dirty);
  useShortcuts();
  useEffect(() => setupSelectionSync(), []);

  useEffect(() => {
    useUiStore.getState().setBottomTab('command');
    const stop = setupAutosave();
    void initSession();
    const warn = (e: BeforeUnloadEvent) => { if (useProjectStore.getState().dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { stop(); window.removeEventListener('beforeunload', warn); };
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { document.title = `${dirty ? '* ' : ''}${projectName ? projectName + ' – ' : ''}PlantPlanner`; }, [projectName, dirty]);

  const view3d = (
    <div
      className="pp-v3d-pane"
      style={{ flex: '1 1 0', minWidth: 0, minHeight: 0, display: 'flex', background: 'var(--color-paper)', borderLeft: viewMode === 'split' ? '1px solid var(--color-rule)' : undefined }}
    >
      <Suspense fallback={<div style={{ margin: 'auto', color: 'var(--color-ink-3)' }}>{t('v3d.loading')}</div>}>
        <Viewport3D />
      </Suspense>
    </div>
  );

  return (
    <div className="pp-root">
      <MenuBar />
      <Toolbar />
      <div className="pp-main">
        {panels.left && (
          <>
            <aside className="pp-panel" style={{ width: panels.leftWidth, flex: 'none' }}><LeftPanel /></aside>
            <Splitter orientation="vertical" direction={1} size={panels.leftWidth} min={180} max={480} onResize={(w) => setPanels({ leftWidth: w })} label={t('shell.view.leftPanel')} />
          </>
        )}
        <main style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
            <div className="pp-viewport" data-canvas style={viewMode === '3d' ? { display: 'none' } : { flex: '1 1 0' }}><Viewport2D /></div>
            {viewMode !== '2d' && view3d}
          </div>
          {panels.bottom && (
            <>
              <Splitter orientation="horizontal" direction={-1} size={panels.bottomHeight} min={90} max={500} onResize={(h) => setPanels({ bottomHeight: h })} label={t('shell.view.bottomPanel')} />
              <section className="pp-panel" style={{ height: panels.bottomHeight, flex: 'none' }}><BottomPanel /></section>
            </>
          )}
        </main>
        {panels.right && (
          <>
            <Splitter orientation="vertical" direction={-1} size={panels.rightWidth} min={220} max={520} onResize={(w) => setPanels({ rightWidth: w })} label={t('shell.view.rightPanel')} />
            <aside className="pp-panel" style={{ width: panels.rightWidth, flex: 'none' }}><PropertyGrid /></aside>
          </>
        )}
      </div>
      <StatusBar />
      <EconWorkspace />
      <ExportDialog />
      <OptimiserPanel />
      <Dialogs />
      {Analytics && <Suspense fallback={null}><Analytics /></Suspense>}
    </div>
  );
}
