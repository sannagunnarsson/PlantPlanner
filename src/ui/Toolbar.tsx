import { Undo2, Redo2, Magnet } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore, type ViewMode } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { TOOLS, isToolImplemented, mod, plannedMilestoneOf, requestTool } from './tools';

export function Toolbar() {
  const t = useT();
  const tool = useUiStore((s) => s.tool);
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const snap = useUiStore((s) => s.snap.enabled);
  const setSnap = useUiStore((s) => s.setSnap);
  const hasProject = useProjectStore((s) => !!s.project);
  const canUndo = useProjectStore((s) => s.undoStack.length > 0);
  const canRedo = useProjectStore((s) => s.redoStack.length > 0);
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);

  const modes: { id: ViewMode; label: string; full: string }[] = [
    { id: '2d', label: t('shell.view.2d'), full: t('shell.view.mode2d') },
    { id: '3d', label: t('shell.view.3d'), full: t('shell.view.mode3d') },
    { id: 'split', label: t('shell.view.split'), full: t('shell.view.modeSplit') },
  ];

  return (
    <div className="pp-toolbar" role="toolbar" aria-label={t('shell.toolbar')}>
      {TOOLS.map(({ id, key, icon: Icon }) => {
        const implemented = isToolImplemented(id);
        const label = `${t(`shell.tool.${id}`)} (${key})`;
        return (
          <button
            key={id} type="button" className={`pp-btn pp-icon-btn${tool === id ? ' is-active' : ''}`} data-testid={`tool-${id}`}
            title={implemented ? label : `${label} – ${t('shell.plannedMilestone', { m: plannedMilestoneOf(id) })}`} aria-label={label} aria-pressed={tool === id} disabled={!hasProject || !implemented}
            onClick={() => requestTool(id)}
          >
            <Icon size={15} strokeWidth={1.75} />
          </button>
        );
      })}
      <div className="pp-tb-sep" />
      <button type="button" className="pp-btn pp-icon-btn" title={`${t('shell.edit.undo')} (${mod}Z)`} aria-label={t('shell.edit.undo')} disabled={!canUndo} onClick={undo}>
        <Undo2 size={15} strokeWidth={1.75} />
      </button>
      <button type="button" className="pp-btn pp-icon-btn" title={`${t('shell.edit.redo')} (${mod}Shift+Z)`} aria-label={t('shell.edit.redo')} disabled={!canRedo} onClick={redo}>
        <Redo2 size={15} strokeWidth={1.75} />
      </button>
      <div className="pp-tb-sep" />
      <div className="pp-seg" role="group" aria-label={t('shell.viewMode')}>
        {modes.map((m) => (
          <button key={m.id} type="button" title={m.full} aria-label={m.full} aria-pressed={viewMode === m.id} onClick={() => setViewMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="pp-tb-sep" />
      <button
        type="button" className={`pp-btn pp-icon-btn${snap ? ' is-active' : ''}`} aria-pressed={snap}
        title={`${t('shell.snap')} (F3)`} aria-label={t('shell.snap')} onClick={() => setSnap({ enabled: !snap })}
      >
        <Magnet size={15} strokeWidth={1.75} />
      </button>
    </div>
  );
}
