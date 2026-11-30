/**
 * Literal hex colours for standalone exports (files cannot use CSS variables). Every value
 * mirrors a token in src/ui/tokens.css; `export.test.ts` verifies that they still match.
 */
import type { ComponentCategory, NetworkKind } from '@/domain/schema';

export const C = {
  paper: '#ffffff',
  ink: '#1d2730',
  ink2: '#4c5864',
  ink3: '#808a95',
  rule: '#d5d9de',
  ruleStrong: '#b8bec6',
  accent: '#2f5d8a',
  accentSoft: '#e3ebf4',
  danger: '#b8322a',
  warn: '#b7791f',
  info: '#3d6fa3',
  ok: '#2e7d4f',
  building: '#2b3540',
  fuel: '#8a5a2b',
  supply: '#c8352e',
  ret: '#2f5fd0',
  vent: '#2e8a57',
  flue: '#6b6f76',
  elec: '#c27c0e',
} as const;

/** Token name -> hex, used by the token-consistency test. */
export const TOKEN_OF: Record<keyof typeof C, string> = {
  paper: '--color-paper', ink: '--color-ink', ink2: '--color-ink-2', ink3: '--color-ink-3', rule: '--color-rule',
  ruleStrong: '--color-rule-strong', accent: '--color-accent', accentSoft: '--color-accent-soft', danger: '--color-danger',
  warn: '--color-warn', info: '--color-info', ok: '--color-ok', building: '--color-draw-building', fuel: '--color-draw-fuel',
  supply: '--color-draw-supply', ret: '--color-draw-return', vent: '--color-draw-vent', flue: '--color-draw-flue', elec: '--color-draw-elec',
};

export const NETWORK_HEX: Record<NetworkKind, string> = {
  'water-supply': C.supply,
  'water-return': C.ret,
  fuel: C.fuel,
  ventilation: C.vent,
  'flue-gas': C.flue,
  electrical: C.elec,
  custom: C.ink2,
};

export const CATEGORY_HEX: Record<ComponentCategory, string> = {
  boiler: C.supply,
  'fuel-storage': C.fuel,
  'screw-conveyor': C.fuel,
  'hydraulic-feed': C.fuel,
  'fuel-extraction': C.fuel,
  'accumulator-tank': C.ret,
  pump: C.ret,
  pipe: C.ret,
  valve: C.ret,
  'ventilation-duct': C.vent,
  chimney: C.flue,
  'electrical-cabinet': C.elec,
  custom: C.ink2,
};

export const FONT_STACK = "'IBM Plex Sans', system-ui, sans-serif";
