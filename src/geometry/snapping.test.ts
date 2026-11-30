import { describe, expect, it } from 'vitest';
import type { ComponentDefinition, Element } from '../domain/schema';
import { applyOrthoAndAngle, buildSnapCandidates, findSnap, type SnapSettings } from './snapping';

const base = { name: '', levelId: 'l', layerId: 'y', phase: 'existing' as const, alternativeIds: [], locked: false, hidden: false, notes: '' };
const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Element => ({
  ...base, id, type: 'wall', start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});
const def: ComponentDefinition = {
  id: 'd', category: 'pump', name: 'Pump', manufacturer: '', model: '', widthMm: 400, depthMm: 400, heightMm: 500,
  weightKg: null, shape: 'box', parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: true, zones: [],
  ports: [{ id: 'p', name: 'in', network: 'water-supply', local: { x: 200, y: 0, z: 100 }, direction: { x: 1, y: 0, z: 0 }, flow: 'in', compatibleWith: [], parameters: {} }],
};
const comp: Element = { ...base, id: 'c', type: 'component', definitionId: 'd', position: { x: 5000, y: 5000 }, baseElevationMm: 0, rotationDeg: 0, mirrored: true, parameterOverrides: {} };

const all: SnapSettings = {
  grid: true, endpoint: true, midpoint: true, intersection: true, center: true, nearest: true, perpendicular: true, port: true,
  gridSizeMm: 100, ortho: false, angleStepDeg: 0,
};
// Two crossing walls: horizontal 0..4000 at y=0, vertical x=2000 from -2000..2000.
const cands = buildSnapCandidates([wall('h', 0, 0, 4000, 0), wall('v', 2000, -2000, 2000, 2000), comp], { d: def });

describe('buildSnapCandidates', () => {
  it('collects wall endpoints, midpoints, segments and mirrored ports', () => {
    expect(cands.endpoints.some((p) => p.point.x === 4000 && p.point.y === 0)).toBe(true);
    expect(cands.midpoints.some((p) => p.point.x === 2000 && p.point.y === 0 && p.sourceIds[0] === 'h')).toBe(true);
    expect(cands.ports).toEqual([{ point: { x: 4800, y: 5000 }, sourceIds: ['c'] }]);
    expect(cands.centers).toContainEqual({ point: { x: 5000, y: 5000 }, sourceIds: ['c'] });
  });
});

describe('findSnap priority', () => {
  it('endpoint beats everything', () => {
    expect(findSnap({ x: 3990, y: 20 }, cands, all, 50)).toMatchObject({ kind: 'endpoint', point: { x: 4000, y: 0 } });
  });
  it('port wins over a nearer footprint corner? no: same tier, nearest wins; port when nearest', () => {
    expect(findSnap({ x: 4805, y: 5010 }, cands, all, 50)).toMatchObject({ kind: 'port', sourceIds: ['c'] });
  });
  it('intersection beats midpoint at a coincident location', () => {
    // Midpoint of 'h' (2000,0) coincides with crossing of h and v centrelines.
    const r = findSnap({ x: 2010, y: 10 }, cands, all, 50);
    expect(r?.kind).toBe('intersection');
    expect(r?.point.x).toBeCloseTo(2000);
    expect(r?.point.y).toBeCloseTo(0);
  });
  it('midpoint when intersection disabled', () => {
    expect(findSnap({ x: 2010, y: 10 }, cands, { ...all, intersection: false }, 50)).toMatchObject({ kind: 'midpoint', point: { x: 2000, y: 0 } });
  });
  it('perpendicular before nearest, nearest before grid', () => {
    const from = { x: 1000, y: 1000 };
    expect(findSnap({ x: 1010, y: 30 }, cands, { ...all, from }, 50)).toMatchObject({ kind: 'perpendicular', point: { x: 1000, y: 0 } });
    expect(findSnap({ x: 1010, y: 30 }, cands, all, 50)).toMatchObject({ kind: 'nearest', point: { x: 1010, y: 0 } });
    expect(findSnap({ x: 1010, y: 500 }, cands, all, 50)).toMatchObject({ kind: 'grid', point: { x: 1000, y: 500 } });
  });
  it('returns null when nothing applies', () => {
    const none: SnapSettings = { ...all, grid: false };
    expect(findSnap({ x: 1010, y: 500 }, cands, none, 50)).toBeNull();
  });
  it('ortho constraint with grid-rounded length', () => {
    const from = { x: 0, y: 1000 };
    expect(findSnap({ x: 1234, y: 1100 }, cands, { ...all, grid: false, ortho: true, from }, 50)).toMatchObject({ kind: 'ortho', point: { x: 1234, y: 1000 } });
    expect(findSnap({ x: 1234, y: 1100 }, cands, { ...all, ortho: true, from }, 50)).toMatchObject({ kind: 'grid', point: { x: 1200, y: 1000 } });
  });
});

