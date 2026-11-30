import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { updateEngineeringInputs } from '@/commands/engineering';
import type { ComparisonResult } from '@/engineering/compare';
import type { AlternativeResult } from '@/engineering/economics';
import type { EngineeringInputs } from '@/engineering/inputs';
import { LineChart, altColor } from './charts';
import { cumulativeDiscounted } from './chartMath';
import { MissingCell, MissingList, NoResults } from './common';
import { useFmt } from './fields';

export function EconomyTab({ result, inputs, altIndex }: { result: ComparisonResult; inputs: EngineeringInputs; altIndex: (id: string) => number }) {
  const t = useT();
  const fmt = useFmt();
  const alts = result.alternatives;
  const econ = result.economics;
  if (!econ || !econ.alternatives.length) return <NoResults result={result} hasAlternatives={alts.length > 0} />;
  const byId = new Map(econ.alternatives.map((a) => [a.id, a]));
  const baseline = inputs.economics.baselineAlternativeId;

  const years = (v: number | null, a: AlternativeResult) => {
    if (!baseline) return <span className="pp-econ-na">{t('econ.x.noBaseline')}</span>;
    if (a.id === baseline) return <span className="pp-econ-na">{t('econ.x.isBaseline')}</span>;
    const base = econ.alternatives.find((b) => b.id === baseline);
    if (base && a.capexSek <= base.capexSek) return <span className="pp-econ-na">{t('econ.x.noExtraCapex')}</span>;
    if (v === null) return t('econ.x.never');
    return fmt(v, 1);
  };
  type Row = { label: string; unit: string; cell: (a: AlternativeResult) => React.ReactNode };
  const money = (v: number) => (Number.isFinite(v) ? fmt(v, 0) : <MissingCell />);
  const rows: Row[] = [
    { label: t('eng.label.capex'), unit: 'econ.unit.sek', cell: (a) => money(a.capexSek) },
    { label: t('econ.x.opex1'), unit: 'econ.unit.sekYear', cell: (a) => money(a.year1OpexSek) },
    { label: t('econ.x.npv'), unit: 'econ.unit.sek', cell: (a) => money(a.npvCostSek) },
    { label: t('econ.x.annuity'), unit: 'econ.unit.sekYear', cell: (a) => money(a.annuitySekPerYear) },
    { label: t('eng.label.lcoh'), unit: 'econ.unit.sekPerMWh', cell: (a) => money(a.lcohSekPerMWh) },
    { label: t('eng.label.paybackSimple'), unit: 'econ.unit.years', cell: (a) => years(a.simplePaybackYears, a) },
    { label: t('eng.label.paybackDiscounted'), unit: 'econ.unit.years', cell: (a) => years(a.discountedPaybackYears, a) },
  ];
  const series = econ.alternatives.map((a) => {
    const c = cumulativeDiscounted(a.cashflow);
    return { id: a.id, name: a.name, colorIndex: altIndex(a.id), xs: c.map((p) => p.year), values: c.map((p) => p.value) };
  });

  return (
    <div className="pp-econ-results" data-testid="econ-economy">
      <p className="pp-econ-caption">{t('econ.x.caption')}</p>
      <div className="pp-econ-chartbar">
        <label className="pp-econ-inline">
          {t('econ.x.baseline')}
          <select
            className="pp-econ-sel" value={baseline ?? ''} aria-label={t('econ.x.baseline')} data-testid="econ-baseline"
            onChange={(e) => {
              const v = e.target.value || null;
              useProjectStore.getState().execute(updateEngineeringInputs((cur) => ({ ...cur, economics: { ...cur.economics, baselineAlternativeId: v } })));
            }}
          >
            <option value="">{t('econ.x.none')}</option>
            {alts.map((a) => <option key={a.alternativeId} value={a.alternativeId}>{a.name}</option>)}
          </select>
        </label>
        {baseline && !byId.has(baseline) && <span className="pp-econ-warn">{t('econ.x.baselineNoResult')}</span>}
      </div>
      <div className="pp-econ-tablewrap">
        <table className="pp-econ-table" data-testid="econ-economy-table">
          <thead>
            <tr>
              <th scope="col">{t('econ.col.metric')}</th>
              <th scope="col" className="is-unit">{t('econ.col.unit')}</th>
              {alts.map((a) => <th key={a.alternativeId} scope="col"><span className="pp-econ-swatch" style={{ background: altColor(altIndex(a.alternativeId)) }} />{a.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="is-unit">{t(r.unit)}</td>
                {alts.map((a) => {
                  const er = byId.get(a.alternativeId);
                  return <td key={a.alternativeId} className="is-num">{er ? r.cell(er) : <MissingCell />}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {alts.filter((a) => !byId.has(a.alternativeId)).map((a) => (
        <MissingList key={a.alternativeId} items={a.missing} altId={a.alternativeId} title={t('econ.missing.alt', { name: a.name })} />
      ))}
      <h3 className="pp-econ-h">{t('econ.x.cumTitle')}</h3>
      <LineChart title={t('econ.x.cumTitle')} desc={t('econ.x.cumDesc')} series={series} xLabel={t('econ.x.year')} unit={t('econ.unit.sek')} />
      <h3 className="pp-econ-h">{t('econ.x.cashflow')}</h3>
      {econ.alternatives.map((a) => <Cashflow key={a.id} a={a} />)}
    </div>
  );
}

function Cashflow({ a }: { a: AlternativeResult }) {
  const t = useT();
  const fmt = useFmt();
  const [open, setOpen] = useState(false);
  return (
    <div className="pp-econ-collapse">
      <button type="button" className="pp-econ-collapse-h" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid={`econ-cf-${a.id}`}>
        {open ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
        {a.name}
        <span className="pp-muted">{t('econ.x.years', { n: a.cashflow.length - 1 })}</span>
      </button>
      {open && (
        <div className="pp-econ-tablewrap">
          <table className="pp-econ-table is-compact">
            <thead>
              <tr>
                {[t('econ.x.year'), ...['capex', 'fuel', 'el', 'maint', 'residual', 'net'].map((k) => `${t(`econ.cf.${k}`)} (${t('econ.unit.sek')})`), t('econ.cf.df'), `${t('econ.cf.disc')} (${t('econ.unit.sek')})`]
                  .map((h, i) => <th key={h} scope="col" className={i ? 'is-num' : undefined}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {a.cashflow.map((r) => (
                <tr key={r.year}>
                  <th scope="row">{r.year}</th>
                  <td className="is-num">{fmt(r.capexSek)}</td>
                  <td className="is-num">{fmt(r.fuelSek)}</td>
                  <td className="is-num">{fmt(r.electricitySek)}</td>
                  <td className="is-num">{fmt(r.maintenanceSek)}</td>
                  <td className="is-num">{r.residualSek ? fmt(-r.residualSek) : fmt(0)}</td>
                  <td className="is-num">{fmt(r.netCostSek)}</td>
                  <td className="is-num">{fmt(r.discountFactor, 3)}</td>
                  <td className="is-num">{fmt(r.discountedNetCostSek)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
