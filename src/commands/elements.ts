/**
 * Command factories for element edits. UI code builds commands here and passes them
 * to useProjectStore.getState().execute(). Locked elements and locked layers are
 * protected: commands silently skip them and callers should check `isEditable` first
 * to give feedback.
 */
import type { Command } from '@/store/projectStore';
import type { Element, Id, Project, Vec2 } from '@/domain/schema';
import { reattachRoutes } from '@/networks/follow';

export function newId(prefix = 'el'): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function isEditable(project: Project, el: Element): boolean {
  if (el.locked) return false;
  const layer = project.layers.find((l) => l.id === el.layerId);
  return !layer?.locked;
}

export function addElements(elements: Element[], label?: string): Command {
  return {
    label: label ?? (elements.length === 1 ? `Add ${elements[0]!.type}` : `Add ${elements.length} objects`),
    ...(label ? {} : elements.length === 1
      ? { labelKey: `cmd.add.${elements[0]!.type}` }
      : { labelKey: 'cmd.add.many', labelVars: { n: elements.length } }),
    apply: (d) => {
      const active = d.activeAlternativeId;
      for (const el of elements) {
        // New equipment and routes drawn while an alternative is active belong to it; rooms/walls/openings stay shared.
        if (active && (el.type === 'component' || el.type === 'route') && el.alternativeIds.length === 0
          && d.alternatives.some((a) => a.id === active)) {
          d.elements[el.id] = { ...el, alternativeIds: [active] } as Element;
        } else d.elements[el.id] = el;
      }
    },
  };
}

export function deleteElements(ids: Id[]): Command {
  return {
    label: `Delete ${ids.length} object${ids.length === 1 ? '' : 's'}`,
    labelKey: ids.length === 1 ? 'cmd.delete.one' : 'cmd.delete.many',
    labelVars: { n: ids.length },
    apply: (d) => {
      const removed = new Set<Id>();
      for (const id of ids) {
        const el = d.elements[id];
        if (el && isEditable(d, el)) {
          delete d.elements[id];
          removed.add(id);
        }
      }
      // Cascade: openings hosted by removed walls go with them.
      for (const el of Object.values(d.elements)) {
        if (el.type === 'opening' && removed.has(el.hostWallId)) delete d.elements[el.id];
      }
    },
  };
}

/** Patch arbitrary fields of one element (property panel edits). */
export function updateElement(id: Id, patch: Partial<Element>, label = 'Edit properties'): Command {
  return {
    label,
    labelKey: label === 'Edit properties' ? 'cmd.editProps' : undefined,
    apply: (d) => {
      const el = d.elements[id];
      if (!el) return;
      // Lock toggling must still work on locked elements.
      const onlyLock = Object.keys(patch).every((k) => k === 'locked' || k === 'hidden');
      if (!onlyLock && !isEditable(d, el)) return;
      Object.assign(el, patch);
      if (el.type === 'component' || el.type === 'room') reattachRoutes(d, [id]);
    },
  };
}

/** Translate elements by a world-mm delta. Openings follow their host walls automatically. */
export function moveElements(ids: Id[], delta: Vec2): Command {
  const add = (p: Vec2) => {
    p.x += delta.x;
    p.y += delta.y;
  };
  return {
    label: `Move ${ids.length} object${ids.length === 1 ? '' : 's'}`,
    labelKey: ids.length === 1 ? 'cmd.move.one' : 'cmd.move.many',
    labelVars: { n: ids.length },
    apply: (d) => {
      for (const id of ids) {
        const el = d.elements[id];
        if (!el || !isEditable(d, el)) continue;
        switch (el.type) {
          case 'room':
            el.outline.forEach(add);
            el.storage?.outputs.forEach((o) => add(o.position));
            break;
          case 'wall':
            add(el.start);
            add(el.end);
            break;
          case 'dimension':
            add(el.a);
            add(el.b);
            break;
          case 'route':
            for (const p of el.points) add(p);
            break;
          case 'obstacle':
          case 'component':
          case 'reference-image':
            add(el.position);
            break;
          case 'opening':
            break; // parametric on host wall
        }
      }
      reattachRoutes(d, ids);
    },
  };
}

export function setLocked(ids: Id[], locked: boolean): Command {
  return {
    label: locked ? 'Lock' : 'Unlock',
    labelKey: locked ? 'cmd.lock' : 'cmd.unlock',
    apply: (d) => {
      for (const id of ids) {
        const el = d.elements[id];
        if (el) el.locked = locked;
      }
    },
  };
}

export function setHidden(ids: Id[], hidden: boolean): Command {
  return {
    label: hidden ? 'Hide' : 'Show',
    labelKey: hidden ? 'cmd.hide' : 'cmd.show',
    apply: (d) => {
      for (const id of ids) {
        const el = d.elements[id];
        if (el) el.hidden = hidden;
      }
    },
  };
}

export function renameProject(name: string): Command {
  return { label: 'Rename project', labelKey: 'cmd.renameProject', apply: (d) => void (d.name = name) };
}
