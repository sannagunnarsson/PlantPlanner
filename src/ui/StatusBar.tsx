import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { useShellStore } from './shellStore';
import { fmtMm, scaleToRatio } from './format';

export function StatusBar() {
  const t = useT();
  const lang = useUiStore((s) => s.language);
  const cursor = useUiStore((s) => s.cursorWorld);
  const scale = useUiStore((s) => s.camera.scale);
  const tool = useUiStore((s) => s.tool);
  const snap = useUiStore((s) => s.snap);
  const setSnap = useUiStore((s) => s.setSnap);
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
        <button type="button" aria-pressed={snap.enabled} title={t('shell.status.snapTip')} onClick={() => setSnap({ enabled: !snap.enabled })}>{t('shell.snap')}</button>
        <button type="button" aria-pressed={snap.grid} title={t('shell.status.gridTip')} onClick={() => setSnap({ grid: !snap.grid })}>{t('shell.grid')}</button>
        <button type="button" aria-pressed={snap.ortho} title={t('shell.status.orthoTip')} onClick={() => setSnap({ ortho: !snap.ortho })}>{t('shell.ortho')}</button>
      </span>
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
