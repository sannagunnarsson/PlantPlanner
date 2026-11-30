/**
 * Browser-only: rasterise a plan SVG sheet to PNG at 150/300 dpi. The SVG is drawn from the
 * generated string through an Image (not from the live DOM). Very large sheets are capped so
 * the canvas stays within browser limits; the real dpi used is returned.
 */
import { setPngDpi } from '@/export/pngDpi';
import { C } from '@/export/colors';

const MM_PER_INCH = 25.4;
const MAX_SIDE_PX = 16000;
const MAX_AREA_PX = 120_000_000;

export interface PngResult { bytes: Uint8Array; widthPx: number; heightPx: number; dpi: number; capped: boolean }

export function pngSize(widthMm: number, heightMm: number, dpi: number): { widthPx: number; heightPx: number; dpi: number; capped: boolean } {
  let d = dpi;
  const size = (x: number) => ({ w: Math.round((widthMm / MM_PER_INCH) * x), h: Math.round((heightMm / MM_PER_INCH) * x) });
  let s = size(d);
  const over = (v: { w: number; h: number }) => v.w > MAX_SIDE_PX || v.h > MAX_SIDE_PX || v.w * v.h > MAX_AREA_PX;
  while (over(s) && d > 30) {
    d -= 10;
    s = size(d);
  }
  return { widthPx: s.w, heightPx: s.h, dpi: d, capped: d !== dpi };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG could not be rasterised'));
    img.src = url;
  });
}

export async function svgToPng(svg: string, widthMm: number, heightMm: number, dpi: 150 | 300): Promise<PngResult> {
  const { widthPx, heightPx, dpi: used, capped } = pngSize(widthMm, heightMm, dpi);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    const bytes = setPngDpi(new Uint8Array(await blob.arrayBuffer()), used);
    return { bytes, widthPx, heightPx, dpi: used, capped };
  } finally {
    URL.revokeObjectURL(url);
  }
}
