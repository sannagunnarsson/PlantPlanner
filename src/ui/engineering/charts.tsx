/** Inline SVG charts (no chart library). Colours from tokens; every chart has a title/desc. */
import { useId } from 'react';
import { useT } from '@/i18n';
import { axisScale, linear, niceTicks, tickDecimals } from './chartMath';
import { useFmt } from './fields';

/** Literal token references (Tailwind only emits theme variables it finds verbatim in sources). */
const ALT_COLORS = ['var(--color-alt-1)', 'var(--color-alt-2)', 'var(--color-alt-3)', 'var(--color-alt-4)', 'var(--color-alt-5)'];
export const altColor = (i: number) => ALT_COLORS[i % ALT_COLORS.length]!;

export interface Series { id: string; name: string; values: number[]; colorIndex: number }

const M = { l: 56, r: 12, t: 20, b: 28 };

function YAxis({ ticks, y, width, div, unit }: { ticks: number[]; y: (v: number) => number; width: number; div: number; unit: string }) {
  const fmt = useFmt();
  const t = useT();
  const label = div === 1 ? unit : t(div === 1e3 ? 'econ.axis.thousand' : 'econ.axis.million', { u: unit });
  const d = tickDecimals(ticks, div);
  return (
    <g className="pp-econ-axis">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={M.l} x2={width - M.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'is-zero' : 'is-grid'} />
          <text x={M.l - 6} y={y(v)} dy="0.32em" textAnchor="end">{fmt(v / div, d)}</text>
        </g>
      ))}
      <text x={M.l - 6} y={M.t - 10} textAnchor="end" className="pp-econ-axis-unit">{label}</text>
    </g>
  );
}

