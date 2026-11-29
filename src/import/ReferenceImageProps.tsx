/** Property-grid section for a reference-image element. Reuses the shell.css property row classes. */
import { useEffect, useState, type ReactNode } from 'react';
import { TriangleAlert, Ruler } from 'lucide-react';
import { useT } from '@/i18n';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, setLocked, updateElement } from '@/commands/elements';
import { requestTool } from '@/ui/tools';
import type { ReferenceImageElement } from '@/domain/schema';

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pp-prop">
      <div className="pp-prop-label" title={label}>{label}</div>
      <div className="pp-prop-val">{children}</div>
    </div>
  );
}

function Num({ label, value, unit, decimals = 0, onCommit, disabled }: {
  label: string; value: number; unit?: string; decimals?: number; disabled?: boolean; onCommit: (v: number) => void;
}) {
  const fmt = (v: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const n = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (!text.trim() || !isFinite(n)) { setText(fmt(value)); return; }
    if (n !== value) onCommit(n); else setText(fmt(value));
  };
  return (
    <Prop label={label}>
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
      {unit && <span className="pp-unit">{unit}</span>}
    </Prop>
  );
}

export function ReferenceImageProps({ el }: { el: ReferenceImageElement }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const editable = project ? isEditable(project, el) : false;
  const set = (patch: Partial<ReferenceImageElement>) => execute(updateElement(el.id, patch));
  const pct = Math.round(el.opacity * 100);
  const scaleText = el.mmPerPixel.toFixed(4).replace('.', ',');
  return (
    <div>
      <Prop label={t('meas.props.opacity')}>
        <input
          type="range" min={0} max={1} step={0.05} value={el.opacity} disabled={!editable}
          aria-label={t('meas.props.opacity')} style={{ flex: 1, minWidth: 0 }}
          onChange={(e) => set({ opacity: Number(e.target.value) })}
        />
        <span className="pp-unit">{pct} %</span>
      </Prop>
      <Num label={t('meas.props.rotation')} value={el.rotationDeg} unit="°" decimals={2} disabled={!editable} onCommit={(v) => set({ rotationDeg: v })} />
      <Num label={t('meas.props.posX')} value={el.position.x} unit="mm" disabled={!editable} onCommit={(v) => set({ position: { ...el.position, x: v } })} />
      <Num label={t('meas.props.posY')} value={el.position.y} unit="mm" disabled={!editable} onCommit={(v) => set({ position: { ...el.position, y: v } })} />
      <Prop label={t('meas.props.scale')}>
        <span className="pp-ro" style={{ flex: 'none', overflow: 'visible' }} title={`${scaleText} mm/px`} data-testid="ref-scale">{scaleText}</span>
        <span className="pp-unit">mm/px</span>
      </Prop>
      <div style={{ padding: '3px 6px 3px 6px', borderTop: '1px solid var(--color-rule)' }}>
        <button className="pp-btn pp-bordered" style={{ width: '100%' }} disabled={!editable} onClick={() => requestTool('calibrate')}>
          <Ruler size={13} />{t('meas.props.calibrate')}
        </button>
      </div>
      <Prop label={t('meas.props.calibrated')}>
        <span className="pp-ro" style={{ flex: 1 }}>{el.calibrated ? t('shell.yes') : t('shell.no')}</span>
      </Prop>
      {!el.calibrated && (
        <div
          role="alert" data-testid="ref-uncalibrated-warning"
          style={{ display: 'flex', gap: 6, alignItems: 'flex-start', padding: '4px 6px', borderTop: '1px solid var(--color-rule)', color: 'var(--color-danger)', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.35 }}
        >
          <TriangleAlert size={14} style={{ flex: 'none', marginTop: 1 }} />
          <span style={{ minWidth: 0 }}>{t('meas.props.uncalibratedWarning')}</span>
        </div>
      )}
      <Prop label={t('shell.f.locked')}>
        <input
          type="checkbox" aria-label={t('shell.f.locked')} checked={el.locked} style={{ margin: '0 6px' }}
          onChange={(e) => execute(setLocked([el.id], e.target.checked))}
        />
      </Prop>
    </div>
  );
}
