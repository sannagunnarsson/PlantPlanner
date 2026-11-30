import { LibraryPanel } from './library/LibraryPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, LockOpen, Trash2 } from 'lucide-react';
import { useT, translate } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, setHidden, setLocked, updateElement } from '@/commands/elements';
import type { Element, ElementType } from '@/domain/schema';
import { useShellStore, type LeftTab } from './shellStore';
import { setLayerLocked, setLayerVisible } from './layerCommands';
import { layerName } from './layerNames';
import { inActiveAlternative } from '@/commands/visibility';
import { deleteSelection, zoomToSelection } from './selectionActions';
import { TreeMenu } from './TreeMenu';

const TYPE_ORDER: ElementType[] = ['room', 'wall', 'opening', 'obstacle', 'component', 'route', 'dimension', 'reference-image'];

export function LeftPanel() {
  const t = useT();
  const tab = useShellStore((s) => s.leftTab);
  const setTab = useShellStore((s) => s.setLeftTab);
  const tabs: [LeftTab, string][] = [['project', t('shell.tab.project')], ['library', t('shell.tab.library')], ['layers', t('shell.tab.layers')]];
  return (
    <>
      <div className="pp-panel-head" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" className="pp-tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="pp-scroll" role="tabpanel">
        {tab === 'project' && <ProjectTree />}
        {tab === 'library' && <Library />}
        {tab === 'layers' && <Layers />}
      </div>
    </>
  );
}

function elementLabel(el: Element, t: (k: string) => string): string {
  return el.name || `${t(`shell.type.${el.type}`)} ${el.id.split('_').pop()}`;
}

/** Inline rename field. Enter commits, Esc cancels, blur commits. */
function RenameInput({ initial, label, onDone }: { initial: string; label: string; onDone: (value: string | null) => void }) {
  const [text, setText] = useState(initial);
  const done = useRef(false);
  const finish = (v: string | null) => { if (!done.current) { done.current = true; onDone(v); } };
  return (
    <input
      className="pp-rename" aria-label={label} data-testid="tree-rename" value={text} autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(text); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      }}
    />
  );
}

/**
 * Project tree. Interaction conventions (also used by the canvas, which shares `uiStore.selection`):
 * click = select, Shift+click = range over the visible rows, Ctrl/Cmd+click = toggle, double-click = select + zoom to
 * the object, F2 / context menu "Byt namn" = inline rename ("Redigera egenskaper" focuses the property grid name field),
 * right-click = context menu, Delete/Backspace = delete selection, hover icon = delete that row (or the whole
 * selection when the row is part of it).
 */