export function Legend({ series }: { series: { id: string; name: string; colorIndex: number; dashed?: boolean }[] }) {
  return (
    <ul className="pp-econ-legend">
      {series.map((s) => (
        <li key={s.id}>
          <svg width="16" height="10" aria-hidden="true">
            {s.dashed ? <line x1="0" x2="16" y1="5" y2="5" stroke="var(--color-ink)" strokeWidth="1.5" strokeDasharray="3 2" />
              : <rect x="0" y="1" width="16" height="8" fill={altColor(s.colorIndex)} />}
          </svg>
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/** Grouped vertical bars per category (e.g. month) with an optional reference line (e.g. demand). */
export function GroupedBarChart({ title, desc, categories, series, unit, reference, width = 760, height = 240 }: {
  title: string; desc: string; categories: string[]; series: Series[]; unit: string;
  reference?: { name: string; values: number[] }; width?: number; height?: number;
}) {
  const id = useId();
  const all = [...series.flatMap((s) => s.values), ...(reference?.values ?? [])].filter(Number.isFinite);
  const max = Math.max(0, ...all);
  const sc = axisScale(max);
  const ticks = niceTicks(0, max || 1, 5);
  const y = linear(0, ticks[ticks.length - 1]!, height - M.b, M.t);
  const bandW = (width - M.l - M.r) / Math.max(1, categories.length);
  const barW = Math.max(2, (bandW * 0.78) / Math.max(1, series.length));
  return (
    <figure className="pp-econ-fig">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-labelledby={`${id}-t ${id}-d`} className="pp-econ-chart">
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>{desc}</desc>
        <YAxis ticks={ticks} y={y} width={width} div={sc.div} unit={unit} />
        {categories.map((c, ci) => {
          const x0 = M.l + ci * bandW + bandW * 0.11;
          return (
            <g key={c}>
              {series.map((s, si) => {
                const v = s.values[ci] ?? 0;
                return <rect key={s.id} x={x0 + si * barW} y={y(Math.max(0, v))} width={barW - 1} height={Math.max(0, y(0) - y(Math.max(0, v)))} fill={altColor(s.colorIndex)}><title>{`${s.name} – ${c}`}</title></rect>;
              })}
              <text x={M.l + ci * bandW + bandW / 2} y={height - M.b + 14} textAnchor="middle" className="pp-econ-axis-x">{c}</text>
            </g>
          );
        })}
        {reference && (
          <path
            className="pp-econ-ref"
            d={reference.values.map((v, i) => `M${M.l + i * bandW + 2},${y(v)}H${M.l + (i + 1) * bandW - 2}`).join('')}
          />
        )}
      </svg>
      <Legend series={[...series, ...(reference ? [{ id: '__ref', name: reference.name, colorIndex: 0, dashed: true }] : [])]} />
    </figure>
  );
}

/** Lines over an integer x axis (e.g. years). */
export function LineChart({ title, desc, series, xLabel, unit, width = 760, height = 260 }: {
  title: string; desc: string; series: (Series & { xs: number[] })[]; xLabel: string; unit: string; width?: number; height?: number;
}) {
  const id = useId();
  const fmt = useFmt();
  const ys = series.flatMap((s) => s.values).filter(Number.isFinite);
  const xs = series.flatMap((s) => s.xs);
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(0, ...ys);
  const xMax = Math.max(1, ...xs);
  const sc = axisScale(Math.max(Math.abs(yMin), Math.abs(yMax)));
  const ticks = niceTicks(yMin, yMax || 1, 5);
  const y = linear(ticks[0]!, ticks[ticks.length - 1]!, height - M.b, M.t);
  const x = linear(0, xMax, M.l, width - M.r);
  const xt = niceTicks(0, xMax, 10).filter((v) => v <= xMax && Number.isInteger(v));
  return (
    <figure className="pp-econ-fig">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-labelledby={`${id}-t ${id}-d`} className="pp-econ-chart">
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>{desc}</desc>
        <YAxis ticks={ticks} y={y} width={width} div={sc.div} unit={unit} />
        {xt.map((v) => <text key={v} x={x(v)} y={height - M.b + 14} textAnchor="middle" className="pp-econ-axis-x">{fmt(v)}</text>)}
        <text x={width - M.r} y={height - 2} textAnchor="end" className="pp-econ-axis-unit">{xLabel}</text>
        {series.map((s) => (
          <g key={s.id}>
            <polyline fill="none" stroke={altColor(s.colorIndex)} strokeWidth={2} points={s.values.map((v, i) => `${x(s.xs[i]!)},${y(v)}`).join(' ')} />
            {s.values.length > 0 && <circle cx={x(s.xs[s.xs.length - 1]!)} cy={y(s.values[s.values.length - 1]!)} r={3} fill={altColor(s.colorIndex)} />}
          </g>
        ))}
      </svg>
      <Legend series={series} />
    </figure>
  );
}

/** Tornado: one row per parameter, bars from 0 to the delta at the lowest and highest step. */
export function Tornado({ title, desc, rows, unit, colorIndex, lowLabel, highLabel, width = 520 }: {
  title: string; desc: string; rows: { label: string; low: number; high: number }[]; unit: string; colorIndex: number;
  lowLabel: string; highLabel: string; width?: number;
}) {
  const id = useId();
  const fmt = useFmt();
  const rowH = 26;
  const L = 130;
  const height = M.t + rows.length * rowH + 30;
  const maxAbs = Math.max(1e-9, ...rows.flatMap((r) => [Math.abs(r.low), Math.abs(r.high)]));
  const ticks = niceTicks(-maxAbs, maxAbs, 4);
  const x = linear(ticks[0]!, ticks[ticks.length - 1]!, L, width - M.r);
  const d = tickDecimals(ticks);
  const bar = (v: number, yy: number, light: boolean) => (
    <rect x={Math.min(x(0), x(v))} y={yy} width={Math.max(1, Math.abs(x(v) - x(0)))} height={9} fill={altColor(colorIndex)} fillOpacity={light ? 0.45 : 1} />
  );
  return (
    <figure className="pp-econ-fig">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ maxWidth: width }} role="img" aria-labelledby={`${id}-t ${id}-d`} className="pp-econ-chart">
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>{desc}</desc>
        <g className="pp-econ-axis">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={x(v)} x2={x(v)} y1={M.t} y2={M.t + rows.length * rowH} className={v === 0 ? 'is-zero' : 'is-grid'} />
              <text x={x(v)} y={M.t + rows.length * rowH + 14} textAnchor="middle">{fmt(v, d)}</text>
            </g>
          ))}
          <text x={width - M.r} y={height - 2} textAnchor="end" className="pp-econ-axis-unit">{unit}</text>
        </g>
        {rows.map((r, i) => {
          const yy = M.t + i * rowH + 3;
          return (
            <g key={r.label}>
              <text x={L - 8} y={yy + 10} textAnchor="end" className="pp-econ-axis-x">{r.label}</text>
              {bar(r.low, yy, true)}
              {bar(r.high, yy + 10, false)}
            </g>
          );
        })}
      </svg>
      <ul className="pp-econ-legend">
        <li><svg width="16" height="10" aria-hidden="true"><rect x="0" y="1" width="16" height="8" fill={altColor(colorIndex)} fillOpacity={0.45} /></svg>{lowLabel}</li>
        <li><svg width="16" height="10" aria-hidden="true"><rect x="0" y="1" width="16" height="8" fill={altColor(colorIndex)} /></svg>{highLabel}</li>
      </ul>
    </figure>
  );
}
