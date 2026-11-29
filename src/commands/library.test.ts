import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import { ComponentDefinition, type ComponentElement, type Project } from '@/domain/schema';
import {
  addComponentDefinition, deleteComponentDefinition, duplicateComponentDefinition, listUsages, updateComponentDefinition,
} from './library';

const def = (id: string, over: Record<string, unknown> = {}) =>
  ComponentDefinition.parse({ id, category: 'boiler', name: 'Typ ' + id, widthMm: 2000, depthMm: 1000, heightMm: 1500, ...over });

const placed = (id: string, definitionId: string): ComponentElement => ({
  id, type: 'component', definitionId, name: '', levelId: 'level-0', layerId: 'layer-components', phase: 'proposed',
  alternativeIds: [], locked: false, hidden: false, notes: '', position: { x: 0, y: 0 }, baseElevationMm: 0, rotationDeg: 0, mirrored: false, parameterOverrides: {},
});

function run(p: Project, ...cmds: { apply: (d: Project) => void }[]) {
  const c = structuredClone(p);
  for (const cmd of cmds) cmd.apply(c);
  return c;
}

function base() {
  const p = createEmptyProject('T');
  p.componentDefinitions['a'] = def('a');
  return p;
}

describe('component library commands', () => {
  it('updates a definition in place and keeps the id', () => {
    const p = run(base(), updateComponentDefinition('a', def('zzz', { widthMm: 3000 })));
    expect(p.componentDefinitions['a']!.widthMm).toBe(3000);
    expect(p.componentDefinitions['a']!.id).toBe('a');
    expect(Object.keys(p.componentDefinitions)).toEqual(['a']);
  });

  it('does not create a definition when updating an unknown id', () => {
    const p = run(base(), updateComponentDefinition('nope', def('nope')));
    expect(p.componentDefinitions['nope']).toBeUndefined();
  });

  it('duplicates with a new id and name, leaving the original untouched', () => {
    const { id, command } = duplicateComponentDefinition('a', 'Kopia');
    const p = run(base(), command);
    expect(id).not.toBe('a');
    expect(p.componentDefinitions[id]!.name).toBe('Kopia');
    expect(p.componentDefinitions[id]!.id).toBe(id);
    expect(p.componentDefinitions['a']!.name).toBe('Typ a');
  });

  it('lists usages and refuses to delete a used definition', () => {
    const p0 = base();
    p0.elements['e1'] = placed('e1', 'a');
    p0.elements['e2'] = placed('e2', 'b');
    expect(listUsages(p0, 'a').map((e) => e.id)).toEqual(['e1']);
    const p = run(p0, deleteComponentDefinition('a'));
    expect(p.componentDefinitions['a']).toBeDefined();
  });

  it('deletes an unused definition', () => {
    const p = run(base(), deleteComponentDefinition('a'));
    expect(p.componentDefinitions['a']).toBeUndefined();
  });

  it('add is idempotent and does not overwrite', () => {
    const p = run(base(), addComponentDefinition(def('a', { widthMm: 9 })));
    expect(p.componentDefinitions['a']!.widthMm).toBe(2000);
  });
});
