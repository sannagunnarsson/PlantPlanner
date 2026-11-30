/**
 * CSV schedules (components, routes, rooms, issues). Semicolon separated, UTF-8 BOM, CRLF rows,
 * decimal comma in Swedish. Missing values are empty cells, never zeros.
 */
import type { ComponentDefinition, ComponentElement, Element, Project } from '@/domain/schema';
import { area, effectiveComponentSize } from '@/geometry';
import { findWorldPort, routeMetrics } from '@/networks';
import { inActiveAlternative } from '@/commands/visibility';
import { translate } from '@/i18n';
import { elementLabel, forAlternative, issueMessage, issuesFor, normaliseAlternative, plainNumber, severityLabel, type AlternativeRef, type Lang } from './common';

export type ScheduleKind = 'components' | 'routes' | 'rooms' | 'issues';
export const SCHEDULE_KINDS: readonly ScheduleKind[] = ['components', 'routes', 'rooms', 'issues'];

export type Cell = string | number | null | undefined;
export interface ScheduleTable { headers: string[]; rows: Cell[][] }

export interface ScheduleOptions { alternativeId: AlternativeRef; lang: Lang }

export const CSV_BOM = '﻿';

/**
 * Escape one text cell. Quotes cells containing ; " CR or LF, and defuses spreadsheet formulas
 * (cells starting with = + @ tab CR, or - followed by a non-digit) by prefixing an apostrophe.
 */
