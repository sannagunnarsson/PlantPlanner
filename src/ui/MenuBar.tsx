import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { setHidden, setLocked } from '@/commands/elements';
import { deleteSelection, duplicateSelection, redoWithLog, undoWithLog, zoomToSelection } from './selectionActions';
import { useShellStore } from './shellStore';
import { useEconStore } from './engineering/econStore';
import { openOptimiser } from '@/ui/optimisation/optimStore';
import { TOOLS, mod, requestTool, isToolImplemented, plannedMilestoneOf } from './tools';
import { openReferenceImagePicker } from '@/import/referenceImage';
import { alignSelection, distributeSelection, groupSelection, rotateSelectionBy, selectionHasGroup, toggleIsolate, ungroupSelection } from './modifyActions';
import { ALIGN_MODES } from '@/commands/modify';
import { visibleElements } from '@/commands/visibility';
import type { ToolId } from '@/store/uiStore';
import { runCommand, zoomBy, zoomExtents } from './commandLine';
import { openExportDialog } from '@/ui/export';
import { presetRouteNetwork } from '@/render2d/tools/route';
import type { NetworkKind } from '@/domain/schema';
import { exportCurrent, pickAndImport, loadDemo, loadExample, saveNow } from '@/app/projectSession';

const ROUTE_NETWORKS: [NetworkKind, string][] = [
  ['fuel', 'bränsle'], ['water-supply', 'framledning'], ['water-return', 'retur'], ['ventilation', 'ventilation'],
  ['flue-gas', 'rökgas'], ['electrical', 'el'], ['custom', 'egen'],
];

interface Item {
  label: string;
  shortcut?: string;
  onSelect?: () => void;
  disabled?: boolean;
  checked?: boolean;
  /** Not implemented yet: shown disabled with a "Planned" tooltip. */
  planned?: boolean;
  plannedTitle?: string;
  /** Flyout items (rendered as a submenu). */
  children?: Item[];
}
type Entry = Item | 'sep';
interface Menu {
  id: string;
  label: string;
  items: Entry[];
}

