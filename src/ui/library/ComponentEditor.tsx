import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X, ExternalLink } from 'lucide-react';
import { useT } from '@/i18n';
import { ComponentCategory, NetworkKind, type ComponentDefinition } from '@/domain/schema';
import { newId } from '@/commands/elements';
import {
  SOURCES, portWarnings, quickZone, tabForError, toForm, validateForm, withBoilerParams,
  type FormErrors, type FormModel, type FormParam, type FormPort, type FormZone, type QuickZone, type TabId,
} from './editorModel';
import { PlanPreview } from './PlanPreview';
import './library.css';

const TABS: TabId[] = ['general', 'geometry', 'ports', 'zones', 'tech', 'cost'];
const CATEGORIES = ComponentCategory.options;
const NETWORKS = NetworkKind.options;
const ZONE_KINDS = ['maintenance', 'hatch', 'door-swing', 'access'] as const;

export interface EditorProps {
  initial: ComponentDefinition;
  /** Number of placed elements that use this type (0 for a new type). */
  usages: number;
  isNew: boolean;
  onSave: (def: ComponentDefinition) => void;
  onClose: () => void;
}

export function ComponentEditor({ initial, usages, isNew, onSave, onClose }: EditorProps) {
  const t = useT();
  const [form, setForm] = useState<FormModel>(() => {
    const f = toForm(initial);
    return isNew && f.category === 'boiler' ? { ...f, params: withBoilerParams(f.params) } : f;
  });
  const [tab, setTab] = useState<TabId>('general');
  const [errors, setErrors] = useState<FormErrors>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[data-testid="lib-f-name"]')?.focus();
    return () => prev?.focus?.();
  }, []);

  const set = (patch: Partial<FormModel>) => setForm((f) => ({ ...f, ...patch }));
  const err = (k: string) => (errors[k] ? t(`lib.err.${errors[k]}`) : null);

  const tabErrors = useMemo(() => {
    const m: Partial<Record<TabId, number>> = {};
    for (const k of Object.keys(errors)) {
      const tb = tabForError(k.startsWith('params.') ? 'parameters' : k);
      m[tb] = (m[tb] ?? 0) + 1;
    }
    return m;
  }, [errors]);

  const save = () => {
    const r = validateForm(form);
    setErrors(r.errors);
    if (!r.def) {
      const first = Object.keys(r.errors)[0];
      if (first) setTab(tabForError(first.startsWith('params.') ? 'parameters' : first));
      return;
    }
    onSave(r.def);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
  };
  const showPreview = tab === 'geometry' || tab === 'ports' || tab === 'zones';
  const errCount = Object.keys(errors).length;

  return createPortal(
    <div className="pp-overlay lib-overlay" onKeyDown={onKey}>
      <div ref={ref} className="pp-dialog lib-dialog" role="dialog" aria-modal="true" aria-label={t(isNew ? 'lib.editor.titleNew' : 'lib.editor.titleEdit')} data-testid="lib-editor">
        <div className="pp-dialog-head">
          <span>{t(isNew ? 'lib.editor.titleNew' : 'lib.editor.titleEdit')}{form.name ? ` – ${form.name}` : ''}</span>
          <button type="button" className="pp-btn pp-icon-btn" aria-label={t('shell.close')} title={t('shell.close')} onClick={onClose}><X size={14} /></button>
        </div>
        <div className="pp-panel-head lib-tabs" role="tablist">
          {TABS.map((id) => (
            <button key={id} type="button" role="tab" className="pp-tab" aria-selected={tab === id} data-testid={`lib-tab-${id}`} onClick={() => setTab(id)}>
              {t(`lib.tab.${id}`)}{tabErrors[id] ? <span className="lib-badge-err" aria-label={t('lib.err.count', { n: tabErrors[id]! })}>{tabErrors[id]}</span> : null}
            </button>
          ))}
        </div>
        {usages > 0 && <div className="lib-banner" data-testid="lib-usage-banner">{t('lib.usedBy', { n: usages })}</div>}
        <div className="lib-body">
          <div className="lib-main" role="tabpanel">
            {tab === 'general' && <General form={form} set={set} err={err} setForm={setForm} />}
            {tab === 'geometry' && <Geometry form={form} set={set} err={err} />}
            {tab === 'ports' && <Ports form={form} setForm={setForm} err={err} />}
            {tab === 'zones' && <Zones form={form} setForm={setForm} err={err} />}
            {tab === 'tech' && <Tech form={form} setForm={setForm} err={err} />}
            {tab === 'cost' && <Cost form={form} set={set} setForm={setForm} err={err} />}
          </div>
          {showPreview && <aside className="lib-aside"><PlanPreview form={form} /></aside>}
        </div>
        <div className="pp-dialog-foot">
          {errCount > 0 && <span className="pp-error lib-foot-msg" role="alert" data-testid="lib-errors">{t('lib.err.count', { n: errCount })}</span>}
          <button type="button" className="pp-btn pp-bordered" onClick={onClose}>{t('shell.cancel')}</button>
          <button type="button" className="pp-btn pp-primary" data-testid="lib-save" onClick={save}>{t('lib.save')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type SetForm = React.Dispatch<React.SetStateAction<FormModel>>;
interface TabProps { form: FormModel; err: (k: string) => string | null }

function Field({ label, error, children, wide }: { label: string; error?: string | null; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`lib-field${wide ? ' is-wide' : ''}`}>
      <span className="lib-flabel">{label}</span>
      {children}
      {error && <span className="pp-error lib-ferr">{error}</span>}
    </label>
  );
}

function NumIn({ value, onChange, testid, placeholder, invalid }: { value: string; onChange: (v: string) => void; testid?: string; placeholder?: string; invalid?: boolean }) {
  return <input className={`lib-in is-num${invalid ? ' is-invalid' : ''}`} inputMode="decimal" value={value} placeholder={placeholder} data-testid={testid} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} />;
}

