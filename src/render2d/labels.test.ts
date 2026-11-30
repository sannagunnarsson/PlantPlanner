import { describe, expect, it } from 'vitest';
import { wallJointFills } from '@/geometry';
import { roomLabelPoint } from './labels';

const room = [{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }, { x: 0, y: 4000 }];
describe('roomLabelPoint', () => {
  it('stays at the centroid when free, otherwise moves clear of equipment but inside the room', () => {
    expect(roomLabelPoint(room, [])).toEqual({ x: 3000, y: 2000 });
    const p = roomLabelPoint(room, [{ minX: 2000, minY: 1400, maxX: 4000, maxY: 2600 }]);
    expect(p.x > 4000 || p.x < 2000 || p.y > 2600 || p.y < 1400).toBe(true);
    expect(p.x > 0 && p.x < 6000 && p.y > 0 && p.y < 4000).toBe(true);
    expect(roomLabelPoint(room, [{ minX: 0, minY: 0, maxX: 6000, maxY: 4000 }])).toEqual({ x: 3000, y: 2000 });
  });
});
describe('wallJointFills', () => {
  it('fills exactly the outer corner square of an L joint, regardless of drawing direction', () => {
    const t = { thicknessMm: 200 };
    const a = { id: 'a', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 }, ...t };
    for (const b of [{ start: { x: 4000, y: 0 }, end: { x: 4000, y: 3000 } }, { start: { x: 4000, y: 3000 }, end: { x: 4000, y: 0 } }]) {
      const fills = wallJointFills([a, { id: 'b', ...b, ...t }]);
      expect(fills).toHaveLength(1);
      const pts = fills[0]!.polygon.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort();
      expect(pts).toEqual(['4000,-100', '4000,0', '4100,-100', '4100,0']);
    }
    expect(wallJointFills([a])).toEqual([]);
  });
});
