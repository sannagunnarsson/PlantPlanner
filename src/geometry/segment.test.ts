import { describe, expect, it } from 'vitest';
import {
  closestPointOnSegment, distancePointSegment, extendToBoundary, lineLineIntersection,
  perpendicularFoot, segmentIntersection, trimAtCutter, trimExtendCorner,
} from './segment';

const p = (x: number, y: number) => ({ x, y });

describe('segmentIntersection', () => {
  it('crossing with t/u', () => {
    const r = segmentIntersection(p(0, 0), p(10, 0), p(5, -5), p(5, 15));
    expect(r).toEqual({ kind: 'point', point: p(5, 0), t: 0.5, u: 0.25 });
  });
  it('non-crossing', () => {
    expect(segmentIntersection(p(0, 0), p(1, 0), p(5, -5), p(5, 5)).kind).toBe('none');
  });
  it('endpoint touch counts', () => {
    const r = segmentIntersection(p(0, 0), p(10, 0), p(10, 0), p(10, 10));
    expect(r.kind).toBe('point');
  });
  it('parallel', () => {
    expect(segmentIntersection(p(0, 0), p(10, 0), p(0, 1), p(10, 1)).kind).toBe('parallel');
  });
  it('collinear overlap', () => {
    const r = segmentIntersection(p(0, 0), p(10, 0), p(5, 0), p(20, 0));
    expect(r).toEqual({ kind: 'overlap', start: p(5, 0), end: p(10, 0), tStart: 0.5, tEnd: 1 });
  });
  it('collinear touching end-to-end is a point', () => {
    const r = segmentIntersection(p(0, 0), p(10, 0), p(10, 0), p(20, 0));
    expect(r.kind).toBe('point');
    if (r.kind === 'point') expect(r.point).toEqual(p(10, 0));
  });
  it('collinear disjoint', () => {
    expect(segmentIntersection(p(0, 0), p(10, 0), p(11, 0), p(20, 0)).kind).toBe('collinear-disjoint');
  });
});

describe('projections and lines', () => {
  it('closest point / distance / foot', () => {
    expect(closestPointOnSegment(p(-5, 3), p(0, 0), p(10, 0))).toEqual({ point: p(0, 0), t: 0 });
    expect(distancePointSegment(p(5, 3), p(0, 0), p(10, 0))).toBe(3);
    expect(perpendicularFoot(p(-5, 3), p(0, 0), p(10, 0))).toEqual({ point: p(-5, 0), t: -0.5 });
    expect(perpendicularFoot(p(1, 1), p(0, 0), p(0, 0))).toBeNull();
  });
  it('line-line', () => {
    expect(lineLineIntersection(p(0, 0), p(1, 0), p(5, 1), p(5, 2))?.point).toEqual(p(5, 0));
    expect(lineLineIntersection(p(0, 0), p(1, 0), p(0, 1), p(1, 1))).toBeNull();
  });
});

describe('trim / extend', () => {
  it('extends the near end to a boundary', () => {
    expect(extendToBoundary({ a: p(0, 0), b: p(5, 0) }, { a: p(10, -5), b: p(10, 5) })).toEqual({ a: p(0, 0), b: p(10, 0) });
    expect(extendToBoundary({ a: p(0, 0), b: p(5, 0) }, { a: p(10, 1), b: p(10, 5) })).toBeNull();
    expect(extendToBoundary({ a: p(0, 0), b: p(5, 0) }, { a: p(10, 1), b: p(10, 5) }, true)).toEqual({ a: p(0, 0), b: p(10, 0) });
  });
  it('trims the picked side', () => {
    const seg = { a: p(0, 0), b: p(10, 0) };
    const cut = { a: p(4, -1), b: p(4, 1) };
    expect(trimAtCutter(seg, cut, p(8, 0))).toEqual({ a: p(0, 0), b: p(4, 0) });
    expect(trimAtCutter(seg, cut, p(1, 0))).toEqual({ a: p(4, 0), b: p(10, 0) });
  });
  it('corner', () => {
    const r = trimExtendCorner({ a: p(0, 0), b: p(8, 0) }, { a: p(10, 2), b: p(10, 10) });
    expect(r).toEqual([{ a: p(0, 0), b: p(10, 0) }, { a: p(10, 0), b: p(10, 10) }]);
  });
});
