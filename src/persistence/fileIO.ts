import type { Project } from '@/domain/schema';
import { parseProject } from './migrations';

export const PROJECT_FILE_EXTENSION = '.plantplanner.json';

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

export function deserializeProject(text: string): Project {
  return parseProject(JSON.parse(text));
}

/** Trigger a browser download of text or a blob. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportProjectFile(project: Project) {
  const safe = project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'project';
  downloadBlob(new Blob([serializeProject(project)], { type: 'application/json' }), safe + PROJECT_FILE_EXTENSION);
}