function useMenus(): Menu[] {
  const t = useT();
  const ui = useUiStore();
  const proj = useProjectStore();
  const shell = useShellStore.getState();
  const has = !!proj.project;
  const sel = ui.selection;
  const toggle = (k: 'left' | 'right' | 'bottom') => ui.setPanels({ [k]: !ui.panels[k] });
  const planned = (label: string): Item => ({ label, planned: true });
  const toolItem = (id: ToolId, def: (typeof TOOLS)[number], shortcut = def.key): Item => ({
    label: t(`shell.tool.${id}`), shortcut, checked: ui.tool === id, disabled: !has,
    planned: !isToolImplemented(id), plannedTitle: t('shell.plannedMilestone', { m: plannedMilestoneOf(id) }), onSelect: () => void requestTool(id),
  });

  return [
    {
      id: 'file', label: t('shell.menu.file'),
      items: [
        { label: t('shell.file.new'), onSelect: () => shell.openDialog('new') },
        { label: t('shell.file.open'), onSelect: () => shell.openDialog('open') },
        'sep',
        { label: t('shell.file.save'), shortcut: `${mod}S`, disabled: !has, onSelect: () => void saveNow() },
        { label: t('shell.file.saveVersion'), disabled: !has, onSelect: () => shell.openDialog('saveVersion') },
        { label: t('shell.file.versions'), disabled: !has, onSelect: () => shell.openDialog('versions') },
        { label: t('shell.file.duplicate'), disabled: !has, onSelect: () => shell.openDialog('duplicate') },
        'sep',
        { label: t('shell.file.export'), disabled: !has, onSelect: exportCurrent },
        {
          label: t('shell.file.exportAs'), disabled: !has,
          children: ([['svg', 'shell.file.exportSvg'], ['png', 'shell.file.exportPng'], ['csv', 'shell.file.exportCsv'], ['report', 'shell.file.exportReport']] as const)
            .map(([k, key]): Item => ({ label: t(key), onSelect: () => openExportDialog(k) })),
        },
        { label: t('shell.file.import'), onSelect: () => pickAndImport() },
        { label: t('shell.file.importReference'), disabled: !has, onSelect: () => void openReferenceImagePicker() },
        'sep',
        { label: t('shell.file.demo'), onSelect: () => void loadDemo() },
        { label: t('shell.file.example'), onSelect: () => void loadExample() },
      ],
    },
    {
      id: 'edit', label: t('shell.menu.edit'),
      items: [
        { label: t('shell.edit.undo'), shortcut: `${mod}Z`, disabled: !proj.undoStack.length, onSelect: undoWithLog },
        { label: t('shell.edit.redo'), shortcut: `${mod}Shift+Z`, disabled: !proj.redoStack.length, onSelect: redoWithLog },
        'sep',
        {
          label: t('shell.edit.delete'), shortcut: 'Del', disabled: !sel.length,
          onSelect: () => deleteSelection(),
        },
        { label: t('shell.edit.duplicate'), shortcut: `${mod}D`, disabled: !sel.length, onSelect: () => void duplicateSelection() },
        {
          label: t('shell.edit.selectAll'), disabled: !has,
          onSelect: () => ui.select(proj.project ? visibleElements(proj.project).map((e) => e.id) : []),
        },
        { label: t('shell.edit.deselect'), shortcut: 'Esc', disabled: !sel.length, onSelect: () => ui.select([]) },
      ],
    },
    {
      id: 'view', label: t('shell.menu.view'),
      items: [
        { label: t('shell.view.mode2d'), checked: ui.viewMode === '2d', onSelect: () => ui.setViewMode('2d') },
        { label: t('shell.view.mode3d'), checked: ui.viewMode === '3d', onSelect: () => ui.setViewMode('3d') },
        { label: t('shell.view.modeSplit'), checked: ui.viewMode === 'split', onSelect: () => ui.setViewMode('split') },
        'sep',
        { label: t('shell.view.leftPanel'), shortcut: `${mod}B`, checked: ui.panels.left, onSelect: () => toggle('left') },
        { label: t('shell.view.rightPanel'), checked: ui.panels.right, onSelect: () => toggle('right') },
        { label: t('shell.view.bottomPanel'), shortcut: `${mod}J`, checked: ui.panels.bottom, onSelect: () => toggle('bottom') },
        'sep',
        { label: t('shell.view.zoomIn'), onSelect: () => zoomBy(1.25) },
        { label: t('shell.view.zoomOut'), onSelect: () => zoomBy(0.8) },
        { label: t('shell.view.zoomExtents'), shortcut: `Home / ${mod}0`, disabled: !has, onSelect: () => void zoomExtents() },
        { label: t('shell.view.zoomSelection'), shortcut: 'Shift+Home / Z', disabled: !sel.length, onSelect: () => void zoomToSelection() },
        'sep',
        { label: `${t('shell.view.language')}: ${t('shell.help.swedish')}`, checked: ui.language === 'sv', onSelect: () => ui.setLanguage('sv') },
        { label: `${t('shell.view.language')}: ${t('shell.help.english')}`, checked: ui.language === 'en', onSelect: () => ui.setLanguage('en') },
      ],
    },
    {
      id: 'draw', label: t('shell.menu.draw'),
      items: [
        ...(['wall', 'room', 'opening', 'obstacle', 'component', 'route', 'dimension'] as const).map((id): Item => {
          const def = TOOLS.find((x) => x.id === id)!;
          return toolItem(id, def);
        }),
      ],
    },
    {
      id: 'modify', label: t('shell.menu.modify'),
      items: [
        ...(['move', 'copy', 'rotate', 'mirror', 'offset', 'trim', 'extend'] as const).map((id): Item => ({
          label: t(`shell.tool.${id}`), disabled: !has, onSelect: () => void requestTool(id),
        })),
        { label: t('mod.menu.rotate90'), disabled: !sel.length, onSelect: () => rotateSelectionBy(90) },
        'sep',
        {
          label: t('mod.menu.align'), disabled: sel.length < 2,
          children: ALIGN_MODES.map((m): Item => ({ label: t(`mod.align.${m}`), onSelect: () => alignSelection(m) })),
        },
        {
          label: t('mod.menu.distribute'), disabled: sel.length < 3,
          children: [
            { label: t('mod.menu.distributeX'), onSelect: () => distributeSelection('x') },
            { label: t('mod.menu.distributeY'), onSelect: () => distributeSelection('y') },
          ],
        },
        'sep',
        { label: t('mod.menu.group'), disabled: sel.length < 2, onSelect: groupSelection },
        { label: t('mod.menu.ungroup'), disabled: !sel.length || !selectionHasGroup(), onSelect: ungroupSelection },
        'sep',
        { label: t('shell.modify.lock'), disabled: !sel.length, onSelect: () => proj.execute(setLocked(sel, true)) },
        { label: t('shell.modify.unlock'), disabled: !sel.length, onSelect: () => proj.execute(setLocked(sel, false)) },
        { label: t('shell.modify.hide'), disabled: !sel.length, onSelect: () => proj.execute(setHidden(sel, true)) },
        { label: t('shell.modify.show'), disabled: !sel.length, onSelect: () => proj.execute(setHidden(sel, false)) },
        'sep',
        { label: ui.isolateIds.length ? t('mod.menu.isolateEnd') : t('mod.menu.isolate'), disabled: !ui.isolateIds.length && !sel.length, onSelect: toggleIsolate },
      ],
    },
    {
      id: 'systems', label: t('shell.menu.systems'),
      items: [
        toolItem('route', TOOLS.find((x) => x.id === 'route')!),
        {
          label: t('shell.systems.routeOf'), disabled: !has,
          children: ROUTE_NETWORKS.map(([net, kw]): Item => ({
            label: t(`shell.network.${net}`),
            onSelect: () => {
              // Active route tool: send the keyword; otherwise preset the network and start the tool.
              if (ui.tool === 'route') void runCommand(kw);
              else { presetRouteNetwork(net); if (!requestTool('route')) presetRouteNetwork(null); }
            },
          })),
        },
        planned(t('shell.systems.network')),
      ],
    },
    {
      id: 'analyze', label: t('shell.menu.analyze'),
      items: [{ label: t('shell.analyze.check'), disabled: !has, onSelect: () => { ui.setPanels({ bottom: true }); ui.setBottomTab('issues'); } }, { label: t('econ.menu'), disabled: !has, onSelect: () => useEconStore.getState().openSheet() }, { label: t('shell.analyze.placement'), disabled: !has, onSelect: () => openOptimiser() }],
    },
    {
      id: 'tools', label: t('shell.menu.tools'),
      items: [
        toolItem('measure', TOOLS.find((x) => x.id === 'measure')!),
        { label: t('shell.tool.calibrate'), checked: ui.tool === 'calibrate', disabled: !has, onSelect: () => void requestTool('calibrate') },
        'sep',
        { label: t('shell.snap'), shortcut: 'F3', checked: ui.snap.enabled, onSelect: () => ui.setSnap({ enabled: !ui.snap.enabled }) },
        { label: t('shell.grid'), checked: ui.snap.grid, onSelect: () => ui.setSnap({ grid: !ui.snap.grid }) },
        { label: t('shell.ortho'), shortcut: 'F8', checked: ui.snap.ortho, onSelect: () => ui.setSnap({ ortho: !ui.snap.ortho }) },
      ],
    },
    {
      id: 'help', label: t('shell.menu.help'),
      items: [
        { label: t('shell.help.swedish'), checked: ui.language === 'sv', onSelect: () => ui.setLanguage('sv') },
        { label: t('shell.help.english'), checked: ui.language === 'en', onSelect: () => ui.setLanguage('en') },
        'sep',
        planned(t('shell.help.shortcuts')),
      ],
    },
  ];
}

