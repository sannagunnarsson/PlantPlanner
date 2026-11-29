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
