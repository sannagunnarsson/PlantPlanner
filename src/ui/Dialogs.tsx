import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { listVersions, type ProjectSummary } from '@/persistence/db';
import { deletionImpact } from '@/commands/elements';
import { performDelete } from './selectionActions';
import { addAlternative, renameAlternative, deleteAlternative, elementsOnlyInAlternative } from '@/commands/alternatives';
import { newId } from '@/commands/elements';
import { useShellStore } from './shellStore';
import {
  newProject, openProject, duplicateById, duplicateCurrent, deleteById, saveNamedVersion, restoreVersion, pickAndImport, loadDemo, loadExample, listAll, type ImportError,
} from '@/app/projectSession';

function Dialog({ title, onClose, children, footer, closable = true }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; closable?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,button:not([data-close])')?.focus();
    return () => prev?.focus?.();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && closable) { e.stopPropagation(); onClose(); }
    if (e.key === 'Tab') {
      const f = Array.from(ref.current?.querySelectorAll<HTMLElement>('input,button,select,[tabindex="0"]') ?? []).filter((x) => !(x as HTMLButtonElement).disabled);
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  return (
    <div className="pp-overlay" onKeyDown={onKey}>
      <div ref={ref} className="pp-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="pp-dialog-head">
          <span>{title}</span>
          {closable && <button type="button" data-close className="pp-btn pp-icon-btn" aria-label={t('shell.close')} title={t('shell.close')} onClick={onClose}><X size={14} /></button>}
        </div>
        <div className="pp-dialog-body">{children}</div>
        {footer && <div className="pp-dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Dialogs() {
  const dialog = useShellStore((s) => s.dialog);
  const close = useShellStore((s) => s.closeDialog);
  const hasProject = useProjectStore((s) => !!s.project);
  if (dialog === 'start' || dialog === 'open') return <ProjectsDialog start={dialog === 'start'} closable={hasProject} onClose={close} />;
  if (dialog === 'new') return <PromptDialog kind="new" onClose={close} />;
  if (dialog === 'saveVersion') return <PromptDialog kind="saveVersion" onClose={close} />;
  if (dialog === 'duplicate') return <PromptDialog kind="duplicate" onClose={close} />;
  if (dialog === 'altNew' || dialog === 'altRename') return <AlternativeNameDialog kind={dialog} onClose={close} />;
  if (dialog === 'confirmDelete') return <ConfirmDeleteDialog onClose={close} />;
  if (dialog === 'altDelete') return <AlternativeDeleteDialog onClose={close} />;
  if (dialog === 'versions') return <VersionsDialog onClose={close} />;
  return null;
}

function AlternativeNameDialog({ kind, onClose }: { kind: 'altNew' | 'altRename'; onClose: () => void }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const [name, setName] = useState(() => {
    if (kind === 'altRename') return project?.alternatives.find((a) => a.id === project.activeAlternativeId)?.name ?? '';
    return t('shell.alt.defaultName', { n: (project?.alternatives.length ?? 0) + 1 });
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !project) return;
    if (kind === 'altNew') execute(addAlternative(newId('alt'), trimmed));
    else if (project.activeAlternativeId) execute(renameAlternative(project.activeAlternativeId, trimmed));
    onClose();
  };
  return (
    <form onSubmit={submit}>
      <Dialog title={kind === 'altNew' ? t('shell.alt.new') : t('shell.alt.rename')} onClose={onClose} footer={<>
        <button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.cancel')}</button>
        <button type="submit" className="pp-btn pp-primary" data-testid="alt-dialog-ok" disabled={!name.trim()}>{kind === 'altNew' ? t('shell.dlg.create') : t('shell.ok')}</button>
      </>}>
        <label><span className="pp-label-t">{t('shell.alt.name')}</span>
          <input className="pp-field" data-testid="alt-name-input" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        </label>
      </Dialog>
    </form>
  );
}

/** Lists what a delete will also remove or detach, before anything is deleted. One undo step restores it all. */
function ConfirmDeleteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const ids = useShellStore((s) => s.pendingDelete);
  if (!project) return null;
  const impact = deletionImpact(project, ids);
  const hosted = new Map<string, string[]>();
  for (const id of impact.cascadedOpenings) {
    const o = project.elements[id];
    if (o?.type === 'opening') hosted.set(o.hostWallId, [...(hosted.get(o.hostWallId) ?? []), o.openingKind]);
  }
  const name = (id: string) => {
    const el = project.elements[id];
    return el ? el.name || t(`shell.type.${el.type}`) : id;
  };
  const lines: string[] = [];
  for (const [wallId, kinds] of hosted) {
    const kind = kinds.every((k) => k === kinds[0]) ? t(`shell.openingKind.${kinds[0]}`).toLowerCase() : t('shell.openingKind.opening').toLowerCase();
    lines.push(kinds.length === 1
      ? t('shell.del.hostedOne', { name: name(wallId), kind })
      : t('shell.del.hostedMany', { name: name(wallId), n: kinds.length }));
  }
  if (impact.detachedRoutes.length) {
    lines.push(t(impact.detachedRoutes.length === 1 ? 'shell.del.routesOne' : 'shell.del.routesMany', { n: impact.detachedRoutes.length, names: impact.detachedRoutes.map(name).join(', ') }));
  }
  if (impact.lockedSkipped.length) lines.push(t('shell.del.lockedSkipped', { n: impact.lockedSkipped.length }));
  return (
    <Dialog title={t('shell.del.title')} onClose={onClose} footer={<>
      <button type="button" className="pp-btn pp-bordered" data-testid="delete-cancel" onClick={onClose}>{t('shell.cancel')}</button>
      <button type="button" className="pp-btn pp-bordered pp-danger" data-testid="delete-confirm" onClick={() => { const target = ids; onClose(); performDelete(target); }}>{t('shell.dlg.deleteBtn')}</button>
    </>}>
      <div>{t('shell.del.summary', { n: impact.direct.length })}</div>
      <ul className="pp-impact" data-testid="delete-impact">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <div className="pp-muted" style={{ marginTop: 6 }}>{t('shell.del.undoHint')}</div>
    </Dialog>
  );
}

function AlternativeDeleteDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const alt = project?.alternatives.find((a) => a.id === project.activeAlternativeId);
  if (!project || !alt) return null;
  const n = elementsOnlyInAlternative(project, alt.id).length;
  return (
    <Dialog title={t('shell.alt.delete')} onClose={onClose} footer={<>
      <button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.cancel')}</button>
      <button type="button" className="pp-btn pp-bordered pp-danger" data-testid="alt-delete-confirm" onClick={() => {
        execute(deleteAlternative(alt.id));
        const ui = useUiStore.getState();
        const p = useProjectStore.getState().project;
        if (p) ui.select(ui.selection.filter((id) => !!p.elements[id]));
        onClose();
      }}>{t('shell.dlg.deleteBtn')}</button>
    </>}>
      <div>{t('shell.alt.confirmDelete', { name: alt.name, n })}</div>
    </Dialog>
  );
}

