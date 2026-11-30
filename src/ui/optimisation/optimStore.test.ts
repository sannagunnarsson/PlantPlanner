import { describe, expect, it, vi } from 'vitest';

// uiStore reads localStorage at import time; the unit-test environment is plain Node.
vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage ??= {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
  };
});
import { createDemoProject } from '@/demo/demoProject';
import { useProjectStore } from '@/store/projectStore';
import { useUiStore } from '@/store/uiStore';
import { eligibleComponents, openOptimiser, useOptimStore } from './optimStore';

const waitFor = async (cond: () => boolean, ms = 5000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe('optimStore', () => {
  it('lists editable proposed components of the active alternative, boilers first', () => {
    const ids = eligibleComponents(createDemoProject()).map((c) => c.id);
    expect(ids).toEqual(['demo-boiler-a', 'demo-screw-conveyor']);
  });

  it('openOptimiser defaults to the selection and its room; run completes asynchronously', async () => {
    useProjectStore.getState().load(createDemoProject());
    useUiStore.setState({ selection: ['demo-screw-conveyor'] });
    openOptimiser();
    expect(useOptimStore.getState()).toMatchObject({ open: true, componentId: 'demo-screw-conveyor', roomId: 'demo-room-boiler' });
    openOptimiser('demo-boiler-a');
    expect(useOptimStore.getState().componentId).toBe('demo-boiler-a');
    useOptimStore.getState().setStep(500);
    useOptimStore.getState().run();
    expect(useOptimStore.getState().running).toBe(true);
    await waitFor(() => !useOptimStore.getState().running);
    const s = useOptimStore.getState();
    expect(s.error).toBeNull();
    expect(s.result?.candidates.length).toBe(10);
    expect(s.result?.stepMm).toBe(500);
    expect(s.selectedIndex).toBe(0);
  });

  it('cancel stops a run without a result', async () => {
    useProjectStore.getState().load(createDemoProject());
    openOptimiser('demo-boiler-a');
    useOptimStore.getState().setStep(100);
    useOptimStore.getState().run();
    useOptimStore.getState().cancel();
    await new Promise((r) => setTimeout(r, 30));
    expect(useOptimStore.getState()).toMatchObject({ running: false, result: null, cancelled: true });
  });
});
