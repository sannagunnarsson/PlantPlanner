/**
 * "Energi och ekonomi" workspace: a non-blocking sheet over the canvas area (the canvas stays
 * mounted underneath). Inputs are edited through the undoable engineering command; results are
 * derived on every project change via compareAlternatives.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { TriangleAlert, X } from 'lucide-react';
import { translate, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import type { Project } from '@/domain/schema';
import { compareAlternatives, type ComparisonResult } from '@/engineering/compare';
import { readEngineeringInputs } from '@/engineering/inputs';
import { ECON_TABS, useEconStore, type EconTab } from './econStore';
import { inputsUseDemo } from './model';
import { InputsTab } from './InputsTab';
import { EnergyTab } from './EnergyTab';
import { EconomyTab } from './EconomyTab';
import { SensitivityTab } from './SensitivityTab';
import { TraceTab } from './TraceTab';
import './econ.css';

export function EconWorkspace() {
  const open = useEconStore((s) => s.open);
  const project = useProjectStore((s) => s.project);
  if (!open || !project) return null;
  return <Sheet project={project} />;
}

const inField = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

/** Rectangle of the centre column (canvas + bottom panel); the sheet is positioned over it. */
function useCanvasRect() {
  const [r, setR] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const target = document.querySelector('.pp-main > main') as HTMLElement | null;
    if (!target) return;
    const update = () => { const b = target.getBoundingClientRect(); setR({ top: b.top, left: b.left, width: b.width, height: b.height }); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(target);
    window.addEventListener('resize', update);
    return () => { ro.disconnect(); window.removeEventListener('resize', update); };
  }, []);
  return r;
}

/** Run the comparison; implicit alternatives get their translated name. Exceptions are shown, not swallowed. */
function safeCompare(project: Project, tr: (k: string) => string): { result: ComparisonResult | null; error: string | null } {
  try {
    const r = compareAlternatives(project);
    const names = new Map(r.alternatives.map((a) => [a.alternativeId, a.name || (a.nameKey ? tr(a.nameKey) : a.alternativeId)]));
    return {
      result: {
        ...r,
        alternatives: r.alternatives.map((a) => ({ ...a, name: names.get(a.alternativeId)! })),
        economics: r.economics && { ...r.economics, alternatives: r.economics.alternatives.map((a) => ({ ...a, name: names.get(a.id) ?? a.name })) },
      },
      error: null,
    };
  } catch (e) { return { result: null, error: e instanceof Error ? e.message : String(e) }; }
}

function Sheet({ project }: { project: Project }) {
  const t = useT();
  const tab = useEconStore((s) => s.tab);
  const setTab = useEconStore((s) => s.setTab);
  const close = useEconStore((s) => s.close);
  const rect = useCanvasRect();
  const ref = useRef<HTMLDivElement>(null);
  const { inputs, invalid } = useMemo(() => readEngineeringInputs(project.analysis as Record<string, unknown>), [project.analysis]);
  const lang = useUiStore((s) => s.language);
  const { result, error } = useMemo(() => safeCompare(project, (k) => translate(lang, k)), [project, lang]);
  const altIndex = useMemo(() => {
    const m = new Map(project.alternatives.map((a, i) => [a.id, i]));
    return (id: string) => m.get(id) ?? 0;
  }, [project.alternatives]);

  // Esc closes the sheet (inputs handle their own Esc = revert). Capture phase so the global
  // canvas shortcut (deselect) does not also run.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || inField(e.target)) return;
      const t = e.target as Node | null;
      if (t && ref.current && !ref.current.contains(t) && t !== document.body) return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    return () => { if (prev && document.contains(prev)) prev.focus(); };
  }, []);

  const demoData = project.isDemo || inputsUseDemo(inputs)
    || !!result?.alternatives.some((a) => a.resolved.some((r) => r.source === 'demo'));
  // Without demo data, the only fictional part may be the default monthly profile: say exactly that.
  const demoProfileOnly = !demoData && (!!result?.usingDemoProfile || inputs.site.monthlyProfile === null);
  const demo = demoData || demoProfileOnly;

  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = ECON_TABS.indexOf(tab);
    const next = ECON_TABS[(i + (e.key === 'ArrowRight' ? 1 : ECON_TABS.length - 1)) % ECON_TABS.length]!;
    setTab(next);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus());
  };

  const style = rect ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height } : { inset: 0 };
  return (
    <div ref={ref} className="pp-econ-sheet" style={style} role="region" aria-label={t('econ.title')} data-testid="econ-sheet">
      <div className="pp-econ-head">
        <span className="pp-econ-title">{t('econ.title')}</span>
        <span className="pp-econ-sub">{t('econ.subtitle')}</span>
        <button type="button" className="pp-btn pp-icon-btn" aria-label={t('econ.close')} title={t('econ.close')} onClick={close} data-testid="econ-close"><X size={14} /></button>
      </div>
      <div className="pp-panel-head pp-econ-tabs" role="tablist" aria-label={t('econ.title')} onKeyDown={onTabKey}>
        {ECON_TABS.map((id: EconTab) => (
          <button
            key={id} type="button" role="tab" className="pp-tab" data-tab={id} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
            aria-controls="econ-panel" onClick={() => setTab(id)}
          >{t(`econ.tab.${id}`)}</button>
        ))}
      </div>
      {demo && (
        <div className="pp-econ-banner" role="note" data-testid="econ-demo-banner">
          <TriangleAlert size={13} aria-hidden="true" />{t(demoProfileOnly ? 'econ.banner.demoProfile' : 'econ.banner.demo')}
        </div>
      )}
      {invalid && <div className="pp-econ-banner is-error" role="alert">{t('econ.banner.invalid')}</div>}
      <div id="econ-panel" className="pp-econ-body" role="tabpanel" aria-label={t(`econ.tab.${tab}`)}>
        {error && <p className="pp-error" role="alert">{t('econ.calcError', { msg: error })}</p>}
        {tab === 'inputs' && <InputsTab project={project} inputs={inputs} result={result} />}
        {result && tab === 'energy' && <EnergyTab result={result} altIndex={altIndex} />}
        {result && tab === 'economy' && <EconomyTab result={result} inputs={inputs} altIndex={altIndex} />}
        {result && tab === 'sensitivity' && <SensitivityTab result={result} altIndex={altIndex} />}
        {result && tab === 'trace' && <TraceTab result={result} />}
      </div>
    </div>
  );
}
