/** Design-alternative commands (undoable). */
import type { Command } from '@/store/projectStore';
import type { Id } from '@/domain/schema';

/** Switch the active alternative; `null` shows every element (base + all alternatives). */
export function setActiveAlternative(id: Id | null): Command {
  return {
    label: 'Switch alternative',
    labelKey: 'cmd.setAlternative',
    apply: (d) => {
      if (id !== null && !d.alternatives.some((a) => a.id === id)) return;
      d.activeAlternativeId = id;
    },
  };
}
