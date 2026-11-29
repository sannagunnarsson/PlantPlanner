/** Import/export of component types as JSON. Pure (no React, no DOM). */
import { z } from 'zod';
import { ComponentDefinition } from '@/domain/schema';
import { newId } from '@/commands/elements';

export const TYPES_FILE_FORMAT = 'plantplanner-component-types';
export const TYPES_FILE_VERSION = 1;

const TypesFile = z.object({
  format: z.literal(TYPES_FILE_FORMAT),
  version: z.literal(TYPES_FILE_VERSION),
  definitions: z.array(z.unknown()),
});

export type ParseResult =
  | { ok: true; definitions: ComponentDefinition[]; skipped: { index: number; message: string }[] }
  | { ok: false; message: string };

export function serializeTypes(definitions: ComponentDefinition[]): string {
  return JSON.stringify({ format: TYPES_FILE_FORMAT, version: TYPES_FILE_VERSION, definitions }, null, 2);
}

/** Validate a types file. Invalid entries are reported in `skipped`; a bad envelope fails the whole file. */
export function parseTypesFile(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, message: 'Not valid JSON' };
  }
  const env = TypesFile.safeParse(raw);
  if (!env.success) return { ok: false, message: 'Not a PlantPlanner component types file (format/version/definitions)' };
  const definitions: ComponentDefinition[] = [];
  const skipped: { index: number; message: string }[] = [];
  const seen = new Set<string>();
  env.data.definitions.forEach((item, index) => {
    const r = ComponentDefinition.safeParse(item);
    if (!r.success) {
      const i = r.error.issues[0];
      skipped.push({ index, message: `${i?.path.join('.') || 'definition'}: ${i?.message ?? 'invalid'}` });
    } else if (seen.has(r.data.id)) {
      skipped.push({ index, message: `duplicate id ${r.data.id}` });
    } else {
      seen.add(r.data.id);
      definitions.push(r.data);
    }
  });
  return { ok: true, definitions, skipped };
}

export type CollisionChoice = 'replace' | 'copy' | 'skip';

/** Ids of imported definitions that already exist in the project. */
export function findCollisions(existingIds: Iterable<string>, incoming: ComponentDefinition[]): string[] {
  const have = new Set(existingIds);
  return incoming.filter((d) => have.has(d.id)).map((d) => d.id);
}

/**
 * Turn incoming definitions + per-id collision choices into the definitions to write.
 * Non-colliding definitions are always imported; copies get a fresh id and a "(kopia)" style suffix.
 */
export function resolveImport(
  existingIds: Iterable<string>,
  incoming: ComponentDefinition[],
  choices: Record<string, CollisionChoice>,
  copySuffix = '(kopia)',
): ComponentDefinition[] {
  const have = new Set(existingIds);
  const out: ComponentDefinition[] = [];
  for (const d of incoming) {
    if (!have.has(d.id)) out.push(d);
    else {
      const c = choices[d.id] ?? 'skip';
      if (c === 'replace') out.push(d);
      else if (c === 'copy') out.push({ ...structuredClone(d), id: newId('def'), name: `${d.name} ${copySuffix}` });
    }
  }
  return out;
}
