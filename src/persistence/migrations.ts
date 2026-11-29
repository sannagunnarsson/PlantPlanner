import { Project, SCHEMA_VERSION } from '@/domain/schema';

/**
 * Migrations upgrade raw persisted JSON from version N to N+1.
 * Add an entry here whenever SCHEMA_VERSION is bumped.
 */
const migrations: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // 1: (raw) => ({ ...raw, schemaVersion: 2, newField: default }),
};

export class ProjectFormatError extends Error {}

/** Parse unknown JSON (from IndexedDB or a file) into a validated, current-version Project. */
export function parseProject(input: unknown): Project {
  if (typeof input !== 'object' || input === null) throw new ProjectFormatError('Not a project object');
  let raw = input as Record<string, unknown>;
  let version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : NaN;
  if (!Number.isInteger(version)) throw new ProjectFormatError('Missing schemaVersion');
  if (version > SCHEMA_VERSION) {
    throw new ProjectFormatError(`Project uses schema v${version}; this app supports up to v${SCHEMA_VERSION}`);
  }
  while (version < SCHEMA_VERSION) {
    const step = migrations[version];
    if (!step) throw new ProjectFormatError(`No migration from schema v${version}`);
    raw = step(raw);
    version += 1;
  }
  const result = Project.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ProjectFormatError(`Invalid project: ${issue?.path.join('.')} – ${issue?.message}`);
  }
  return result.data;
}
