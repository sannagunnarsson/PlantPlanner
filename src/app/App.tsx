import { useEffect } from 'react';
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
import { initSession, setupAutosave } from './projectSession';
import { useShortcuts } from './useShortcuts';

export function App() {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const panels = useUiStore((s) => s.panels);
  const setPanels = useUiStore((s) => s.setPanels);
  const viewMode = useUiStore((s) => s.viewMode);
  const projectName = useProjectStore((s) => s.project?.name);
  const dirty = useProjectStore((s) => s.dirty);
  useShortcuts();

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

  const note = (
    <div className="pp-note-pane" style={{ flex: viewMode === '3d' ? '0 0 60%' : '0 0 50%' }}>
      <div className="pp-note">{t('shell.view3dNote')}</div>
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
            <div className="pp-viewport" data-canvas><Viewport2D /></div>
            {viewMode !== '2d' && note}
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
      <Dialogs />
    </div>
  );
}
