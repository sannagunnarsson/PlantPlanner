import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Element, ObstacleElement, Project, WallElement } from '@/domain/schema';
import type { InteractiveTool, ToolContext, ToolPoint } from '../types';

const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const obstacle = (id: string, x: number, y: number): ObstacleElement => ({
  ...base, id, type: 'obstacle', obstacleKind: 'column', position: { x, y }, rotationDeg: 0, widthMm: 400, depthMm: 400, heightMm: 3000, baseElevationMm: 0,
});
const wall = (id: string, sx: number, sy: number, ex: number, ey: number): WallElement => ({
  ...base, id, type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});

let store: typeof import('@/store/projectStore').useProjectStore;
let factories: Record<string, () => InteractiveTool>;
let mkProject: (name: string) => Project;

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  store = (await import('@/store/projectStore')).useProjectStore;
  mkProject = (await import('@/domain/factory')).createEmptyProject;
  const reg = await import('../registry');
  await import('./index');
  factories = Object.fromEntries((['move', 'copy', 'rotate', 'mirror', 'offset', 'trim', 'extend', 'align'] as const).map((id) => [id, reg.getToolFactory(id)!]));
});

function harness(els: Element[], selection: string[]) {
  const p = mkProject('T');
  for (const e of els) p.elements[e.id] = e;
  store.getState().load(p);
  const log = { out: [] as string[], err: [] as string[], exited: false, selection };
  const ctx = (): ToolContext => {
    const project = store.getState().project!;
    return {
      project, scale: 0.1, selection: log.selection, levelId: 'level-0', layerFor: () => 'layer-building', activeAlternativeId: null,
      execute: (c) => store.getState().execute(c), select: (ids) => void (log.selection = ids),
      print: (s) => log.out.push(s), error: (s) => log.err.push(s), refresh: () => {}, exit: () => void (log.exited = true),
      pick: (w) => Object.values(project.elements).find((e) => e.type === 'obstacle' && Math.abs(e.position.x - w.x) < 300 && Math.abs(e.position.y - w.y) < 300) ?? null,
    };
  };
  const pt = (x: number, y: number): ToolPoint => ({ world: { x, y }, raw: { x, y }, snap: null, shift: false, alt: false, ctrl: false });
  return { log, ctx, pt };
}
const el = <T extends Element>(id: string) => store.getState().project!.elements[id] as T;

