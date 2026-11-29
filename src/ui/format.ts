import type { Lang } from '@/i18n';

/** Screen pixels per mm -> drawing ratio N in 1:N, assuming 96 dpi (1 px = 25.4/96 mm on paper). */
export function scaleToRatio(pxPerMm: number): number {
  if (!(pxPerMm > 0)) return 0;
  return Math.max(1, Math.round(96 / (25.4 * pxPerMm)));
}

export function fmtMm(lang: Lang, v: number, decimals = 0): string {
  return new Intl.NumberFormat(lang === 'sv' ? 'sv-SE' : 'en-GB', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.round(v * 10 ** decimals) / 10 ** decimals);
}
