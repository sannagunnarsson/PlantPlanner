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

/** What deleting `ids` would do, so the UI can warn before anything is removed. */
export interface DeletionImpact {
  /** Selected elements that will be deleted (exist and are editable). */
  direct: Id[];
  /** Openings hosted by deleted walls that go with them (not themselves selected). */
  cascadedOpenings: Id[];
  /** Routes that survive but lose their fromPort/toPort because the referenced element is deleted. */
  detachedRoutes: Id[];
  /** Selected elements that are locked (or on a locked layer) and are therefore kept. */
  lockedSkipped: Id[];
}

export function deletionImpact(project: Project, ids: readonly Id[]): DeletionImpact {
  const direct: Id[] = [];
  const lockedSkipped: Id[] = [];
  for (const id of new Set(ids)) {
    const el = project.elements[id];
    if (!el) continue;
    (isEditable(project, el) ? direct : lockedSkipped).push(id);
  }
  const removed = new Set<Id>(direct);
  const cascadedOpenings: Id[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type === 'opening' && !removed.has(el.id) && removed.has(el.hostWallId)) cascadedOpenings.push(el.id);
  }
  for (const id of cascadedOpenings) removed.add(id);
  const detachedRoutes: Id[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type !== 'route' || removed.has(el.id)) continue;
    if ((el.fromPort && removed.has(el.fromPort.elementId)) || (el.toPort && removed.has(el.toPort.elementId))) detachedRoutes.push(el.id);
  }
  return { direct, cascadedOpenings, detachedRoutes, lockedSkipped };
}

/**
 * Delete elements as ONE undo step. Locked elements are skipped. Hosted openings of deleted walls are
 * deleted too, and routes attached to a deleted element (component port, storage output, ...) keep
 * their geometry but lose the dangling fromPort/toPort reference.
 */
export function deleteElements(ids: Id[]): Command {
  return {
    label: `Delete ${ids.length} object${ids.length === 1 ? '' : 's'}`,
    labelKey: ids.length === 1 ? 'cmd.delete.one' : 'cmd.delete.many',
    labelVars: { n: ids.length },
    apply: (d) => {
      const impact = deletionImpact(d, ids);
      const removed = new Set<Id>([...impact.direct, ...impact.cascadedOpenings]);
      for (const id of removed) delete d.elements[id];
      for (const id of impact.detachedRoutes) {
        const r = d.elements[id];
        if (r?.type !== 'route') continue;
        if (r.fromPort && removed.has(r.fromPort.elementId)) delete r.fromPort;
        if (r.toPort && removed.has(r.toPort.elementId)) delete r.toPort;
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
