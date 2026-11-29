import { describe, expect, it } from 'vitest';
import { openingWorld, validateOpeningOnWall, wallDirection, wallLength, wallOutline } from './walls';
import { signedArea } from './polygon';

const wall = { id: 'w1', start: { x: 0, y: 0 }, end: { x: 0, y: 5000 }, thicknessMm: 200, heightMm: 3000 };
const opening = { hostWallId: 'w1', offsetAlongMm: 1000, widthMm: 900, heightMm: 2100, sillHeightMm: 0 };

describe('walls', () => {
  it('length, direction, CCW outline', () => {
    expect(wallLength(wall)).toBe(5000);
    expect(wallDirection(wall)).toEqual({ x: 0, y: 1 });
    const o = wallOutline(wall);
    expect(o).toEqual([{ x: 100, y: 0 }, { x: 100, y: 5000 }, { x: -100, y: 5000 }, { x: -100, y: 0 }]);
    expect(signedArea(o)).toBeGreaterThan(0);
    expect(wallOutline({ ...wall, end: wall.start })).toEqual([]);
  });
  it('opening world geometry', () => {
    const ow = openingWorld(opening, wall);
    expect(ow.center).toEqual({ x: 0, y: 1000 });
    expect(ow.start).toEqual({ x: 0, y: 550 });
    expect(ow.end).toEqual({ x: 0, y: 1450 });
    expect(signedArea(ow.polygon)).toBeCloseTo(900 * 200);
  });
  it('validates fit', () => {
    expect(validateOpeningOnWall(opening, wall)).toEqual({ ok: true });
    expect(validateOpeningOnWall({ ...opening, offsetAlongMm: 300 }, wall)).toEqual({ ok: false, reason: 'before-start' });
    expect(validateOpeningOnWall({ ...opening, offsetAlongMm: 4700 }, wall)).toEqual({ ok: false, reason: 'beyond-end' });
    expect(validateOpeningOnWall({ ...opening, widthMm: 6000 }, wall)).toEqual({ ok: false, reason: 'wider-than-wall' });
    expect(validateOpeningOnWall({ ...opening, sillHeightMm: 1000 }, wall)).toEqual({ ok: false, reason: 'exceeds-wall-height' });
    expect(validateOpeningOnWall({ ...opening, hostWallId: 'x' }, wall)).toEqual({ ok: false, reason: 'wrong-host' });
  });
});
