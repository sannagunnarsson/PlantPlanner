import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { useT } from '@/i18n';
import type { Project } from '@/domain/schema';
import { resolveBoilerCandidates, storageRooms, type ComparisonResult } from '@/engineering/compare';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { updateEngineeringInputs } from '@/commands/engineering';
import type { EngineeringInputs } from '@/engineering/inputs';
import { DEMO_MONTHLY_FRACTIONS } from '@/engineering/energy';
import {
  ALT_FIELDS, ECON_FIELDS, FUEL_FIELDS, SITE_FIELDS, altInputs, comparedAlternatives, decimalsFor,
  fallbacksFromResolved, fieldId, parseNumberText, tagFor, withAlt,
} from './model';
import { FieldRow, SourceTag, SourcedInput, useFmt } from './fields';
import { useEconStore } from './econStore';

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export function InputsTab({ project, inputs, result }: { project: Project; inputs: EngineeringInputs; result: ComparisonResult | null }) {
  const t = useT();
  const focusField = useEconStore((s) => s.focusField);
  useEffect(() => {
    if (!focusField) return;
    const el = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(focusField)}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
    useEconStore.getState().clearFocus();
  }, [focusField]);

  return (
    <div className="pp-econ-inputs" data-testid="econ-inputs">
      <div className="pp-econ-cols">
        <section className="pp-econ-sec" aria-labelledby="econ-sec-site">
          <h3 id="econ-sec-site" className="pp-econ-h">{t('econ.sec.site')}</h3>
          {SITE_FIELDS.map((f) => (
            <FieldRow key={f.key} label={t(f.label)} unit={f.unit}>
              <SourcedInput field={f} refId={{ group: 'site', key: f.key }} sn={inputs.site[f.key]} label={t(f.label)} />
            </FieldRow>
          ))}
          <ProfileEditor inputs={inputs} />
        </section>
        <section className="pp-econ-sec" aria-labelledby="econ-sec-fuel">
          <h3 id="econ-sec-fuel" className="pp-econ-h">{t('econ.sec.fuel')}</h3>
          <FuelSection project={project} inputs={inputs} />
          <h3 className="pp-econ-h">{t('econ.sec.economics')}</h3>
          {ECON_FIELDS.map((f) => {
            const unit = f.key === 'fuelPrice' ? (inputs.economics.fuelPriceBasis === 'perMWhFuel' ? 'econ.unit.sekPerMWh' : 'econ.unit.sekPerM3') : f.unit;
            return (
              <FieldRow key={f.key} label={t(f.label)} unit={unit}>
                <SourcedInput field={f} refId={{ group: 'econ', key: f.key }} sn={inputs.economics[f.key]} label={t(f.label)} />
              </FieldRow>
            );
          })}
          <FieldRow label={t('econ.f.fuelPriceBasis')}>
            <select
              className="pp-econ-sel" aria-label={t('econ.f.fuelPriceBasis')} value={inputs.economics.fuelPriceBasis} data-field="econ.fuelPriceBasis"
              onChange={(e) => {
                const basis = e.target.value as EngineeringInputs['economics']['fuelPriceBasis'];
                // A price in the old unit is meaningless in the new one: clear it so it is reported as missing.
                useProjectStore.getState().execute(updateEngineeringInputs((cur) => ({ ...cur, economics: { ...cur.economics, fuelPriceBasis: basis, fuelPrice: basis === cur.economics.fuelPriceBasis ? cur.economics.fuelPrice : { value: null, source: 'unknown' } } })));
              }}
            >
              <option value="perMWhFuel">{t('econ.basis.perMWhFuel')}</option>
              <option value="perM3Loose">{t('econ.basis.perM3Loose')}</option>
            </select>
          </FieldRow>
        </section>
      </div>
      <AlternativesTable project={project} inputs={inputs} result={result} />
    </div>
  );
}

