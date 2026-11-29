/**
 * Property sections for a selected route: network, diameter, connections, metrics, per-segment
 * table, geometric check issues and the editable point table. Hook-up (PropertyGrid, case 'route'):
 *   geometry = <RouteProps project={project} el={el} />;
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, CircleHelp, CircleX, Info, TriangleAlert } from 'lucide-react';
import type { NetworkKind, Project, RouteElement, Vec3 } from '@/domain/schema';
import type { IssueSeverity } from '@/analysis/types';
import { formatNumber, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, updateElement } from '@/commands/elements';
import { findWorldPort } from '@/networks/ports';
import { checkRoute, routeMetrics } from '@/networks/routes';

const NETWORKS: NetworkKind[] = ['fuel', 'water-supply', 'water-return', 'ventilation', 'flue-gas', 'electrical', 'custom'];
export const SEV_ICON: Record<IssueSeverity, ReactNode> = {
  collision: <CircleX size={13} style={{ color: 'var(--color-danger)' }} />,
  warning: <TriangleAlert size={13} style={{ color: 'var(--color-warn)' }} />,
  'missing-info': <CircleHelp size={13} style={{ color: 'var(--color-ink-2)' }} />,
  unverified: <Info size={13} style={{ color: 'var(--color-accent)' }} />,
};

const cell = { padding: '2px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;
const head = { ...cell, color: 'var(--color-ink-2)', fontWeight: 500, borderBottom: '1px solid var(--color-rule)' } as const;

function Section({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="pp-grid-group">
      <div className="pp-row" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!open); } }}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="pp-label">{title}</span>
      </div>
      {open && <div>{children}</div>}
    </div>
  );
}

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="pp-prop" data-testid={testId}>
      <div className="pp-prop-label" title={label}>{label}</div>
      <div className="pp-prop-val">{children}</div>
    </div>
  );
}

/** Numeric cell: commits on Enter/blur, Esc reverts. */
function NumCell({ value, label, onCommit, disabled, min }: { value: number; label: string; onCommit: (v: number) => void; disabled?: boolean; min?: number }) {
  const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]);
  const commit = () => {
    const n = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (!text.trim() || !isFinite(n) || (min !== undefined && n < min)) { setText(fmt(value)); return; }
    if (fmt(n) !== fmt(value)) onCommit(n); else setText(fmt(value));
  };
  return (
    <input
      className="pp-input is-num" inputMode="decimal" aria-label={label} value={text} disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') { e.stopPropagation(); setText(fmt(value)); e.currentTarget.blur(); }
      }}
    />
  );
}

