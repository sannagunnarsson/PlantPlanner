import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from './projectStore';
import { createEmptyProject } from '@/domain/factory';
import { addElements, deleteElements, moveElements, setLocked, updateElement } from '@/commands/elements';
import type { WallElement, OpeningElement } from '@/domain/schema';

const wall = (id: string, locked = false): WallElement => ({
  id,
  type: 'wall',
  name: '',
  levelId: 'level-0',
  layerId: 'layer-building',
  phase: 'existing',
  alternativeIds: [],
  locked,
  hidden: false,
  notes: '',
  start: { x: 0, y: 0 },
  end: { x: 4000, y: 0 },
  thicknessMm: 200,
  heightMm: 3000,
  baseElevationMm: 0,
  material: '',
});

const door = (id: string, host: string): OpeningElement => ({
  id,
  type: 'opening',
  name: '',
  levelId: 'level-0',
  layerId: 'layer-building',
  phase: 'existing',
  alternativeIds: [],
  locked: false,
  hidden: false,
  notes: '',
  hostWallId: host,
  openingKind: 'door',
  offsetAlongMm: 1000,
  widthMm: 900,
  heightMm: 2100,
  sillHeightMm: 0,
  swing: 'left-in',
});

const s = () => useProjectStore.getState();

describe('projectStore undo/redo', () => {
  beforeEach(() => s().load(createEmptyProject('Test')));

  it('executes, undoes and redoes a command', () => {
    s().execute(addElements([wall('w1')]));
    expect(s().project!.elements.w1).toBeDefined();
    expect(s().dirty).toBe(true);
    s().undo();
    expect(s().project!.elements.w1).toBeUndefined();
    s().redo();
    expect(s().project!.elements.w1).toBeDefined();
  });

  it('clears redo stack on new command', () => {
    s().execute(addElements([wall('w1')]));
    s().undo();
    s().execute(addElements([wall('w2')]));
    expect(s().redoStack).toHaveLength(0);
    s().redo();
    expect(s().project!.elements.w1).toBeUndefined();
  });

  it('moves elements and restores exact coordinates on undo', () => {
    s().execute(addElements([wall('w1')]));
    s().execute(moveElements(['w1'], { x: 150.5, y: -20 }));
    const w = s().project!.elements.w1 as WallElement;
    expect(w.start).toEqual({ x: 150.5, y: -20 });
    s().undo();
    expect((s().project!.elements.w1 as WallElement).start).toEqual({ x: 0, y: 0 });
  });

  it('does not modify locked elements but allows unlocking', () => {
    s().execute(addElements([wall('w1', true)]));
    s().execute(moveElements(['w1'], { x: 100, y: 0 }));
    expect((s().project!.elements.w1 as WallElement).start.x).toBe(0);
    s().execute(updateElement('w1', { thicknessMm: 999 } as Partial<WallElement>));
    expect((s().project!.elements.w1 as WallElement).thicknessMm).toBe(200);
    s().execute(setLocked(['w1'], false));
    s().execute(moveElements(['w1'], { x: 100, y: 0 }));
    expect((s().project!.elements.w1 as WallElement).start.x).toBe(100);
  });

  it('does not record no-op commands', () => {
    s().execute(addElements([wall('w1', true)]));
    const n = s().undoStack.length;
    s().execute(moveElements(['w1'], { x: 100, y: 0 }));
    expect(s().undoStack.length).toBe(n);
  });

  it('cascades deletion to hosted openings and undo restores both', () => {
    s().execute(addElements([wall('w1'), door('d1', 'w1')]));
    s().execute(deleteElements(['w1']));
    expect(s().project!.elements.d1).toBeUndefined();
    s().undo();
    expect(s().project!.elements.w1).toBeDefined();
    expect(s().project!.elements.d1).toBeDefined();
  });
});
