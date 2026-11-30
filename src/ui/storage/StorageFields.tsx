import { useEffect, useState, type ReactNode } from 'react';
import { NumInput } from '../props/NumInput';

export function Prop({ label, children, error }: { label: string; children: ReactNode; error?: string | null }) {
  return (
    <div className="pp-prop">
      <div className="pp-prop-label" title={label}>{label}</div>
      <div className="pp-prop-val">{children}</div>
      {error && <div className="pp-prop-err" role="alert">{error}</div>}
    </div>
  );
}

export function ReadOnly({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <Prop label={label}><span className="pp-ro" style={{ flex: 1 }}>{value}</span>{unit && <span className="pp-unit">{unit}</span>}</Prop>;
}

/** Numeric field: commits on Enter/blur, Esc reverts; values outside [min, max] show an inline error and are not committed. */
export function Num({ label, value, unit, onCommit, disabled, decimals = 0, min, max, bare }: {
  label: string; value: number; unit?: string; onCommit: (v: number) => void; disabled?: boolean;
  decimals?: number; min?: number; max?: number; bare?: boolean;
}) {
  const [err, setErr] = useState<string | null>(null);
  const input = <NumInput bare={bare} label={label} value={value} decimals={decimals} min={min} max={max} disabled={disabled} onCommit={onCommit} onErrorChange={setErr} />;
  if (bare) return input;
  return <Prop label={label} error={err}>{input}{unit && <span className="pp-unit">{unit}</span>}</Prop>;
}

export function Txt({ label, value, onCommit, disabled, bare }: { label: string; value: string; onCommit: (v: string) => void; disabled?: boolean; bare?: boolean }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(value); }, [value, focused]);
  const input = (
    <input
      className="pp-input" aria-label={label} value={text} disabled={disabled} style={bare ? { minWidth: 0 } : undefined}
      onChange={(e) => setText(e.target.value)} onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); if (text !== value) onCommit(text); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') { e.stopPropagation(); setText(value); e.currentTarget.blur(); }
      }}
    />
  );
  return bare ? input : <Prop label={label}>{input}</Prop>;
}

export function Check({ label, value, onCommit, disabled }: { label: string; value: boolean; onCommit: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Prop label={label}>
      <input type="checkbox" aria-label={label} checked={value} disabled={disabled} style={{ margin: '0 6px' }} onChange={(e) => onCommit(e.target.checked)} />
    </Prop>
  );
}
