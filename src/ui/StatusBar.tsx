import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { useUiStore, type SnapSettings } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { useShellStore } from './shellStore';
import { fmtMm, scaleToRatio } from './format';

const SNAP_KINDS = ['grid', 'endpoint', 'midpoint', 'intersection', 'center', 'nearest', 'perpendicular', 'port'] as const satisfies readonly (keyof SnapSettings)[];
const ANGLE_STEPS = [0, 5, 15, 30, 45, 90];

/** Snap settings popover: master switch, one checkbox per snap type, angle step. */
function SnapPopover() {
  const t = useT();
  const snap = useUiStore((s) => s.snap);
  const setSnap = useUiStore((s) => s.setSnap);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  return (
    <span ref={box} style={{ position: 'relative', border: 0, padding: 0 }}>
      <button type="button" aria-pressed={snap.enabled} aria-expanded={open} aria-haspopup="dialog" title={t('shell.status.snapTip')} data-testid="status-snap" onClick={() => setOpen((o) => !o)}>{t('shell.snap')}</button>
      {open && (
        <div role="dialog" aria-label={t('shell.snap.settings')} data-testid="snap-popover" className="pp-snap-pop">
          <label className="pp-snap-row" style={{ fontWeight: 600 }}>
            <input type="checkbox" checked={snap.enabled} onChange={(e) => setSnap({ enabled: e.target.checked })} />
            {t('shell.snap')}
          </label>
          {SNAP_KINDS.map((k) => (
            <label key={k} className="pp-snap-row">
              <input type="checkbox" checked={snap[k]} onChange={(e) => setSnap({ [k]: e.target.checked })} data-testid={`snap-${k}`} />
              {t(`shell.snap.k.${k}`)}
            </label>
          ))}
          <label className="pp-snap-row" style={{ justifyContent: 'space-between' }}>
            {t('shell.snap.angleStep')}
            <select value={snap.angleStepDeg} data-testid="snap-angle" onChange={(e) => setSnap({ angleStepDeg: Number(e.target.value) })}>
              {ANGLE_STEPS.map((a) => <option key={a} value={a}>{a === 0 ? t('shell.snap.off') : `${a}°`}</option>)}
            </select>
          </label>
        </div>
      )}
    </span>
  );
}

export function StatusBar() {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const cursor = useUiStore((s) => s.cursorWorld);
  const scale = useUiStore((s) => s.camera.scale);
  const tool = useUiStore((s) => s.tool);
  const snap = useUiStore((s) => s.snap);
  const setSnap = useUiStore((s) => s.setSnap);
  const isolateN = useUiStore((s) => s.isolateIds.length);
  const project = useProjectStore((s) => s.project);
  const dirty = useProjectStore((s) => s.dirty);
  const notice = useShellStore((s) => s.notice);
  const ratio = scaleToRatio(scale);

  return (
    <div className="pp-status" role="status">
      <span className="pp-coord" aria-label="X Y">
        {cursor ? `X ${fmtMm(lang, cursor.x)}   Y ${fmtMm(lang, cursor.y)}` : 'X –   Y –'}
      </span>
      <span title={t('shell.status.units')}>mm</span>
      <span title={t('shell.status.scale')}>1:{ratio.toLocaleString(lang === 'sv' ? 'sv-SE' : 'en-GB')}</span>
      <span style={{ gap: 2, paddingRight: 4 }}>
        <SnapPopover />
        <button type="button" aria-pressed={snap.grid} title={t('shell.status.gridTip')} onClick={() => setSnap({ grid: !snap.grid })}>{t('shell.grid')}</button>
        <button type="button" aria-pressed={snap.ortho} title={t('shell.status.orthoTip')} onClick={() => setSnap({ ortho: !snap.ortho })}>{t('shell.ortho')}</button>
      </span>
      {isolateN > 0 && (
        <span data-testid="isolate-badge" style={{ color: 'var(--color-accent)', fontWeight: 600 }}>{t('shell.isolate.badge', { n: isolateN })}</span>
      )}
      <span>{t('shell.status.tool')}: {t(`shell.tool.${tool}`)}</span>
      <span className="pp-spacer">
        {notice && <span className={`pp-notice${notice.kind === 'error' ? ' is-error' : ''}`}>{notice.text}</span>}
      </span>
      {project ? (
        <>
          <span style={{ color: 'var(--color-ink-2)' }}>{project.name}</span>
          <span><i className={`pp-dot${dirty ? ' is-dirty' : ''}`} />{dirty ? t('shell.status.dirty') : t('shell.status.saved')}</span>
        </>
      ) : <span>{t('shell.status.noProject')}</span>}
    </div>
  );
}
