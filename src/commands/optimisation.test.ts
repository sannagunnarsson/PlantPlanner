import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createDemoProject } from '@/demo/demoProject';
import type { ComponentElement, RouteElement } from '@/domain/schema';
import { findWorldPort } from '@/networks/ports';
import { useProjectStore } from '@/store/projectStore';
import { inActiveAlternative } from './visibility';
import { applyPlacement, attachedRouteIds, createAlternativeWithPlacement } from './optimisation';

const run = (p: ReturnType<typeof createDemoProject>, c: { apply: (d: typeof p) => void }) => produce(p, (d) => void c.apply(d));

describe('applyPlacement', () => {
  it('moves and rotates the component; attached route ends follow its ports', () => {
    const p = createDemoProject();
    const q = run(p, applyPlacement('demo-boiler-a', { position: { x: 3500, y: 2250 }, rotationDeg: 90 }));
    const b = q.elements['demo-boiler-a'] as ComponentElement;
    expect(b.position).toEqual({ x: 3500, y: 2250 });
    expect(b.rotationDeg).toBe(90);
    const flue = q.elements['demo-route-flue-gas'] as RouteElement;
    const port = findWorldPort(q, { elementId: 'demo-boiler-a', portId: 'flue-gas-out' })!;
    expect(flue.points[0]).toEqual(port.position);
  });

  it('is one undoable step in the store', () => {
    useProjectStore.getState().load(createDemoProject());
    useProjectStore.getState().execute(applyPlacement('demo-boiler-a', { position: { x: 3500, y: 2250 }, rotationDeg: 90 }));
    expect((useProjectStore.getState().project!.elements['demo-boiler-a'] as ComponentElement).rotationDeg).toBe(90);
    expect(useProjectStore.getState().undoStack.at(-1)?.labelKey).toBe('opt.cmd.apply');
    useProjectStore.getState().undo();
    const b = useProjectStore.getState().project!.elements['demo-boiler-a'] as ComponentElement;
    expect(b.position).toEqual({ x: 5250, y: 3500 });
    expect(b.rotationDeg).toBe(180);
  });

  it('leaves locked components unchanged', () => {
    const p = produce(createDemoProject(), (d) => void (d.elements['demo-boiler-a']!.locked = true));
    const q = run(p, applyPlacement('demo-boiler-a', { position: { x: 1, y: 1 }, rotationDeg: 0 }));
    expect(q).toBe(p);
  });
});

describe('createAlternativeWithPlacement', () => {
  const ids = { alternativeId: 'alt-new', componentId: 'boiler-copy', routeIds: { 'demo-route-flue-gas': 'flue-copy' } };

  it('copies membership, places a copy of the component and re-points attached routes', () => {
    const p = createDemoProject();
    expect(attachedRouteIds(p, 'demo-alt-a', 'demo-boiler-a')).toEqual(['demo-route-flue-gas']);
    const q = run(p, createAlternativeWithPlacement('demo-alt-a', 'demo-boiler-a', { position: { x: 3500, y: 2250 }, rotationDeg: 180 }, ids, 'Alt A – förslag 1'));
    expect(q.alternatives.map((a) => a.id)).toEqual(['demo-alt-a', 'demo-alt-b', 'alt-new']);
    expect(q.activeAlternativeId).toBe('alt-new');
    // Original untouched and not in the new alternative.
    expect(q.elements['demo-boiler-a']).toEqual(p.elements['demo-boiler-a']);
    expect(inActiveAlternative(q, q.elements['demo-boiler-a']!)).toBe(false);
    const copy = q.elements['boiler-copy'] as ComponentElement;
    expect(copy).toMatchObject({ type: 'component', definitionId: 'demo-def-boiler-a', position: { x: 3500, y: 2250 }, rotationDeg: 180, alternativeIds: ['alt-new'] });
    // Conveyor and its feed join the new alternative; the original flue does not, its copy does.
    expect(q.elements['demo-screw-conveyor']!.alternativeIds).toEqual(['demo-alt-a', 'alt-new']);
    expect(q.elements['demo-route-fuel-a']!.alternativeIds).toEqual(['demo-alt-a', 'alt-new']);
    expect(q.elements['demo-route-flue-gas']!.alternativeIds).toEqual(['demo-alt-a']);
    const flue = q.elements['flue-copy'] as RouteElement;
    expect(flue.fromPort).toEqual({ elementId: 'boiler-copy', portId: 'flue-gas-out' });
    expect(flue.points[0]).toEqual(findWorldPort(q, { elementId: 'boiler-copy', portId: 'flue-gas-out' })!.position);
    // Alt B elements are untouched.
    expect(q.elements['demo-boiler-b']!.alternativeIds).toEqual(['demo-alt-b']);
  });

  it('is one undoable step', () => {
    useProjectStore.getState().load(createDemoProject());
    useProjectStore.getState().execute(createAlternativeWithPlacement('demo-alt-a', 'demo-boiler-a', { position: { x: 3500, y: 2250 }, rotationDeg: 180 }, ids, 'X'));
    expect(useProjectStore.getState().project!.elements['boiler-copy']).toBeDefined();
    useProjectStore.getState().undo();
    const p = useProjectStore.getState().project!;
    expect(p.elements['boiler-copy']).toBeUndefined();
    expect(p.alternatives).toHaveLength(2);
    expect(p.activeAlternativeId).toBe('demo-alt-a');
  });

  it('is a no-op for unknown alternatives, components outside the source alternative or id clashes', () => {
    const p = createDemoProject();
    const pl = { position: { x: 0, y: 0 }, rotationDeg: 0 };
    expect(run(p, createAlternativeWithPlacement('nope', 'demo-boiler-a', pl, ids, 'X'))).toBe(p);
    expect(run(p, createAlternativeWithPlacement('demo-alt-a', 'demo-boiler-b', pl, ids, 'X'))).toBe(p);
    expect(run(p, createAlternativeWithPlacement('demo-alt-a', 'demo-boiler-a', pl, { ...ids, alternativeId: 'demo-alt-b' }, 'X'))).toBe(p);
  });
});
