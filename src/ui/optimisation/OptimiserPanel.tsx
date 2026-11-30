/**
 * "Föreslå placering" panel: compact, non-modal, docked to the right edge of the canvas area.
 * Runs the heuristic placement engine (src/optimisation/placement.ts) in chunks, lists ranked
 * suggestions with a per-criterion breakdown, previews them in the 2D plan (PlacementPreview)
 * and applies one as an undoable command. Never presents a result as optimal or approved.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CopyPlus, Check, Play, RotateCcw, Square, TriangleAlert, X } from 'lucide-react';
import { formatNumber, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import type { Project } from '@/domain/schema';
import { newId } from '@/commands/elements';
import { applyPlacement, attachedRouteIds, createAlternativeWithPlacement } from '@/commands/optimisation';
import {
  MIN_STEP_MM, PLACEMENT_CRITERIA, PLACEMENT_ROTATIONS,
  type PlacementCandidate, type PlacementCriterion, type PlacementResultOk,
} from '@/optimisation/placement';
import { eligibleComponents, isResultStale, roomsOnLevel, useOptimStore } from './optimStore';
import './optim.css';

const PANEL_WIDTH = 400;
const COUNT_KEYS: PlacementCriterion[] = ['zoneBlocked', 'doorBlocked', 'doorSwing', 'access'];

export function OptimiserPanel() {
  const open = useOptimStore((s) => s.open);
  const project = useProjectStore((s) => s.project);
  if (!open || !project) return null;
  return <Panel project={project} />;
}

const inField = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

function useCanvasRect() {
  const [r, setR] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const target = document.querySelector('.pp-main > main') as HTMLElement | null;
    if (!target) return;
    const update = () => { const b = target.getBoundingClientRect(); setR({ top: b.top, left: b.left, width: b.width, height: b.height }); };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(target);
    window.addEventListener('resize', update);
    return () => { ro.disconnect(); window.removeEventListener('resize', update); };
  }, []);
  return r;
}

/** Numeric input keeping a text draft; commits valid values (>= min) on every change. */
function NumField({ value, min, onCommit, label, testId }: { value: number; min: number; onCommit: (v: number) => void; label: string; testId?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const n = Number(draft.replace(',', '.'));
  const valid = draft.trim() !== '' && Number.isFinite(n) && n >= min;
  return (
    <input
      className={`pp-opt-in${valid ? '' : ' is-invalid'}`} inputMode="decimal" aria-label={label} aria-invalid={!valid} value={draft} data-testid={testId}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value.replace(',', '.'));
        if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min) onCommit(v);
      }}
      onBlur={() => { if (!valid) setDraft(String(value)); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(String(value)); e.stopPropagation(); } }}
    />
  );
}