function General({ form, set, err, setForm }: TabProps & { set: (p: Partial<FormModel>) => void; setForm: SetForm }) {
  const t = useT();
  return (
    <div className="lib-grid">
      {form.isDemo && <div className="lib-demo is-wide" data-testid="lib-demo-badge"><span className="pp-tag">{t('lib.demoBadge')}</span> <span className="pp-muted">{t('lib.demoHint')}</span></div>}
      <Field label={t('lib.f.name')} error={err('name')} wide><input className={`lib-in${err('name') ? ' is-invalid' : ''}`} data-testid="lib-f-name" value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <Field label={t('lib.f.category')}>
        <select className="lib-in" data-testid="lib-f-category" value={form.category}
          onChange={(e) => {
            const category = e.target.value as FormModel['category'];
            setForm((f) => ({ ...f, category, params: category === 'boiler' ? withBoilerParams(f.params) : f.params }));
          }}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{t(`lib.cat.${c}`)}</option>)}
        </select>
      </Field>
      <Field label={t('lib.f.manufacturer')}><input className="lib-in" value={form.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} /></Field>
      <Field label={t('lib.f.model')}><input className="lib-in" value={form.model} onChange={(e) => set({ model: e.target.value })} /></Field>
      <Field label={t('lib.f.notes')} wide><textarea className="lib-in lib-ta" rows={4} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
    </div>
  );
}

function Geometry({ form, set, err }: TabProps & { set: (p: Partial<FormModel>) => void }) {
  const t = useT();
  return (
    <div className="lib-grid">
      <Field label={`${t('lib.f.width')} (mm)`} error={err('widthMm')}><NumIn value={form.widthMm} onChange={(v) => set({ widthMm: v })} testid="lib-f-width" invalid={!!err('widthMm')} /></Field>
      <Field label={`${t('lib.f.depth')} (mm)`} error={err('depthMm')}><NumIn value={form.depthMm} onChange={(v) => set({ depthMm: v })} testid="lib-f-depth" invalid={!!err('depthMm')} /></Field>
      <Field label={`${t('lib.f.height')} (mm)`} error={err('heightMm')}><NumIn value={form.heightMm} onChange={(v) => set({ heightMm: v })} testid="lib-f-height" invalid={!!err('heightMm')} /></Field>
      <Field label={t('lib.f.shape')}>
        <select className="lib-in" value={form.shape} onChange={(e) => set({ shape: e.target.value as FormModel['shape'] })}>
          <option value="box">{t('lib.shape.box')}</option>
          <option value="cylinder">{t('lib.shape.cylinder')}</option>
        </select>
      </Field>
      <Field label={`${t('lib.f.weight')} (kg)`} error={err('weightKg')}><NumIn value={form.weightKg} onChange={(v) => set({ weightKg: v })} placeholder={t('lib.unknown')} invalid={!!err('weightKg')} /></Field>
      <p className="pp-muted is-wide lib-hint">{t('lib.geomHint')}</p>
    </div>
  );
}

