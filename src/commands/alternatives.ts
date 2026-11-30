/** Design-alternative commands (undoable). */
import type { Command } from '@/store/projectStore';
import type { Id, Project } from '@/domain/schema';
import { isEditable } from './elements';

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

/** Create an alternative and make it active. Ignored if the id exists or the name is blank. */
export function addAlternative(id: Id, name: string, description = ''): Command {
  return {
    label: 'Add alternative',
    labelKey: 'cmd.alt.add',
    labelVars: { name },
    apply: (d) => {
      if (!name.trim() || d.alternatives.some((a) => a.id === id)) return;
      d.alternatives.push({ id, name: name.trim(), description });
      d.activeAlternativeId = id;
    },
  };
}

export function renameAlternative(id: Id, name: string): Command {
  return {
    label: 'Rename alternative',
    labelKey: 'cmd.alt.rename',
    labelVars: { name },
    apply: (d) => {
      const alt = d.alternatives.find((a) => a.id === id);
      if (alt && name.trim()) alt.name = name.trim();
    },
  };
}

/** Elements that exist only in this alternative (they are deleted together with it). */
export function elementsOnlyInAlternative(project: Pick<Project, 'elements'>, id: Id): Id[] {
  return Object.values(project.elements)
    .filter((e) => e.alternativeIds.length > 0 && e.alternativeIds.every((a) => a === id))
    .map((e) => e.id);
}

/**
 * Remove an alternative. Elements only in it are deleted (also when locked: otherwise an empty
 * list would turn them into shared elements), openings of deleted walls follow, route ports pointing
 * to deleted elements are cleared, and engineering inputs for the alternative are dropped.
 */
export function deleteAlternative(id: Id): Command {
  return {
    label: 'Delete alternative',
    labelKey: 'cmd.alt.delete',
    apply: (d) => {
      if (!d.alternatives.some((a) => a.id === id)) return;
      const removed = new Set<Id>(elementsOnlyInAlternative(d, id));
      for (const el of Object.values(d.elements)) {
        if (el.type === 'opening' && removed.has(el.hostWallId)) removed.add(el.id);
      }
      for (const rid of removed) delete d.elements[rid];
      for (const el of Object.values(d.elements)) {
        if (el.alternativeIds.includes(id)) el.alternativeIds = el.alternativeIds.filter((a) => a !== id);
        if (el.type === 'route') {
          if (el.fromPort && removed.has(el.fromPort.elementId)) delete el.fromPort;
          if (el.toPort && removed.has(el.toPort.elementId)) delete el.toPort;
        }
      }
      d.alternatives = d.alternatives.filter((a) => a.id !== id);
      if (d.activeAlternativeId === id) d.activeAlternativeId = null;
      const eng = d.analysis['engineering'] as
        | { alternatives?: Array<{ alternativeId?: string }>; economics?: { baselineAlternativeId?: string | null } }
        | undefined;
      if (eng && typeof eng === 'object') {
        if (Array.isArray(eng.alternatives)) eng.alternatives = eng.alternatives.filter((a) => a?.alternativeId !== id);
        if (eng.economics?.baselineAlternativeId === id) eng.economics.baselineAlternativeId = null;
      }
    },
  };
}

/** Set which alternatives elements belong to (empty = shared by all). Locked elements are skipped. */
export function setElementAlternatives(ids: Id[], alternativeIds: Id[]): Command {
  return {
    label: 'Set alternatives',
    labelKey: 'cmd.alt.assign',
    apply: (d) => {
      const valid = d.alternatives.map((a) => a.id).filter((a) => alternativeIds.includes(a));
      for (const id of ids) {
        const el = d.elements[id];
        if (el && isEditable(d, el)) el.alternativeIds = [...valid];
      }
    },
  };
}
