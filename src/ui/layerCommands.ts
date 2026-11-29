/** Layer commands (undoable). Kept in the UI module because the shared command set has no layer edits yet. */
import type { Command } from '@/store/projectStore';
import type { Element, Id } from '@/domain/schema';
import { isEditable } from '@/commands/elements';

export function setLayerVisible(layerId: Id, visible: boolean): Command {
  return {
    label: visible ? 'Show layer' : 'Hide layer',
    apply: (d) => {
      const l = d.layers.find((x) => x.id === layerId);
      if (l) l.visible = visible;
    },
  };
}

export function setLayerLocked(layerId: Id, locked: boolean): Command {
  return {
    label: locked ? 'Lock layer' : 'Unlock layer',
    apply: (d) => {
      const l = d.layers.find((x) => x.id === layerId);
      if (l) l.locked = locked;
    },
  };
}

/** Patch the same fields on several elements at once (multi-selection property edits). */
export function patchElements(ids: Id[], patch: Partial<Element>, label = 'Edit properties'): Command {
  return {
    label,
    apply: (d) => {
      for (const id of ids) {
        const el = d.elements[id];
        if (el && isEditable(d, el)) Object.assign(el, patch);
      }
    },
  };
}