export function csvEscape(value: string): string {
  let s = value;
  if (/^[=+@\t\r]/.test(s) || /^-(?![\d.,])/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Cells -> CSV text. Numbers use `lang` decimal separator (up to 3 decimals). */
export function toCsv(table: ScheduleTable, lang: Lang): string {
  const cell = (c: Cell): string =>
    c === null || c === undefined ? '' : typeof c === 'number' ? (Number.isFinite(c) ? plainNumber(lang, c, 3) : '') : csvEscape(c);
  const lines = [table.headers.map(csvEscape), ...table.rows.map((r) => r.map(cell))];
  return CSV_BOM + lines.map((l) => l.join(';')).join('\r\n') + '\r\n';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

type Src = 'manufacturer' | 'user-estimate' | 'demo' | 'unknown' | 'definition';
const srcLabel = (lang: Lang, s: Src | null): string => (s === null ? '' : translate(lang, `exp.src.${s}`));

/** Component parameter: instance override first, then the definition (keeps its own source). */
export function componentParam(c: ComponentElement, d: ComponentDefinition, key: string): { value: number; source: Src } | null {
  const o = num(c.parameterOverrides[key]);
  if (o !== null) return { value: o, source: 'user-estimate' };
  const p = d.parameters[key];
  const v = num(p?.value);
  if (v === null || !p) return null;
  return { value: v, source: p.source === 'unknown' ? 'definition' : p.source };
}

function altNames(project: Project, el: Element, lang: Lang): string {
  if (el.alternativeIds.length === 0) return translate(lang, 'exp.allAlternatives');
  return el.alternativeIds.map((id) => project.alternatives.find((a) => a.id === id)?.name ?? id).join(', ');
}

/** Elements that belong to the alternative (hidden/locked elements are included: they are still in the model). */
function members(project: Project, id: AlternativeRef): Element[] {
  const doc = forAlternative(project, id);
  return Object.values(doc.elements).filter((e) => inActiveAlternative(doc, e));
}

const byName = (project: Project) => (a: Element, b: Element) =>
  elementLabel(project, a, a.id).localeCompare(elementLabel(project, b, b.id), 'sv') || a.id.localeCompare(b.id);

export function buildScheduleTable(project: Project, kind: ScheduleKind, opts: ScheduleOptions): ScheduleTable {
  const { lang } = opts;
  const tr = (k: string) => translate(lang, k);
  const alt = normaliseAlternative(project, opts.alternativeId);
  const els = members(project, alt);
  const phase = (e: Element) => tr(`shell.phase.${e.phase}`);

  if (kind === 'components') {
    const headers = [
      'exp.col.name', 'exp.col.type', 'exp.col.phase', 'exp.col.alternatives', 'exp.col.x', 'exp.col.y', 'exp.col.rotation', 'exp.col.baseElevation',
      'exp.col.size', 'exp.col.power', 'exp.col.powerSource', 'exp.col.purchase', 'exp.col.purchaseSource', 'exp.col.installation', 'exp.col.installationSource',
    ].map(tr);
    const rows: Cell[][] = els
      .filter((e): e is ComponentElement => e.type === 'component')
      .sort(byName(project))
      .map((c) => {
        const d = project.componentDefinitions[c.definitionId];
        const size = d ? effectiveComponentSize(c, d) : null;
        const power = d ? componentParam(c, d, 'nominalPowerKw') : null;
        const costSrc: Src | null = d ? (d.isDemo ? 'demo' : 'definition') : null;
        const purchase = d?.purchaseCostSek ?? null;
        const install = d?.installationCostSek ?? null;
        return [
          elementLabel(project, c, c.id), d?.name ?? tr('exp.missingDefinition'), phase(c), altNames(project, c, lang),
          c.position.x, c.position.y, c.rotationDeg, c.baseElevationMm,
          size ? `${plainNumber(lang, size.widthMm, 0)}×${plainNumber(lang, size.depthMm, 0)}×${plainNumber(lang, size.heightMm, 0)}` : null,
          power?.value ?? null, srcLabel(lang, power?.source ?? null),
          purchase, purchase === null ? '' : srcLabel(lang, costSrc),
          install, install === null ? '' : srcLabel(lang, costSrc),
        ];
      });
    return { headers, rows };
  }

  if (kind === 'routes') {
    const headers = [
      'exp.col.name', 'exp.col.network', 'exp.col.phase', 'exp.col.diameter', 'exp.col.length', 'exp.col.planLength', 'exp.col.heightDiff', 'exp.col.bends',
      'exp.col.from', 'exp.col.to',
    ].map(tr);
    const portText = (ref: { elementId: string; portId: string } | undefined): string => {
      if (!ref) return tr('exp.notConnected');
      const el = project.elements[ref.elementId];
      const port = findWorldPort(project, ref);
      return `${elementLabel(project, el, ref.elementId)} / ${port?.name ?? ref.portId}`;
    };
    const rows: Cell[][] = els
      .filter((e): e is Extract<Element, { type: 'route' }> => e.type === 'route')
      .sort(byName(project))
      .map((r) => {
        const m = routeMetrics(r);
        return [
          elementLabel(project, r, r.id), tr(`shell.network.${r.network}`), phase(r), r.diameterMm,
          m.totalLengthMm / 1000, m.totalPlanLengthMm / 1000, m.elevationDifferenceMm, m.bends.length,
          portText(r.fromPort), portText(r.toPort),
        ];
      });
    return { headers, rows };
  }

  if (kind === 'rooms') {
    const headers = ['exp.col.name', 'exp.col.roomKind', 'exp.col.area', 'exp.col.floorElevation', 'exp.col.ceilingHeight'].map(tr);
    const rows: Cell[][] = els
      .filter((e): e is Extract<Element, { type: 'room' }> => e.type === 'room')
      .sort(byName(project))
      .map((r) => [elementLabel(project, r, r.id), tr(`shell.roomKind.${r.roomKind}`), area(r.outline) / 1e6, r.floorElevationMm, r.ceilingHeightMm]);
    return { headers, rows };
  }

  const headers = ['exp.col.severity', 'exp.col.rule', 'exp.col.message', 'exp.col.elements'].map(tr);
  const rows: Cell[][] = issuesFor(project, alt).map((i) => [
    severityLabel(lang, i.severity), i.ruleId, issueMessage(lang, i),
    i.elementIds.map((id) => elementLabel(project, project.elements[id], id)).join(', '),
  ]);
  return { headers, rows };
}

/** Complete CSV text (BOM + header + rows) for one schedule. */
export function buildScheduleCsv(project: Project, kind: ScheduleKind, opts: ScheduleOptions): string {
  return toCsv(buildScheduleTable(project, kind, opts), opts.lang);
}
