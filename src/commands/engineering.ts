/** Undoable edits of `project.analysis.engineering` (Milestone 5). */
import type { Command } from '@/store/projectStore';
import { ENGINEERING_KEY, EngineeringInputs, readEngineeringInputs } from '@/engineering/inputs';

/** Replace the engineering inputs with `next(current)` (validated; invalid results are ignored). */
export function updateEngineeringInputs(next: (cur: EngineeringInputs) => EngineeringInputs, label = 'Edit engineering inputs'): Command {
  return {
    label,
    labelKey: 'cmd.editEngineering',
    apply: (d) => {
      const cur = readEngineeringInputs(d.analysis as Record<string, unknown>).inputs;
      const parsed = EngineeringInputs.safeParse(next(structuredClone(cur)));
      if (parsed.success) (d.analysis as Record<string, unknown>)[ENGINEERING_KEY] = parsed.data;
    },
  };
}
