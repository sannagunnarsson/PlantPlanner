/** Pure helpers for the issue inspector: filtering, sorting, grouping, categories. No React, no stores. */
import type { Issue, IssueSeverity } from '@/analysis/types';
import type { Id } from '@/domain/schema';

export const SEVERITY_ORDER: IssueSeverity[] = ['collision', 'warning', 'missing-info', 'unverified'];
export type IssueSource = 'all' | 'layout' | 'route';
export type SeverityFilter = Record<IssueSeverity, boolean>;

export const ALL_SEVERITIES: SeverityFilter = { collision: true, warning: true, 'missing-info': true, unverified: true };

export interface IssueFilter {
  severities: SeverityFilter;
  source: IssueSource;
  onlySelection: boolean;
  selection: readonly Id[];
}

/** 'layout.clearance.door' -> 'layout'; unknown prefixes are returned as-is. */
export function sourceOf(ruleId: string): string {
  const i = ruleId.indexOf('.');
  return i < 0 ? ruleId : ruleId.slice(0, i);
}

/** 'layout.clearance.door' -> 'clearance.door'; a rule without prefix is its own category. */
export function categoryOf(ruleId: string): string {
  const i = ruleId.indexOf('.');
  return i < 0 ? ruleId : ruleId.slice(i + 1);
}

export function severityRank(s: IssueSeverity): number {
  return SEVERITY_ORDER.indexOf(s);
}

/** Severity (worst first), then rule, then id: stable and deterministic. */
export function sortIssues(issues: readonly Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id),
  );
}

export function filterIssues(issues: readonly Issue[], f: IssueFilter): Issue[] {
  const sel = new Set(f.selection);
  return issues.filter((i) => {
    if (!f.severities[i.severity]) return false;
    if (f.source !== 'all' && sourceOf(i.ruleId) !== f.source) return false;
    if (f.onlySelection && !i.elementIds.some((id) => sel.has(id))) return false;
    return true;
  });
}

export function countBySeverity(issues: readonly Issue[]): Record<IssueSeverity, number> {
  const c: Record<IssueSeverity, number> = { collision: 0, warning: 0, 'missing-info': 0, unverified: 0 };
  for (const i of issues) c[i.severity]++;
  return c;
}

export interface IssueGroup {
  severity: IssueSeverity;
  count: number;
  issues: Issue[];
}

/** Non-empty groups in severity order, each sorted. */
export function groupBySeverity(issues: readonly Issue[]): IssueGroup[] {
  const sorted = sortIssues(issues);
  return SEVERITY_ORDER.map((severity) => {
    const list = sorted.filter((i) => i.severity === severity);
    return { severity, count: list.length, issues: list };
  }).filter((g) => g.count > 0);
}

/** Index of the next/previous issue, clamped; -1 focus starts at the first (down) or last (up). */
export function stepFocus(issues: readonly Issue[], focusedId: string | null, dir: 1 | -1): string | null {
  if (!issues.length) return null;
  const cur = issues.findIndex((i) => i.id === focusedId);
  if (cur < 0) return issues[dir === 1 ? 0 : issues.length - 1]!.id;
  return issues[Math.min(issues.length - 1, Math.max(0, cur + dir))]!.id;
}

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

export function unionBox(boxes: readonly Box[]): Box | null {
  let r: Box | null = null;
  for (const b of boxes) {
    if (!isFinite(b.minX) || !isFinite(b.maxX)) continue;
    r = r
      ? { minX: Math.min(r.minX, b.minX), minY: Math.min(r.minY, b.minY), maxX: Math.max(r.maxX, b.maxX), maxY: Math.max(r.maxY, b.maxY) }
      : { ...b };
  }
  return r;
}

/** Grow a box by `fraction` of its span on each side, with a minimum total span (mm) so a point still gets context. */
export function padBox(b: Box, fraction = 0.25, minSpanMm = 3000): Box {
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const w = Math.max((b.maxX - b.minX) * (1 + 2 * fraction), minSpanMm);
  const h = Math.max((b.maxY - b.minY) * (1 + 2 * fraction), minSpanMm);
  return { minX: cx - w / 2, maxX: cx + w / 2, minY: cy - h / 2, maxY: cy + h / 2 };
}
