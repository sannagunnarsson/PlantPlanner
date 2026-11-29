import type { Command } from '@/store/projectStore';
import type { ComponentDefinition, ComponentElement, Id, Project } from '@/domain/schema';
import { newId } from './elements';

/** Copy a component definition into the project (e.g. from the built-in library on first use). */
export function addComponentDefinition(def: ComponentDefinition): Command {
  return {
    label: `Add component type ${def.name}`,
    labelKey: 'cmd.addDefinition',
    labelVars: { name: def.name },
    apply: (d) => {
      if (!d.componentDefinitions[def.id]) d.componentDefinitions[def.id] = structuredClone(def);
    },
  };
}

/** All placed component elements that reference the definition. */
export function listUsages(project: Pick<Project, 'elements'>, defId: Id): ComponentElement[] {
  const out: ComponentElement[] = [];
  for (const el of Object.values(project.elements)) {
    if (el.type === 'component' && el.definitionId === defId) out.push(el);
  }
  return out;
}

/** Replace a definition. Placed instances reference it by id, so they all follow the change. */
export function updateComponentDefinition(id: Id, def: ComponentDefinition): Command {
  return {
    label: `Edit component type ${def.name}`,
    labelKey: 'lib.cmd.update',
    labelVars: { name: def.name },
    apply: (d) => {
      if (!d.componentDefinitions[id]) return;
      d.componentDefinitions[id] = { ...structuredClone(def), id };
    },
  };
}

/** Copy a project definition under a new id. Returns the new id together with the command. */
export function duplicateComponentDefinition(id: Id, newName: string): { id: Id; command: Command } {
  const newDefId = newId('def');
  return {
    id: newDefId,
    command: {
      label: `Duplicate component type ${newName}`,
      labelKey: 'lib.cmd.duplicate',
      labelVars: { name: newName },
      apply: (d) => {
        const src = d.componentDefinitions[id];
        if (!src || d.componentDefinitions[newDefId]) return;
        d.componentDefinitions[newDefId] = { ...structuredClone(src), id: newDefId, name: newName };
      },
    },
  };
}

/**
 * Delete a definition. Refuses (no-op) while any element uses it; the UI checks `listUsages`
 * first to explain why.
 */
export function deleteComponentDefinition(id: Id): Command {
  return {
    label: 'Delete component type',
    labelKey: 'lib.cmd.delete',
    apply: (d) => {
      if (listUsages(d, id).length > 0) return;
      delete d.componentDefinitions[id];
    },
  };
}

/** Set (add or replace) several definitions at once, e.g. after importing a types file. */
export function setComponentDefinitions(defs: ComponentDefinition[]): Command {
  return {
    label: `Import ${defs.length} component types`,
    labelKey: 'lib.cmd.import',
    labelVars: { n: defs.length },
    apply: (d) => {
      for (const def of defs) d.componentDefinitions[def.id] = structuredClone(def);
    },
  };
}

/** Type guard helper used by tests and UI: does the project hold this definition? */
export function hasDefinition(project: Pick<Project, 'componentDefinitions'>, id: Id): boolean {
  return !!project.componentDefinitions[id];
}
