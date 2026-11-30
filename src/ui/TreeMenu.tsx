import { useEffect, useLayoutEffect, useRef } from 'react';
import { Copy, Eye, EyeOff, Lock, LockOpen, Maximize, PencilLine, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isEditable, setHidden, setLocked } from '@/commands/elements';
import { deleteSelection, duplicateSelection, focusPropertyName, zoomToSelection } from './selectionActions';
import { useShellStore } from './shellStore';
import { mod } from './tools';

/**
 * Right-click menu of a project-tree row. Acts on the current selection (the row is selected first if it
 * was not part of it). Same look as the canvas context menu (render2d/ContextMenu).
 */
export function TreeMenu({ x, y, id, onClose, onRename }: { x: number; y: number; id: string; onClose: () => void; onRename: (id: string) => void }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const project = useProjectStore((s) => s.project);
  const execute = useProjectStore((s) => s.execute);
  const selection = useUiStore((s) => s.selection);
  const els = project ? selection.map((i) => project.elements[i]).filter((e) => !!e) : [];
  const single = els.length === 1;
  const allLocked = els.length > 0 && els.every((e) => e!.locked);
  const allHidden = els.length > 0 && els.every((e) => e!.hidden);
  const ids = els.map((e) => e!.id);

  const items: { key: string; label: string; icon: typeof Copy; kbd?: string; disabled?: boolean; danger?: boolean; sep?: boolean; run: () => void }[] = [
    {
      key: 'rename', label: t('shell.tree.rename'), icon: PencilLine, kbd: 'F2', disabled: !single,
      run: () => {
        const el = project?.elements[id];
        if (el && !isEditable(project!, el)) useShellStore.getState().notify(t('canvas.locked'));
        else onRename(id);
      },
    },
    { key: 'props', label: t('shell.tree.editProps'), icon: SlidersHorizontal, disabled: !single, run: focusPropertyName },
    { key: 'duplicate', label: t('shell.edit.duplicate'), icon: Copy, kbd: `${mod}D`, run: () => void duplicateSelection() },
    { key: 'delete', label: t('shell.tree.delete'), icon: Trash2, kbd: 'Del', run: () => void deleteSelection() },
    { key: 'hide', label: allHidden ? t('shell.tree.show') : t('shell.tree.hide'), icon: allHidden ? Eye : EyeOff, run: () => execute(setHidden(ids, !allHidden)) },
    { key: 'lock', label: allLocked ? t('shell.tree.unlock') : t('shell.tree.lock'), icon: allLocked ? LockOpen : Lock, run: () => execute(setLocked(ids, !allLocked)) },
    { key: 'zoom', label: t('shell.tree.zoomTo'), icon: Maximize, kbd: 'Shift+Home', run: () => void zoomToSelection() },
  ];

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 4))}px`;
  }, [x, y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length]?.focus();
      }
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="pp-tree-menu" role="menu" aria-label={t('shell.tree.menu')} data-testid="tree-menu" style={{ left: x, top: y }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      {items.map((it) => {
        const Icon = it.icon;
        return (
          <button key={it.key} type="button" role="menuitem" data-testid={`tree-menu-${it.key}`} disabled={it.disabled}
            style={it.danger ? { color: 'var(--color-danger)' } : undefined}
            onClick={() => { onClose(); it.run(); }}>
            <Icon size={14} strokeWidth={1.75} />{it.label}{it.kbd && <span className="pp-kbd">{it.kbd}</span>}
          </button>
        );
      })}
    </div>
  );
}
