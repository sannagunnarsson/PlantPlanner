/**
 * IndexedDB persistence. Stores:
 *  - projects: current working copy per project id (autosave target)
 *  - versions: named snapshots { id, projectId, name, savedAt, data }
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Project } from '@/domain/schema';
import { parseProject } from './migrations';
import { newId } from '@/commands/elements';

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  isDemo: boolean;
}

export interface VersionRecord {
  id: string;
  projectId: string;
  name: string;
  savedAt: string;
  data: unknown;
}

interface PlantPlannerDB extends DBSchema {
  projects: { key: string; value: { id: string; data: unknown } };
  versions: { key: string; value: VersionRecord; indexes: { byProject: string } };
}

let dbPromise: Promise<IDBPDatabase<PlantPlannerDB>> | null = null;

function db() {
  dbPromise ??= openDB<PlantPlannerDB>('plantplanner', 1, {
    upgrade(database) {
      database.createObjectStore('projects', { keyPath: 'id' });
      const v = database.createObjectStore('versions', { keyPath: 'id' });
      v.createIndex('byProject', 'projectId');
    },
  });
  return dbPromise;
}

/** For tests: drop the cached connection. */
export function resetDbConnection() {
  dbPromise = null;
}

export async function saveProject(project: Project): Promise<void> {
  await (await db()).put('projects', { id: project.id, data: project });
}

export async function loadProject(id: string): Promise<Project | null> {
  const rec = await (await db()).get('projects', id);
  return rec ? parseProject(rec.data) : null;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await (await db()).getAll('projects');
  return all
    .map((r) => {
      const d = r.data as Partial<Project>;
      return { id: r.id, name: d.name ?? '?', updatedAt: d.updatedAt ?? '', isDemo: !!d.isDemo };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteProject(id: string): Promise<void> {
  const database = await db();
  const tx = database.transaction(['projects', 'versions'], 'readwrite');
  await tx.objectStore('projects').delete(id);
  const keys = await tx.objectStore('versions').index('byProject').getAllKeys(id);
  await Promise.all(keys.map((k) => tx.objectStore('versions').delete(k)));
  await tx.done;
}

export async function duplicateProject(project: Project, name: string): Promise<Project> {
  const now = new Date().toISOString();
  const copy: Project = { ...structuredClone(project), id: newId('prj'), name, createdAt: now, updatedAt: now };
  await saveProject(copy);
  return copy;
}

export async function saveVersion(project: Project, name: string): Promise<VersionRecord> {
  const rec: VersionRecord = {
    id: newId('ver'),
    projectId: project.id,
    name,
    savedAt: new Date().toISOString(),
    data: structuredClone(project),
  };
  await (await db()).put('versions', rec);
  return rec;
}

export async function listVersions(projectId: string): Promise<Omit<VersionRecord, 'data'>[]> {
  const recs = await (await db()).getAllFromIndex('versions', 'byProject', projectId);
  return recs.map(({ data: _d, ...rest }) => rest).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function loadVersion(versionId: string): Promise<Project | null> {
  const rec = await (await db()).get('versions', versionId);
  return rec ? parseProject(rec.data) : null;
}