function Ports({ form, setForm, err }: TabProps & { setForm: SetForm }) {
  const t = useT();
  const upd = (i: number, patch: Partial<FormPort>) => setForm((f) => ({ ...f, ports: f.ports.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));
  const add = () => setForm((f) => ({
    ...f,
    ports: [...f.ports, { id: newId('port'), name: `${t('lib.port')} ${f.ports.length + 1}`, network: 'water-supply', flow: 'out', x: '0', y: '0', z: '0', angleDeg: '0', vertical: 'horizontal', diameterMm: '', compatibleWith: [], parameters: {} }],
  }));
  return (
    <div>
      <div className="lib-toolbar"><button type="button" className="pp-btn pp-bordered" data-testid="lib-port-add" onClick={add}><Plus size={13} />{t('lib.port.add')}</button></div>
      {form.ports.length === 0 && <div className="pp-empty">{t('lib.port.none')}</div>}
      {form.ports.map((p, i) => {
        const warns = portWarnings(p, form);
        const e = (k: string) => err(`ports.${i}.${k}`);
        return (
          <fieldset key={p.id} className="lib-row" data-testid={`lib-port-${i}`}>
            <div className="lib-line">
              <Field label={t('lib.f.name')} error={e('name')}><input className="lib-in" data-testid={`lib-port-${i}-name`} value={p.name} onChange={(ev) => upd(i, { name: ev.target.value })} /></Field>
              <Field label={t('lib.f.network')}>
                <select className="lib-in" data-testid={`lib-port-${i}-network`} value={p.network} onChange={(ev) => upd(i, { network: ev.target.value as FormPort['network'] })}>
                  {NETWORKS.map((n) => <option key={n} value={n}>{t(`shell.network.${n}`)}</option>)}
                </select>
              </Field>
              <Field label={t('lib.f.flow')}>
                <select className="lib-in" value={p.flow} onChange={(ev) => upd(i, { flow: ev.target.value as FormPort['flow'] })}>
                  {(['in', 'out', 'bidirectional'] as const).map((fl) => <option key={fl} value={fl}>{t(`lib.flow.${fl}`)}</option>)}
                </select>
              </Field>
              <Field label={`${t('lib.f.diameter')} (mm)`} error={e('diameterMm')}><NumIn value={p.diameterMm} onChange={(v) => upd(i, { diameterMm: v })} placeholder={t('lib.unknown')} invalid={!!e('diameterMm')} /></Field>
              <button type="button" className="pp-btn pp-icon-btn pp-danger lib-del" aria-label={t('lib.port.remove')} title={t('lib.port.remove')} onClick={() => setForm((f) => ({ ...f, ports: f.ports.filter((_, k) => k !== i) }))}><Trash2 size={13} /></button>
            </div>
            <div className="lib-line">
              <Field label="X (mm)"><NumIn value={p.x} onChange={(v) => upd(i, { x: v })} testid={`lib-port-${i}-x`} /></Field>
              <Field label="Y (mm)"><NumIn value={p.y} onChange={(v) => upd(i, { y: v })} testid={`lib-port-${i}-y`} /></Field>
              <Field label="Z (mm)"><NumIn value={p.z} onChange={(v) => upd(i, { z: v })} testid={`lib-port-${i}-z`} /></Field>
              <Field label={t('lib.f.angle')}><NumIn value={p.angleDeg} onChange={(v) => upd(i, { angleDeg: v })} /></Field>
              <Field label={t('lib.f.vertical')}>
                <select className="lib-in" value={p.vertical} onChange={(ev) => upd(i, { vertical: ev.target.value as FormPort['vertical'] })}>
                  {(['horizontal', 'up', 'down'] as const).map((v) => <option key={v} value={v}>{t(`lib.vertical.${v}`)}</option>)}
                </select>
              </Field>
            </div>
            <div className="lib-chips" role="group" aria-label={t('lib.f.compatible')}>
              <span className="lib-flabel">{t('lib.f.compatible')}</span>
              {NETWORKS.map((n) => (
                <label key={n} className="lib-chip"><input type="checkbox" checked={p.compatibleWith.includes(n)}
                  onChange={(ev) => upd(i, { compatibleWith: ev.target.checked ? [...p.compatibleWith, n] : p.compatibleWith.filter((x) => x !== n) })} />{t(`shell.network.${n}`)}</label>
              ))}
            </div>
            {warns.map((w) => <div key={w} className="lib-warn" data-testid={`lib-port-${i}-warn`}>{t(`lib.warn.${w}`)}</div>)}
          </fieldset>
        );
      })}
    </div>
  );
}

function Zones({ form, setForm, err }: TabProps & { setForm: SetForm }) {
  const t = useT();
  const upd = (i: number, patch: Partial<FormZone>) => setForm((f) => ({ ...f, zones: f.zones.map((z, k) => (k === i ? { ...z, ...patch } : z)) }));
  const addQuick = (k: QuickZone) => setForm((f) => {
    const z = quickZone(k, f, newId('zone'), t(`lib.zone.quick.${k}`));
    return z ? { ...f, zones: [...f.zones, z] } : f;
  });
  const addBlank = () => setForm((f) => ({ ...f, zones: [...f.zones, { id: newId('zone'), name: `${t('lib.zone')} ${f.zones.length + 1}`, kind: 'maintenance', cx: '0', cy: '0', width: '600', depth: '600', minZ: '0', maxZ: f.heightMm || '2000' }] }));
  const quick: QuickZone[] = ['front800', 'back600', 'left600', 'right600'];
  return (
    <div>
      <div className="lib-toolbar">
        <button type="button" className="pp-btn pp-bordered" onClick={addBlank} data-testid="lib-zone-add"><Plus size={13} />{t('lib.zone.add')}</button>
        {quick.map((k) => <button key={k} type="button" className="pp-btn pp-bordered" data-testid={`lib-zone-quick-${k}`} onClick={() => addQuick(k)}>{t(`lib.zone.quick.${k}`)}</button>)}
      </div>
      <p className="pp-muted lib-hint">{t('lib.zone.hint')}</p>
      {form.zones.length === 0 && <div className="pp-empty">{t('lib.zone.none')}</div>}
      {form.zones.map((z, i) => {
        const e = (k: string) => err(`zones.${i}.${k}`);
        return (
          <fieldset key={z.id} className="lib-row" data-testid={`lib-zone-${i}`}>
            <div className="lib-line">
              <Field label={t('lib.f.name')} error={e('name')}><input className="lib-in" value={z.name} onChange={(ev) => upd(i, { name: ev.target.value })} /></Field>
              <Field label={t('lib.f.kind')}>
                <select className="lib-in" value={z.kind} onChange={(ev) => upd(i, { kind: ev.target.value as FormZone['kind'] })}>
                  {ZONE_KINDS.map((k) => <option key={k} value={k}>{t(`lib.zoneKind.${k}`)}</option>)}
                </select>
              </Field>
              <button type="button" className="pp-btn pp-icon-btn pp-danger lib-del" aria-label={t('lib.zone.remove')} title={t('lib.zone.remove')} onClick={() => setForm((f) => ({ ...f, zones: f.zones.filter((_, k) => k !== i) }))}><Trash2 size={13} /></button>
            </div>
            <div className="lib-line">
              <Field label={`${t('lib.f.cx')} (mm)`}><NumIn value={z.cx} onChange={(v) => upd(i, { cx: v })} /></Field>
              <Field label={`${t('lib.f.cy')} (mm)`}><NumIn value={z.cy} onChange={(v) => upd(i, { cy: v })} /></Field>
              <Field label={`${t('lib.f.width')} (mm)`} error={e('widthMm')}><NumIn value={z.width} onChange={(v) => upd(i, { width: v })} invalid={!!e('widthMm')} /></Field>
              <Field label={`${t('lib.f.depth')} (mm)`} error={e('depthMm')}><NumIn value={z.depth} onChange={(v) => upd(i, { depth: v })} invalid={!!e('depthMm')} /></Field>
              <Field label="minZ (mm)"><NumIn value={z.minZ} onChange={(v) => upd(i, { minZ: v })} /></Field>
              <Field label="maxZ (mm)"><NumIn value={z.maxZ} onChange={(v) => upd(i, { maxZ: v })} /></Field>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

function Tech({ form, setForm, err }: TabProps & { setForm: SetForm }) {
  const t = useT();
  const upd = (i: number, patch: Partial<FormParam>) => setForm((f) => ({ ...f, params: f.params.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));
  return (
    <div>
      <div className="lib-toolbar">
        <button type="button" className="pp-btn pp-bordered" data-testid="lib-param-add" onClick={() => setForm((f) => ({ ...f, params: [...f.params, { key: '', value: '', unit: '', source: 'unknown' }] }))}><Plus size={13} />{t('lib.param.add')}</button>
      </div>
      <p className="pp-muted lib-hint">{t('lib.param.hint')}</p>
      {form.params.length === 0 && <div className="pp-empty">{t('lib.param.none')}</div>}
      {form.params.length > 0 && (
        <table className="lib-table">
          <thead><tr><th>{t('lib.f.key')}</th><th>{t('lib.f.value')}</th><th>{t('lib.f.unit')}</th><th>{t('lib.f.source')}</th><th /></tr></thead>
          <tbody>
            {form.params.map((p, i) => (
              <tr key={i}>
                <td><input className={`lib-in${err(`params.${i}.key`) ? ' is-invalid' : ''}`} value={p.key} title={err(`params.${i}.key`) ?? undefined} onChange={(e) => upd(i, { key: e.target.value })} /></td>
                <td><input className="lib-in" value={p.value} placeholder={t('lib.unknown')} data-testid={`lib-param-${p.key}`} onChange={(e) => upd(i, { value: e.target.value, source: p.value === '' && p.source === 'unknown' && e.target.value !== '' ? 'user-estimate' : p.source })} /></td>
                <td><input className="lib-in" value={p.unit} onChange={(e) => upd(i, { unit: e.target.value })} /></td>
                <td>
                  <select className="lib-in" value={p.value.trim() === '' ? 'unknown' : p.source} disabled={p.value.trim() === ''} onChange={(e) => upd(i, { source: e.target.value as FormParam['source'] })}>
                    {SOURCES.map((s) => <option key={s} value={s}>{t(`lib.source.${s}`)}</option>)}
                  </select>
                </td>
                <td><button type="button" className="pp-btn pp-icon-btn pp-danger" aria-label={t('lib.param.remove')} title={t('lib.param.remove')} onClick={() => setForm((f) => ({ ...f, params: f.params.filter((_, k) => k !== i) }))}><Trash2 size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Cost({ form, set, setForm, err }: TabProps & { set: (p: Partial<FormModel>) => void; setForm: SetForm }) {
  const t = useT();
  const upd = (i: number, patch: Partial<FormModel['docs'][number]>) => setForm((f) => ({ ...f, docs: f.docs.map((d, k) => (k === i ? { ...d, ...patch } : d)) }));
  const safe = (u: string) => /^https?:\/\//i.test(u.trim());
  return (
    <div>
      <div className="lib-grid">
        <Field label={`${t('lib.f.purchase')} (SEK)`} error={err('purchaseCostSek')}><NumIn value={form.purchaseCostSek} onChange={(v) => set({ purchaseCostSek: v })} placeholder={t('lib.unknown')} invalid={!!err('purchaseCostSek')} /></Field>
        <Field label={`${t('lib.f.install')} (SEK)`} error={err('installationCostSek')}><NumIn value={form.installationCostSek} onChange={(v) => set({ installationCostSek: v })} placeholder={t('lib.unknown')} invalid={!!err('installationCostSek')} /></Field>
      </div>
      <div className="lib-toolbar" style={{ marginTop: 12 }}>
        <span className="lib-flabel" style={{ marginRight: 'auto' }}>{t('lib.docs')}</span>
        <button type="button" className="pp-btn pp-bordered" onClick={() => setForm((f) => ({ ...f, docs: [...f.docs, { title: '', url: '' }] }))}><Plus size={13} />{t('lib.docs.add')}</button>
      </div>
      {form.docs.length === 0 && <div className="pp-empty">{t('lib.docs.none')}</div>}
      {form.docs.map((d, i) => (
        <div key={i} className="lib-line lib-docrow">
          <Field label={t('lib.f.title')}><input className="lib-in" value={d.title} onChange={(e) => upd(i, { title: e.target.value })} /></Field>
          <Field label="URL" wide><input className="lib-in" value={d.url} placeholder="https://" onChange={(e) => upd(i, { url: e.target.value })} /></Field>
          {safe(d.url) && <a className="pp-btn pp-icon-btn" href={d.url.trim()} target="_blank" rel="noopener noreferrer" title={t('lib.docs.open')} aria-label={t('lib.docs.open')}><ExternalLink size={13} /></a>}
          <button type="button" className="pp-btn pp-icon-btn pp-danger lib-del" aria-label={t('lib.docs.remove')} title={t('lib.docs.remove')} onClick={() => setForm((f) => ({ ...f, docs: f.docs.filter((_, k) => k !== i) }))}><Trash2 size={13} /></button>
        </div>
      ))}
    </div>
  );
}