function ProjectTree() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const selection = useUiStore((s) => s.selection);
  const select = useUiStore((s) => s.select);
  const lang = useUiStore((s) => s.language);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const anchor = useRef<string | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, Map<ElementType, Element[]>>();
    if (!project) return map;
    for (const lv of project.levels) map.set(lv.id, new Map());
    for (const el of Object.values(project.elements)) {
      const lv = map.get(el.levelId) ?? map.set(el.levelId, new Map()).get(el.levelId)!;
      const arr = lv.get(el.type) ?? [];
      arr.push(el);
      lv.set(el.type, arr);
    }
    // Stable order (by name) so undo/redo never reshuffles rows.
    const lang = useUiStore.getState().language;
    const label = (e: Element) => elementLabel(e, (k) => translate(lang, k));
    for (const lv of map.values()) for (const arr of lv.values()) arr.sort((a, b) => label(a).localeCompare(label(b), lang) || a.id.localeCompare(b.id));
    return map;
  }, [project, lang]);

  /** Selectable rows in display order (collapsed groups and other-alternative rows excluded): the basis of Shift ranges and arrow keys. */
  const order = useMemo(() => {
    const out: string[] = [];
    if (!project) return out;
    for (const lv of project.levels) {
      const lk = `lv:${lv.id}`;
      if (collapsed.has(lk)) continue;
      const types = grouped.get(lv.id);
      for (const ty of TYPE_ORDER) {
        if (collapsed.has(`${lk}:${ty}`)) continue;
        for (const el of types?.get(ty) ?? []) if (inActiveAlternative(project, el)) out.push(el.id);
      }
    }
    return out;
  }, [project, grouped, collapsed]);

  // Selection changed elsewhere (canvas, 3D, issues): expand the row's groups and scroll it into view.
  useEffect(() => {
    const id = selection[selection.length - 1];
    const el = id ? project?.elements[id] : undefined;
    if (!id || !el) return;
    const keys = [`lv:${el.levelId}`, `lv:${el.levelId}:${el.type}`].filter((k) => collapsed.has(k));
    if (keys.length) setCollapsed((s) => { const n = new Set(s); keys.forEach((k) => n.delete(k)); return n; });
    const raf = requestAnimationFrame(() => document.querySelector(`[data-testid="tree-el-${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(raf);
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!project) return <div className="pp-empty">{t('shell.noProject')}</div>;
  const toggle = (k: string) => setCollapsed((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const total = Object.keys(project.elements).length;
  const sel = new Set(selection);

  const Chev = ({ k }: { k: string }) => (collapsed.has(k) ? <ChevronRight size={13} /> : <ChevronDown size={13} />);

  const rangeTo = (id: string): string[] => {
    const a = order.indexOf(anchor.current ?? '');
    const b = order.indexOf(id);
    if (a < 0 || b < 0) return [id];
    return order.slice(Math.min(a, b), Math.max(a, b) + 1);
  };
  const onRowClick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && anchor.current) select(rangeTo(id), e.ctrlKey || e.metaKey ? 'add' : 'replace');
    else if (e.ctrlKey || e.metaKey) { select([id], 'toggle'); anchor.current = id; }
    else { select([id]); anchor.current = id; }
  };
  const startRename = (id: string) => {
    const el = project.elements[id];
    if (!el) return;
    if (!isEditable(project, el)) { useShellStore.getState().notify(t('canvas.locked')); return; }
    select([id]);
    anchor.current = id;
    setRenaming(id);
  };
  const finishRename = (id: string, value: string | null) => {
    setRenaming(null);
    const el = useProjectStore.getState().project?.elements[id];
    if (value !== null && el) {
      const v = value.trim();
      if (v !== elementLabel(el, t) && v !== el.name) execute(updateElement(id, { name: v }));
    }
    // Hand focus back to the row so keyboard navigation continues.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="tree-el-${CSS.escape(id)}"]`)?.focus());
  };
  const focusRow = (id: string) => document.querySelector<HTMLElement>(`[data-testid="tree-el-${CSS.escape(id)}"]`)?.focus();
  const onRowKey = (e: React.KeyboardEvent, id: string) => {
    if (e.target !== e.currentTarget) return; // keys inside the row's buttons / rename field are theirs
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select([id]); anchor.current = id; }
    else if (e.key === 'F2') { e.preventDefault(); startRename(id); }
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation(); // the window-level shortcut would delete a second time
      deleteSelection(useUiStore.getState().selection.includes(id) ? undefined : [id]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = order[order.indexOf(id) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      if (e.shiftKey) { if (!anchor.current) anchor.current = id; select(rangeTo(next)); }
      else { select([next]); anchor.current = next; }
      focusRow(next);
    }
  };

  return (
    <div role="tree" aria-label={t('shell.tab.project')} aria-multiselectable="true">
      <div className="pp-row pp-group-head" style={{ paddingLeft: 6 }}>
        <span className="pp-label" style={{ fontWeight: 600 }}>{project.name}</span>
        <span className="pp-count">{total}</span>
      </div>
      {project.levels.map((lv) => {
        const types = grouped.get(lv.id) ?? new Map<ElementType, Element[]>();
        const lk = `lv:${lv.id}`;
        const count = Array.from(types.values()).reduce((n, a) => n + a.length, 0);
        return (
          <div key={lv.id} role="group">
            <div className="pp-row pp-group-head" role="treeitem" aria-expanded={!collapsed.has(lk)} style={{ paddingLeft: 6 }} onClick={() => toggle(lk)}>
              <Chev k={lk} /><span className="pp-label">{lv.name}</span><span className="pp-count">{count}</span>
            </div>
            {!collapsed.has(lk) && count === 0 && <div className="pp-empty" style={{ paddingLeft: 26 }}>{t('shell.tree.empty')}</div>}
            {!collapsed.has(lk) && TYPE_ORDER.filter((ty) => types.get(ty)?.length).map((ty) => {
              const els = types.get(ty)!;
              const tk = `${lk}:${ty}`;
              return (
                <div key={ty} role="group">
                  <div className="pp-row" role="treeitem" aria-expanded={!collapsed.has(tk)} style={{ paddingLeft: 20 }} onClick={() => toggle(tk)}>
                    <Chev k={tk} /><span className="pp-label">{t(`shell.types.${ty}`)}</span><span className="pp-count">{els.length}</span>
                  </div>
                  {!collapsed.has(tk) && els.map((el) => {
                    const layer = project.layers.find((l) => l.id === el.layerId);
                    const lockedVia = el.locked || !!layer?.locked;
                    const inAlt = inActiveAlternative(project, el);
                    const name = elementLabel(el, t);
                    return (
                      <div
                        key={el.id} role="treeitem" aria-selected={sel.has(el.id)} aria-disabled={!inAlt || undefined} tabIndex={0}
                        data-testid={`tree-el-${el.id}`} title={inAlt ? undefined : t('shell.tree.otherAlt')}
                        className={`pp-row${sel.has(el.id) ? ' is-selected' : ''}`} style={{ paddingLeft: 40, opacity: !inAlt ? 0.4 : el.hidden ? 0.55 : 1 }}
                        onClick={(e) => { if (inAlt) onRowClick(e, el.id); }}
                        onDoubleClick={() => { if (inAlt) { select([el.id]); anchor.current = el.id; zoomToSelection([el.id]); } }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          if (!inAlt) return;
                          if (!sel.has(el.id)) { select([el.id]); anchor.current = el.id; }
                          setMenu({ x: e.clientX, y: e.clientY, id: el.id });
                        }}
                        onKeyDown={(e) => { if (inAlt) onRowKey(e, el.id); }}
                      >
                        {renaming === el.id
                          ? <RenameInput initial={name} label={t('shell.tree.renameField')} onDone={(v) => finishRename(el.id, v)} />
                          : <span className="pp-label">{name}</span>}
                        <span className="pp-actions" onDoubleClick={(e) => e.stopPropagation()}>
                          <button
                            type="button" className="pp-btn pp-sm-btn pp-del" data-testid={`tree-del-${el.id}`}
                            title={t('shell.tree.delete')} aria-label={`${t('shell.tree.delete')}: ${name}`}
                            onClick={(e) => { e.stopPropagation(); deleteSelection(sel.has(el.id) ? undefined : [el.id]); }}
                          >
                            <Trash2 size={12} />
                          </button>
                          <button
                            type="button" className={`pp-btn pp-sm-btn${lockedVia ? ' is-on' : ''}`}
                            title={el.locked ? t('shell.tree.unlock') : t('shell.tree.lock')} aria-label={`${el.locked ? t('shell.tree.unlock') : t('shell.tree.lock')}: ${name}`}
                            aria-pressed={el.locked}
                            onClick={(e) => { e.stopPropagation(); execute(setLocked([el.id], !el.locked)); }}
                          >
                            {lockedVia ? <Lock size={12} /> : <LockOpen size={12} />}
                          </button>
                          <button
                            type="button" className={`pp-btn pp-sm-btn${el.hidden ? '' : ' is-on'}`}
                            title={el.hidden ? t('shell.tree.show') : t('shell.tree.hide')} aria-label={`${el.hidden ? t('shell.tree.show') : t('shell.tree.hide')}: ${name}`}
                            aria-pressed={el.hidden}
                            onClick={(e) => { e.stopPropagation(); execute(setHidden([el.id], !el.hidden)); }}
                          >
                            {el.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        );
      })}
      {menu && <TreeMenu x={menu.x} y={menu.y} id={menu.id} onClose={() => setMenu(null)} onRename={startRename} />}
    </div>
  );
}

function Library() {
  return <LibraryPanel />;
}

function Layers() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  if (!project) return <div className="pp-empty">{t('shell.noProject')}</div>;
  return (
    <div>
      {project.layers.map((l) => (
        <div key={l.id} className="pp-row" style={{ paddingLeft: 4, opacity: l.visible ? 1 : 0.55 }}>
          <span className="pp-swatch" style={{ background: l.color }} />
          <span className="pp-label">{layerName(l, t)}</span>
          <span className="pp-actions">
            <button
              type="button" className={`pp-btn pp-sm-btn${l.visible ? ' is-on' : ''}`} aria-pressed={!l.visible}
              title={l.visible ? t('shell.layers.hideLayer', { name: layerName(l, t) }) : t('shell.layers.showLayer', { name: layerName(l, t) })}
              aria-label={l.visible ? t('shell.layers.hideLayer', { name: layerName(l, t) }) : t('shell.layers.showLayer', { name: layerName(l, t) })}
              onClick={() => execute(setLayerVisible(l.id, !l.visible))}
            >
              {l.visible ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
            <button
              type="button" className={`pp-btn pp-sm-btn${l.locked ? ' is-on' : ''}`} aria-pressed={l.locked}
              title={l.locked ? t('shell.layers.unlockLayer', { name: layerName(l, t) }) : t('shell.layers.lockLayer', { name: layerName(l, t) })}
              aria-label={l.locked ? t('shell.layers.unlockLayer', { name: layerName(l, t) }) : t('shell.layers.lockLayer', { name: layerName(l, t) })}
              onClick={() => execute(setLayerLocked(l.id, !l.locked))}
            >
              {l.locked ? <Lock size={12} /> : <LockOpen size={12} />}
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
