import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Copy, CopyPlus, Download, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { builtinDefinitions } from '@/library/builtinDefinitions';
import {
  addComponentDefinition, deleteComponentDefinition, duplicateComponentDefinition, listUsages, setComponentDefinitions, updateComponentDefinition,
} from '@/commands/library';
import { newId } from '@/commands/elements';
import { ComponentDefinition } from '@/domain/schema';
import { downloadBlob } from '@/persistence/fileIO';
import { requestTool } from '../tools';
import { useShellStore } from '../shellStore';
import { ComponentEditor } from './ComponentEditor';
import { findCollisions, parseTypesFile, resolveImport, serializeTypes, type CollisionChoice } from './typesFile';
import './library.css';

interface EditState { def: ComponentDefinition; isNew: boolean }
interface ImportState { defs: ComponentDefinition[]; collisions: string[]; skipped: number }

function blankDefinition(name: string): ComponentDefinition {
  return ComponentDefinition.parse({ id: newId('def'), category: 'custom', name, widthMm: 1000, depthMm: 1000, heightMm: 1000 });
}

/** Library section of the left panel: search, per-type actions, editor modal, JSON import/export. */
export function LibraryPanel() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState<EditState | null>(null);
  const [imp, setImp] = useState<ImportState | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const notify = useShellStore.getState().notify;
  const execute = useProjectStore.getState().execute;

  const groups = useMemo(() => {
    const m = new Map<string, ComponentDefinition[]>();
    const own = project?.componentDefinitions ?? {};
    const all = [...Object.values(own), ...builtinDefinitions().filter((b) => !own[b.id])];
    const q = query.trim().toLowerCase();
    for (const d of all) {
      if (q && !`${d.name} ${d.manufacturer} ${d.model} ${t(`shell.cat.${d.category}`)}`.toLowerCase().includes(q)) continue;
      const a = m.get(d.category) ?? [];
      a.push(d);
      m.set(d.category, a);
    }
    // Stable order: arming a built-in copies it into the project, which must not reorder the list under the cursor.
    const lang = useUiStore.getState().language;
    for (const a of m.values()) a.sort((x, y) => x.name.localeCompare(y.name, lang) || x.id.localeCompare(y.id));
    return Array.from(m.entries()).sort(([a], [b]) => t(`shell.cat.${a}`).localeCompare(t(`shell.cat.${b}`), lang));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, query, useUiStore.getState().language]);

  if (!project) return <div className="pp-empty">{t('shell.noProject')}</div>;

  const inProject = (id: string) => !!project.componentDefinitions[id];
  const place = (d: ComponentDefinition) => {
    if (!inProject(d.id)) execute(addComponentDefinition(d));
    useUiStore.getState().setPlacingDefinition(d.id);
    requestTool('component');
  };
  const save = (def: ComponentDefinition) => {
    if (!edit) return;
    const cur = useProjectStore.getState().project;
    if (cur?.componentDefinitions[def.id]) execute(updateComponentDefinition(def.id, def));
    else execute(addComponentDefinition(def));
    notify(t(edit.isNew ? 'lib.n.created' : 'lib.n.saved', { name: def.name }));
    setEdit(null);
  };
  const duplicate = (d: ComponentDefinition) => {
    const name = t('lib.copyName', { name: d.name });
    const { id, command } = duplicateComponentDefinition(d.id, name);
    execute(command);
    const copy = useProjectStore.getState().project?.componentDefinitions[id];
    if (copy) setEdit({ def: copy, isNew: false });
  };
  const remove = (d: ComponentDefinition) => {
    const used = listUsages(project, d.id).length;
    if (used > 0) { notify(t('lib.n.deleteRefused', { name: d.name, n: used }), 'error'); return; }
    execute(deleteComponentDefinition(d.id));
    notify(t('lib.n.deleted', { name: d.name }));
  };

  const doExport = () => {
    const defs = Object.values(project.componentDefinitions);
    if (!defs.length) { notify(t('lib.n.exportEmpty'), 'error'); return; }
    downloadBlob(new Blob([serializeTypes(defs)], { type: 'application/json' }), 'plantplanner-komponenttyper.json');
    notify(t('lib.n.exported', { n: defs.length }));
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const r = parseTypesFile(await file.text());
    if (!r.ok) { notify(t('lib.n.importInvalid', { msg: r.message }), 'error'); return; }
    if (!r.definitions.length) { notify(t('lib.n.importNone', { n: r.skipped.length }), 'error'); return; }
    const collisions = findCollisions(Object.keys(project.componentDefinitions), r.definitions);
    if (collisions.length) { setImp({ defs: r.definitions, collisions, skipped: r.skipped.length }); return; }
    execute(setComponentDefinitions(r.definitions));
    notify(t('lib.n.imported', { n: r.definitions.length, skipped: r.skipped.length }));
  };
  const applyImport = (choices: Record<string, CollisionChoice>) => {
    if (!imp) return;
    const out = resolveImport(Object.keys(project.componentDefinitions), imp.defs, choices, t('lib.copySuffix'));
    if (out.length) execute(setComponentDefinitions(out));
    notify(t('lib.n.imported', { n: out.length, skipped: imp.skipped }));
    setImp(null);
  };

  return (
    <div>
      <div className="lib-head">
        <input className="lib-in lib-search" type="search" value={query} placeholder={t('lib.search')} aria-label={t('lib.search')} data-testid="libui-search" onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="pp-btn pp-icon-btn" title={t('lib.new')} aria-label={t('lib.new')} data-testid="libui-new" onClick={() => setEdit({ def: blankDefinition(t('lib.newName')), isNew: true })}><Plus size={14} /></button>
        <button type="button" className="pp-btn pp-icon-btn" title={t('lib.import')} aria-label={t('lib.import')} data-testid="libui-import" onClick={() => fileRef.current?.click()}><Upload size={14} /></button>
        <button type="button" className="pp-btn pp-icon-btn" title={t('lib.export')} aria-label={t('lib.export')} data-testid="libui-export" onClick={doExport}><Download size={14} /></button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden data-testid="libui-import-file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {groups.length === 0 && <div className="pp-empty">{query ? t('lib.noMatch') : t('shell.lib.empty')}</div>}
      {groups.map(([cat, defs]) => (
        <div key={cat}>
          <div className="pp-row pp-group-head" style={{ paddingLeft: 6 }} onClick={() => setCollapsed((s) => { const n = new Set(s); if (!n.delete(cat)) n.add(cat); return n; })}>
            {collapsed.has(cat) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            <span className="pp-label">{t(`shell.cat.${cat}`)}</span><span className="pp-count">{defs.length}</span>
          </div>
          {!collapsed.has(cat) && defs.map((d) => {
            const own = inProject(d.id);
            return (
              <div key={d.id} className="lib-item">
                <button type="button" className="lib-main-btn" title={d.name} data-testid={`lib-${d.id}`} onClick={() => place(d)}>
                  <span className="lib-ellip">{d.name}</span>
                  {!own && <span className="pp-count" title={t('shell.lib.builtinHint')}>{t('shell.lib.builtin')}</span>}
                  <span className="pp-count lib-dim">{d.widthMm}×{d.depthMm}</span>
                </button>
                <span className="lib-acts">
                  {own ? (
                    <>
                      <button type="button" className="pp-btn pp-icon-btn pp-sm-btn" title={t('lib.edit')} aria-label={t('lib.edit')} data-testid={`lib-edit-${d.id}`} onClick={() => setEdit({ def: d, isNew: false })}><Pencil size={12} /></button>
                      <button type="button" className="pp-btn pp-icon-btn pp-sm-btn" title={t('lib.duplicate')} aria-label={t('lib.duplicate')} data-testid={`lib-dup-${d.id}`} onClick={() => duplicate(d)}><Copy size={12} /></button>
                      <button type="button" className="pp-btn pp-icon-btn pp-sm-btn" title={t('lib.delete')} aria-label={t('lib.delete')} data-testid={`lib-del-${d.id}`} onClick={() => remove(d)}><Trash2 size={12} /></button>
                    </>
                  ) : (
                    <button type="button" className="pp-btn pp-icon-btn pp-sm-btn" title={t('lib.copyEdit')} aria-label={t('lib.copyEdit')} data-testid={`lib-edit-${d.id}`} onClick={() => setEdit({ def: d, isNew: false })}><CopyPlus size={12} /></button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ))}
      {edit && (
        <ComponentEditor key={edit.def.id} initial={edit.def} isNew={edit.isNew} usages={edit.isNew ? 0 : listUsages(project, edit.def.id).length} onSave={save} onClose={() => setEdit(null)} />
      )}
      {imp && <ImportDialog imp={imp} existing={project.componentDefinitions} onApply={applyImport} onClose={() => setImp(null)} />}
    </div>
  );
}

function ImportDialog({ imp, existing, onApply, onClose }: { imp: ImportState; existing: Record<string, ComponentDefinition>; onApply: (c: Record<string, CollisionChoice>) => void; onClose: () => void }) {
  const t = useT();
  const [choices, setChoices] = useState<Record<string, CollisionChoice>>(() => Object.fromEntries(imp.collisions.map((id) => [id, 'copy' as CollisionChoice])));
  const setAll = (c: CollisionChoice) => setChoices(Object.fromEntries(imp.collisions.map((id) => [id, c])));
  const fresh = imp.defs.length - imp.collisions.length;
  return createPortal(
    <div className="pp-overlay" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="pp-dialog" role="dialog" aria-modal="true" aria-label={t('lib.import.title')} data-testid="lib-import-dialog">
        <div className="pp-dialog-head"><span>{t('lib.import.title')}</span>
          <button type="button" className="pp-btn pp-icon-btn" aria-label={t('shell.close')} title={t('shell.close')} onClick={onClose}><X size={14} /></button>
        </div>
        <div className="pp-dialog-body">
          <div>{t('lib.import.summary', { n: imp.defs.length, c: imp.collisions.length, fresh })}</div>
          <div className="lib-toolbar">
            <span className="pp-muted">{t('lib.import.all')}</span>
            {(['replace', 'copy', 'skip'] as const).map((c) => <button key={c} type="button" className="pp-btn pp-bordered" onClick={() => setAll(c)}>{t(`lib.import.${c}`)}</button>)}
          </div>
          <div className="pp-list lib-collide">
            {imp.collisions.map((id) => (
              <div key={id} className="pp-list-row">
                <span className="pp-grow" title={id}>{imp.defs.find((d) => d.id === id)?.name ?? id}<span className="pp-muted"> ({existing[id]?.name})</span></span>
                <select className="lib-in" style={{ width: 150 }} value={choices[id]} aria-label={t('lib.import.choice')} onChange={(e) => setChoices((c) => ({ ...c, [id]: e.target.value as CollisionChoice }))}>
                  {(['replace', 'copy', 'skip'] as const).map((c) => <option key={c} value={c}>{t(`lib.import.${c}`)}</option>)}
                </select>
              </div>
            ))}
          </div>
        </div>
        <div className="pp-dialog-foot">
          <button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.cancel')}</button>
          <button type="button" className="pp-btn pp-primary" data-testid="lib-import-apply" onClick={() => onApply(choices)}>{t('lib.import.apply')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