export function RouteProps({ project, el }: { project: Project; el: RouteElement }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const execute = useProjectStore((s) => s.execute);
  const editable = isEditable(project, el);
  const f = (n: number, d = 0) => formatNumber(lang, n, d);
  const metrics = useMemo(() => routeMetrics(el), [el]);
  const issues = useMemo(() => checkRoute(project, el), [project, el]);
  const set = (patch: Partial<RouteElement>) => execute(updateElement(el.id, patch as Partial<RouteElement>));

  const portText = (ref: RouteElement['fromPort']): string => {
    if (!ref) return t('route.props.none');
    const owner = project.elements[ref.elementId];
    const port = findWorldPort(project, ref);
    const ownerName = owner ? owner.name || (owner.type === 'component' ? project.componentDefinitions[owner.definitionId]?.name ?? '' : '') : ref.elementId;
    const name = `${ownerName ? ownerName + ' – ' : ''}${port?.name ?? ref.portId}`;
    return port ? name : t('route.props.portMissing', { port: name });
  };

  const setPoint = (i: number, patch: Partial<Vec3>) => set({ points: el.points.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const maxIncl = metrics.segments.reduce((m, s) => Math.max(m, Math.abs(s.inclinationDeg)), 0);
  const sign = (n: number, d = 0) => (n > 0 ? '+' : '') + f(n, d);

  return (
    <>
      <Row label={t('shell.f.network')}>
        <select className="pp-input" aria-label={t('shell.f.network')} value={el.network} disabled={!editable} onChange={(e) => set({ network: e.target.value as NetworkKind })}>
          {NETWORKS.map((n) => <option key={n} value={n}>{t(`shell.network.${n}`)}</option>)}
        </select>
      </Row>
      <Row label={t('shell.f.diameter')}>
        <NumCell value={el.diameterMm} label={t('shell.f.diameter')} min={1} disabled={!editable} onCommit={(v) => set({ diameterMm: v })} />
        <span className="pp-unit">mm</span>
      </Row>

      <Section title={t('route.props.connections')}>
        <Row label={t('route.props.from')} testId="route-from"><span className="pp-ro">{portText(el.fromPort)}</span></Row>
        <Row label={t('route.props.to')} testId="route-to"><span className="pp-ro">{portText(el.toPort)}</span></Row>
      </Section>

      <Section title={t('route.props.metrics')}>
        <Row label={t('route.props.totalLength')} testId="route-total-length"><span className="pp-ro">{f(metrics.totalLengthMm / 1000, 2)} m</span></Row>
        <Row label={t('route.props.planLength')} testId="route-plan-length"><span className="pp-ro">{f(metrics.totalPlanLengthMm / 1000, 2)} m</span></Row>
        <Row label={t('route.props.elevDiff')} testId="route-elev-diff"><span className="pp-ro">{sign(metrics.elevationDifferenceMm)} mm</span></Row>
        <Row label={t('route.props.bends')} testId="route-bends">
          <span className="pp-ro" title={metrics.bends.map((b) => `${f(b.angleDeg, 0)}°`).join(', ')}>
            {metrics.bends.length === 0 ? t('route.props.noBends') : `${metrics.bends.length}: ${metrics.bends.map((b) => `${f(b.angleDeg, 0)}°`).join(', ')}`}
          </span>
        </Row>
        <Row label={t('route.props.maxIncl')} testId="route-max-incl"><span className="pp-ro">{f(maxIncl, 1)}°</span></Row>
      </Section>

      <Section title={t('route.props.segments')} defaultOpen={metrics.segments.length <= 6}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-xs)' }} data-testid="route-segments">
          <thead>
            <tr><th style={head}>#</th><th style={head}>{t('route.props.segLength')} (mm)</th><th style={head}>{t('route.props.segRise')} (mm)</th><th style={head}>{t('route.props.segIncl')}</th></tr>
          </thead>
          <tbody>
            {metrics.segments.map((s) => (
              <tr key={s.index}>
                <td style={cell}>{s.index + 1}</td>
                <td style={cell}>{f(s.lengthMm)}</td>
                <td style={cell}>{sign(s.riseMm)}</td>
                <td style={cell}>{f(s.inclinationDeg, 1)}°</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title={`${t('route.props.checks')} (${issues.length})`}>
        {issues.length === 0 ? (
          <div className="pp-empty" style={{ padding: '4px 8px' }}>{t('route.props.noIssues')}</div>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: '2px 0' }} data-testid="route-issues">
            {issues.map((i) => (
              <li key={i.id} style={{ display: 'flex', gap: 6, padding: '3px 8px', alignItems: 'flex-start' }} title={t(`route.props.sev.${i.severity}`)}>
                <span style={{ flex: 'none', paddingTop: 1 }} aria-label={t(`route.props.sev.${i.severity}`)}>{SEV_ICON[i.severity]}</span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t(i.messageKey, i.messageVars)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="pp-empty" style={{ padding: '4px 8px 6px', fontSize: 'var(--text-xs)' }} data-testid="route-geom-note">{t('route.props.note')}</div>
      </Section>

      <Section title={t('route.props.points')} defaultOpen={el.points.length <= 8}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-xs)' }} data-testid="route-points">
          <thead>
            <tr><th style={head}>#</th><th style={head}>x</th><th style={head}>y</th><th style={head}>z</th></tr>
          </thead>
          <tbody>
            {el.points.map((p, i) => (
              <tr key={i}>
                <td style={cell}>{i + 1}</td>
                {(['x', 'y', 'z'] as const).map((k) => (
                  <td key={k} style={{ padding: 0, background: 'var(--color-paper)', borderLeft: '1px solid var(--color-rule)' }}>
                    <NumCell value={p[k]} label={`${t('route.props.point', { n: i + 1 })} ${k}`} disabled={!editable} onCommit={(v) => setPoint(i, { [k]: v })} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}
