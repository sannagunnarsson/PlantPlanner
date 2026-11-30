import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { formatNumber, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, newId, updateElement } from '@/commands/elements';
import type { RoomElement, StorageConfig } from '@/domain/schema';
import { Check, Num, ReadOnly, Txt } from './StorageFields';
import {
  addOutput, addRefill, angleDegFromDirection, boilerAutonomyForRoom, calcRoomStorage, defaultStorage, directionFromAngleDeg,
  kgToTonnes, patchOutput, patchRefill, removeOutput, removeRefill,
} from './storageCalc';

const MM = 'mm';

function Head({ title, children, defaultOpen = true }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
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

const hint = (text: string) => <div className="pp-empty" style={{ padding: '2px 8px 4px', fontSize: 11 }}>{text}</div>;

/** Fuel storage property section for a room. Renders nothing unless roomKind === 'storage'. */
export function StorageSection({ el }: { el: RoomElement }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const withBoiler = useMemo(() => (project && el.roomKind === 'storage' && el.storage ? boilerAutonomyForRoom(project, el.id) : null), [project, el]);
  if (el.roomKind !== 'storage') return null;
  const editable = project ? isEditable(project, el) : false;
  const s = el.storage;
  const save = (next: StorageConfig) => execute(updateElement(el.id, { storage: next } as Partial<RoomElement>));

  if (!s) {
    return (
      <Head title={t('stor.title')}>
        <div style={{ padding: '4px 8px 8px' }}>
          <button type="button" className="pp-btn pp-bordered" disabled={!editable} onClick={() => save(defaultStorage())}>{t('stor.activate')}</button>
        </div>
      </Head>
    );
  }
  const f = (n: number, d = 1) => formatNumber(lang, n, d);
  const calc = calcRoomStorage(el);
  const patch = (p: Partial<StorageConfig>) => save({ ...s, ...p });
  const patchFuel = (p: Partial<StorageConfig['fuel']>) => save({ ...s, fuel: { ...s.fuel, ...p } });
  const patchFeat = (p: Partial<StorageConfig['features']>) => save({ ...s, features: { ...s.features, ...p } });
  const lbl = (k: string) => t(`stor.f.${k}`);

  return (
    <Head title={t('stor.title')}>
      <Num label={lbl('height')} unit={MM} value={s.usableFillingHeightMm} min={1} disabled={!editable} onCommit={(v) => patch({ usableFillingHeightMm: v })} />
      <Num label={lbl('fill')} unit="%" value={s.fillFactor * 100} min={0} max={100} decimals={1} disabled={!editable} onCommit={(v) => patch({ fillFactor: v / 100 })} />
      <Num label={lbl('dead')} unit="m³" value={s.deadVolumeM3} min={0} decimals={2} disabled={!editable} onCommit={(v) => patch({ deadVolumeM3: v })} />
      <Num label={lbl('moisture')} unit="%" value={s.fuel.moisturePercentWetBasis} min={0} max={70} decimals={1} disabled={!editable} onCommit={(v) => patchFuel({ moisturePercentWetBasis: v })} />
      <Num label={lbl('lhvDry')} unit="kWh/kg DM" value={s.fuel.lhvDryKwhPerKg} min={0.01} decimals={2} disabled={!editable} onCommit={(v) => patchFuel({ lhvDryKwhPerKg: v })} />
      {hint(t('stor.hint.lhv'))}
      <Num label={lbl('bulk')} unit="kg/m³" value={s.fuel.bulkDensityKgPerM3} min={1} disabled={!editable} onCommit={(v) => patchFuel({ bulkDensityKgPerM3: v })} />
      <Num label={lbl('pAvg')} unit="kW" value={s.averageFuelPowerKw} min={0.1} decimals={1} disabled={!editable} onCommit={(v) => patch({ averageFuelPowerKw: v })} />
      <Num label={lbl('pPeak')} unit="kW" value={s.peakFuelPowerKw} min={0.1} decimals={1} disabled={!editable} onCommit={(v) => patch({ peakFuelPowerKw: v })} />
      {hint(t('stor.hint.power'))}

      <Head title={t('stor.features')} defaultOpen={false}>
        <Check label={t('stor.feat.pushFloor')} value={s.features.pushFloor} disabled={!editable} onCommit={(v) => patchFeat({ pushFloor: v })} />
        <Check label={t('stor.feat.screws')} value={s.features.screws} disabled={!editable} onCommit={(v) => patchFeat({ screws: v })} />
        <Check label={t('stor.feat.agitator')} value={s.features.agitator} disabled={!editable} onCommit={(v) => patchFeat({ agitator: v })} />
        <Txt label={t('stor.feat.other')} value={s.features.other} disabled={!editable} onCommit={(v) => patchFeat({ other: v })} />
        {hint(t('stor.hint.features'))}
      </Head>

      <Head title={t('stor.outputs')}>
        {hint(t('stor.hint.outputs'))}
        {s.outputs.map((o, i) => (
          <div key={o.id} style={{ padding: '2px 8px 6px', borderBottom: '1px solid var(--color-rule)' }} data-testid="storage-output">
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              <Txt bare label={`${t('stor.out.name')} ${i + 1}`} value={o.name} disabled={!editable} onCommit={(v) => save(patchOutput(s, o.id, { name: v }))} />
              <button type="button" className="pp-btn pp-icon-btn" disabled={!editable} title={t('stor.remove')} aria-label={`${t('stor.remove')} ${o.name}`}
                onClick={() => save(removeOutput(s, o.id))}><Minus size={12} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3, paddingTop: 3 }}>
              <Num bare label={`${o.name} X (mm)`} value={o.position.x} decimals={1} disabled={!editable} onCommit={(v) => save(patchOutput(s, o.id, { position: { ...o.position, x: v } }))} />
              <Num bare label={`${o.name} Y (mm)`} value={o.position.y} decimals={1} disabled={!editable} onCommit={(v) => save(patchOutput(s, o.id, { position: { ...o.position, y: v } }))} />
              <Num bare label={`${o.name} Z (mm)`} value={o.position.z} decimals={1} disabled={!editable} onCommit={(v) => save(patchOutput(s, o.id, { position: { ...o.position, z: v } }))} />
              <Num bare label={`${o.name} ${t('stor.out.angle')} (°)`} value={angleDegFromDirection(o.direction)} decimals={1} disabled={!editable}
                onCommit={(v) => save(patchOutput(s, o.id, { direction: directionFromAngleDeg(v) }))} />
            </div>
            <div className="pp-unit" style={{ paddingTop: 2 }}>X / Y / Z elevation (mm) / {t('stor.out.angle')} (°)</div>
          </div>
        ))}
        <div style={{ padding: '4px 8px' }}>
          <button type="button" className="pp-btn pp-bordered" disabled={!editable} onClick={() => save(addOutput(s, newId('out'), el))}><Plus size={12} />{t('stor.addOutput')}</button>
        </div>
      </Head>

      <Head title={t('stor.refills')}>
        {s.refillOpenings.map((r, i) => (
          <div key={r.id} style={{ padding: '2px 8px 6px', borderBottom: '1px solid var(--color-rule)' }} data-testid="storage-refill">
            <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
              <Txt bare label={`${t('stor.out.name')} ${i + 1}`} value={r.name} disabled={!editable} onCommit={(v) => save(patchRefill(s, r.id, { name: v }))} />
              <button type="button" className="pp-btn pp-icon-btn" disabled={!editable} title={t('stor.remove')} aria-label={`${t('stor.remove')} ${r.name}`}
                onClick={() => save(removeRefill(s, r.id))}><Minus size={12} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 3, paddingTop: 3 }}>
              <Num bare label={`${r.name} X (mm)`} value={r.position.x} decimals={1} disabled={!editable} onCommit={(v) => save(patchRefill(s, r.id, { position: { ...r.position, x: v } }))} />
              <Num bare label={`${r.name} Y (mm)`} value={r.position.y} decimals={1} disabled={!editable} onCommit={(v) => save(patchRefill(s, r.id, { position: { ...r.position, y: v } }))} />
              <Num bare label={`${r.name} ${t('stor.ref.width')} (mm)`} value={r.widthMm} min={1} disabled={!editable} onCommit={(v) => save(patchRefill(s, r.id, { widthMm: v }))} />
            </div>
            <div className="pp-unit" style={{ paddingTop: 2 }}>X / Y / {t('stor.ref.width')} (mm)</div>
          </div>
        ))}
        <div style={{ padding: '4px 8px' }}>
          <button type="button" className="pp-btn pp-bordered" disabled={!editable} onClick={() => save(addRefill(s, newId('refill'), el))}><Plus size={12} />{t('stor.addRefill')}</button>
        </div>
      </Head>

      <Head title={t('stor.results')}>
        <div className="pp-empty" style={{ padding: '2px 8px 4px', fontWeight: 600, color: 'var(--color-ink)' }}>{t('stor.estimate')}</div>
        {calc && !calc.ok && (
          <div role="alert" style={{ padding: '2px 8px 6px', color: 'var(--color-danger)' }}>
            {calc.errors.map((e) => <div key={e}>{t(e)}</div>)}
          </div>
        )}
        {calc?.ok && (
          <div data-testid="storage-results">
            <ReadOnly label={t('stor.r.lhvAr')} value={f(calc.result.fuel.lhvArKwhPerKg.value, 3)} unit="kWh/kg" />
            <ReadOnly label={t('stor.r.gross')} value={f(calc.result.storage.grossVolumeM3.value)} unit="m³" />
            <ReadOnly label={t('stor.r.usable')} value={f(calc.result.storage.usableVolumeM3.value)} unit="m³" />
            <ReadOnly label={t('stor.r.mass')} value={f(kgToTonnes(calc.result.storage.fuelMassKg.value))} unit="t" />
            <ReadOnly label={t('stor.r.energy')} value={f(calc.result.storage.storedEnergyMWh.value)} unit="MWh" />
            <ReadOnly label={t('stor.r.autAvg')} value={`${f(calc.result.storage.autonomyAtAverageH.value, 0)} h`} unit={`${f(calc.result.storage.autonomyAtAverageDays.value)} ${t('stor.days')}`} />
            <ReadOnly label={t('stor.r.autPeak')} value={`${f(calc.result.storage.autonomyAtPeakH.value, 0)} h`} unit={`${f(calc.result.storage.autonomyAtPeakDays.value)} ${t('stor.days')}`} />
            <div className="pp-empty" style={{ padding: '4px 8px', color: withBoiler ? 'var(--color-ink)' : undefined }} data-testid="storage-boiler-autonomy">
              {withBoiler
                ? t('stor.r.withBoiler', { boiler: withBoiler.boilerName, nominal: f(withBoiler.autonomyAtNominalH, 0), average: f(withBoiler.autonomyAtAverageH, 0) })
                : t('stor.r.withBoilerMissing')}
            </div>
            <Head title={t('stor.formulas')} defaultOpen={false}>
              <div style={{ padding: '2px 8px 6px', display: 'grid', gridTemplateColumns: '1fr', gap: 4 }} data-testid="storage-trace">
                {[...calc.result.fuel.trace, ...calc.result.storage.trace].map((st) => (
                  <div key={st.label}>
                    <div>{t(st.label)}</div>
                    <div className="pp-unit" style={{ fontFamily: 'var(--font-mono, monospace)' }}>{st.formula} = {f(st.value, 3)} {st.unit}</div>
                  </div>
                ))}
                <div style={{ fontWeight: 600, paddingTop: 4 }}>{t('stor.limitations')}</div>
                <ul style={{ margin: 0, paddingLeft: 16 }}>
                  {[...new Set([...calc.result.fuel.limitations, ...calc.result.storage.limitations])].map((k) => <li key={k}>{t(k)}</li>)}
                </ul>
              </div>
            </Head>
          </div>
        )}
      </Head>
    </Head>
  );
}
