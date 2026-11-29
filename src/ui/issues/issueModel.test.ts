import { describe, it, expect } from 'vitest';
import type { Issue } from '@/analysis/types';
import {
  ALL_SEVERITIES, categoryOf, countBySeverity, filterIssues, groupBySeverity, padBox, sortIssues, sourceOf, stepFocus, unionBox,
} from './issueModel';

const mk = (id: string, ruleId: string, severity: Issue['severity'], elementIds: string[] = []): Issue => ({ id, ruleId, severity, messageKey: 'k', elementIds });
const list: Issue[] = [
  mk('a', 'route.obstacle', 'warning', ['r1']),
  mk('b', 'layout.collision', 'collision', ['w1', 'c1']),
  mk('c', 'layout.access', 'missing-info', ['c1']),
  mk('d', 'route.size', 'unverified', ['r2']),
  mk('e', 'layout.clearance', 'warning', ['c2']),
];
const base = { severities: ALL_SEVERITIES, source: 'all' as const, onlySelection: false, selection: [] };

describe('issueModel', () => {
  it('derives source and category from the rule id', () => {
    expect(sourceOf('layout.clearance.door')).toBe('layout');
    expect(categoryOf('layout.clearance.door')).toBe('clearance.door');
    expect(sourceOf('x')).toBe('x');
    expect(categoryOf('x')).toBe('x');
  });
  it('sorts worst severity first, then rule, then id', () => {
    expect(sortIssues(list).map((i) => i.id)).toEqual(['b', 'e', 'a', 'c', 'd']);
  });
  it('filters by severity, source and selection', () => {
    expect(filterIssues(list, { ...base, severities: { ...ALL_SEVERITIES, warning: false } }).map((i) => i.id)).toEqual(['b', 'c', 'd']);
    expect(filterIssues(list, { ...base, source: 'route' }).map((i) => i.id)).toEqual(['a', 'd']);
    expect(filterIssues(list, { ...base, source: 'layout' }).map((i) => i.id)).toEqual(['b', 'c', 'e']);
    expect(filterIssues(list, { ...base, onlySelection: true, selection: ['c1'] }).map((i) => i.id)).toEqual(['b', 'c']);
    expect(filterIssues(list, { ...base, onlySelection: true, selection: [] })).toEqual([]);
  });
  it('counts and groups', () => {
    expect(countBySeverity(list)).toEqual({ collision: 1, warning: 2, 'missing-info': 1, unverified: 1 });
    const g = groupBySeverity(list.filter((i) => i.severity !== 'collision'));
    expect(g.map((x) => [x.severity, x.count])).toEqual([['warning', 2], ['missing-info', 1], ['unverified', 1]]);
  });
  it('steps focus with clamping', () => {
    const s = sortIssues(list);
    expect(stepFocus(s, null, 1)).toBe('b');
    expect(stepFocus(s, null, -1)).toBe('d');
    expect(stepFocus(s, 'b', 1)).toBe('e');
    expect(stepFocus(s, 'd', 1)).toBe('d');
    expect(stepFocus(s, 'b', -1)).toBe('b');
    expect(stepFocus([], 'x', 1)).toBeNull();
  });
  it('unions and pads boxes', () => {
    const u = unionBox([{ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 5, minY: -5, maxX: 20, maxY: 8 }]);
    expect(u).toEqual({ minX: 0, minY: -5, maxX: 20, maxY: 10 });
    expect(unionBox([])).toBeNull();
    const p = padBox({ minX: 100, minY: 100, maxX: 100, maxY: 100 });
    expect(p.maxX - p.minX).toBe(3000);
    const q = padBox({ minX: 0, minY: 0, maxX: 10000, maxY: 4000 }, 0.25);
    expect(q.maxX - q.minX).toBe(15000);
    expect(q.maxY - q.minY).toBe(6000);
  });
});
