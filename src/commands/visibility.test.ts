import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { Element, OpeningElement, WallElement } from '@/domain/schema';
import { inActiveAlternative, isElementVisible, visibleElements } from './visibility';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, over: Partial<WallElement> = {}): WallElement => ({
  ...base, id, type: 'wall', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '', ...over,
});
const door = (id: string, host: string): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing: 'left-in',
});

function project(els: Element[]) {
  const p = createEmptyProject('T');
  for (const e of els) p.elements[e.id] = e;
  return p;
}

describe('isElementVisible', () => {
  it('shows a plain element', () => {
    const w = wall('w');
    expect(isElementVisible(project([w]), w)).toBe(true);
  });
  it('hides hidden elements', () => {
    const w = wall('w', { hidden: true });
    expect(isElementVisible(project([w]), w)).toBe(false);
  });
  it('hides elements on invisible layers', () => {
    const w = wall('w');
    const p = project([w]);
    p.layers.find((l) => l.id === 'layer-building')!.visible = false;
    expect(isElementVisible(p, w)).toBe(false);
  });
  it('respects the active alternative', () => {
    const any = wall('any');
    const a = wall('a', { alternativeIds: ['alt-a'] });
    const b = wall('b', { alternativeIds: ['alt-b'] });
    const p = project([any, a, b]);
    p.activeAlternativeId = 'alt-a';
    expect(visibleElements(p).map((e) => e.id).sort()).toEqual(['a', 'any']);
    expect(inActiveAlternative(p, b)).toBe(false);
    p.activeAlternativeId = null;
    expect(visibleElements(p)).toHaveLength(3);
  });
  it('hides openings whose host wall is not visible', () => {
    const w = wall('w', { hidden: true });
    const d = door('d', 'w');
    expect(isElementVisible(project([w, d]), d)).toBe(false);
    expect(isElementVisible(project([d]), d)).toBe(false); // missing host
  });
});
