/**
 * Minimal extensible i18n. Each module owns one locale file in ./locales exporting
 * `{ sv: {...}, en: {...} }` with keys prefixed by the module name (e.g. 'shell.file').
 * Register it in `bundles` below. Missing Swedish falls back to English, then to the key.
 */
import { useUiStore } from '@/store/uiStore';
import shell from './locales/shell';
import canvas from './locales/canvas';
import engineering from './locales/engineering';
import commands from './locales/commands';

export type Lang = 'sv' | 'en';
type Dict = Record<string, string>;
export interface LocaleBundle { sv: Dict; en: Dict }

import modify from './locales/modify';
import measure from './locales/measure';

import networks from './locales/networks';
import storage from './locales/storage';
import library from './locales/library';
import analysis from './locales/analysis';
import view3d from './locales/view3d';
import inspector from './locales/inspector';
import econ from './locales/econ';
import optim from './locales/optim';
import exportui from './locales/exportui';

const bundles: LocaleBundle[] = [optim, exportui, econ, analysis, view3d, inspector, networks, storage, library, modify, measure, shell, canvas, engineering, commands];
const dict: Record<Lang, Dict> = { sv: {}, en: {} };
for (const b of bundles) {
  Object.assign(dict.sv, b.sv);
  Object.assign(dict.en, b.en);
}

/** Translate with {name} interpolation. */
export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = dict[lang][key] ?? dict.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Non-reactive translate using current language (for commands, exports). */
export function t(key: string, vars?: Record<string, string | number>): string {
  return translate(useUiStore.getState().language, key, vars);
}

/** Reactive hook for components: re-renders on language change. */
export function useT() {
  const lang = useUiStore((s) => s.language);
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

/** Locale-aware number formatting with fixed decimals (tabular figures come from CSS). */
export function formatNumber(lang: Lang, value: number, decimals = 0): string {
  return new Intl.NumberFormat(lang === 'sv' ? 'sv-SE' : 'en-GB', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
