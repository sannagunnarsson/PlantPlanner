import { describe, expect, it } from 'vitest';
import { buildSnapCandidates, emptySnapCandidates } from '@/geometry';
import type { ComponentDefinition, ComponentElement } from '@/domain/schema';
import { moveReference, snappedMoveDelta } from './moveSnap';

const gridOnly = {
  enabled: true, grid: true, endpoint: false, midpoint: false, intersection: false, center: false, nearest: false,
  perpendicular: false, port: false, ortho: false, angleStepDeg: 0, gridSizeMm: 100,
};

describe('drag-move snapping by reference grip', () => {
  it('picks the nearest grip of the moving set', () => {
    expect(moveReference([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 503, y: 247 }], { x: 520, y: 260 })).toEqual({ x: 503, y: 247 });
    expect(moveReference([], { x: 7, y: 9 })).toEqual({ x: 7, y: 9 });
  });
  it('with only grid active the moved anchor lands on grid multiples', () => {
    const ref = { x: 1234, y: 567 }; // off-grid component centre
    const grab = { x: 1290, y: 600 };
    const { delta } = snappedMoveDelta(ref, grab, { x: 2311, y: 1849 }, emptySnapCandidates(), gridOnly, 50);
    const moved = { x: ref.x + delta.x, y: ref.y + delta.y };
    expect(moved.x % 100).toBe(0);
    expect(moved.y % 100).toBe(0);
    expect(moved).toEqual({ x: 2300, y: 1800 });
  });
  it('snaps the reference onto another object endpoint', () => {
    const def = { id: 'd', widthMm: 1000, depthMm: 1000, ports: [] } as unknown as ComponentDefinition;
    const other = { id: 'c2', type: 'component', definitionId: 'd', position: { x: 5000, y: 5000 }, rotationDeg: 0, mirrored: false, baseElevationMm: 0, hidden: false } as unknown as ComponentElement;
    const cands = buildSnapCandidates([other], { d: def });
    const ref = { x: 0, y: 0 };
    const { delta, snap } = snappedMoveDelta(ref, { x: 10, y: 10 }, { x: 4510, y: 4515 }, cands, { ...gridOnly, endpoint: true }, 40);
    expect(snap?.kind).toBe('endpoint');
    expect(delta).toEqual({ x: 4500, y: 4500 });
  });
  it('snapping disabled moves by the raw cursor delta', () => {
    const { delta } = snappedMoveDelta({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 11, y: 13 }, emptySnapCandidates(), { ...gridOnly, enabled: false }, 10);
    expect(delta).toEqual({ x: 11, y: 13 });
  });
});