describe('wall face corners', () => {
  // L joint at the origin: inner corner (100,100), outer corner (-100,-100).
  const c = buildSnapCandidates([wall('a', 0, 0, 4000, 0), wall('b', 0, 0, 0, 3000)], {});
  const s: SnapSettings = { ...all, grid: false };
  it('are mitred and kept apart from endpoints', () => {
    for (const p of [{ x: 100, y: 100 }, { x: -100, y: -100 }]) {
      expect(c.faceCorners.some((f) => Math.hypot(f.point.x - p.x, f.point.y - p.y) < 1e-6)).toBe(true);
      expect(c.endpoints.some((f) => f.point.x === p.x && f.point.y === p.y)).toBe(false);
    }
  });
  it('lose to the centreline endpoint by default, win when preferred', () => {
    expect(findSnap({ x: 70, y: 70 }, c, s, 100)).toMatchObject({ kind: 'endpoint', point: { x: 0, y: 0 } });
    expect(findSnap({ x: 70, y: 70 }, c, { ...s, preferFaceCorners: true }, 100)?.kind).toBe('face-corner');
    expect(findSnap({ x: 95, y: 95 }, c, s, 40)?.kind).toBe('face-corner');
  });
  it('mitres different thicknesses', () => {
    const thin = { ...wall('b', 0, 0, 0, 3000), thicknessMm: 100 } as Element;
    const k = buildSnapCandidates([wall('a', 0, 0, 4000, 0), thin], {});
    expect(k.faceCorners.some((f) => Math.abs(f.point.x - 50) < 1e-6 && Math.abs(f.point.y - 100) < 1e-6)).toBe(true);
  });
});

describe('draw-tool rules', () => {
  const s: SnapSettings = { ...all, drawing: true, ortho: true, from: { x: 1000, y: 1000 } };
  it('object snaps off the ortho ray do not pull the point off it', () => {
    const c = buildSnapCandidates([wall('a', 3000, 1060, 6000, 1060)], {});
    expect(findSnap({ x: 2990, y: 1050 }, c, { ...s, drawing: false }, 100)?.point.y).toBe(1060);
    expect(findSnap({ x: 2990, y: 1050 }, c, s, 100)?.point.y).toBeCloseTo(1000);
  });
  it('crossings and points on the ray still snap; ports are exempt', () => {
    expect(findSnap({ x: 2110, y: 1020 }, cands, s, 50)).toMatchObject({ kind: 'intersection', point: { x: 2100, y: 1000 } });
    const c = buildSnapCandidates([wall('a', 3000, 1000, 3000, 4000)], {});
    expect(findSnap({ x: 3020, y: 1010 }, c, s, 50)).toMatchObject({ kind: 'endpoint', point: { x: 3000, y: 1000 } });
    expect(findSnap({ x: 4805, y: 5010 }, cands, s, 50)?.kind).toBe('port');
  });
  it('a grid finer than the aperture does not pull', () => {
    const fine: SnapSettings = { ...all, drawing: true, gridSizeMm: 10 };
    const none = buildSnapCandidates([], {});
    expect(findSnap({ x: 123, y: 456 }, none, fine, 100)).toBeNull();
    expect(findSnap({ x: 123.4, y: 3 }, none, { ...fine, ortho: true, from: { x: 0, y: 0 } }, 100)).toMatchObject({ kind: 'ortho', point: { x: 123, y: 0 } });
    expect(findSnap({ x: 123, y: 456 }, none, { ...fine, gridSizeMm: 100 }, 100)?.kind).toBe('grid');
  });
});

describe('applyOrthoAndAngle', () => {
  it('ortho picks dominant axis', () => {
    expect(applyOrthoAndAngle({ x: 0, y: 0 }, { x: 30, y: 100 }, true, 0)).toEqual({ x: 0, y: 100 });
    expect(applyOrthoAndAngle({ x: 0, y: 0 }, { x: -100, y: 10 }, true, 15)).toEqual({ x: -100, y: 0 });
  });
  it('angle step projects onto snapped ray', () => {
    const r = applyOrthoAndAngle({ x: 0, y: 0 }, { x: 100, y: 90 }, false, 45);
    expect(r.x).toBeCloseTo(r.y, 9);
    expect(r.x).toBeCloseTo(95, 9);
    expect(applyOrthoAndAngle({ x: 0, y: 0 }, { x: 100, y: 90 }, false, 0)).toEqual({ x: 100, y: 90 });
  });
});
