import type { Command } from '@/store/projectStore';
import type { ComponentDefinition } from '@/domain/schema';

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
