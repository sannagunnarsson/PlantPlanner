/** Pure size/format rules for reference image import. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const PDF_RENDER_DPI = 200;
export const MAX_RENDER_PX = 8000;

export type ImportKind = 'image' | 'pdf';
export type ImportCheck = { ok: true; kind: ImportKind } | { ok: false; reason: 'too-large' | 'unsupported' };

export function checkImportFile(f: { name: string; type: string; size: number }): ImportCheck {
  const name = f.name.toLowerCase();
  const isPdf = f.type === 'application/pdf' || name.endsWith('.pdf');
  const isImg = ['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || /\.(png|jpe?g|webp)$/.test(name);
  if (!isPdf && !isImg) return { ok: false, reason: 'unsupported' };
  if (f.size > MAX_FILE_BYTES) return { ok: false, reason: 'too-large' };
  return { ok: true, kind: isPdf ? 'pdf' : 'image' };
}

/** Render scale for a PDF page (pdf points = 1/72 in) at `dpi`, with the longest side capped. */
export function pdfRenderPlan(widthPt: number, heightPt: number, dpi = PDF_RENDER_DPI, maxPx = MAX_RENDER_PX) {
  let scale = dpi / 72;
  const longest = Math.max(widthPt, heightPt) * scale;
  if (longest > maxPx) scale *= maxPx / longest;
  return {
    scale,
    widthPx: Math.max(1, Math.round(widthPt * scale)),
    heightPx: Math.max(1, Math.round(heightPt * scale)),
    /** effective dpi after the cap */
    effectiveDpi: scale * 72,
  };
}

/** Initial (uncalibrated) scale: paper at 1:1, so one px is 25.4/dpi mm. Plain images assume 96 dpi. */
export const initialMmPerPixel = (dpi: number): number => 25.4 / dpi;