function Panel({ project }: { project: Project }) {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const st = useOptimStore();
  const rect = useCanvasRect();
  const ref = useRef<HTMLDivElement>(null);
  const fmt = (v: number, d = 0) => formatNumber(lang, v, d);

  const eligible = useMemo(() => eligibleComponents(project), [project]);
  const comp = st.componentId ? project.elements[st.componentId] : undefined;
  const rooms = useMemo(() => (comp ? roomsOnLevel(project, comp.levelId) : []), [project, comp]);
  const nameOf = (id: string) => {
    const el = project.elements[id];
    if (!el) return id;
    if (el.name) return el.name;
    return el.type === 'component' ? project.componentDefinitions[el.definitionId]?.name ?? id : id;
  };

  // Keep the chosen component valid when the project/alternative changes.
  useEffect(() => {
    if (st.running) return;
    if (st.componentId && !eligible.some((c) => c.id === st.componentId)) st.setComponent(eligible[0]?.id ?? null);
    else if (!st.componentId && eligible[0]) st.setComponent(eligible[0].id);
  }, [eligible]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || inField(e.target)) return;
      const tg = e.target as Node | null;
      if (tg && ref.current && !ref.current.contains(tg) && tg !== document.body) return;
      e.stopPropagation();
      e.preventDefault();
      st.close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [st.close]);

  const result = st.result && st.result.componentId === st.componentId ? st.result : null;
  const stale = !!result && isResultStale(st.resultProject, project);
  const canRun = !!st.componentId && !!st.roomId && st.rotationsDeg.length > 0 && st.stepMm >= MIN_STEP_MM && !st.running;

  const width = rect ? Math.min(PANEL_WIDTH, rect.width) : PANEL_WIDTH;
  const style = rect ? { top: rect.top, left: rect.left + rect.width - width, width, height: rect.height } : { top: 0, right: 0, width, bottom: 0 };
  const pct = st.progress && st.progress.total ? Math.round((100 * st.progress.done) / st.progress.total) : 0;

  return (
    <div ref={ref} className="pp-opt-panel" style={style} role="region" aria-label={t('opt.title')} data-testid="optimiser-panel">
      <div className="pp-opt-head">
        <span className="pp-opt-title">{t('opt.title')}</span>
        <button type="button" className="pp-btn pp-icon-btn" aria-label={t('opt.close')} title={t('opt.close')} onClick={st.close} data-testid="opt-close"><X size={14} /></button>
      </div>
      <div className="pp-opt-banner" role="note" data-testid="opt-disclaimer"><TriangleAlert size={13} aria-hidden="true" />{t('opt.disclaimer')}</div>
      <div className="pp-opt-body">
        {project.activeAlternativeId === null && <p className="pp-opt-hint pp-opt-warn">{t('opt.allAlternatives')}</p>}
        {eligible.length === 0 ? <p className="pp-opt-hint">{t('opt.noComponents')}</p> : (
          <>
            <label className="pp-opt-row">
              <span className="pp-opt-label">{t('opt.component')}</span>
              <select className="pp-opt-sel" value={st.componentId ?? ''} disabled={st.running} onChange={(e) => st.setComponent(e.target.value || null)} data-testid="opt-component">
                {eligible.map((c) => <option key={c.id} value={c.id}>{nameOf(c.id)}</option>)}
              </select>
            </label>
            <label className="pp-opt-row">
              <span className="pp-opt-label">{t('opt.room')}</span>
              {rooms.length === 0 ? <span className="pp-opt-hint">{t('opt.noRooms')}</span> : (
                <select className="pp-opt-sel" value={st.roomId ?? ''} disabled={st.running} onChange={(e) => st.setRoom(e.target.value || null)} data-testid="opt-room">
                  {!st.roomId && <option value="">–</option>}
                  {rooms.map((r) => <option key={r.id} value={r.id}>{nameOf(r.id)}</option>)}
                </select>
              )}
            </label>
            <div className="pp-opt-row">
              <span className="pp-opt-label">{t('opt.step')}</span>
              <span className="pp-opt-unitwrap">
                <NumField value={st.stepMm} min={MIN_STEP_MM} onCommit={st.setStep} label={t('opt.step')} testId="opt-step" />
                <span className="pp-opt-unit">{t('opt.unit.mm')}</span>
              </span>
            </div>
            <div className="pp-opt-row" role="group" aria-label={t('opt.rotations')}>
              <span className="pp-opt-label">{t('opt.rotations')}</span>
              <span className="pp-opt-rots">
                {PLACEMENT_ROTATIONS.map((deg) => (
                  <label key={deg} className="pp-opt-check">
                    <input type="checkbox" checked={st.rotationsDeg.includes(deg)} onChange={() => st.toggleRotation(deg)} disabled={st.running} data-testid={`opt-rot-${deg}`} />{deg}°
                  </label>
                ))}
              </span>
            </div>
            <div className="pp-opt-row">
              <span className="pp-opt-label">{t('opt.maxResults')}</span>
              <span className="pp-opt-unitwrap"><NumField value={st.maxResults} min={1} onCommit={(v) => st.setMaxResults(Math.min(50, Math.round(v)))} label={t('opt.maxResults')} /></span>
            </div>
            <details className="pp-opt-details">
              <summary>{t('opt.weights')}</summary>
              <p className="pp-opt-hint">{t('opt.weightsHint')}</p>
              {PLACEMENT_CRITERIA.map((k) => (
                <div key={k} className="pp-opt-wrow">
                  <span className="pp-opt-label">{t(`opt.crit.${k}`)}</span>
                  <NumField value={st.weights[k]} min={0} onCommit={(v) => st.setWeight(k, v)} label={t(`opt.crit.${k}`)} testId={`opt-weight-${k}`} />
                  <span className="pp-opt-unit">/{t(k === 'zoneBlocked' || k === 'doorBlocked' || k === 'doorSwing' || k === 'access' ? 'opt.unit.count' : 'opt.unit.m')}</span>
                </div>
              ))}
              <button type="button" className="pp-btn" onClick={st.resetWeights}><RotateCcw size={13} aria-hidden="true" />{t('opt.resetWeights')}</button>
            </details>
            <div className="pp-opt-actions">
              {st.running ? (
                <button type="button" className="pp-btn pp-bordered" onClick={st.cancel} data-testid="opt-cancel"><Square size={13} aria-hidden="true" />{t('opt.cancel')}</button>
              ) : (
                <button type="button" className="pp-btn pp-primary" onClick={st.run} disabled={!canRun} data-testid="opt-run"><Play size={13} aria-hidden="true" />{t('opt.run')}</button>
              )}
              {st.running && st.progress && (
                <div className="pp-opt-progress" role="status" aria-live="polite" data-testid="opt-progress">
                  <span>{t(st.progress.phase === 'exact' ? 'opt.progress.exact' : 'opt.progress.grid', { done: st.progress.done, total: st.progress.total })}</span>
                  <div className="pp-opt-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
                </div>
              )}
              {!st.running && st.cancelled && !result && <span className="pp-opt-hint">{t('opt.cancelled')}</span>}
            </div>
            {st.error && <p className="pp-opt-error" role="alert">{st.error.key === 'exception' ? t('opt.error.exception', { msg: st.error.msg ?? '' }) : t(`opt.error.${st.error.key}`)}</p>}
            {result && <Results project={project} result={result} stale={stale} fmt={fmt} nameOf={nameOf} />}
          </>
        )}
      </div>
    </div>
  );
}

