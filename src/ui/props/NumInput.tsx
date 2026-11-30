/**
 * Shared numeric input for the property panels.
 * - Shows the current store value immediately (no effect lag, no empty field) and re-syncs live when the value
 *   changes while the field is not being edited (canvas grips, other panels, undo).
 * - Enter / blur commit, Esc reverts, Tab moves on (native).
 * - Invalid input (not a number, outside [min, max]) is NOT committed; an inline error is shown and the field
 *   keeps the typed text until the user edits it, presses Esc, or the underlying value changes.
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';

/** Selected element id: a draft/error from one element never leaks onto the next selection. */
export const FieldScope = createContext<string>('');

interface Draft { scope: string; base: number; text: string; error: string | null }

export function parseNumber(text: string): number | null {
  if (!text.trim()) return null;
  const n = Number(text.replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? n : null;
}

export interface NumInputProps {
  label: string; value: number; onCommit: (v: number) => void; disabled?: boolean;
  decimals?: number; min?: number; max?: number; bare?: boolean;
  onErrorChange?: (msg: string | null) => void;
  testId?: string;
}

export function NumInput({ label, value, onCommit, disabled, decimals = 0, min, max, bare, onErrorChange, testId }: NumInputProps) {
  const t = useT();
  const scope = useContext(FieldScope);
  const fmt = (v: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [focused, setFocused] = useState(false);
  const cancelled = useRef(false);

  // A draft is only live for its own element and while the stored value is the one it was based on.
  const live = draft && draft.scope === scope && (focused || draft.base === value) ? draft : null;
  const error = live?.error ?? null;
  const text = live ? live.text : fmt(value);

  useEffect(() => { onErrorChange?.(error); }, [error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onErrorChange?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Returns the error message, or null when the text is valid. */
  const validate = (s: string): string | null => {
    const n = parseNumber(s);
    if (n === null) return t('shell.err.number');
    if (min !== undefined && n < min) return t('shell.err.min', { min });
    if (max !== undefined && n > max) return t('shell.err.max', { max });
    return null;
  };
  const commit = (s: string) => {
    const err = validate(s);
    if (err) { setDraft({ scope, base: value, text: s, error: err }); return false; }
    const n = parseNumber(s)!;
    // Compare at display precision so re-blurring a derived value (length, angle) never perturbs geometry.
    if (fmt(n) !== fmt(value)) onCommit(n);
    setDraft(null);
    return true;
  };

  return (
    <input
      className={`pp-input is-num${error ? ' is-invalid' : ''}`} inputMode="decimal" aria-label={label} value={text} disabled={disabled}
      aria-invalid={error ? true : undefined} title={error ?? undefined} data-testid={testId} style={bare ? { minWidth: 0 } : undefined}
      onChange={(e) => setDraft({ scope, base: value, text: e.target.value, error: null })}
      onFocus={(e) => { setFocused(true); if (!live) setDraft({ scope, base: value, text: fmt(value), error: null }); e.currentTarget.select(); }}
      onBlur={() => {
        setFocused(false);
        if (cancelled.current) { cancelled.current = false; setDraft(null); return; }
        // Invalid text stays visible with its error; valid text is committed exactly once, here.
        if (live) commit(live.text);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const err = validate(text);
          if (err) setDraft({ scope, base: value, text, error: err }); // stay in the field
          else e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.stopPropagation();
          cancelled.current = true;
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}
