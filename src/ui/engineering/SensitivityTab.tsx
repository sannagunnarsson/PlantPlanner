import { useT } from '@/i18n';
import { SENSITIVITY_STEPS_PERCENT, type ComparisonResult } from '@/engineering/compare';
import type { SensitivityParameter } from '@/engineering/economics';
import { Tornado } from './charts';
import { MissingList, NoResults } from './common';
import { useFmt } from './fields';

const PARAMS: SensitivityParameter[] = ['fuelPrice', 'efficiency', 'demand'];

export function SensitivityTab({ result, altIndex }: { result: ComparisonResult; altIndex: (id: string) => number }) {
  const t = useT();
  const fmt = useFmt();
  const alts = result.alternatives;
  const withS = alts.filter((a) => a.sensitivity && a.sensitivity.length);
  if (!withS.length) return <NoResults result={result} hasAlternatives={alts.length > 0} />;
  const steps = [...SENSITIVITY_STEPS_PERCENT].sort((a, b) => a - b);
  const lo = steps[0]!;
  const hi = steps[steps.length - 1]!;
  const pct = (d: number) => `${d > 0 ? '+' : ''}${fmt(d, 0)} %`;

  return (
    <div className="pp-econ-results" data-testid="econ-sensitivity">
      <p className="pp-econ-caption">{t('econ.s.caption')}</p>
      <div className="pp-econ-sens-grid">
        {withS.map((a) => {
          const pts = a.sensitivity!;
          const at = (p: SensitivityParameter, d: number) => pts.find((x) => x.parameter === p && x.deltaPercent === d);
          const rows = PARAMS.filter((p) => pts.some((x) => x.parameter === p)).map((p) => ({
            label: t(`econ.s.p.${p}`), low: at(p, lo)?.lcohDeltaSekPerMWh ?? 0, high: at(p, hi)?.lcohDeltaSekPerMWh ?? 0, p,
          }));
          return (
            <section key={a.alternativeId} className="pp-econ-sec" aria-label={a.name}>
              <h3 className="pp-econ-h">{a.name}</h3>
              <Tornado
                title={t('econ.s.chartTitle', { name: a.name })} desc={t('econ.s.chartDesc')} rows={rows} unit={`Δ ${t('econ.unit.sekPerMWh')}`}
                colorIndex={altIndex(a.alternativeId)} lowLabel={pct(lo)} highLabel={pct(hi)}
              />
              <div className="pp-econ-tablewrap">
              <table className="pp-econ-table is-compact">
                <thead>
                  <tr>
                    <th scope="col">{t('econ.s.param')}</th>
                    {steps.map((d) => <th key={d} scope="col" className="is-num">{pct(d)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.p}>
                      <th scope="row">{r.label}</th>
                      {steps.map((d) => {
                        const x = at(r.p, d);
                        return (
                          <td key={d} className="is-num" title={x ? `${t('econ.s.npvDelta')}: ${fmt(x.npvCostDeltaSek)} ${t('econ.unit.sek')}` : undefined}>
                            {x ? `${x.lcohDeltaSekPerMWh > 0 ? '+' : ''}${fmt(x.lcohDeltaSekPerMWh, 1)}` : '–'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <p className="pp-econ-hint">{t('econ.s.unit')}</p>
            </section>
          );
        })}
      </div>
      {alts.filter((a) => !a.sensitivity?.length).map((a) => (
        <MissingList key={a.alternativeId} items={a.missing} altId={a.alternativeId} title={t('econ.missing.alt', { name: a.name })} />
      ))}
    </div>
  );
}
