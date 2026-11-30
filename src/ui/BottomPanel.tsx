import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useT, translate } from '@/i18n';
import { useUiStore, type BottomTab } from '@/store/uiStore';
import { useProjectStore, type HistoryEntry } from '@/store/projectStore';
import { useShellStore } from './shellStore';
import { runCommand } from './commandLine';
import { useToolPrompt } from '@/render2d/tools/promptStore';
import { forwardToolKey, hasActiveTool } from '@/render2d/Viewport2D';
import { IssuesTab, useIssues } from './IssuesTab';

export function BottomPanel() {
  const t = useT();
  const tab = useUiStore((s) => s.bottomTab);
  const setTab = useUiStore((s) => s.setBottomTab);
  const tabs: [BottomTab, string][] = [['issues', t('shell.bottom.issues')], ['history', t('shell.bottom.history')], ['command', t('shell.bottom.command')]];
  const issueCount = useIssues().length;
  const current: BottomTab = tabs.some(([id]) => id === tab) ? tab : 'command';
  return (
    <>
      <div className="pp-panel-head" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="pp-tab" aria-selected={current === id} onClick={() => setTab(id)}>
            {label}{id === 'issues' && issueCount > 0 && <span className="pp-count" data-testid="issue-count" style={{ marginLeft: 6 }}>{issueCount}</span>}
          </button>
        ))}
      </div>
      {current === 'issues' && <IssuesTab />}
      {current === 'history' && <History />}
      {current === 'command' && <CommandTab />}
    </>
  );
}

function History() {
  const t = useT();
  const undoStack = useProjectStore((s) => s.undoStack);
  const redoStack = useProjectStore((s) => s.redoStack);
  const lang = useUiStore((s) => s.language);
  if (!undoStack.length && !redoStack.length) return <div className="pp-scroll"><div className="pp-empty">{t('shell.history.empty')}</div></div>;
  const fmt = new Intl.DateTimeFormat(lang === 'sv' ? 'sv-SE' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const entryLabel = (h: HistoryEntry) => (h.labelKey ? translate(lang, h.labelKey, h.labelVars) : h.label);
  const row = (h: HistoryEntry, n: number, style: CSSProperties, testid: string) => (
    <div key={`${testid}-${n}`} className="pp-row" data-testid={testid} style={{ paddingLeft: 8, ...style }}>
      <span className="pp-count" style={{ width: 28, textAlign: 'right', paddingLeft: 0, paddingRight: 8 }}>{n}</span>
      <span className="pp-label">{entryLabel(h)}</span>
      <span className="pp-count">{fmt.format(new Date(h.at))}</span>
    </div>
  );
  return (
    <div className="pp-scroll" style={{ background: 'var(--color-paper)' }}>
      {/* Undone steps (redo-able) sit above the current state, greyed out; farthest future first. */}
      {redoStack.map((h, i) => row(h, undoStack.length + redoStack.length - i, { opacity: 0.45, fontStyle: 'italic' }, 'history-redo'))}
      {[...undoStack].reverse().map((h, i) => row(h, undoStack.length - i, { opacity: i === 0 ? 1 : 0.8, fontWeight: i === 0 ? 500 : 400 }, 'history-done'))}
    </div>
  );
}

function CommandTab() {
  const t = useT();
  const log = useShellStore((s) => s.log);
  const [value, setValue] = useState('');
  const hist = useRef<string[]>([]);
  const histIdx = useRef(-1);
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [log.length]);

  const toolPrompt = useToolPrompt((s) => s.prompt);
  const submit = () => {
    if (!value.trim()) {
      if (toolPrompt) forwardToolKey('Enter'); // empty Enter finishes the active tool step (AutoCAD style)
      return;
    }
    hist.current.unshift(value);
    histIdx.current = -1;
    void runCommand(value);
    setValue('');
  };
  return (
    <>
      <div ref={logRef} className="pp-cmd-log" aria-live="polite">
        <div className="pp-log-out">{t('shell.cmd.welcome')}</div>
        {log.map((l) => (
          <div key={l.id} className={`pp-log-${l.kind}`}>{l.kind === 'in' ? '> ' : '  '}{l.text}</div>
        ))}
      </div>
      <div className="pp-cmd-line" onMouseDown={(e) => { if (e.target !== e.currentTarget.querySelector('input')) { e.preventDefault(); e.currentTarget.querySelector<HTMLInputElement>('input')?.focus(); } }}>
        <span data-testid="cmd-prompt" title={toolPrompt ?? undefined} style={toolPrompt ? { maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : undefined}>{toolPrompt ?? t('shell.cmd.prompt')}</span>
        <input
          data-command-input aria-label={t('shell.cmd.prompt')} placeholder={t('shell.cmd.placeholder')}
          value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
            else if (e.key === 'ArrowUp') {
              e.preventDefault();
              histIdx.current = Math.min(histIdx.current + 1, hist.current.length - 1);
              setValue(hist.current[histIdx.current] ?? '');
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              histIdx.current = Math.max(histIdx.current - 1, -1);
              setValue(hist.current[histIdx.current] ?? '');
            } else if (e.key === 'Escape') {
              // Same as on the canvas: one Esc = one step back (cancel the tool step, else leave the tool).
              e.stopPropagation();
              setValue('');
              if (hasActiveTool() && !forwardToolKey('Escape')) {
                useUiStore.getState().setTool('select');
                useUiStore.getState().select([]);
              }
              e.currentTarget.blur(); // focus returns to the canvas, so the next Esc/shortcut behaves as there
            }
          }}
        />
      </div>
    </>
  );
}
