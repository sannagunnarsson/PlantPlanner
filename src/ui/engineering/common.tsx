import { CircleAlert } from 'lucide-react';
import { useT } from '@/i18n';
import type { ComparisonResult } from '@/engineering/compare';
import { fieldId, matchMissingField } from './model';
import { useEconStore } from './econStore';

export type MissingItem = { key: string; vars?: Record<string, string | number> };

/** Missing inputs as an actionable list: each item links to its Indata field when it can be matched. */
export function MissingList({ items, altId, title }: { items: MissingItem[]; altId: string | null; title?: string }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <div className="pp-econ-missing" data-testid="econ-missing">
      {title && <div className="pp-econ-missing-h"><CircleAlert size={13} aria-hidden="true" />{title}</div>}
      <ul>
        {items.map((m, i) => {
          const ref = matchMissingField(m.key, m.vars, altId);
          const text = t(m.key, m.vars);
          return (
            <li key={`${m.key}-${i}`}>
              {ref
                ? <button type="button" className="pp-econ-link" onClick={() => useEconStore.getState().goToField(fieldId(ref))}>{text}</button>
                : <span>{text}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Shown in a result tab when no alternative has a result: lists what is missing instead of numbers. */
export function NoResults({ result, hasAlternatives }: { result: ComparisonResult; hasAlternatives: boolean }) {
  const t = useT();
  return (
    <div className="pp-econ-noresult" data-testid="econ-noresult">
      <p>{t(hasAlternatives ? 'econ.noResult' : 'econ.noAlternatives')}</p>
      <MissingList items={result.missing} altId={null} title={t('econ.missing.project')} />
      {result.alternatives.map((a) => (
        <MissingList key={a.alternativeId} items={a.missing} altId={a.alternativeId} title={t('econ.missing.alt', { name: a.name })} />
      ))}
      {hasAlternatives && !result.missing.length && result.alternatives.every((a) => !a.missing.length) && (
        <p className="pp-econ-hint">{t('econ.noResultNoReason')}</p>
      )}
    </div>
  );
}

/** Cell content for a value that could not be computed. */
export function MissingCell() {
  const t = useT();
  return <span className="pp-econ-na" title={t('econ.na.title')}>{t('econ.na')}</span>;
}
