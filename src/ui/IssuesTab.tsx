import { useMemo } from 'react';
import { useT } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { checkAllRoutes } from '@/networks/routes';
import type { IssueSeverity } from '@/analysis/types';
import { SEV_ICON } from './props/RouteProps';

const ORDER: IssueSeverity[] = ['collision', 'warning', 'missing-info', 'unverified'];

/** Issues for the active alternative. M3 runs the geometric route checks; layout rules follow in M4. */
export function useIssues() {
  const project = useProjectStore((s) => s.project);
  return useMemo(
    () => (project ? checkAllRoutes(project).filter((i) => i.ruleId !== 'route.feasibility-unverified').sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity)) : []),
    [project],
  );
}

export function IssuesTab() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const select = useUiStore((s) => s.select);
  const setCamera = useUiStore((s) => s.setCamera);
  const issues = useIssues();
  if (!project) return <div className="pp-scroll"><div className="pp-empty">{t('shell.noProject')}</div></div>;
  return (
    <div className="pp-scroll">
      {issues.length === 0 ? (
        <div className="pp-empty">{t('shell.issues.none')}</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: '2px 0' }} data-testid="issues-list">
          {issues.map((i) => (
            <li key={i.id}>
              <button
                type="button" className="pp-row" style={{ width: '100%', gap: 6, textAlign: 'left', alignItems: 'flex-start', paddingLeft: 8 }}
                title={t(`route.props.sev.${i.severity}`)}
                onClick={() => {
                  const ids = i.elementIds.filter((id) => project.elements[id]);
                  select(ids);
                  if (i.at) setCamera({ center: i.at });
                }}
              >
                <span style={{ flex: 'none', paddingTop: 1 }} aria-label={t(`route.props.sev.${i.severity}`)}>{SEV_ICON[i.severity]}</span>
                <span className="pp-label" style={{ whiteSpace: 'normal' }}>{t(i.messageKey, i.messageVars)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pp-empty" style={{ fontSize: 'var(--text-xs)' }}>{t('shell.issues.scope')}</div>
    </div>
  );
}
