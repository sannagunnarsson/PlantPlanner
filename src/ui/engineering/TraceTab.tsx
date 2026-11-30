import { useState } from 'react';
import { useT } from '@/i18n';
import type { ComparisonResult, ResolvedValue } from '@/engineering/compare';
import type { TraceStep } from '@/engineering/types';
import { MissingList } from './common';
import { SourceTag, useFmt } from './fields';
import { decimalsFor, tagFor, unitKey } from './model';

/** Show up to 3 significant decimals for small values, none for large ones. */
const traceDecimals = (v: number) => (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);

function TraceTable({ steps }: { steps: TraceStep[] }) {
  const t = useT();
  const fmt = useFmt();
  if (!steps.length) return null;
  return (
    <div className="pp-econ-tablewrap"><table className="pp-econ-table is-compact">
      <thead>
        <tr><th scope="col">{t('econ.t.step')}</th><th scope="col">{t('econ.t.formula')}</th><th scope="col" className="is-num">{t('econ.t.value')}</th><th scope="col" className="is-unit">{t('econ.col.unit')}</th></tr>
      </thead>
      <tbody>
        {steps.map((s, i) => (
          <tr key={`${s.label}-${i}`}>
            <th scope="row">{t(s.label)}</th>
            <td><code className="pp-econ-formula">{s.formula}</code></td>
            <td className="is-num">{Number.isFinite(s.value) ? fmt(s.value, traceDecimals(s.value)) : '–'}</td>
            <td className="is-unit">{t(unitKey(s.unit))}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

function ResolvedTable({ rows, testId }: { rows: ResolvedValue[]; testId?: string }) {
  const t = useT();
  const fmt = useFmt();
  return (
    <div className="pp-econ-tablewrap"><table className="pp-econ-table is-compact" data-testid={testId}>
      <thead><tr><th scope="col">{t('econ.col.input')}</th><th scope="col" className="is-num">{t('econ.t.value')}</th><th scope="col" className="is-unit">{t('econ.col.unit')}</th><th scope="col">{t('econ.t.source')}</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.labelKey}-${i}`}>
            <th scope="row">{t(r.labelKey)}</th>
            <td className="is-num">{r.value === null ? '–' : fmt(r.value, Math.min(2, decimalsFor(r.value)))}</td>
            <td className="is-unit">{t(unitKey(r.unit))}</td>
            <td>{r.source === 'definition' ? <SourceTag kind="unknown" fromDefinition /> : <SourceTag kind={r.field === 'residualValueSek' && r.source === 'unknown' ? 'assumed' : tagFor(r.source, r.value !== null)} />}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

const dedupe = (steps: TraceStep[]) => {
  const seen = new Set<string>();
  return steps.filter((s) => { const k = `${s.label}|${s.formula}|${s.value}`; if (seen.has(k)) return false; seen.add(k); return true; });
};

export function TraceTab({ result }: { result: ComparisonResult }) {
  const t = useT();
  const alts = result.alternatives;
  const [sel, setSel] = useState<string | null>(null);
  const cur = alts.find((a) => a.alternativeId === sel) ?? alts[0] ?? null;
  const econ = cur ? result.economics?.alternatives.find((a) => a.id === cur.alternativeId) : undefined;
  const limitations = [...new Set([
    ...result.limitations, ...(result.fuel?.limitations ?? []),
    ...(cur ? [...cur.limitations, ...(cur.energy?.limitations ?? []), ...(econ?.limitations ?? [])] : []),
  ])];

  return (
    <div className="pp-econ-results" data-testid="econ-trace">
      <p className="pp-econ-caption">{t('econ.t.caption')}</p>
      <MissingList items={result.missing} altId={null} title={t('econ.missing.project')} />
      {result.resolved.length > 0 && (
        <section className="pp-econ-sec">
          <h3 className="pp-econ-h">{t('econ.t.resolvedProject')}</h3>
          <ResolvedTable rows={result.resolved} />
        </section>
      )}
      {result.fuel && (
        <section className="pp-econ-sec">
          <h3 className="pp-econ-h">{t('econ.t.fuel')} <SourceTag kind={result.fuelSource === 'storage' ? 'storage' : result.fuelSource === 'fallback' ? 'estimate' : 'missing'} /></h3>
          <TraceTable steps={result.fuel.trace} />
        </section>
      )}
      {alts.length > 1 && (
        <div className="pp-seg" role="tablist" aria-label={t('econ.t.alt')}>
          {alts.map((a) => (
            <button key={a.alternativeId} type="button" role="tab" aria-selected={cur?.alternativeId === a.alternativeId} aria-pressed={cur?.alternativeId === a.alternativeId} onClick={() => setSel(a.alternativeId)}>{a.name}</button>
          ))}
        </div>
      )}
      {cur && (
        <>
          <MissingList items={cur.missing} altId={cur.alternativeId} title={t('econ.missing.alt', { name: cur.name })} />
          <section className="pp-econ-sec">
            <h3 className="pp-econ-h">{t('econ.t.resolved')}{cur.boilerName ? ` – ${cur.boilerName}` : ''}</h3>
            {cur.resolved.length ? <ResolvedTable rows={cur.resolved} testId="econ-resolved" />
              : <p className="pp-econ-hint">{t('econ.t.noResolved')}</p>}
          </section>
          <section className="pp-econ-sec">
            <h3 className="pp-econ-h">{t('econ.t.steps')}</h3>
            {cur.trace.length || cur.energy || econ
              ? <TraceTable steps={dedupe([...cur.trace, ...(cur.energy?.trace ?? []), ...(econ?.trace ?? [])])} />
              : <p className="pp-econ-hint">{t('econ.t.noSteps')}</p>}
          </section>
        </>
      )}
      <section className="pp-econ-sec">
        <h3 className="pp-econ-h">{t('econ.t.limitations')}</h3>
        <ul className="pp-econ-lim" data-testid="econ-limitations">
          <li>{t('econ.t.limEstimate')}</li>
          {limitations.map((k) => <li key={k}>{t(k)}</li>)}
        </ul>
      </section>
    </div>
  );
}
