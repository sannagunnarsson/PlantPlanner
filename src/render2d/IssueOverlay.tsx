import type { IssueSeverity } from '@/analysis/types';
import type { Project, Vec2 } from '@/domain/schema';
import { useIssueStore } from '@/ui/issues/issueStore';
import { useFilteredIssues } from '@/ui/issues/useIssues';
import { issueBounds } from '@/ui/issues/issueZoom';
import { elementBounds } from './shapes';

const COLOR: Record<IssueSeverity, string> = {
  collision: 'var(--color-danger)',
  warning: 'var(--color-warn)',
  'missing-info': 'var(--color-ink-2)',
  unverified: 'var(--color-accent)',
};

function Marker({ at, sev, px, focused }: { at: Vec2; sev: IssueSeverity; px: number; focused: boolean }) {
  const c = COLOR[sev];
  const r = (focused ? 8 : 6) * px;
  const w = 1.5 * px;
  const halo = { stroke: 'var(--color-paper)', strokeWidth: 3 * px, fill: 'none' } as const;
  return (
    <g transform={`translate(${at.x} ${at.y})`}>
      {focused && <circle r={r + 4 * px} fill="none" stroke={c} strokeWidth={w} strokeDasharray={`${3 * px} ${2 * px}`} />}
      {sev === 'collision' && (
        <>
          <circle r={r} fill={c} stroke="var(--color-paper)" strokeWidth={w} />
          <path d={`M ${-r * 0.45} ${-r * 0.45} L ${r * 0.45} ${r * 0.45} M ${-r * 0.45} ${r * 0.45} L ${r * 0.45} ${-r * 0.45}`} stroke="var(--color-paper)" strokeWidth={w} />
        </>
      )}
      {sev === 'warning' && (
        <>
          <path d={`M 0 ${r * 1.1} L ${r * 1.1} ${-r * 0.8} L ${-r * 1.1} ${-r * 0.8} Z`} fill={c} stroke="var(--color-paper)" strokeWidth={w} strokeLinejoin="round" />
          <path d={`M 0 ${r * 0.55} L 0 ${-r * 0.1}`} stroke="var(--color-paper)" strokeWidth={w} />
        </>
      )}
      {sev === 'missing-info' && (
        <>
          <circle r={r} {...halo} />
          <circle r={r} fill="var(--color-paper)" stroke={c} strokeWidth={1.5 * w} strokeDasharray={`${2.5 * px} ${2 * px}`} />
          <circle r={1.3 * px} fill={c} />
        </>
      )}
      {sev === 'unverified' && (
        <>
          <rect x={-r * 0.8} y={-r * 0.8} width={r * 1.6} height={r * 1.6} fill="var(--color-paper)" stroke={c} strokeWidth={1.5 * w} transform="rotate(45)" />
          <circle r={1.3 * px} fill={c} />
        </>
      )}
    </g>
  );
}

/**
 * Problem markers (at each listed issue) and the outline of the focused issue's elements.
 * Render inside the viewport's world <g> (Y-up); `scale` = px per mm so glyphs stay a constant size on screen.
 */
export function IssueOverlay({ project, scale }: { project: Project; scale: number }) {
  const show = useIssueStore((s) => s.showMarkers);
  const focusedId = useIssueStore((s) => s.focusedIssueId);
  const issues = useFilteredIssues();
  if (!show) return null;
  const px = 1 / (scale || 1);
  const focused = issues.find((i) => i.id === focusedId);
  const marks = issues.map((i) => {
    const b = issueBounds(project, i);
    const at = i.at ?? (b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : null);
    return at ? { i, at } : null;
  }).filter((m): m is NonNullable<typeof m> => !!m);
  // Focused marker last so it sits on top.
  marks.sort((a, b) => Number(a.i.id === focusedId) - Number(b.i.id === focusedId));
  return (
    <g data-testid="issue-overlay" style={{ pointerEvents: 'none' }}>
      {focused && focused.elementIds.map((id) => {
        const el = project.elements[id];
        const b = el && elementBounds(el, project);
        if (!b) return null;
        const m = 4 * px;
        const c = COLOR[focused.severity];
        return (
          <rect key={id} data-testid="issue-focus-outline" x={b.minX - m} y={b.minY - m} width={b.maxX - b.minX + 2 * m} height={b.maxY - b.minY + 2 * m}
            fill={c} fillOpacity={0.08} stroke={c} strokeWidth={2 * px} strokeDasharray={`${6 * px} ${3 * px}`} />
        );
      })}
      {marks.map(({ i, at }) => (
        <g key={i.id} data-testid="issue-marker" data-severity={i.severity}>
          <Marker at={at} sev={i.severity} px={px} focused={i.id === focusedId} />
        </g>
      ))}
    </g>
  );
}
