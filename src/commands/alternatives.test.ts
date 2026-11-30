import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDemoProject } from '@/demo/demoProject';
import { setActiveAlternative } from './alternatives';
import { inActiveAlternative } from './visibility';

describe('setActiveAlternative', () => {
  it('switches the alternative and changes which routes are active', () => {
    const p = createDemoProject();
    const fuelB = p.elements['demo-route-fuel-b']!;
    expect(inActiveAlternative(p, fuelB)).toBe(false);
    const q = produce(p, (d) => void setActiveAlternative('demo-alt-b').apply(d));
    expect(q.activeAlternativeId).toBe('demo-alt-b');
    expect(inActiveAlternative(q, fuelB)).toBe(true);
    expect(inActiveAlternative(q, q.elements['demo-route-fuel-a']!)).toBe(false);
  });
  it('ignores unknown ids and accepts null (show all)', () => {
    const p = createDemoProject();
    expect(produce(p, (d) => void setActiveAlternative('nope').apply(d)).activeAlternativeId).toBe('demo-alt-a');
    expect(produce(p, (d) => void setActiveAlternative(null).apply(d)).activeAlternativeId).toBeNull();
  });
});

import { createEmptyProject } from '@/domain/factory';
import { addAlternative, deleteAlternative, elementsOnlyInAlternative, renameAlternative, setElementAlternatives } from './alternatives';
import { addElements } from './elements';
import type { Element, Project } from '@/domain/schema';

function base(): Project {
  const p = createEmptyProject('t');
  const lvl = p.levels[0]!.id, layer = p.layers[0]!.id;
  const common = { levelId: lvl, layerId: layer, name: '', phase: 'proposed', locked: false, hidden: false, notes: '', alternativeIds: [] as string[] };
  const comp = (id: string, alts: string[], extra = {}) => ({ ...common, id, type: 'component', definitionId: 'x', position: { x: 0, y: 0 }, rotationDeg: 0, mirrored: false, baseElevationMm: 0, alternativeIds: alts, ...extra }) as unknown as Element;
  const route = (id: string, alts: string[], from?: string) => ({ ...common, id, type: 'route', networkType: 'custom', path: [{ x: 0, y: 0 }, { x: 1, y: 1 }], alternativeIds: alts, ...(from ? { fromPort: { elementId: from, portId: 'p' } } : {}) }) as unknown as Element;
  const els = [comp('a', ['A']), comp('b', ['B']), comp('both', ['A', 'B']), comp('shared', []), comp('bLocked', ['B'], { locked: true }), route('rb', ['A', 'B'], 'b')];
  return {
    ...p,
    alternatives: [{ id: 'A', name: 'A', description: '' }, { id: 'B', name: 'B', description: '' }],
    activeAlternativeId: 'B',
    elements: Object.fromEntries(els.map((e) => [e.id, e])),
    analysis: { engineering: { alternatives: [{ alternativeId: 'A' }, { alternativeId: 'B' }], economics: { baselineAlternativeId: 'B' } } },
  } as unknown as Project;
}
const run = (p: Project, c: { apply: (d: Project) => void }) => produce(p, (d) => void c.apply(d as Project));

describe('alternative management', () => {
  it('adds and activates, renames', () => {
    let p = run(createEmptyProject('t'), addAlternative('x', ' Alt 1 '));
    expect(p.alternatives).toEqual([{ id: 'x', name: 'Alt 1', description: '' }]);
    expect(p.activeAlternativeId).toBe('x');
    expect(run(p, addAlternative('x', 'dup')).alternatives).toHaveLength(1);
    p = run(p, renameAlternative('x', 'Ny'));
    expect(p.alternatives[0]!.name).toBe('Ny');
  });
  it('delete removes exclusive elements (also locked), cleans references and engineering inputs', () => {
    const p = base();
    expect(elementsOnlyInAlternative(p, 'B').sort()).toEqual(['b', 'bLocked']);
    const q = run(p, deleteAlternative('B'));
    expect(Object.keys(q.elements).sort()).toEqual(['a', 'both', 'rb', 'shared']);
    expect(q.elements['both']!.alternativeIds).toEqual(['A']);
    const rb = q.elements['rb']!;
    expect(rb.type === 'route' && rb.fromPort).toBeUndefined();
    expect(q.alternatives.map((a) => a.id)).toEqual(['A']);
    expect(q.activeAlternativeId).toBeNull();
    const eng = q.analysis['engineering'] as { alternatives: unknown[]; economics: { baselineAlternativeId: string | null } };
    expect(eng.alternatives).toHaveLength(1);
    expect(eng.economics.baselineAlternativeId).toBeNull();
  });
  it('setElementAlternatives skips locked and unknown ids', () => {
    const q = run(base(), setElementAlternatives(['shared', 'bLocked'], ['A', 'zzz']));
    expect(q.elements['shared']!.alternativeIds).toEqual(['A']);
    expect(q.elements['bLocked']!.alternativeIds).toEqual(['B']);
    expect(run(q, setElementAlternatives(['shared'], [])).elements['shared']!.alternativeIds).toEqual([]);
  });
  it('addElements puts components and routes (not walls/rooms) in the active alternative', () => {
    const p = base();
    const proto = p.elements['shared']!;
    const q = run(p, addElements([{ ...proto, id: 'n1' } as Element, { ...p.elements['rb']!, id: 'n2', alternativeIds: [] } as Element, { ...proto, id: 'n3', alternativeIds: ['A'] } as Element]));
    expect(q.elements['n1']!.alternativeIds).toEqual(['B']);
    expect(q.elements['n2']!.alternativeIds).toEqual(['B']);
    expect(q.elements['n3']!.alternativeIds).toEqual(['A']);
  });
});
