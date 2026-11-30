import { describe, expect, it } from 'vitest';
import { createExampleProject } from './exampleProject';

describe('createExampleProject', () => {
  it('is a labelled fictional copy with the requested id and expected content', () => {
    const p = createExampleProject('prj_x');
    expect(p.id).toBe('prj_x');
    expect(p.isDemo).toBe(true);
    expect(p.name).toContain('fiktiva data');
    const els = Object.values(p.elements);
    expect(els.filter((e) => e.type === 'room')).toHaveLength(2);
    expect(els.some((e) => e.type === 'opening')).toBe(true);
    const boiler = els.find((e) => e.type === 'component');
    expect(boiler && boiler.type === 'component' && boiler.sizeOverride).toEqual({ widthMm: 2000, depthMm: 1200, heightMm: 1800 });
    // Opening twice gives independent copies.
    expect(createExampleProject('prj_y').elements).not.toBe(p.elements);
  });
});