describe('modify tools (logic)', () => {
  it('move: base point + target = one command; exits', () => {
    const h = harness([obstacle('a', 0, 0)], ['a']);
    const tool = factories.move!();
    tool.onActivate?.(h.ctx());
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onPointerDown(h.pt(1000, 500), h.ctx());
    expect(el<ObstacleElement>('a').position).toEqual({ x: 1000, y: 500 });
    expect(store.getState().undoStack).toHaveLength(1);
    expect(h.log.exited).toBe(true);
  });
  it('move: typed @dx;dy and plain length along cursor direction', () => {
    const h = harness([obstacle('a', 0, 0)], ['a']);
    const tool = factories.move!();
    tool.onActivate?.(h.ctx());
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onPointerMove(h.pt(10, 0), h.ctx());
    expect(tool.onInput?.('2500', h.ctx())).toBe(true);
    expect(el<ObstacleElement>('a').position).toEqual({ x: 2500, y: 0 });
    const h2 = harness([obstacle('a', 0, 0)], ['a']);
    const t2 = factories.move!();
    t2.onActivate?.(h2.ctx());
    expect(t2.onInput?.('@300;-200', h2.ctx())).toBe(true);
    expect(el<ObstacleElement>('a').position).toEqual({ x: 300, y: -200 });
  });
  it('move with empty selection first gathers objects by clicking', () => {
    const h = harness([obstacle('a', 0, 0)], []);
    const tool = factories.move!();
    tool.onActivate?.(h.ctx());
    expect(tool.prompt(h.ctx())).toContain('objekt');
    tool.onPointerDown(h.pt(10, 10), h.ctx());
    expect(h.log.selection).toEqual(['a']);
    expect(tool.onKey?.('Enter', h.ctx())).toBe(true);
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onPointerDown(h.pt(100, 0), h.ctx());
    expect(el<ObstacleElement>('a').position.x).toBe(100);
  });
  it('copy repeats until Enter, one command each', () => {
    const h = harness([obstacle('a', 0, 0)], ['a']);
    const tool = factories.copy!();
    tool.onActivate?.(h.ctx());
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onPointerDown(h.pt(1000, 0), h.ctx());
    tool.onPointerDown(h.pt(2000, 0), h.ctx());
    expect(Object.keys(store.getState().project!.elements)).toHaveLength(3);
    expect(store.getState().undoStack).toHaveLength(2);
    expect(h.log.exited).toBe(false);
    tool.onKey?.('Enter', h.ctx());
    expect(h.log.exited).toBe(true);
  });
  it('rotate: pivot, Enter (ref 0), typed angle', () => {
    const h = harness([obstacle('a', 1000, 0)], ['a']);
    const tool = factories.rotate!();
    tool.onActivate?.(h.ctx());
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onInput?.('90', h.ctx());
    expect(el<ObstacleElement>('a').position).toEqual({ x: 0, y: 1000 });
    expect(el<ObstacleElement>('a').rotationDeg).toBe(90);
  });
  it('rotate: reference direction then target direction', () => {
    const h = harness([obstacle('a', 1000, 0)], ['a']);
    const tool = factories.rotate!();
    tool.onActivate?.(h.ctx());
    tool.onPointerDown(h.pt(0, 0), h.ctx()); // pivot
    tool.onPointerDown(h.pt(1000, 0), h.ctx()); // reference 0°
    tool.onPointerDown(h.pt(0, 700), h.ctx()); // target 90°
    expect(el<ObstacleElement>('a').position).toEqual({ x: 0, y: 1000 });
  });
  it('mirror: k keeps the original', () => {
    const h = harness([obstacle('a', 1000, 0)], ['a']);
    const tool = factories.mirror!();
    tool.onActivate?.(h.ctx());
    expect(tool.onInput?.('k', h.ctx())).toBe(true);
    tool.onPointerDown(h.pt(0, 0), h.ctx());
    tool.onPointerDown(h.pt(0, 1000), h.ctx());
    const els = Object.values(store.getState().project!.elements) as ObstacleElement[];
    expect(els).toHaveLength(2);
    expect(els.map((e) => e.position.x).sort((x, y) => x - y)).toEqual([-1000, 1000]);
  });
  it('offset: typed distance, pick wall, click side', () => {
    const h = harness([wall('w', 0, 0, 4000, 0)], []);
    const tool = factories.offset!();
    const w = el<WallElement>('w');
    const ctx = () => ({ ...h.ctx(), pick: () => w });
    tool.onActivate?.(ctx());
    expect(tool.onInput?.('300', ctx())).toBe(true);
    tool.onPointerDown(h.pt(2000, 5), ctx());
    tool.onPointerDown(h.pt(2000, -800), ctx());
    expect(h.log.selection).toHaveLength(1);
    expect(el<WallElement>(h.log.selection[0]!).start).toEqual({ x: 0, y: -300 });
  });
  it('trim and extend walls via boundary pick', () => {
    const h = harness([wall('w', 0, 0, 4000, 0), wall('b', 3000, -1000, 3000, 1000)], []);
    let pickId = 'b';
    const ctx = () => ({ ...h.ctx(), pick: () => store.getState().project!.elements[pickId]! });
    const trim = factories.trim!();
    trim.onActivate?.(ctx());
    trim.onPointerDown(h.pt(3000, 500), ctx());
    pickId = 'w';
    trim.onPointerDown(h.pt(3800, 0), ctx());
    expect(el<WallElement>('w').end).toEqual({ x: 3000, y: 0 });
    const h2 = harness([wall('w', 0, 0, 2000, 0), wall('b', 3000, -1000, 3000, 1000)], []);
    pickId = 'b';
    const ctx2 = () => ({ ...h2.ctx(), pick: () => store.getState().project!.elements[pickId]! });
    const ext = factories.extend!();
    ext.onActivate?.(ctx2());
    ext.onPointerDown(h2.pt(3000, 500), ctx2());
    pickId = 'w';
    ext.onPointerDown(h2.pt(1900, 0), ctx2());
    expect(el<WallElement>('w').end).toEqual({ x: 3000, y: 0 });
  });
  it('align by keyword, selection bounds', () => {
    const h = harness([obstacle('a', 0, 0), obstacle('b', 1000, 700)], ['a', 'b']);
    const tool = factories.align!();
    tool.onActivate?.(h.ctx());
    expect(tool.onInput?.('vänster', h.ctx())).toBe(true);
    expect(el<ObstacleElement>('b').position.x).toBe(0);
  });
});