function PromptDialog({ kind, onClose }: { kind: 'new' | 'saveVersion' | 'duplicate'; onClose: () => void }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const lang = useUiStore((s) => s.language);
  const [name, setName] = useState(() =>
    kind === 'new' ? t('shell.dlg.newDefault') : kind === 'duplicate' ? t('shell.dlg.copySuffix', { name: project?.name ?? '' }) : t('shell.dlg.versionDefault', { n: new Date().toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) }));
  const title = kind === 'new' ? t('shell.dlg.new') : kind === 'duplicate' ? t('shell.dlg.duplicate') : t('shell.dlg.saveVersion');
  const label = kind === 'new' ? t('shell.dlg.newName') : kind === 'duplicate' ? t('shell.dlg.duplicateName') : t('shell.dlg.versionName');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (kind === 'new') void newProject(name);
    else if (kind === 'duplicate') void duplicateCurrent(name);
    else void saveNamedVersion(name.trim());
  };
  return (
    <form onSubmit={submit}>
      <Dialog title={title} onClose={onClose} footer={<>
        <button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.cancel')}</button>
        <button type="submit" className="pp-btn pp-primary" disabled={!name.trim()}>{kind === 'new' ? t('shell.dlg.create') : t('shell.ok')}</button>
      </>}>
        <label><span className="pp-label-t">{label}</span>
          <input className="pp-field" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        </label>
      </Dialog>
    </form>
  );
}

