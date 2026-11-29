import { useEffect, useRef } from 'react';
import { Crosshair } from 'lucide-react';
import { useT } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import type { Issue, IssueSeverity } from '@/analysis/types';
import type { Project } from '@/domain/schema';
import { elementBounds } from '@/render2d/shapes';
import { SEV_ICON } from './props/RouteProps';
import { SEVERITY_ORDER, categoryOf, countBySeverity, stepFocus, type IssueSource } from './issues/issueModel';
import { useIssueStore } from './issues/issueStore';
import { useFilteredIssues, useIssues } from './issues/useIssues';
import { zoomToBox, zoomToIssue } from './issues/issueZoom';

export { useIssues };

const SOURCES: IssueSource[] = ['all', 'layout', 'route'];

const elName = (project: Project, id: string, t: (k: string) => string): string => {
  const el = project.elements[id];
  return el ? el.name || `${t(`shell.type.${el.type}`)} ${id.split('_').pop()}` : id;
};

/** Issue inspector: filters, grouped-by-severity list, focus/zoom/select. */
export function IssuesTab() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const select = useUiStore((s) => s.select);
  const all = useIssues();
  const shown = useFilteredIssues();
  const counts = countBySeverity(all);
  const st = useIssueStore();
  const listRef = useRef<HTMLUListElement>(null);

  // Drop a stale focus (issue resolved or filtered out).
  useEffect(() => {
    if (st.focusedIssueId && !shown.some((i) => i.id === st.focusedIssueId)) st.setFocused(null);
  }, [shown, st]);

  if (!project) return <div className="pp-scroll"><div className="pp-empty">{t('shell.noProject')}</div></div>;

  const focus = (i: Issue, zoom: boolean) => {
    st.setFocused(i.id);
    select(i.elementIds.filter((id) => project.elements[id]));
    if (zoom) zoomToIssue(project, i);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (dir) {
      e.preventDefault();
      e.stopPropagation();
      const id = stepFocus(shown, st.focusedIssueId, dir);
      const i = shown.find((x) => x.id === id);
      if (i) {
        focus(i, false);
        listRef.current?.querySelector(`[data-issue-id="${CSS.escape(i.id)}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      const i = shown.find((x) => x.id === st.focusedIssueId);
      if (i) { e.preventDefault(); e.stopPropagation(); zoomToIssue(project, i); }
    }
  };
  const sevLabel = (s: IssueSeverity) => t(`route.props.sev.${s}`);
  const catLabel = (ruleId: string) => {
    const key = `insp.cat.${categoryOf(ruleId)}`;
    const v = t(key);
    return v === key ? categoryOf(ruleId) : v;
  };

  return (
    <div className="pp-insp">
      <div className="pp-insp-head" role="toolbar" aria-label={t('insp.filters')}>
        <div className="pp-insp-group">
          {SEVERITY_ORDER.map((s) => (
            <button
              key={s} type="button" className="pp-insp-chip" aria-pressed={st.severities[s]} data-testid={`insp-sev-${s}`}
              title={`${sevLabel(s)}: ${t(st.severities[s] ? 'insp.hide' : 'insp.show')}`}
              onClick={() => st.toggleSeverity(s)}
            >
              {SEV_ICON[s]}<span className="pp-insp-n" data-testid={`insp-count-${s}`}>{counts[s]}</span>
            </button>
          ))}
        </div>
        <div className="pp-seg" role="group" aria-label={t('insp.source')}>
          {SOURCES.map((s) => (
            <button key={s} type="button" aria-pressed={st.source === s} data-testid={`insp-src-${s}`} onClick={() => st.setSource(s)}>{t(`insp.source.${s}`)}</button>
          ))}
        </div>
        <label className="pp-insp-check"><input type="checkbox" checked={st.onlySelection} onChange={(e) => st.setOnlySelection(e.target.checked)} data-testid="insp-only-selection" />{t('insp.onlySelection')}</label>
        <label className="pp-insp-check"><input type="checkbox" checked={st.showMarkers} onChange={(e) => st.setShowMarkers(e.target.checked)} data-testid="insp-markers" />{t('insp.markers')}</label>
        <span className="pp-insp-scope" title={t('insp.scope')}>{t('insp.scopeShort')}</span>
      </div>
      <div className="pp-scroll">
        {all.length === 0 ? (
          <div className="pp-empty" data-testid="insp-empty">{t('insp.none')}</div>
        ) : shown.length === 0 ? (
          <div className="pp-empty" data-testid="insp-nomatch">{t('insp.noMatch')}</div>
        ) : (
          <ul
            ref={listRef} className="pp-insp-list" data-testid="issues-list" role="listbox" tabIndex={0} aria-label={t('shell.bottom.issues')}
            aria-activedescendant={st.focusedIssueId ? `issue-${st.focusedIssueId}` : undefined} onKeyDown={onKeyDown}
          >
            {shown.map((i) => (
              <li
                key={i.id} id={`issue-${i.id}`} data-issue-id={i.id} role="option" aria-selected={st.focusedIssueId === i.id}
                className={`pp-insp-row${st.focusedIssueId === i.id ? ' is-focused' : ''}`}
                onClick={() => { focus(i, true); listRef.current?.focus({ preventScroll: true }); }}
              >
                <span className="pp-insp-sev" role="img" aria-label={sevLabel(i.severity)} title={sevLabel(i.severity)}>{SEV_ICON[i.severity]}</span>
                <span className="pp-insp-msg">{t(i.messageKey, i.messageVars)}</span>
                <span className="pp-insp-cat">{catLabel(i.ruleId)}</span>
                <span className="pp-insp-els">
                  {i.elementIds.filter((id) => project.elements[id]).map((id) => (
                    <button
                      key={id} type="button" className="pp-insp-el" title={t('insp.zoomElement')} data-testid="insp-el"
                      onClick={(e) => {
                        e.stopPropagation();
                        st.setFocused(i.id);
                        select([id]);
                        const b = elementBounds(project.elements[id]!, project);
                        if (b) zoomToBox(b);
                      }}
                    >{elName(project, id, t)}</button>
                  ))}
                  {!i.elementIds.some((id) => project.elements[id]) && i.at && <Crosshair size={11} aria-label={t('insp.atPoint')} />}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="pp-empty pp-insp-note">{t('insp.scope')}</div>
      </div>
    </div>
  );
}
