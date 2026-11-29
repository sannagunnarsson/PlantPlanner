import { useEffect, useRef } from 'react';
import { Maximize, Lock, LockOpen, EyeOff, Trash2 } from 'lucide-react';
import { t } from '@/i18n';

export interface MenuItem {
  key: string;
  label: string;
  icon: 'fit' | 'lock' | 'unlock' | 'hide' | 'delete';
  disabled?: boolean;
  onSelect: () => void;
}

const ICONS = { fit: Maximize, lock: Lock, unlock: LockOpen, hide: EyeOff, delete: Trash2 };

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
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
