import { useState } from 'react';
import { useT } from '@/i18n';
import type { AlternativeComparison, ComparisonResult } from '@/engineering/compare';
import { GroupedBarChart, altColor } from './charts';
import { MissingCell, MissingList, NoResults } from './common';
import { useFmt } from './fields';

type Metric = { label: string; unit: string; get: (a: AlternativeComparison) => number | null | undefined; d: number };

export function EnergyTab({ result, altIndex }: { result: ComparisonResult; altIndex: (id: string) => number }) {
  const t = useT();
  const fmt = useFmt();
  const [mode, setMode] = useState<'fuel' | 'heat'>('fuel');
  const [showMonthly, setShowMonthly] = useState(false);
  const alts = result.alternatives;
  const withE = alts.filter((a) => a.energy);
  if (!withE.length) return <NoResults result={result} hasAlternatives={alts.length > 0} />;

  const metrics: Metric[] = [
    { label: t('econ.e.useful'), unit: 'MWh', get: (a) => a.energy?.annualUsefulOutputMWh, d: 1 },
    { label: t('econ.e.fuel'), unit: 'MWh', get: (a) => a.energy?.annualFuelEnergyMWh, d: 1 },
    { label: t('econ.e.fuelMass'), unit: 't', get: (a) => (a.energy ? a.energy.annualFuelMassKg / 1000 : null), d: 1 },
    { label: t('econ.e.fuelVolume'), unit: 'm³', get: (a) => a.energy?.annualFuelVolumeM3Loose, d: 0 },
    { label: t('econ.e.fullLoad'), unit: 'h', get: (a) => a.energy?.fullLoadHoursH, d: 0 },
    { label: t('econ.e.opHours'), unit: 'h', get: (a) => a.energy?.estimatedOperatingHoursH, d: 0 },
    { label: t('econ.e.electricity'), unit: 'MWh', get: (a) => (a.energy ? a.energy.annualElectricityKWh / 1000 : null), d: 1 },
    { label: t('econ.e.unmet'), unit: 'MWh', get: (a) => a.energy?.annualUnmetDemandMWh, d: 1 },
    { label: t('econ.e.autNominal'), unit: 'h', get: (a) => a.storage?.autonomyAtNominalH, d: 0 },
    { label: t('econ.e.autAverage'), unit: 'h', get: (a) => a.storage?.autonomyAtAverageH, d: 0 },
  ];
  const months = Array.from({ length: 12 }, (_, i) => t(`econ.monthShort.${i + 1}`));
  const series = withE.map((a) => ({
    id: a.alternativeId, name: a.name, colorIndex: altIndex(a.alternativeId),
    values: a.energy!.monthly.map((m) => (mode === 'fuel' ? m.fuelEnergyInputMWh : m.usefulOutputMWh)),
  }));
  const ref = mode === 'heat' ? { name: t('econ.e.required'), values: withE[0]!.energy!.monthly.map((m) => m.requiredBoilerOutputMWh) } : undefined;

  return (
    <div className="pp-econ-results" data-testid="econ-energy">
      <p className="pp-econ-caption">{t('econ.e.caption')}</p>
      {withE.filter((a) => a.energy!.nominalBelowPeak).map((a) => {
        const nominal = a.resolved.find((r) => r.field === 'nominalPowerKw')?.value;
        return (
          <p key={a.alternativeId} className="pp-econ-warn" data-testid="econ-undersized">
            {t('econ.e.undersized', { alt: a.name, nominal: nominal != null ? fmt(nominal, 0) : '?', peak: fmt(a.energy!.peakWithLossesKw, 0) })}
          </p>
        );
      })}
      <div className="pp-econ-tablewrap">
        <table className="pp-econ-table" data-testid="econ-energy-table">
          <thead>
            <tr>
              <th scope="col">{t('econ.col.metric')}</th>
              <th scope="col" className="is-unit">{t('econ.col.unit')}</th>
              {alts.map((a) => <th key={a.alternativeId} scope="col"><span className="pp-econ-swatch" style={{ background: altColor(altIndex(a.alternativeId)) }} />{a.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.label}>
                <th scope="row">{m.label}</th>
                <td className="is-unit">{m.unit}</td>
                {alts.map((a) => {
                  const v = m.get(a);
                  return <td key={a.alternativeId} className="is-num">{v === null || v === undefined || !Number.isFinite(v) ? <MissingCell /> : fmt(v, m.d)}</td>;
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">{t('econ.e.boiler')}</th>
              <td className="is-unit" />
              {alts.map((a) => <td key={a.alternativeId}>{a.boilerName ?? <MissingCell />}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
      {alts.filter((a) => !a.energy).map((a) => (
        <MissingList key={a.alternativeId} items={a.missing} altId={a.alternativeId} title={t('econ.missing.alt', { name: a.name })} />
      ))}
      {withE.some((a) => a.energy!.annualUnmetDemandMWh > 1e-9) && <p className="pp-econ-warn">{t('econ.e.unmetWarn')}</p>}

      <div className="pp-econ-chartbar">
        <h3 className="pp-econ-h">{t('econ.e.monthlyTitle')}</h3>
        <div className="pp-seg" role="group" aria-label={t('econ.e.monthlyTitle')}>
          <button type="button" aria-pressed={mode === 'fuel'} onClick={() => setMode('fuel')}>{t('econ.e.modeFuel')}</button>
          <button type="button" aria-pressed={mode === 'heat'} onClick={() => setMode('heat')}>{t('econ.e.modeHeat')}</button>
        </div>
        <button type="button" className="pp-btn pp-bordered" aria-pressed={showMonthly} onClick={() => setShowMonthly((v) => !v)} data-testid="econ-monthly-toggle">{t('econ.e.monthlyTable')}</button>
      </div>
      <GroupedBarChart
        title={t(mode === 'fuel' ? 'econ.e.chartFuel' : 'econ.e.chartHeat')}
        desc={t('econ.e.chartDesc')}
        categories={months} series={series} unit="MWh" reference={ref}
      />
      {showMonthly && (
        <div className="pp-econ-tablewrap">
          <table className="pp-econ-table is-compact" data-testid="econ-monthly-table">
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>{t('econ.col.month')}</th>
                {withE.map((a) => <th key={a.alternativeId} scope="colgroup" colSpan={5} className="is-group">{a.name}</th>)}
              </tr>
              <tr>
                {withE.map((a) => (
                  <ColHeads key={a.alternativeId} heads={[`${t('econ.m.required')} (MWh)`, `${t('econ.m.useful')} (MWh)`, `${t('econ.m.fuel')} (MWh)`, `${t('econ.m.unmet')} (MWh)`, `${t('econ.m.opHours')} (h)`]} />
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((name, i) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {withE.map((a) => {
                    const m = a.energy!.monthly[i]!;
                    return (
                      <MonthCells key={a.alternativeId} cells={[fmt(m.requiredBoilerOutputMWh, 1), fmt(m.usefulOutputMWh, 1), fmt(m.fuelEnergyInputMWh, 1), fmt(m.unmetDemandMWh, 1), `${fmt(m.operatingHours, 0)}${m.cycling ? ` ${t('econ.m.cycling')}` : ''}`]} />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pp-econ-hint">{t('econ.m.cyclingHint')}</p>
        </div>
      )}
    </div>
  );
}

function ColHeads({ heads }: { heads: string[] }) {
  return <>{heads.map((h) => <th key={h} scope="col" className="is-num">{h}</th>)}</>;
}
function MonthCells({ cells }: { cells: string[] }) {
  return <>{cells.map((c, i) => <td key={i} className="is-num">{c}</td>)}</>;
}