/** Monthly demand profile: the fictional demo profile, or 12 user values (shares, normalised on use). */
function ProfileEditor({ inputs }: { inputs: EngineeringInputs }) {
  const t = useT();
  const fmt = useFmt();
  const stored = inputs.site.monthlyProfile;
  const [custom, setCustom] = useState(stored !== null);
  const [draft, setDraft] = useState<string[]>(() => (stored ?? Array(12).fill(null)).map((v: number | null) => (v === null ? '' : fmt(v, decimalsFor(v)))));
  useEffect(() => {
    setCustom(stored !== null);
    if (stored) setDraft(stored.map((v) => fmt(v, decimalsFor(v))));
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (profile: number[] | null) =>
    useProjectStore.getState().execute(updateEngineeringInputs((cur) => ({ ...cur, site: { ...cur.site, monthlyProfile: profile } })));

  const commitDraft = (next: string[]) => {
    const nums = next.map(parseNumberText);
    if (nums.every((n): n is number => n !== null && Number.isFinite(n) && n >= 0) && nums.some((n) => n > 0)) save(nums);
  };
  const parsed = draft.map(parseNumberText);
  const filled = parsed.filter((n) => n !== null && Number.isFinite(n) && n >= 0).length;
  const sum = parsed.reduce<number>((a, n) => a + (n !== null && Number.isFinite(n) ? n : 0), 0);

  return (
    <div className="pp-econ-profile" data-field="site.monthlyProfile" tabIndex={-1}>
      <label className="pp-econ-check">
        <input
          type="checkbox" checked={!custom}
          onChange={(e) => {
            if (e.target.checked) { setCustom(false); if (stored !== null) save(null); }
            else setCustom(true);
          }}
        />
        {t('econ.profile.demo')}
        {!custom && <SourceTag kind="demo" />}
      </label>
      {!custom && (
        <div className="pp-econ-hint">{t('econ.profile.demoHint', { values: DEMO_MONTHLY_FRACTIONS.map((v) => fmt(v * 100, 0)).join(' / ') })}</div>
      )}
      {custom && (
        <>
          <div className="pp-econ-months">
            {MONTHS.map((m, i) => (
              <label key={m} className="pp-econ-month">
                <span>{t(`econ.monthShort.${m}`)}</span>
                <input
                  className={`pp-econ-in${draft[i] !== '' && !(Number.isFinite(parsed[i]) && parsed[i]! >= 0) ? ' is-invalid' : ''}`}
                  inputMode="decimal" aria-label={`${t('econ.profile.label')} ${t(`econ.month.${m}`)}`} value={draft[i]}
                  onChange={(e) => setDraft((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
                  onBlur={() => commitDraft(draft)}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                />
              </label>
            ))}
          </div>
          <div className="pp-econ-hint">
            {filled < 12 || sum <= 0
              ? <span className="pp-econ-warn">{t('econ.profile.incomplete', { n: filled })}</span>
              : t('econ.profile.normalised', { sum: fmt(sum, decimalsFor(sum)) })}
            {stored !== null && <> <SourceTag kind="estimate" /></>}
          </div>
        </>
      )}
    </div>
  );
}

function FuelSection({ project, inputs }: { project: Project; inputs: EngineeringInputs }) {
  const t = useT();
  const fmt = useFmt();
  const rooms = storageRooms(project);
  if (rooms.length === 1) {
    const room = rooms[0]!;
    const f = room.storage!.fuel;
    const open = () => {
      const ui = useUiStore.getState();
      ui.select([room.id]);
      ui.setPanels({ right: true });
      useEconStore.getState().close();
    };
    const tag = project.isDemo ? 'demo' : 'storage';
    return (
      <div data-testid="econ-fuel-storage">
        <FieldRow label={t('eng.label.moisture')} unit="%"><span className="pp-econ-ro">{fmt(f.moisturePercentWetBasis, 1)}</span><SourceTag kind={tag} /></FieldRow>
        <FieldRow label={t('eng.label.lhvDry')} unit="econ.unit.kwhPerKgDry"><span className="pp-econ-ro">{fmt(f.lhvDryKwhPerKg, 2)}</span><SourceTag kind={tag} /></FieldRow>
        <FieldRow label={t('eng.label.bulkDensity')} unit="kg/m³"><span className="pp-econ-ro">{fmt(f.bulkDensityKgPerM3, 0)}</span><SourceTag kind={tag} /></FieldRow>
        <div className="pp-econ-hint">
          {t('econ.fuel.fromStorage', { name: room.name || t('econ.fuel.storageRoom') })}{' '}
          <button type="button" className="pp-econ-link" onClick={open}>{t('econ.fuel.editInStorage')} <ExternalLink size={11} aria-hidden="true" /></button>
        </div>
      </div>
    );
  }
  return (
    <div data-testid="econ-fuel-fallback">
      <div className="pp-econ-hint">{t(rooms.length === 0 ? 'econ.fuel.noStorage' : 'econ.fuel.manyStorage', { n: rooms.length })}</div>
      {FUEL_FIELDS.map((f) => (
        <FieldRow key={f.key} label={t(f.label)} unit={f.unit}>
          <SourcedInput field={f} refId={{ group: 'fuel', key: f.key }} sn={inputs.fuelFallback[f.key]} label={t(f.label)} />
        </FieldRow>
      ))}
    </div>
  );
}

function AlternativesTable({ project, inputs, result }: { project: Project; inputs: EngineeringInputs; result: ComparisonResult | null }) {
  const t = useT();
  const fmt = useFmt();
  const alts = comparedAlternatives(project).map((a) => ({ ...a, name: a.name || (a.nameKey ? t(a.nameKey) : a.id) }));

  const perAlt = alts.map((a) => {
    const ai = altInputs(inputs, a.id);
    const cmp = result?.alternatives.find((c) => c.alternativeId === a.id);
    const candidates = resolveBoilerCandidates(project, a.id);
    const used = cmp?.boilerComponentId ? candidates.find((c) => c.componentId === cmp.boilerComponentId) ?? null : null;
    const nominal = cmp?.resolved.find((r) => r.field === 'nominalPowerKw') ?? null;
    return { a, ai, used, nominal, fb: fallbacksFromResolved(cmp?.resolved ?? [], ai), candidates };
  });

  return (
    <section className="pp-econ-sec" aria-labelledby="econ-sec-alts">
      <h3 id="econ-sec-alts" className="pp-econ-h">{t('econ.sec.alternatives')}</h3>
      <div className="pp-econ-tablewrap">
        <table className="pp-econ-table pp-econ-alt-in" data-testid="econ-alt-inputs">
          <thead>
            <tr>
              <th scope="col">{t('econ.col.input')}</th>
              <th scope="col" className="is-unit">{t('econ.col.unit')}</th>
              {alts.map((a) => <th key={a.id} scope="col">{a.name}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{t('econ.f.boiler')}</th>
              <td className="is-unit" />
              {perAlt.map(({ a, ai, used, candidates }) => (
                <td key={a.id}>
                  <select
                    className="pp-econ-sel" aria-label={`${t('econ.f.boiler')} – ${a.name}`} data-field={fieldId({ group: 'alt', altId: a.id, key: 'boiler' })}
                    value={ai.boilerComponentId ?? ''}
                    title={used?.name ?? t('econ.boiler.auto')}
                    onChange={(e) => {
                      const v = e.target.value || null;
                      useProjectStore.getState().execute(updateEngineeringInputs((cur) => withAlt(cur, a.id, { boilerComponentId: v })));
                    }}
                  >
                    <option value="">{t('econ.boiler.auto')}{!ai.boilerComponentId && used ? ` (${used.name})` : ''}</option>
                    {candidates.map((c) => <option key={c.componentId} value={c.componentId}>{c.name} – {fmt(c.nominalPowerKw, decimalsFor(c.nominalPowerKw))} kW</option>)}
                    {ai.boilerComponentId && !candidates.some((c) => c.componentId === ai.boilerComponentId) && <option value={ai.boilerComponentId}>{t('econ.boiler.notFound')}</option>}
                  </select>
                  {!used && <span className="pp-econ-warn pp-econ-cellnote">{t(candidates.length > 1 ? 'econ.boiler.choose' : candidates.length ? 'econ.boiler.invalid' : 'econ.boiler.none')}</span>}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">{t('eng.label.boilerNominal')}</th>
              <td className="is-unit">kW</td>
              {perAlt.map(({ a, nominal }) => {
                const v = nominal?.value ?? null;
                return (
                  <td key={a.id}>
                    <span className="pp-econ-in-wrap">
                      <span className="pp-econ-ro">{v === null ? '–' : fmt(v, decimalsFor(v))}</span>
                      <SourceTag kind={v === null ? 'missing' : tagFor(nominal!.source, true)} fromDefinition={v !== null} />
                    </span>
                  </td>
                );
              })}
            </tr>
            {ALT_FIELDS.map((f) => (
              <tr key={f.key}>
                <th scope="row">{t(f.label)}</th>
                <td className="is-unit">{t(f.unit)}</td>
                {perAlt.map(({ a, ai, fb }) => (
                  <td key={a.id}>
                    <SourcedInput field={f} refId={{ group: 'alt', altId: a.id, key: f.key }} sn={ai[f.key]} fallback={fb[f.key]} label={`${t(f.label)} – ${a.name}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="pp-econ-hint">{t('econ.alt.hint')}</p>
    </section>
  );
}
