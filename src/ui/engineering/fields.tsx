import { useEffect, useState } from 'react';
import { formatNumber, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { updateEngineeringInputs } from '@/commands/engineering';
import type { SourcedNumber } from '@/engineering/inputs';
import { decimalsFor, fieldId, tagFor, textToSourced, withField, type Fallback, type FieldDef, type FieldRef, type TagKind } from './model';

/** Locale number formatter bound to the current UI language. */
export function useFmt() {
  const lang = useUiStore((s) => s.language);
  return (v: number, decimals = 0) => formatNumber(lang, v, decimals);
}

/** Commit an edited value through the undoable engineering-inputs command. */
export function commitField(ref: FieldRef, value: SourcedNumber) {
  useProjectStore.getState().execute(updateEngineeringInputs((cur) => withField(cur, ref, value)));
}

export function SourceTag({ kind, fromDefinition }: { kind: TagKind; fromDefinition?: boolean }) {
  const t = useT();
  const label = t(`econ.tag.${kind}`);
  const title = fromDefinition ? `${label} – ${t('econ.tag.fromDefinition')}` : label;
  return <span className={`pp-econ-tag is-${kind}${fromDefinition ? ' is-def' : ''}`} title={title} data-tag={kind}>{fromDefinition ? `${t('econ.tag.defShort')}: ${label}` : label}</span>;
}

/**
 * Number input bound to a SourcedNumber. Empty = missing (null). Typing a value marks it as the
 * user's own estimate. A definition fallback is shown as placeholder until overridden.
 */
export function SourcedInput({ field, refId, sn, fallback, label }: {
  field: FieldDef<string>; refId: FieldRef; sn: SourcedNumber; fallback?: Fallback; label: string;
}) {
  const t = useT();
  const fmt = useFmt();
  const show = (v: number | null) => (v === null ? '' : fmt(v, decimalsFor(v)));
  const [text, setText] = useState(show(sn.value));
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!focused) setText(show(sn.value)); }, [sn.value, focused]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = () => {
    const r = textToSourced(text, field);
    if (!r.ok) { setError(t(r.reason === 'range' ? 'econ.err.range' : 'econ.err.invalid')); setText(show(sn.value)); return; }
    setError(null);
    if (r.value.value === sn.value) { setText(show(sn.value)); return; }
    commitField(refId, r.value);
  };
  const hasOwn = sn.value !== null;
  const kind: TagKind = hasOwn ? tagFor(sn.source, true) : fallback?.assumed ? 'assumed' : fallback ? tagFor(fallback.source, true) : field.optional ? 'optional' : 'missing';
  return (
    <span className="pp-econ-in-wrap">
      <input
        className={`pp-econ-in${error ? ' is-invalid' : ''}`} inputMode="decimal" aria-label={label} aria-invalid={!!error || undefined}
        title={error ?? undefined} data-field={fieldId(refId)} value={text}
        placeholder={fallback ? show(fallback.value) : t(field.optional ? 'econ.optional' : 'econ.tag.missing')}
        onChange={(e) => { setText(e.target.value); setError(null); }}
        onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
        onBlur={() => { setFocused(false); commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') { e.stopPropagation(); setText(show(sn.value)); setError(null); e.currentTarget.blur(); }
        }}
      />
      <SourceTag kind={kind} fromDefinition={!hasOwn && !!fallback && !fallback.assumed} />
      {error && <span className="pp-econ-ferr pp-error" role="alert">{error}</span>}
    </span>
  );
}

/** One label | input | unit row for the site/fuel/economics sections. */
export function FieldRow({ label, unit, children }: { label: string; unit?: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className="pp-econ-frow">
      <span className="pp-econ-flabel" title={label}>{label}</span>
      <span className="pp-econ-fval">{children}</span>
      <span className="pp-econ-funit">{unit ? t(unit) : null}</span>
    </div>
  );
}
