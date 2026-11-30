/**
 * Self-contained, print-styled HTML report (A4, page breaks). No scripts, no external files:
 * the user prints it (browser "Save as PDF") or saves the HTML. Pure: project + options -> string.
 *
 * Content rules: missing inputs are listed, never replaced by zeros; every result carries the
 * fixed note that figures are estimates and not an approval.
 */
import type { Project } from '@/domain/schema';
import { compareAlternatives, IMPLICIT_ALTERNATIVE_ID, type AlternativeComparison, type ComparisonResult, type MissingEntry, type ResolvedValue } from '@/engineering/compare';
import type { SensitivityPoint } from '@/engineering/economics';
import { formatNumber, translate } from '@/i18n';
import type { Issue } from '@/analysis/types';
import { FONT_STACK, C } from './colors';
import {
  alternativeName, elementLabel, esc, isoDate, issueMessage, issuesFor, normaliseAlternative, SEVERITY_ORDER, severityLabel, xmlSafe,
  type AlternativeRef, type Lang,
} from './common';
import { buildPlanSheet } from './planSvg';

export interface ReportOptions {
  lang: Lang;
  /** Alternatives to include; defaults to every alternative (or the whole project when there are none). */
  alternativeIds?: AlternativeRef[];
  includeDimensions?: boolean;
  /** Defaults to now. */
  date?: Date;
}

type HtmlCell = string | { html: string };
const raw = (html: string): HtmlCell => ({ html });
const cellHtml = (c: HtmlCell): string => (typeof c === 'string' ? esc(xmlSafe(c)) : c.html);

