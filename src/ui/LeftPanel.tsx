import { builtinDefinitions } from '@/library/builtinDefinitions';
import { addComponentDefinition } from '@/commands/library';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import { useT, translate } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { setHidden, setLocked } from '@/commands/elements';
import type { Element, ElementType } from '@/domain/schema';
import { useShellStore, type LeftTab } from './shellStore';
import { setLayerLocked, setLayerVisible } from './layerCommands';
import { layerName } from './layerNames';
import { inActiveAlternative } from '@/commands/visibility';
import { requestTool } from './tools';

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

function ProjectTree() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const selection = useUiStore((s) => s.selection);
  const select = useUiStore((s) => s.select);
  const lang = useUiStore((s) => s.language);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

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

  if (!project) return <div className="pp-empty">{t('shell.noProject')}</div>;
  const toggle = (k: string) => setCollapsed((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  const total = Object.keys(project.elements).length;
  const sel = new Set(selection);

  const Chev = ({ k }: { k: string }) => (collapsed.has(k) ? <ChevronRight size={13} /> : <ChevronDown size={13} />);

  return (
    <div role="tree" aria-label={t('shell.tab.project')}>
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
                    return (
                      <div
                        key={el.id} role="treeitem" aria-selected={sel.has(el.id)} aria-disabled={!inAlt || undefined} tabIndex={0}
                        data-testid={`tree-el-${el.id}`} title={inAlt ? undefined : t('shell.tree.otherAlt')}
                        className={`pp-row${sel.has(el.id) ? ' is-selected' : ''}`} style={{ paddingLeft: 40, opacity: !inAlt ? 0.4 : el.hidden ? 0.55 : 1 }}
                        onClick={(e) => { if (inAlt) select([el.id], e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : 'replace'); }}
                        onKeyDown={(e) => { if (inAlt && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select([el.id]); } }}
                      >
                        <span className="pp-label">{elementLabel(el, t)}</span>
                        <span className="pp-actions">
                          <button
                            type="button" className={`pp-btn pp-sm-btn${lockedVia ? ' is-on' : ''}`}
                            title={el.locked ? t('shell.tree.unlock') : t('shell.tree.lock')} aria-label={`${el.locked ? t('shell.tree.unlock') : t('shell.tree.lock')}: ${elementLabel(el, t)}`}
                            aria-pressed={el.locked}
                            onClick={(e) => { e.stopPropagation(); execute(setLocked([el.id], !el.locked)); }}
                          >
                            {lockedVia ? <Lock size={12} /> : <LockOpen size={12} />}
                          </button>
                          <button
                            type="button" className={`pp-btn pp-sm-btn${el.hidden ? '' : ' is-on'}`}
                            title={el.hidden ? t('shell.tree.show') : t('shell.tree.hide')} aria-label={`${el.hidden ? t('shell.tree.show') : t('shell.tree.hide')}: ${elementLabel(el, t)}`}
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
    </div>
  );
}

function Library() {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof project>['componentDefinitions'][string][]>();
    // Project types first, then built-in (fictional demo) types not yet copied into the project.
    const own = project?.componentDefinitions ?? {};
    const all = [...Object.values(own), ...builtinDefinitions().filter((b) => !own[b.id])];
    for (const d of all) {
      const a = m.get(d.category) ?? [];
      a.push(d);
      m.set(d.category, a);
    }
    return Array.from(m.entries());
  }, [project]);

  if (!project) return <div className="pp-empty">{t('shell.noProject')}</div>;
  if (!groups.length) return <div className="pp-empty">{t('shell.lib.empty')}</div>;

  return (
    <div>
      {groups.map(([cat, defs]) => (
        <div key={cat}>
          <div className="pp-row pp-group-head" style={{ paddingLeft: 6 }} onClick={() => setCollapsed((s) => { const n = new Set(s); if (!n.delete(cat)) n.add(cat); return n; })}>
            {collapsed.has(cat) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            <span className="pp-label">{t(`shell.cat.${cat}`)}</span><span className="pp-count">{defs.length}</span>
          </div>
          {!collapsed.has(cat) && defs.map((d) => {
            return (
              <button
                key={d.id} type="button" title={d.name}
                className="pp-row" data-testid={`lib-${d.id}`}
                style={{ width: '100%', border: 0, background: undefined, paddingLeft: 24, textAlign: 'left', cursor: 'pointer' }}
                onClick={() => {
                  // Built-in types are copied into the project on first use so the project stays self-contained.
                  if (!project.componentDefinitions[d.id]) useProjectStore.getState().execute(addComponentDefinition(d));
                  useUiStore.getState().setPlacingDefinition(d.id);
                  requestTool('component');
                }}
              >
                <span className="pp-label">{d.name}</span>
                {!project.componentDefinitions[d.id] && <span className="pp-count" title={t('shell.lib.builtinHint')}>{t('shell.lib.builtin')}</span>}
                <span className="pp-count">{d.widthMm}×{d.depthMm}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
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
