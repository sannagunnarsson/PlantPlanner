import { useEffect, useLayoutEffect, useRef } from 'react';
import { Maximize, Lock, LockOpen, EyeOff, Trash2, RotateCw, Copy, FlipHorizontal2, Group, Ungroup, Focus } from 'lucide-react';
import { t, useT } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { requestTool } from '@/ui/tools';
import { groupSelection, rotateSelectionBy, selectionHasGroup, toggleIsolate, ungroupSelection } from '@/ui/modifyActions';

export interface MenuItem {
  key: string;
  label: string;
  icon: 'fit' | 'lock' | 'unlock' | 'hide' | 'delete' | 'rotate' | 'copy' | 'mirror' | 'group' | 'ungroup' | 'isolate';
  disabled?: boolean;
  onSelect: () => void;
}

const ICONS = {
  fit: Maximize, lock: Lock, unlock: LockOpen, hide: EyeOff, delete: Trash2,
  rotate: RotateCw, copy: Copy, mirror: FlipHorizontal2, group: Group, ungroup: Ungroup, isolate: Focus,
};

/** Modify actions appended to the menu when something is selected (they read the stores themselves). */
function useModifyItems(): MenuItem[] {
  const tt = useT();
  const selection = useUiStore((s) => s.selection);
  const isolating = useUiStore((s) => s.isolateIds.length > 0);
  const has = selection.length > 0;
  const grouped = has && selectionHasGroup();
  return [
    { key: 'rotate90', icon: 'rotate', label: tt('mod.menu.rotate90'), disabled: !has, onSelect: () => rotateSelectionBy(90) },
    { key: 'copy', icon: 'copy', label: tt('shell.tool.copy'), disabled: !has, onSelect: () => void requestTool('copy') },
    { key: 'mirror', icon: 'mirror', label: tt('shell.tool.mirror'), disabled: !has, onSelect: () => void requestTool('mirror') },
    grouped
      ? { key: 'ungroup', icon: 'ungroup', label: tt('mod.menu.ungroup'), onSelect: ungroupSelection }
      : { key: 'group', icon: 'group', label: tt('mod.menu.group'), disabled: selection.length < 2, onSelect: groupSelection },
    { key: 'isolate', icon: 'isolate', label: isolating ? tt('mod.menu.isolateEnd') : tt('mod.menu.isolate'), disabled: !has && !isolating, onSelect: toggleIsolate },
  ];
}

export function ContextMenu({ x, y, items: baseItems, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const items = [...baseItems, ...useModifyItems()];
  // The viewport only reserves room for the base items: keep the longer menu inside its host.
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return;
    const over = el.offsetTop + el.offsetHeight - host.clientHeight + 4;
    if (over > 0) el.style.top = `${Math.max(0, el.offsetTop - over)}px`;
  }, [items.length]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('canvas.aria')}
      data-testid="canvas-menu"
      // The menu lives inside the viewport host: keep pointer/context events from reaching its handlers.
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
      style={{
        position: 'absolute', left: x, top: y, zIndex: 20, minWidth: 168, padding: 3,
        background: 'var(--color-paper)', border: '1px solid var(--color-rule-strong)', borderRadius: 'var(--radius-md)',
        boxShadow: '0 2px 6px rgb(0 0 0 / 0.12)', fontSize: 'var(--text-sm)',
      }}
    >
      {items.map((it) => {
        const Icon = ICONS[it.icon];
        return (
          <button
            key={it.key}
            role="menuitem"
            data-testid={`menu-${it.key}`}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onSelect();
            }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '5px 8px', border: 0,
              background: 'transparent', color: it.disabled ? 'var(--color-ink-3)' : 'var(--color-ink)',
              textAlign: 'left', cursor: it.disabled ? 'default' : 'pointer', borderRadius: 'var(--radius-sm)', font: 'inherit',
            }}
            onMouseEnter={(e) => !it.disabled && (e.currentTarget.style.background = 'var(--color-chrome-2)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <Icon size={14} strokeWidth={1.75} />
            {it.label}
          </button>
        );
      })}
    </div>
  );
}
