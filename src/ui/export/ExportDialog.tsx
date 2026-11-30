import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { useT } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { buildPlanSheet, PLAN_SCALES, type PlanScale } from '@/export/planSvg';
import { SCHEDULE_KINDS, type ScheduleKind } from '@/export/schedules';
import { pngSize } from './png';
import { runExport } from './actions';
import { closeExportDialog, EXPORT_KINDS, useExportStore, type ExportKind } from './exportStore';
import './export.css';

const scaleKey = (s: PlanScale): string => `exp.scale.${s}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="exp-field"><span className="exp-label">{label}</span>{children}</label>;
}

/** Compact export dialog. Mount once in App; open with `openExportDialog(kind?)`. */
export function ExportDialog() {
  const open = useExportStore((s) => s.open);
  const project = useProjectStore((s) => s.project);
  if (!open || !project) return null;
  return <ExportDialogBody />;
}

function ExportDialogBody() {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const project = useProjectStore((s) => s.project)!;
  const st = useExportStore();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    return () => prev?.focus?.();
  }, []);

  const isPlan = st.kind === 'svg' || st.kind === 'png';
  // Live preview of the exact sheet that will be exported.
  const sheet = useMemo(
    () => (isPlan
      ? buildPlanSheet(project, { alternativeId: st.alternativeId, scale: st.scale, includeDimensions: st.includeDimensions, includeIssues: st.includeIssues, lang })
      : null),
    [isPlan, project, st.alternativeId, st.scale, st.includeDimensions, st.includeIssues, lang],
  );
  const previewUrl = useMemo(() => (sheet ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheet.svg)}` : null), [sheet]);
  const png = sheet && st.kind === 'png' ? pngSize(sheet.widthMm, sheet.heightMm, st.dpi) : null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeExportDialog(); }
    if (e.key === 'Tab') {
      const f = Array.from(ref.current?.querySelectorAll<HTMLElement>('input,button,select,[role="tab"]') ?? []).filter((x) => !(x as HTMLButtonElement).disabled);
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  return (
    <div className="pp-overlay" onKeyDown={onKey}>
      <div ref={ref} className="pp-dialog exp-dialog" role="dialog" aria-modal="true" aria-label={t('exp.dlg.title')}>
        <div className="pp-dialog-head">
          <span>{t('exp.dlg.title')}</span>
          <button type="button" className="pp-btn pp-icon-btn" aria-label={t('shell.close')} title={t('shell.close')} onClick={closeExportDialog}><X size={14} /></button>
        </div>
        <div className="pp-dialog-body">
          <div className="exp-tabs" role="tablist" aria-label={t('exp.dlg.format')}>
            {EXPORT_KINDS.map((k: ExportKind) => (
              <button key={k} type="button" role="tab" className="exp-tab" aria-selected={st.kind === k} onClick={() => st.set({ kind: k, error: null })}>
                {t(`exp.kind.${k}`)}
              </button>
            ))}
          </div>

          <div className="exp-grid">
            <Field label={t('exp.field.alternative')}>
              <select className="pp-field" value={st.alternativeId ?? ''} onChange={(e) => st.set({ alternativeId: e.target.value || null })}>
                <option value="">{t('exp.allAlternatives')}</option>
                {project.alternatives.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            {isPlan && (
              <Field label={t('exp.field.scale')}>
                <select className="pp-field" value={String(st.scale)} onChange={(e) => st.set({ scale: (PLAN_SCALES.find((s) => String(s) === e.target.value) ?? 'fit-A3') })}>
                  {PLAN_SCALES.map((s) => <option key={String(s)} value={String(s)}>{t(scaleKey(s))}</option>)}
                </select>
              </Field>
            )}
            {st.kind === 'png' && (
              <Field label={t('exp.field.dpi')}>
                <select className="pp-field" value={st.dpi} onChange={(e) => st.set({ dpi: e.target.value === '300' ? 300 : 150 })}>
                  <option value={150}>{t('exp.dpi', { dpi: 150 })}</option>
                  <option value={300}>{t('exp.dpi', { dpi: 300 })}</option>
                </select>
              </Field>
            )}
            {st.kind === 'csv' && (
              <Field label={t('exp.field.schedule')}>
                <select className="pp-field" value={st.schedule} onChange={(e) => st.set({ schedule: e.target.value as ScheduleKind })}>
                  {SCHEDULE_KINDS.map((k) => <option key={k} value={k}>{t(`exp.sched.${k}`)}</option>)}
                </select>
              </Field>
            )}
            {(isPlan || st.kind === 'report') && (
              <div className="exp-wide exp-checks">
                <label className="exp-check"><input type="checkbox" checked={st.includeDimensions} onChange={(e) => st.set({ includeDimensions: e.target.checked })} />{t('exp.opt.dimensions')}</label>
                {isPlan && <label className="exp-check"><input type="checkbox" checked={st.includeIssues} onChange={(e) => st.set({ includeIssues: e.target.checked })} />{t('exp.opt.issues')}</label>}
              </div>
            )}
          </div>

          {sheet && previewUrl && (
            <figure className="exp-preview">
              <img src={previewUrl} alt={t('exp.preview')} />
              <figcaption className="exp-preview-cap">
                {t('exp.preview.caption', { scale: `1:${sheet.denominator}`, paper: sheet.paper === 'custom' ? t('exp.sheet.custom') : sheet.paper, w: sheet.widthMm, h: sheet.heightMm })}
                {png ? ` · ${t('exp.pxSize', { w: png.widthPx, h: png.heightPx })}${png.capped ? ` (${t('exp.dpi', { dpi: png.dpi })})` : ''}` : ''}
              </figcaption>
            </figure>
          )}
          {st.kind === 'csv' && <p className="exp-hint">{t('exp.hint.csv')}</p>}
          {st.kind === 'report' && <p className="exp-hint">{t('exp.hint.report')}</p>}
          {isPlan && sheet && sheet.paper === 'custom' && <p className="exp-hint">{t('exp.hint.custom')}</p>}
          {st.error && <p className="exp-error" role="alert">{st.error}</p>}
        </div>
        <div className="pp-dialog-foot">
          <button type="button" className="pp-btn pp-bordered" onClick={closeExportDialog}>{t('shell.cancel')}</button>
          {st.kind === 'report' ? (
            <>
              <button type="button" className="pp-btn pp-bordered" disabled={st.busy} onClick={() => void runExport('html')}><Download size={14} />{t('exp.btn.downloadHtml')}</button>
              <button type="button" className="pp-btn pp-primary" disabled={st.busy} onClick={() => void runExport()}><Printer size={14} />{t('exp.btn.report')}</button>
            </>
          ) : (
            <button type="button" className="pp-btn pp-primary" disabled={st.busy} onClick={() => void runExport()}><Download size={14} />{t('exp.btn.export')}</button>
          )}
        </div>
      </div>
    </div>
  );
}
