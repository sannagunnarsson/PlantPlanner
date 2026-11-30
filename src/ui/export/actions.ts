/** Export actions: run a generator from `src/export` on the open project and deliver the result. */
import type { Project } from '@/domain/schema';
import { exportFilename } from '@/export/common';
import { buildPlanSheet } from '@/export/planSvg';
import { buildReportHtml } from '@/export/report';
import { buildScheduleCsv } from '@/export/schedules';
import { t } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { useShellStore } from '@/ui/shellStore';
import { downloadBytes, downloadText } from './download';
import { svgToPng } from './png';
import { useExportStore, type ExportState } from './exportStore';

const notify = (text: string, kind: 'info' | 'error' = 'info') => useShellStore.getState().notify(text, kind);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Settings = Pick<ExportState, 'kind' | 'alternativeId' | 'scale' | 'dpi' | 'schedule' | 'includeDimensions' | 'includeIssues'>;

const planOpts = (s: Settings) => ({
  alternativeId: s.alternativeId, scale: s.scale, includeDimensions: s.includeDimensions, includeIssues: s.includeIssues,
  lang: useUiStore.getState().language,
});

export function exportSvg(project: Project, s: Settings): string {
  const file = exportFilename(project, s.alternativeId, 'plan', 'svg');
  downloadText(buildPlanSheet(project, planOpts(s)).svg, 'image/svg+xml', file);
  return file;
}

export async function exportPng(project: Project, s: Settings): Promise<string> {
  const sheet = buildPlanSheet(project, planOpts(s));
  const res = await svgToPng(sheet.svg, sheet.widthMm, sheet.heightMm, s.dpi);
  const file = exportFilename(project, s.alternativeId, 'plan', 'png');
  downloadBytes(res.bytes, 'image/png', file);
  if (res.capped) notify(t('exp.msg.dpiCapped', { dpi: res.dpi }));
  return file;
}

export function exportCsv(project: Project, s: Settings): string {
  const lang = useUiStore.getState().language;
  const file = exportFilename(project, s.alternativeId, t(`exp.file.${s.schedule}`), 'csv');
  downloadText(buildScheduleCsv(project, s.schedule, { alternativeId: s.alternativeId, lang }), 'text/csv', file);
  return file;
}

function reportHtml(project: Project, s: Settings): string {
  return buildReportHtml(project, {
    lang: useUiStore.getState().language,
    alternativeIds: s.alternativeId === null ? undefined : [s.alternativeId],
    includeDimensions: s.includeDimensions,
  });
}

export function downloadReportHtml(project: Project, s: Settings): string {
  const file = exportFilename(project, s.alternativeId, 'rapport', 'html');
  downloadText(reportHtml(project, s), 'text/html', file);
  return file;
}

/** Must run inside the click handler (popup blockers). Opens the report and calls print(). */
export function openReportForPrint(project: Project, s: Settings): boolean {
  const html = reportHtml(project, s);
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* the user can still print from the window */ } }, 600);
  return true;
}

/** Run the export chosen in the dialog. `mode` 'html' downloads the report file instead of printing. */
export async function runExport(mode: 'default' | 'html' = 'default'): Promise<void> {
  const project = useProjectStore.getState().project;
  const store = useExportStore.getState();
  if (!project) return;
  const s: Settings = store;
  store.set({ busy: true, error: null });
  try {
    if (s.kind === 'svg') notify(t('exp.msg.saved', { file: exportSvg(project, s) }));
    else if (s.kind === 'png') notify(t('exp.msg.saved', { file: await exportPng(project, s) }));
    else if (s.kind === 'csv') notify(t('exp.msg.saved', { file: exportCsv(project, s) }));
    else if (mode === 'html') notify(t('exp.msg.saved', { file: downloadReportHtml(project, s) }));
    else if (!openReportForPrint(project, s)) {
      store.set({ busy: false, error: t('exp.err.popup') });
      return;
    }
    store.set({ busy: false });
  } catch (e) {
    store.set({ busy: false, error: t('exp.err.failed', { msg: msg(e) }) });
  }
}