export function MenuBar() {
  const t = useT();
  const menus = useMenus();
  const [open, setOpen] = useState<number | null>(null);
  const [sub, setSub] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const focusItem = useRef<'first' | 'last' | null>(null);

  useEffect(() => setSub(null), [open]);

  useEffect(() => {
    if (open === null) return;
    const onDown = (e: MouseEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open === null) return;
    const items = barRef.current?.querySelectorAll<HTMLButtonElement>('[data-menu-open="true"] [role^="menuitem"]:not(:disabled)');
    if (!items?.length) return;
    (focusItem.current === 'last' ? items[items.length - 1] : items[0])?.focus();
    focusItem.current = null;
  }, [open]);

  const topButtons = () => Array.from(barRef.current?.querySelectorAll<HTMLButtonElement>('.pp-menu-top') ?? []);
  const moveTop = (from: number, dir: number, openIt: boolean) => {
    const n = menus.length;
    const next = (from + dir + n) % n;
    topButtons()[next]?.focus();
    if (openIt) { focusItem.current = 'first'; setOpen(next); }
  };

  const onTopKey = (e: KeyboardEvent, i: number) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); moveTop(i, 1, open !== null); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveTop(i, -1, open !== null); }
    else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusItem.current = 'first'; setOpen(i); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem.current = 'last'; setOpen(i); }
    else if (e.key === 'Escape') setOpen(null);
  };

  const onMenuKey = (e: KeyboardEvent, i: number) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)'));
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(idx + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(idx - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); moveTop(i, 1, true); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveTop(i, -1, true); }
    else if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      setOpen(null);
      topButtons()[i]?.focus();
    }
  };

  return (
    <div ref={barRef} className="pp-menubar" role="menubar" aria-label={t('shell.menubar')}>
      <span className="pp-menubar-title">{t('shell.app')}</span>
      {menus.map((m, i) => (
        <div key={m.id} style={{ position: 'relative' }} data-menu-open={open === i}>
          <button
            type="button" role="menuitem" className="pp-menu-top" aria-haspopup="menu" aria-expanded={open === i}
            tabIndex={i === 0 || open === i ? 0 : -1}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => open !== null && setOpen(i)}
            onKeyDown={(e) => onTopKey(e, i)}
          >
            {m.label}
          </button>
          {open === i && (
            <div className="pp-menu" role="menu" aria-label={m.label} onKeyDown={(e) => onMenuKey(e, i)}>
              {m.items.map((it, k) =>
                it === 'sep' ? (
                  <div key={k} className="pp-menu-sep" role="separator" />
                ) : (
                  it.children ? (
                    <div key={k} style={{ position: 'relative' }}>
                      <button
                        type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub === k}
                        className="pp-menu-item" disabled={it.disabled}
                        onClick={() => setSub(sub === k ? null : k)}
                        onMouseEnter={() => !it.disabled && setSub(k)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault(); e.stopPropagation(); setSub(k);
                            setTimeout(() => e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.pp-submenu [role="menuitem"]')?.focus(), 0);
                          }
                        }}
                      >
                        <span>{it.label}</span>
                        <ChevronRight className="pp-kbd" size={12} />
                      </button>
                      {sub === k && (
                        <div className="pp-menu pp-submenu" role="menu" aria-label={it.label} style={{ position: 'absolute', left: '100%', top: 0 }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft') {
                              e.preventDefault(); e.stopPropagation(); setSub(null);
                              e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(':scope > button')?.focus();
                            }
                          }}>
                          {it.children.map((c, j) => (
                            <button key={j} type="button" role="menuitem" className="pp-menu-item" disabled={c.disabled}
                              onClick={() => { setOpen(null); setSub(null); c.onSelect?.(); }}>
                              <span>{c.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                  <button
                    key={k} type="button" role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                    aria-checked={it.checked} className="pp-menu-item"
                    disabled={it.disabled || it.planned} title={it.planned ? (it.plannedTitle ?? t('shell.planned')) : undefined}
                    onMouseEnter={() => setSub(null)}
                    onClick={() => { setOpen(null); it.onSelect?.(); }}
                  >
                    {it.checked && <Check className="pp-check" size={12} />}
                    <span>{it.label}</span>
                    {it.planned ? <span className="pp-kbd">{t('shell.planned')}</span> : it.shortcut && <span className="pp-kbd">{it.shortcut}</span>}
                  </button>
                  )
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