interface TableSpec { headers: string[]; rows: HtmlCell[][]; numeric?: number[]; className?: string }
function table(spec: TableSpec): string {
  const num = new Set(spec.numeric ?? []);
  const cls = (i: number) => (num.has(i) ? ' class="num"' : '');
  return `<table${spec.className ? ` class="${spec.className}"` : ''}><thead><tr>${spec.headers.map((h, i) => `<th scope="col"${cls(i)}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
    spec.rows.map((r) => `<tr>${r.map((c, i) => `<td${cls(i)}>${cellHtml(c)}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`;
}

const CSS = `
@page { size: A4 portrait; margin: 16mm 15mm 18mm; }
@page plan { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; }
html { background: #f4f5f7; }
body { margin: 0; font: 9.5pt/1.45 ${FONT_STACK}; color: ${C.ink}; font-feature-settings: 'tnum' 1; }
main { max-width: 190mm; margin: 0 auto; padding: 12mm 0 20mm; }
h1 { font-size: 22pt; margin: 0 0 4mm; line-height: 1.15; }
h2 { font-size: 14pt; margin: 0 0 3mm; padding-bottom: 1.5mm; border-bottom: 0.4mm solid ${C.ink}; break-after: avoid; }
h3 { font-size: 10.5pt; margin: 5mm 0 2mm; break-after: avoid; }
p { margin: 0 0 2.5mm; }
section { break-before: page; }
section.cover { break-before: auto; }
.meta { color: ${C.ink2}; margin-bottom: 6mm; }
.note { border: 0.3mm solid ${C.ruleStrong}; border-left: 1.2mm solid ${C.accent}; padding: 2.5mm 3.5mm; margin: 4mm 0; background: ${C.accentSoft}; break-inside: avoid; }
.note.demo { border-left-color: ${C.danger}; background: #fbeeed; }
table { border-collapse: collapse; width: 100%; margin: 2mm 0 4mm; font-size: 8.5pt; }
th, td { border-bottom: 0.2mm solid ${C.rule}; padding: 1.2mm 2mm; text-align: left; vertical-align: top; }
th { background: #eaecef; font-weight: 600; border-bottom: 0.3mm solid ${C.ruleStrong}; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
td.num, th.num { text-align: right; white-space: nowrap; }
.miss { color: ${C.danger}; font-style: italic; }
.dim { color: ${C.ink2}; }
ul { margin: 0 0 3mm; padding-left: 5mm; }
li { margin-bottom: 1mm; }
.sev { font-weight: 600; white-space: nowrap; }
.sev-collision { color: ${C.danger}; } .sev-warning { color: ${C.warn}; } .sev-missing-info { color: ${C.info}; } .sev-unverified { color: ${C.ink2}; }
section.plan { page: plan; padding: 0; }
section.plan svg { display: block; width: 100%; max-width: 297mm; height: auto; margin: 0 auto; background: #fff; }
.footer { display: none; }
@media screen {
  main { background: #fff; padding: 14mm 15mm 20mm; margin: 6mm auto; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
  section { margin-top: 10mm; }
  section.plan { overflow: auto; }
}
@media print {
  html { background: #fff; }
  main { max-width: none; padding: 0; margin: 0; }
  section.plan svg { width: 297mm; height: 209.6mm; max-width: none; }
  section.plan { width: 297mm; height: 209.6mm; overflow: hidden; }
  .footer { display: block; position: fixed; left: 15mm; right: 15mm; bottom: 4mm; font-size: 7pt; color: ${C.ink3}; text-align: center; }
}
`;

const metricRow = (
  lang: Lang, labelKey: string, unit: string, alts: AlternativeComparison[], pick: (a: AlternativeComparison) => number | null | undefined, decimals: number,
  /** Text for a value that is absent although the calculation succeeded (e.g. payback of the baseline). */
  whenNull?: (a: AlternativeComparison) => string | null,
): HtmlCell[] => [
  translate(lang, labelKey) + (unit ? ` (${unit})` : ''),
  ...alts.map((a) => {
    const v = pick(a);
    if (v !== null && v !== undefined && Number.isFinite(v)) return formatNumber(lang, v, decimals);
    const alt = whenNull?.(a);
    if (alt) return raw(`<span class="dim">${esc(alt)}</span>`);
    return raw(`<span class="miss">${esc(translate(lang, 'exp.rep.missingValue'))}</span>`);
  }),
];

const missingText = (lang: Lang, m: MissingEntry): string => translate(lang, m.key, m.vars);
const altTitle = (lang: Lang, a: AlternativeComparison): string => (a.nameKey ? translate(lang, a.nameKey) : a.name);

function sourceTag(lang: Lang, r: ResolvedValue): string {
  return r.value === null ? translate(lang, 'econ.tag.missing') : translate(lang, `exp.src.${r.source}`);
}

function resolvedTable(lang: Lang, rows: ResolvedValue[]): string {
  if (rows.length === 0) return `<p class="dim">${esc(translate(lang, 'econ.t.noResolved'))}</p>`;
  return table({
    headers: [translate(lang, 'econ.col.input'), translate(lang, 'econ.t.value'), translate(lang, 'econ.col.unit'), translate(lang, 'econ.t.source')],
    numeric: [1],
    rows: rows.map((r) => [
      translate(lang, r.labelKey),
      r.value === null ? raw(`<span class="miss">${esc(translate(lang, 'exp.rep.missingValue'))}</span>`) : formatNumber(lang, r.value, decimalsOf(r.value)),
      r.unit,
      sourceTag(lang, r),
    ]),
  });
}
const decimalsOf = (v: number): number => { for (let d = 0; d < 4; d++) if (Math.abs(Math.round(v * 10 ** d) - v * 10 ** d) < 1e-6) return d; return 4; };

/** Union of limitation keys over everything shown. */
function allLimitations(cmp: ComparisonResult): string[] {
  const s = new Set<string>(cmp.limitations);
  cmp.fuel?.limitations.forEach((k) => s.add(k));
  for (const a of cmp.alternatives) {
    a.limitations.forEach((k) => s.add(k));
    a.energy?.limitations.forEach((k) => s.add(k));
    a.economics?.limitations.forEach((k) => s.add(k));
  }
  cmp.economics?.alternatives.forEach((e) => e.limitations.forEach((k) => s.add(k)));
  return [...s];
}

function issueCounts(issues: readonly Issue[]): Record<Issue['severity'], number> {
  const c = { collision: 0, warning: 0, 'missing-info': 0, unverified: 0 };
  for (const i of issues) c[i.severity]++;
  return c;
}

export function buildReportHtml(project: Project, opts: ReportOptions): string {
  const { lang } = opts;
  const tr = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const date = isoDate(opts.date ?? new Date());
  const allIds: AlternativeRef[] = project.alternatives.length ? project.alternatives.map((a) => a.id) : [null];
  const chosen = (opts.alternativeIds ?? allIds).map((id) => normaliseAlternative(project, id));
  const altIds = chosen.length ? [...new Set(chosen)] : allIds;
  const cmp = compareAlternatives(project);
  const sections: string[] = [];
  const estimateNote = `<div class="note"><strong>${esc(tr('exp.rep.estimateTitle'))}</strong> ${esc(tr('exp.rep.estimateNote'))}</div>`;
  const demoNote = project.isDemo ? `<div class="note demo"><strong>${esc(tr('exp.sheet.demo'))}.</strong> ${esc(tr('exp.rep.demoNote'))}</div>` : '';

  // ---- per-alternative data (issues are computed once so plan markers and the list agree)
  const issuesByAlt = new Map<AlternativeRef, Issue[]>(altIds.map((id) => [id, issuesFor(project, id)]));

  // ---- cover
  sections.push(`<section class="cover">
<h1>${esc(project.name)}</h1>
<p class="meta">${esc(tr('exp.rep.title'))} · ${esc(date)}</p>
${demoNote}
${project.description ? `<p>${esc(project.description)}</p>` : ''}
<h3>${esc(tr('exp.rep.alternatives'))}</h3>
${table({
  headers: [tr('exp.rep.alternative'), tr('exp.rep.description'), ...SEVERITY_ORDER.map((s) => severityLabel(lang, s))],
  numeric: [2, 3, 4, 5],
  rows: altIds.map((id) => {
    const alt = project.alternatives.find((a) => a.id === id);
    const c = issueCounts(issuesByAlt.get(id) ?? []);
    return [alternativeName(project, id, lang), alt?.description ?? '', ...SEVERITY_ORDER.map((s) => String(c[s]))];
  }),
})}
<h3>${esc(tr('exp.rep.contents'))}</h3>
<ul>
<li>${esc(tr('exp.rep.contentsPlans'))}</li>
<li>${esc(tr('exp.rep.contentsIssues'))}</li>
<li>${esc(tr('exp.rep.contentsComparison'))}</li>
<li>${esc(tr('exp.rep.contentsSensitivity'))}</li>
<li>${esc(tr('exp.rep.contentsLimits'))}</li>
</ul>
${estimateNote}
</section>`);

  // ---- plan + issues per alternative
  altIds.forEach((id) => {
    const issues = issuesByAlt.get(id) ?? [];
    const sheet = buildPlanSheet(project, {
      alternativeId: id, scale: 'fit-A4', includeDimensions: opts.includeDimensions ?? true, includeIssues: true, lang, date: opts.date, issues,
    });
    sections.push(`<section class="plan" aria-label="${esc(alternativeName(project, id, lang))}">${sheet.svg.replace(/^<\?xml[^>]*>\s*/, '')}</section>`);
    const rows: HtmlCell[][] = issues.map((i, n) => [
      String(n + 1),
      raw(`<span class="sev sev-${i.severity}">${esc(severityLabel(lang, i.severity))}</span>`),
      issueMessage(lang, i),
      i.elementIds.map((eid) => elementLabel(project, project.elements[eid], eid)).join(', '),
    ]);
    sections.push(`<section>
<h2>${esc(tr('exp.rep.issuesTitle', { alt: alternativeName(project, id, lang) }))}</h2>
<p class="dim">${esc(tr('exp.rep.issuesScope'))}</p>
${issues.length === 0
    ? `<p>${esc(tr('exp.rep.noIssues'))}</p>`
    : table({ headers: ['#', tr('exp.col.severity'), tr('exp.col.message'), tr('exp.col.elements')], rows, numeric: [0] })}
</section>`);
  });

  // ---- comparison
  const alts = cmp.alternatives.filter((a) => altIds.some((id) => (id ?? IMPLICIT_ALTERNATIVE_ID) === a.alternativeId) || a.alternativeId === IMPLICIT_ALTERNATIVE_ID);
  const compAlts = alts.length ? alts : cmp.alternatives;
  const head = [tr('econ.col.metric'), ...compAlts.map((a) => altTitle(lang, a))];
  const energyRows: HtmlCell[][] = [
    [tr('eng.label.boilerNominal') + ' (' + 'kW' + ')', ...compAlts.map((a) => {
      const r = a.resolved.find((x) => x.field === 'nominalPowerKw');
      return r && r.value !== null ? formatNumber(lang, r.value, decimalsOf(r.value)) : raw(`<span class="miss">${esc(tr('exp.rep.missingValue'))}</span>`);
    })],
    [tr('exp.rep.boiler'), ...compAlts.map((a) => (a.boilerName ?? raw(`<span class="miss">${esc(tr('exp.rep.missingValue'))}</span>`)))],
    metricRow(lang, 'exp.rep.usefulHeat', 'MWh', compAlts, (a) => a.energy?.annualUsefulOutputMWh, 1),
    metricRow(lang, 'exp.rep.fuelEnergy', 'MWh', compAlts, (a) => a.energy?.annualFuelEnergyMWh, 1),
    metricRow(lang, 'exp.rep.fuelVolume', 'm³', compAlts, (a) => a.energy?.annualFuelVolumeM3Loose, 0),
    metricRow(lang, 'eng.label.unmetDemand', 'MWh', compAlts, (a) => a.energy?.annualUnmetDemandMWh, 1),
    metricRow(lang, 'exp.rep.electricity', 'kWh', compAlts, (a) => a.energy?.annualElectricityKWh, 0),
    metricRow(lang, 'exp.rep.fullLoadHours', 'h', compAlts, (a) => a.energy?.fullLoadHoursH, 0),
    metricRow(lang, 'exp.rep.autonomyNominal', 'h', compAlts, (a) => a.storage?.autonomyAtNominalH, 1),
    metricRow(lang, 'exp.rep.autonomyAverage', 'h', compAlts, (a) => a.storage?.autonomyAtAverageH, 1),
  ];
  // A missing payback is not "missing data" when the economics were calculated: it is the baseline, or never pays back.
  const paybackNote = (a: AlternativeComparison): string | null => {
    if (!a.economics || !cmp.economics) return null;
    if (!cmp.economics.baselineId) return tr('exp.rep.paybackNoBaseline');
    return a.alternativeId === cmp.economics.baselineId ? tr('exp.rep.paybackBaseline') : tr('exp.rep.paybackNever');
  };
  const econRows: HtmlCell[][] = [
    metricRow(lang, 'eng.label.capex', 'SEK', compAlts, (a) => a.economics?.capexSek, 0),
    metricRow(lang, 'eng.label.opex', 'SEK', compAlts, (a) => a.economics?.year1OpexSek, 0),
    metricRow(lang, 'eng.label.npv', 'SEK', compAlts, (a) => a.economics?.npvCostSek, 0),
    metricRow(lang, 'exp.rep.annuity', 'SEK', compAlts, (a) => a.economics?.annuitySekPerYear, 0),
    metricRow(lang, 'eng.label.lcoh', 'SEK/MWh', compAlts, (a) => a.economics?.lcohSekPerMWh, 0),
    metricRow(lang, 'eng.label.paybackSimple', tr('econ.unit.years'), compAlts, (a) => a.economics?.simplePaybackYears, 1, paybackNote),
    metricRow(lang, 'eng.label.paybackDiscounted', tr('econ.unit.years'), compAlts, (a) => a.economics?.discountedPaybackYears, 1, paybackNote),
  ];
  const missingBlocks: string[] = [];
  const projectMissing = cmp.missing;
  if (projectMissing.length) {
    missingBlocks.push(`<h3>${esc(tr('exp.rep.missingProject'))}</h3><ul>${projectMissing.map((m) => `<li>${esc(missingText(lang, m))}</li>`).join('')}</ul>`);
  }
  for (const a of compAlts) {
    if (a.missing.length) missingBlocks.push(`<h3>${esc(tr('exp.rep.missingFor', { alt: altTitle(lang, a) }))}</h3><ul>${a.missing.map((m) => `<li>${esc(missingText(lang, m))}</li>`).join('')}</ul>`);
  }
  const baselineName = cmp.economics?.baselineId ? compAlts.find((a) => a.alternativeId === cmp.economics?.baselineId) : undefined;
  sections.push(`<section>
<h2>${esc(tr('exp.rep.comparisonTitle'))}</h2>
${estimateNote}
${cmp.usingDemoProfile ? `<p class="dim">${esc(tr('eng.lim.energyDemoProfile'))}</p>` : ''}
<h3>${esc(tr('exp.rep.energy'))}</h3>
${table({ headers: head, rows: energyRows, numeric: compAlts.map((_, i) => i + 1) })}
<h3>${esc(tr('exp.rep.economics'))}</h3>
${table({ headers: head, rows: econRows, numeric: compAlts.map((_, i) => i + 1) })}
${baselineName ? `<p class="dim">${esc(tr('exp.rep.baseline', { alt: altTitle(lang, baselineName) }))}</p>` : ''}
${missingBlocks.length ? `<div class="note"><strong>${esc(tr('exp.rep.missingTitle'))}</strong> ${esc(tr('exp.rep.missingNote'))}</div>${missingBlocks.join('')}` : ''}
</section>`);

  // ---- inputs used (provenance)
  sections.push(`<section>
<h2>${esc(tr('exp.rep.inputsTitle'))}</h2>
<p class="dim">${esc(tr('exp.rep.inputsNote'))}</p>
<h3>${esc(tr('econ.t.resolvedProject'))}</h3>
${resolvedTable(lang, cmp.resolved)}
${compAlts.map((a) => `<h3>${esc(altTitle(lang, a))}</h3>${resolvedTable(lang, a.resolved)}`).join('')}
</section>`);

  // ---- sensitivity
  const sens = compAlts.map((a) => {
    if (!a.sensitivity || a.sensitivity.length === 0) return `<h3>${esc(altTitle(lang, a))}</h3><p class="miss">${esc(tr('exp.rep.noSensitivity'))}</p>`;
    const steps = [...new Set(a.sensitivity.map((p) => p.deltaPercent))].sort((x, y) => x - y);
    const params = [...new Set(a.sensitivity.map((p) => p.parameter))];
    const signed = (v: number, d: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatNumber(lang, Math.abs(v), d)}`;
    const mk = (pick: (p: SensitivityPoint) => number, unit: string) => table({
      headers: [`${unit}`, ...steps.map((s) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(s)} %`)],
      numeric: steps.map((_, i) => i + 1),
      rows: params.map((p) => [
        tr(`exp.rep.sens.${p}`),
        ...steps.map((s) => {
          const pt = a.sensitivity!.find((x) => x.parameter === p && x.deltaPercent === s);
          return pt ? signed(pick(pt), 0) : '';
        }),
      ]),
    });
    return `<h3>${esc(altTitle(lang, a))}</h3>
<p class="dim">${esc(tr('exp.rep.sensLcoh'))}</p>${mk((p) => p.lcohDeltaSekPerMWh, 'SEK/MWh')}
<p class="dim">${esc(tr('exp.rep.sensNpv'))}</p>${mk((p) => p.npvCostDeltaSek, 'SEK')}`;
  }).join('');
  sections.push(`<section>
<h2>${esc(tr('exp.rep.sensitivityTitle'))}</h2>
<p class="dim">${esc(tr('exp.rep.sensitivityNote'))}</p>
${sens}
</section>`);

  // ---- limitations + sources
  const limits = allLimitations(cmp);
  const usedDefs = new Map<string, Project['componentDefinitions'][string]>();
  for (const el of Object.values(project.elements)) {
    if (el.type !== 'component') continue;
    if (el.alternativeIds.length > 0 && !altIds.some((id) => id === null || el.alternativeIds.includes(id))) continue;
    const d = project.componentDefinitions[el.definitionId];
    if (d) usedDefs.set(d.id, d);
  }
  const defRows: HtmlCell[][] = [...usedDefs.values()].sort((a, b) => a.name.localeCompare(b.name, 'sv')).map((d) => [
    d.name,
    [d.manufacturer, d.model].filter(Boolean).join(' ') || '–',
    d.isDemo ? tr('exp.src.demo') : tr('exp.rep.notDemo'),
    d.documentation.length ? d.documentation.map((x) => `${x.title}: ${x.url}`).join('; ') : '–',
  ]);
  sections.push(`<section>
<h2>${esc(tr('exp.rep.limitsTitle'))}</h2>
<h3>${esc(tr('exp.rep.limitsModel'))}</h3>
<ul>
<li>${esc(tr('exp.rep.limitGeometric'))}</li>
<li>${esc(tr('exp.rep.limitNoCodes'))}</li>
<li>${esc(tr('exp.rep.limitEstimate'))}</li>
<li>${esc(tr('exp.rep.limitNoRefImages'))}</li>
${limits.map((k) => `<li>${esc(tr(k))}</li>`).join('')}
</ul>
<h3>${esc(tr('exp.rep.sourcesTitle'))}</h3>
<p class="dim">${esc(tr('exp.rep.sourcesNote'))}</p>
${defRows.length ? table({ headers: [tr('exp.rep.compType'), tr('exp.rep.maker'), tr('exp.rep.demoCol'), tr('exp.rep.docs')], rows: defRows }) : `<p class="dim">${esc(tr('exp.rep.noComponents'))}</p>`}
<h3>${esc(tr('exp.rep.sourceKeys'))}</h3>
<ul>${(['manufacturer', 'user-estimate', 'demo', 'definition', 'storage', 'computed', 'unknown'] as const).map((s) => `<li><strong>${esc(tr(`exp.src.${s}`))}</strong>: ${esc(tr(`exp.srcNote.${s}`))}</li>`).join('')}</ul>
${demoNote}
${estimateNote}
</section>`);

  const title = `${project.name} – ${tr('exp.rep.title')}`;
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(xmlSafe(title))}</title>
<style>${CSS}</style>
</head>
<body>
<div class="footer">${esc(project.name)} · ${esc(date)} · ${esc(tr('exp.rep.footer'))}</div>
<main>
${sections.join('\n')}
</main>
</body>
</html>
`;
}