function ProjectsDialog({ start, closable, onClose }: { start: boolean; closable: boolean; onClose: () => void }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [name, setName] = useState(t('shell.dlg.newDefault'));
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<ImportError | null>(null);
  const refresh = () => void listAll().then(setList).catch(() => setList([]));
  useEffect(refresh, []);
  const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '');

  return (
    <Dialog title={start ? t('shell.dlg.start') : t('shell.dlg.open')} onClose={onClose} closable={closable}
      footer={<>
        <button type="button" className="pp-btn pp-bordered" onClick={() => { setError(null); pickAndImport(setError); }}>{t('shell.dlg.import')}</button>
        <button type="button" className="pp-btn pp-bordered" title={t('shell.dlg.demoHint')} onClick={() => void loadDemo()}>{t('shell.dlg.demo')}</button>
        <button type="button" className="pp-btn pp-bordered" title={t('shell.dlg.exampleHint')} onClick={() => void loadExample()}>{t('shell.dlg.example')}</button>
      </>}>
      {start && (
        <section aria-label={t('shell.dlg.sectionNew')}>
          <div className="pp-label-t" style={{ fontWeight: 600 }}>{t('shell.dlg.sectionNew')}</div>
          <form onSubmit={(e) => { e.preventDefault(); void newProject(name); }} style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            <label style={{ flex: 1 }}><span className="pp-label-t">{t('shell.dlg.newName')}</span>
              <input className="pp-field" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" className="pp-btn pp-primary" style={{ height: 28 }}>{t('shell.dlg.create')}</button>
          </form>
        </section>
      )}
      {error && (
        <div className="pp-error" role="alert">
          <div>{error.message}</div>
          <div style={{ fontSize: 'var(--text-xs)', opacity: 0.85 }}>{t('shell.dlg.importErrorDetail', { msg: error.detail })}</div>
        </div>
      )}
      <section aria-label={t('shell.dlg.sectionOpen')}>
        <div className="pp-label-t" style={{ fontWeight: 600 }}>{t('shell.dlg.sectionOpen')}</div>
        {list.length === 0 ? <div className="pp-muted">{t('shell.dlg.noProjects')}</div> : (
          <div className="pp-list">
            {list.map((p) => (
              <div key={p.id} className="pp-list-row">
                {confirmId === p.id ? (
                  <>
                    <span className="pp-grow pp-error" style={{ whiteSpace: 'normal' }}>{t('shell.dlg.confirmDelete', { name: p.name })}</span>
                    <button type="button" className="pp-btn pp-bordered pp-danger" onClick={() => { setConfirmId(null); void deleteById(p.id).then(refresh); }}>{t('shell.dlg.deleteBtn')}</button>
                    <button type="button" className="pp-btn pp-bordered" onClick={() => setConfirmId(null)}>{t('shell.cancel')}</button>
                  </>
                ) : (
                  <>
                    <span className="pp-grow"><span>{p.name}</span>{p.isDemo && <span className="pp-tag" style={{ marginLeft: 6 }}>{t('shell.dlg.demoTag')}</span>}<span className="pp-muted" style={{ marginLeft: 8 }}>{fmt(p.updatedAt)}</span></span>
                    <button type="button" className="pp-btn pp-bordered" onClick={() => void openProject(p.id)}>{t('shell.dlg.openBtn')}</button>
                    <button type="button" className="pp-btn pp-bordered" onClick={() => void duplicateById(p.id)}>{t('shell.dlg.duplicateBtn')}</button>
                    <button type="button" className="pp-btn pp-bordered" onClick={() => setConfirmId(p.id)}>{t('shell.dlg.deleteBtn')}</button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </Dialog>
  );
}

function VersionsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const project = useProjectStore((s) => s.project);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [list, setList] = useState<Awaited<ReturnType<typeof listVersions>> | null>(null);
  useEffect(() => { if (project) void listVersions(project.id).then(setList).catch(() => setList([])); }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog title={t('shell.dlg.versions')} onClose={onClose} footer={<button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.close')}</button>}>
      <div className="pp-muted">{t('shell.dlg.restoreWarn')}</div>
      {list && list.length === 0 && <div className="pp-muted">{t('shell.dlg.noVersions')}</div>}
      {list && list.length > 0 && (
        <div className="pp-list">
          {list.map((v) => (
            <div key={v.id} className="pp-list-row">
              {confirmId === v.id ? (
                <>
                  <span className="pp-grow pp-error" style={{ whiteSpace: 'normal' }}>{t('shell.dlg.restoreConfirm', { name: v.name })}</span>
                  <button type="button" className="pp-btn pp-bordered pp-danger" data-testid="restore-confirm" onClick={() => void restoreVersion(v.id, v.name)}>{t('shell.dlg.restore')}</button>
                  <button type="button" className="pp-btn pp-bordered" onClick={() => setConfirmId(null)}>{t('shell.cancel')}</button>
                </>
              ) : (
                <>
                  <span className="pp-grow"><span>{v.name}</span><span className="pp-muted" style={{ marginLeft: 8 }}>{new Date(v.savedAt).toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span></span>
                  <button type="button" className="pp-btn pp-bordered" onClick={() => setConfirmId(v.id)}>{t('shell.dlg.restore')}</button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
