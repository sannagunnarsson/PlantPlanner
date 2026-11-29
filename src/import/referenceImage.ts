/**
 * Reference drawing import (PNG/JPEG/WebP and PDF page 1 -> PNG). Produces one undoable command
 * that adds an Asset and a ReferenceImageElement. Imported scale is NOT trustworthy: the element
 * is created with calibrated:false and must be calibrated against a known dimension.
 */
import type { Asset, Id, Project, ReferenceImageElement, Vec2 } from '@/domain/schema';
import type { Command } from '@/store/projectStore';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { useShellStore } from '@/ui/shellStore';
import { newId } from '@/commands/elements';
import { t } from '@/i18n';
import { checkImportFile, initialMmPerPixel, pdfRenderPlan } from './limits';

export interface ImportedReference {
  command: Command;
  elementId: Id;
  asset: Asset;
  /** True for PDFs/images whose scale is only a paper-size assumption. */
  needsCalibration: true;
}

export class ImportError extends Error {
  constructor(public readonly code: 'too-large' | 'unsupported' | 'no-project' | 'decode', message: string) {
    super(message);
  }
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new ImportError('decode', t('meas.import.readError')));
    r.readAsDataURL(file);
  });
}

function imageSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new ImportError('decode', t('meas.import.readError')));
    img.src = dataUrl;
  });
}

async function renderPdfFirstPage(file: File, pageNo = 1): Promise<{ dataUrl: string; w: number; h: number; dpi: number }> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(Math.min(Math.max(1, pageNo), doc.numPages));
    const base = page.getViewport({ scale: 1 });
    const plan = pdfRenderPlan(base.width, base.height);
    const viewport = page.getViewport({ scale: plan.scale });
    const canvas = document.createElement('canvas');
    canvas.width = plan.widthPx;
    canvas.height = plan.heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ImportError('decode', t('meas.import.readError'));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return { dataUrl: canvas.toDataURL('image/png'), w: canvas.width, h: canvas.height, dpi: plan.effectiveDpi };
  } finally {
    void task.destroy();
  }
}

/** Build the add-asset + add-element command for already decoded raster data. */
export function buildReferenceCommand(
  project: Project,
  asset: Asset,
  mmPerPixel: number,
  viewCentre: Vec2,
): { command: Command; element: ReferenceImageElement } {
  const layerId = project.layers.find((l) => l.id === 'layer-reference')?.id ?? project.layers[0]!.id;
  const levelId = project.levels[0]!.id;
  const wMm = asset.widthPx * mmPerPixel;
  const hMm = asset.heightPx * mmPerPixel;
  const element: ReferenceImageElement = {
    id: newId('ref'),
    type: 'reference-image',
    name: asset.name,
    levelId,
    layerId,
    phase: 'existing',
    alternativeIds: [],
    locked: false,
    hidden: false,
    notes: '',
    assetId: asset.id,
    position: { x: viewCentre.x - wMm / 2, y: viewCentre.y - hMm / 2 },
    rotationDeg: 0,
    mmPerPixel,
    opacity: 0.5,
    calibrated: false,
  };
  const command: Command = {
    label: 'Import reference image',
    labelKey: 'cmd.importReference',
    apply: (d) => {
      d.assets[asset.id] = asset;
      d.elements[element.id] = element;
    },
  };
  return { command, element };
}

export async function importReferenceImageFile(file: File, opts: { pdfPage?: number } = {}): Promise<ImportedReference> {
  const project = useProjectStore.getState().project;
  if (!project) throw new ImportError('no-project', t('meas.import.noProject'));
  const check = checkImportFile(file);
  if (!check.ok) {
    throw check.reason === 'too-large'
      ? new ImportError('too-large', t('meas.import.tooLarge', { name: file.name, mb: (file.size / 1048576).toFixed(1).replace('.', ',') }))
      : new ImportError('unsupported', t('meas.import.unsupported', { name: file.name }));
  }
  let dataUrl: string;
  let w: number;
  let h: number;
  let mimeType: string;
  let dpi: number;
  if (check.kind === 'pdf') {
    const r = await renderPdfFirstPage(file, opts.pdfPage);
    ({ dataUrl, w, h, dpi } = r);
    mimeType = 'image/png';
  } else {
    dataUrl = await readAsDataUrl(file);
    const s = await imageSize(dataUrl);
    w = s.w;
    h = s.h;
    mimeType = file.type || 'image/png';
    dpi = 96; // unknown: assume screen resolution; user must calibrate
  }
  const asset: Asset = {
    id: newId('asset'),
    name: file.name.replace(/\.[^.]+$/, ''),
    mimeType,
    dataUrl,
    widthPx: w,
    heightPx: h,
  };
  const { command, element } = buildReferenceCommand(project, asset, initialMmPerPixel(dpi), useUiStore.getState().camera.center);
  return { command, elementId: element.id, asset, needsCalibration: true };
}

/** Open a file dialog, import, execute (one undo step), select and warn about calibration. */
export function openReferenceImagePicker(): Promise<void> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,application/pdf,.pdf,.png,.jpg,.jpeg,.webp';
    const notify = useShellStore.getState().notify;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve();
      try {
        const res = await importReferenceImageFile(file);
        useProjectStore.getState().execute(res.command);
        useUiStore.getState().select([res.elementId]);
        useShellStore.getState().pushLog('out', t('meas.import.warning'));
        notify(t('meas.import.warning'), 'info');
      } catch (e) {
        notify(e instanceof Error ? e.message : t('meas.import.readError'), 'error');
      }
      resolve();
    };
    input.oncancel = () => resolve();
    input.click();
  });
}
