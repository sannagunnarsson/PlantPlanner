import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import { parseProject, ProjectFormatError } from './migrations';
import { serializeProject, deserializeProject } from './fileIO';
import {
  saveProject,
  loadProject,
  listProjects,
  duplicateProject,
  saveVersion,
  listVersions,
  loadVersion,
  deleteProject,
} from './db';
import type { Project, RoomElement } from '@/domain/schema';

function sample(): Project {
  const p = createEmptyProject('Round trip');
  const room: RoomElement = {
    id: 'r1',
    type: 'room',
    roomKind: 'storage',
    name: 'Flisförråd',
    levelId: 'level-0',
    layerId: 'layer-building',
    phase: 'existing',
    alternativeIds: [],
    locked: true,
    hidden: false,
    notes: 'åäö',
    outline: [
      { x: 0, y: 0 },
      { x: 6000.25, y: 0 },
      { x: 6000.25, y: 7000 },
    ],
    floorElevationMm: -300,
    ceilingHeightMm: 4200,
  };
  p.elements[room.id] = room;
  p.analysis = { energy: { annualDemandMwh: 650 } };
  return p;
}

describe('JSON file round trip', () => {
  it('preserves all project data', () => {
    const p = sample();
    expect(deserializeProject(serializeProject(p))).toEqual(p);
  });

  it('rejects invalid and future-version files with a clear error', () => {
    expect(() => parseProject({ foo: 1 })).toThrow(ProjectFormatError);
    expect(() => parseProject({ ...sample(), schemaVersion: 999 })).toThrow(/v999/);
    const bad = sample() as unknown as { elements: Record<string, { outline: unknown }> };
    bad.elements.r1!.outline = [{ x: 0, y: 0 }];
    expect(() => parseProject(bad)).toThrow(ProjectFormatError);
  });
});

describe('IndexedDB persistence', () => {
  it('saves, lists, loads, duplicates, versions and deletes', async () => {
    const p = sample();
    await saveProject(p);
    expect((await listProjects()).map((x) => x.id)).toContain(p.id);
    expect(await loadProject(p.id)).toEqual(p);

    const copy = await duplicateProject(p, 'Kopia');
    expect(copy.id).not.toBe(p.id);
    expect((await loadProject(copy.id))!.elements).toEqual(p.elements);

    const v = await saveVersion(p, 'Före ändring');
    const modified = { ...p, name: 'Ändrad' };
    await saveProject(modified);
    expect((await listVersions(p.id)).map((x) => x.name)).toEqual(['Före ändring']);
    expect((await loadVersion(v.id))!.name).toBe('Round trip');

    await deleteProject(p.id);
    expect(await loadProject(p.id)).toBeNull();
    expect(await listVersions(p.id)).toEqual([]);
  });
});
