import { useEffect, useState, type ReactNode } from 'react';

export function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pp-prop">
      <div className="pp-prop-label" title={label}>{label}</div>
      <div className="pp-prop-val">{children}</div>
    </div>
  );
}

export function ReadOnly({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <Prop label={label}><span className="pp-ro" style={{ flex: 1 }}>{value}</span>{unit && <span className="pp-unit">{unit}</span>}</Prop>;
}

/** Numeric field: commits on Enter/blur, Esc reverts; values outside [min, max] are rejected. */
export function Num({ label, value, unit, onCommit, disabled, decimals = 0, min, max, bare }: {
  label: string; value: number; unit?: string; onCommit: (v: number) => void; disabled?: boolean;
  decimals?: number; min?: number; max?: number; bare?: boolean;
}) {
  const fmt = (v: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(fmt(value)); }, [value, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const n = Number(text.replace(',', '.').replace(/\s/g, ''));
    if (!text.trim() || !isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) { setText(fmt(value)); return; }
    if (fmt(n) !== fmt(value)) onCommit(n); else setText(fmt(value));
  };
  const input = (
    <input
      className="pp-input is-num" inputMode="decimal" aria-label={label} value={text} disabled={disabled} style={bare ? { minWidth: 0 } : undefined}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        else if (e.key === 'Escape') { e.stopPropagation(); setText(fmt(value)); e.currentTarget.blur(); }
      }}
    />
  );
  if (bare) return input;
  return <Prop label={label}>{input}{unit && <span className="pp-unit">{unit}</span>}</Prop>;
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
