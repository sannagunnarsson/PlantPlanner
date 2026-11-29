import { useMemo } from 'react';
import { analyzeAll } from '@/analysis';
import type { Issue } from '@/analysis/types';
import type { Project } from '@/domain/schema';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { filterIssues, sortIssues } from './issueModel';
import { useIssueStore } from './issueStore';

const cache = new WeakMap<Project, Issue[]>();

/** Visible issues for the active alternative (analysis result memoised per project object, shared by all consumers). */
export function issuesFor(project: Project | null): Issue[] {
  if (!project) return [];
  let r = cache.get(project);
  if (!r) {
    // The feasibility note is a per-route property, not a list entry.
    r = sortIssues(analyzeAll(project).filter((i) => i.ruleId !== 'route.feasibility-unverified'));
    cache.set(project, r);
  }
  return r;
}

/** Unfiltered visible list (the count in the bottom-panel tab). */
export function useIssues(): Issue[] {
  const project = useProjectStore((s) => s.project);
  return useMemo(() => issuesFor(project), [project]);
}

/** The list as currently filtered in the inspector (also drives the 2D markers). */
export function useFilteredIssues(): Issue[] {
  const all = useIssues();
  const severities = useIssueStore((s) => s.severities);
  const source = useIssueStore((s) => s.source);
  const onlySelection = useIssueStore((s) => s.onlySelection);
  const selection = useUiStore((s) => s.selection);
  return useMemo(() => filterIssues(all, { severities, source, onlySelection, selection }), [all, severities, source, onlySelection, selection]);
}
