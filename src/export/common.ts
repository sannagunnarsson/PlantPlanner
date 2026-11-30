/** Shared helpers for the pure export generators. No React, no stores. */
import type { Element, Project } from '@/domain/schema';
import { IMPLICIT_ALTERNATIVE_ID } from '@/engineering/compare';
import { analyzeAll } from '@/analysis';
import type { Issue, IssueSeverity } from '@/analysis/types';
import { translate, type Lang } from '@/i18n';

export type { Lang };

/** Null = whole project (every alternative together). The implicit comparison id maps to null. */
export type AlternativeRef = string | null;

export const normaliseAlternative = (project: Project, id: AlternativeRef): AlternativeRef =>
  id === null || id === IMPLICIT_ALTERNATIVE_ID || !project.alternatives.some((a) => a.id === id) ? null : id;

/** Project view with `activeAlternativeId` set, so visibility helpers and analyses see that alternative. */
export function forAlternative(project: Project, id: AlternativeRef): Project {
  const alt = normaliseAlternative(project, id);
  return project.activeAlternativeId === alt ? project : { ...project, activeAlternativeId: alt };
}

export function alternativeName(project: Project, id: AlternativeRef, lang: Lang): string {
  const alt = normaliseAlternative(project, id);
  if (alt === null) return translate(lang, 'exp.allAlternatives');
  return project.alternatives.find((a) => a.id === alt)?.name || alt;
}

export const SEVERITY_ORDER: IssueSeverity[] = ['collision', 'warning', 'missing-info', 'unverified'];
const sevRank = (s: IssueSeverity) => SEVERITY_ORDER.indexOf(s);

/** Same order as the issue inspector: worst severity first, then rule, then id. */
export function sortIssues(issues: readonly Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) => sevRank(a.severity) - sevRank(b.severity) || a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
  );
}

/** Numbered issue list for an alternative; the number is the marker number on the plan. */
export function issuesFor(project: Project, id: AlternativeRef): Issue[] {
  return sortIssues(analyzeAll(forAlternative(project, id)));
}

export const severityLabel = (lang: Lang, s: IssueSeverity): string => translate(lang, `route.props.sev.${s}`);

export function issueMessage(lang: Lang, issue: Issue): string {
  return translate(lang, issue.messageKey, issue.messageVars);
}

/** Readable element name for lists. */
export function elementLabel(project: Project, el: Element | undefined, id: string): string {
  if (!el) return id;
  if (el.name) return el.name;
  if (el.type === 'component') return project.componentDefinitions[el.definitionId]?.name || id;
  return id;
}

export const isoDate = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const XML_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => XML_ESC[c]!);

/** Strip characters that XML 1.0 forbids (control characters other than tab/LF/CR). */
// eslint-disable-next-line no-control-regex
export const xmlSafe = (s: string): string => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

/** Filename-safe slug that keeps letters (also å ä ö) and digits. */
export function slug(s: string): string {
  const out = s.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return out.slice(0, 60) || 'x';
}

/** `<projekt>-<alternativ>-<suffix>.<ext>`; the alternative part is omitted for the whole project. */
export function exportFilename(project: Project, id: AlternativeRef, suffix: string, ext: string): string {
  const alt = normaliseAlternative(project, id);
  const altName = alt === null ? '' : project.alternatives.find((a) => a.id === alt)?.name ?? alt;
  return [slug(project.name), altName ? slug(altName) : '', suffix].filter(Boolean).join('-') + '.' + ext;
}

/** Number with fixed max decimals, trailing zeros removed, decimal comma for Swedish. */
export function plainNumber(lang: Lang, v: number, maxDecimals = 2): string {
  const r = Number(v.toFixed(maxDecimals));
  const s = Object.is(r, -0) ? '0' : String(r);
  return lang === 'sv' ? s.replace('.', ',') : s;
}