type Fmt = (v: number, d?: number) => string;

function notes(c: PlacementCandidate, t: ReturnType<typeof useT>): string {
  const parts = COUNT_KEYS.map((k) => ({ k, v: c.breakdown.find((b) => b.key === k)?.value ?? 0 })).filter((x) => x.v > 0)
    .map((x) => `${t(`opt.short.${x.k}`)} ${x.v}`);
  return parts.length ? parts.join(', ') : t('opt.notes.none');
}

function Results({ project, result, stale, fmt, nameOf }: { project: Project; result: PlacementResultOk; stale: boolean; fmt: Fmt; nameOf: (id: string) => string }) {
  const t = useT();
  const selectedIndex = useOptimStore((s) => s.selectedIndex);
  const setPreview = useOptimStore((s) => s.setPreview);
  const setSelected = useOptimStore((s) => s.setSelected);
  const c = result.counts;
  const portName = (portId: string) => {
    const el = project.elements[result.componentId];
    const def = el?.type === 'component' ? project.componentDefinitions[el.definitionId] : undefined;
    return def?.ports.find((p) => p.id === portId)?.name ?? portId;
  };
  const selected = selectedIndex !== null ? result.candidates[selectedIndex] : undefined;
  return (
    <div data-testid="opt-results">
      {stale && <p className="pp-opt-stale" role="status">{t('opt.stale')}</p>}
      <p className="pp-opt-hint" data-testid="opt-summary">{t('opt.summary', {
        evaluated: fmt(c.evaluated), accepted: fmt(c.accepted), outside: fmt(c.rejected['outside-room']), collision: fmt(c.rejected.collision),
        headroom: fmt(c.rejected.headroom), exact: c.exactEvaluated, ms: fmt(result.runtimeMs),
      })}</p>
      <p className="pp-opt-hint">{result.connections.length
        ? t('opt.connections', { list: result.connections.map((x) => `${portName(x.portId)} (${t(`opt.via.${x.via}`)})`).join(', ') })
        : t('opt.noConnections')}</p>
      {result.current.violations.length > 0 && (
        <p className="pp-opt-hint pp-opt-warn">{t('opt.currentViolations', { list: result.current.violations.map((v) => t(`opt.reject.${v}`)).join(', ') })}</p>
      )}
      {result.candidates.length === 0 ? <p className="pp-opt-hint">{t('opt.empty')}</p> : (
        <>
          <table className="pp-opt-table" data-testid="opt-table" onMouseLeave={() => setPreview(null)}>
            <thead>
              <tr>
                <th className="is-num">{t('opt.col.rank')}</th><th className="is-num">{t('opt.col.x')}</th><th className="is-num">{t('opt.col.y')}</th>
                <th className="is-num">{t('opt.col.rot')}</th><th className="is-num">{t('opt.col.score')}</th><th>{t('opt.col.notes')}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="is-current" data-testid="opt-current-row">
                <td className="is-num">–</td><td className="is-num">{fmt(result.current.position.x)}</td><td className="is-num">{fmt(result.current.position.y)}</td>
                <td className="is-num">{fmt(result.current.rotationDeg)}°</td><td className="is-num">{fmt(result.current.score, 1)}</td><td className="is-notes">{t('opt.current')}</td>
              </tr>
              {result.candidates.map((cand, i) => (
                <tr
                  key={`${cand.position.x},${cand.position.y},${cand.rotationDeg}`} className={`is-row${selectedIndex === i ? ' is-selected' : ''}`} data-testid="opt-row"
                  tabIndex={0} aria-selected={selectedIndex === i}
                  onMouseEnter={() => setPreview(i)} onFocus={() => setPreview(i)} onBlur={() => setPreview(null)}
                  onClick={() => setSelected(i)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(i); } }}
                >
                  <td className="is-num">{i + 1}</td><td className="is-num">{fmt(cand.position.x)}</td><td className="is-num">{fmt(cand.position.y)}</td>
                  <td className="is-num">{cand.rotationDeg}°</td><td className="is-num">{fmt(cand.score, 1)}</td><td className="is-notes">{notes(cand, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pp-opt-hint">{t('opt.detail.hint')}</p>
          {selected && selectedIndex !== null && (
            <Detail project={project} result={result} cand={selected} rank={selectedIndex + 1} stale={stale} fmt={fmt} nameOf={nameOf} />
          )}
        </>
      )}
      <p className="pp-opt-hint">{t('opt.method', { k: c.exactEvaluated })}</p>
    </div>
  );
}

function Detail({ project, result, cand, rank, stale, fmt, nameOf }: {
  project: Project; result: PlacementResultOk; cand: PlacementCandidate; rank: number; stale: boolean; fmt: Fmt; nameOf: (id: string) => string;
}) {
  const t = useT();
  const exec = useProjectStore((s) => s.execute);
  const altId = project.activeAlternativeId;
  const comp = project.elements[result.componentId];
  const canNewAlt = !!altId && !!comp && comp.alternativeIds.includes(altId);
  const placement = { position: cand.position, rotationDeg: cand.rotationDeg };

  const onApply = () => exec(applyPlacement(result.componentId, placement));
  const onNewAlt = () => {
    if (!altId) return;
    const alt = project.alternatives.find((a) => a.id === altId);
    const routeIds = Object.fromEntries(attachedRouteIds(project, altId, result.componentId).map((id) => [id, newId('el')]));
    const name = t('opt.newAltName', { alt: alt?.name ?? altId, rank });
    const componentId = newId('el');
    exec(createAlternativeWithPlacement(altId, result.componentId, placement, { alternativeId: newId('alt'), componentId, routeIds }, name,
      t('opt.newAltDesc', { x: fmt(cand.position.x), y: fmt(cand.position.y), rot: cand.rotationDeg })));
    // The new alternative is active now: continue with the copy.
    if (useProjectStore.getState().project?.elements[componentId]) useOptimStore.getState().setComponent(componentId);
  };

  return (
    <div className="pp-opt-detail" data-testid="opt-detail">
      <div className="pp-opt-h">{t('opt.detail.title', { rank })} – {nameOf(result.componentId)}</div>
      <table className="pp-opt-table">
        <thead><tr><th>{t('opt.detail.criterion')}</th><th className="is-num">{t('opt.detail.value')}</th><th className="is-num">{t('opt.detail.weighted')}</th></tr></thead>
        <tbody>
          {cand.breakdown.map((b) => (
            <tr key={b.key}>
              <td>{t(`opt.crit.${b.key}`)}</td>
              <td className="is-num">{b.value === null ? '–' : `${fmt(b.value, b.unit === 'm' ? 2 : 0)} ${t(`opt.unit.${b.unit}`)}`}</td>
              <td className="is-num">{fmt(b.weighted, 1)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td>{t('opt.detail.total')}</td><td /><td className="is-num">{fmt(cand.score, 1)}</td></tr></tfoot>
      </table>
      <div className="pp-opt-actions">
        <button type="button" className="pp-btn pp-primary" onClick={onApply} disabled={stale} title={stale ? t('opt.stale') : t('opt.applyHint')} data-testid="opt-apply">
          <Check size={13} aria-hidden="true" />{t('opt.apply')}
        </button>
        {canNewAlt && (
          <button type="button" className="pp-btn pp-bordered" onClick={onNewAlt} disabled={stale} title={stale ? t('opt.stale') : t('opt.newAltHint')} data-testid="opt-new-alt">
            <CopyPlus size={13} aria-hidden="true" />{t('opt.newAlt')}
          </button>
        )}
      </div>
      <p className="pp-opt-hint">{t('opt.applyHint')}</p>
      {canNewAlt ? <p className="pp-opt-hint">{t('opt.newAltHint')}</p> : <p className="pp-opt-hint">{t('opt.newAltUnavailable')}</p>}
    </div>
  );
}
