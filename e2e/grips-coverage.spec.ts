import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

/**
 * Coverage for grip / canvas-edit paths that had no browser test. Real mouse and keyboard on the
 * canvas, exact numeric assertions, and one undo that restores the full element map byte for byte.
 * Geometry is drawn from the command line in a fresh project; screen points come from the live camera.
 * Where a value comes from a pixel (not from a grid-snapped or grip-exact point) the expected value is
 * computed in the test from the same pixel and compared at 0.01 mm.
 */
test.use({ actionTimeout: 8000 });

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const undoKey = `${MOD}+z`;

async function newProject(page: Page, name = 'E2E Täckning') {
  await page.goto('/');
  await page.locator('.pp-field').first().fill(name);
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText(name).first()).toBeVisible();
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setCamera({ center: { x: 2000, y: 1500 }, scale: 0.12 });
  });
}
async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}
async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}
async function selectTool(page: Page) {
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTool('select');
    useUiStore.getState().select([]);
  });
}
async function screen(page: Page, x: number, y: number) {
  return page.evaluate(async ([wx, wy]) => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const c = useUiStore.getState().camera;
    const r = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
    return { x: r.left + (wx! - c.center.x) * c.scale + r.width / 2, y: r.top + (c.center.y - wy!) * c.scale + r.height / 2 };
  }, [x, y]);
}
/** Inverse of `screen`: the world point the app derives from a pixel. */
async function world(page: Page, px: number, py: number) {
  return page.evaluate(async ([x, y]) => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const c = useUiStore.getState().camera;
    const r = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
    return { x: c.center.x + (x! - r.left - r.width / 2) / c.scale, y: c.center.y - (y! - r.top - r.height / 2) / c.scale };
  }, [px, py]);
}
async function clickWorld(page: Page, x: number, y: number, mods: string[] = []) {
  const p = await screen(page, x, y);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.click(p.x, p.y);
  for (const m of mods) await page.keyboard.up(m);
}
async function gripCenter(page: Page, key: string) {
  const box = await page.getByTestId(`grip-${key}`).boundingBox();
  expect(box, `grip ${key}`).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}
/** Drag a grip to a world point; `release` false keeps the button down. Modifiers are held for the whole drag. */
async function dragGrip(page: Page, key: string, to: { x: number; y: number }, opts: { release?: boolean; mods?: string[] } = {}) {
  const { release = true, mods = [] } = opts;
  const from = await gripCenter(page, key);
  const dst = await screen(page, to.x, to.y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(dst.x, dst.y, { steps: 8 });
  await expect(page.getByTestId('grip-label')).toBeVisible();
  if (release) {
    await page.mouse.up();
    for (const m of mods) await page.keyboard.up(m);
  }
}
async function clickGrip(page: Page, key: string, mods: string[] = [], dbl = false) {
  const c = await gripCenter(page, key);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(c.x, c.y);
  if (dbl) await page.mouse.dblclick(c.x, c.y);
  else await page.mouse.click(c.x, c.y);
  for (const m of mods) await page.keyboard.up(m);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function el(page: Page, id: string): Promise<Any> {
  return page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return JSON.parse(JSON.stringify(useProjectStore.getState().project!.elements[i] ?? null));
  }, id);
}
/** Every element, as plain JSON (undo must restore this exactly). */
async function allEls(page: Page): Promise<Record<string, Any>> {
  return page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return JSON.parse(JSON.stringify(useProjectStore.getState().project!.elements));
  });
}
async function ofType(page: Page, type: string): Promise<string[]> {
  return page.evaluate(async (ty) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return Object.values(useProjectStore.getState().project!.elements).filter((e) => e.type === ty).map((e) => e.id);
  }, type);
}
const undoCount = (page: Page) => page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().undoStack.length);
const selection = (page: Page) => page.evaluate(async () => [...(await import('/src/store/uiStore.ts')).useUiStore.getState().selection]);
const selected = async (page: Page) => (await selection(page))[0] ?? '';
async function select(page: Page, ids: string[]) {
  await page.evaluate(async (i) => (await import('/src/store/uiStore.ts')).useUiStore.getState().select(i), ids);
}
async function undo(page: Page, n = 1) {
  await page.getByTestId('canvas').focus();
  for (let i = 0; i < n; i++) await page.keyboard.press(undoKey);
}
/** Select by really clicking a world point (Select tool) and expect that element. */
async function pickByClick(page: Page, id: string, x: number, y: number) {
  await selectTool(page);
  await clickWorld(page, x, y);
  expect(await selected(page)).toBe(id);
  await expect(page.getByTestId('grips')).toBeVisible();
}
const round3 = (v: number) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------------------------------------------ walls

test('wall midpoint drag moves the wall by the exact delta, connected walls follow, one undo restores everything', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', '0;0', '4000;0', '4000;3000', 'e');
  const [a, b] = await ofType(page, 'wall') as [string, string];
  await pickByClick(page, a, 2000, 0);
  const before = await allEls(page);
  const n0 = await undoCount(page);

  // Esc mid-drag first: nothing changes.
  await dragGrip(page, 'mid', { x: 2000, y: 1000 }, { release: false });
  await expect(page.getByTestId('grip-label')).toContainText('1 000');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await allEls(page)).toEqual(before);

  await dragGrip(page, 'mid', { x: 2000, y: 1000 });
  expect((await el(page, a)).start).toEqual({ x: 0, y: 1000 });
  expect((await el(page, a)).end).toEqual({ x: 4000, y: 1000 });
  // The wall that shared A's end follows at that end only; its far end stays.
  expect((await el(page, b)).start).toEqual({ x: 4000, y: 1000 });
  expect((await el(page, b)).end).toEqual({ x: 4000, y: 3000 });
  expect(await undoCount(page)).toBe(n0 + 1);

  await undo(page);
  expect(await allEls(page)).toEqual(before);
  expect(await undoCount(page)).toBe(n0);
});

test('wall chain: "c" closes to the first point; clicking the first point closes too; both are one undo step', async ({ page }) => {
  await newProject(page);
  // (1) 'c' key from canvas focus.
  await cmd(page, 'vägg');
  const pts: Array<[number, number]> = [[0, 0], [3000, 0], [3000, 2000]];
  for (const [x, y] of pts) await clickWorld(page, x, y);
  const n0 = await undoCount(page);
  await page.keyboard.press('c');
  let ids = await ofType(page, 'wall');
  expect(ids).toHaveLength(3);
  let walls = await Promise.all(ids.map((i) => el(page, i)));
  expect(walls.map((w) => [w.start, w.end])).toEqual([
    [{ x: 0, y: 0 }, { x: 3000, y: 0 }],
    [{ x: 3000, y: 0 }, { x: 3000, y: 2000 }],
    [{ x: 3000, y: 2000 }, { x: 0, y: 0 }],
  ]);
  expect(await undoCount(page)).toBe(n0 + 1);
  await expect(page.getByTestId('tool-wall')).toHaveAttribute('aria-pressed', 'true'); // 'c' did not switch tools
  await undo(page);
  expect(await ofType(page, 'wall')).toHaveLength(0);

  // (2) Click the first point again (within the 8 px close radius).
  for (const [x, y] of pts) await clickWorld(page, x, y);
  const first = await screen(page, 0, 0);
  await page.mouse.click(first.x + 3, first.y - 2);
  ids = await ofType(page, 'wall');
  expect(ids).toHaveLength(3);
  walls = await Promise.all(ids.map((i) => el(page, i)));
  expect(walls[2].end).toEqual({ x: 0, y: 0 });
  expect(walls[2].start).toEqual({ x: 3000, y: 2000 });
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await ofType(page, 'wall')).toHaveLength(0);
});

// ------------------------------------------------------------------------------------------------ rooms

async function roomSetup(page: Page) {
  await newProject(page);
  await cmd(page, 'rum', '0;0', '4000;0', '4000;3000', '0;3000', 'c');
  const id = await selected(page);
  expect(id).toMatch(/^room_/);
  await pickByClick(page, id, 1000, 1000);
  return id;
}

test('room edge drag moves the edge along its normal by the exact distance; Esc and undo restore', async ({ page }) => {
  const id = await roomSetup(page);
  const before = await allEls(page);
  const n0 = await undoCount(page);
  const o0 = before[id].outline as Array<{ x: number; y: number }>;

  await dragGrip(page, 'edge:1', { x: 5000, y: 1500 }, { release: false });
  await expect(page.getByTestId('grip-label')).toContainText('1 000');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await allEls(page)).toEqual(before);

  await dragGrip(page, 'edge:1', { x: 5000, y: 1500 });
  const o1 = (await el(page, id)).outline as Array<{ x: number; y: number }>;
  expect(o1).toHaveLength(4);
  // Edge 1 = vertices 1 and 2 (x = 4000) moved +1000 in x; the other two vertices stay.
  const moved = o0.map((p) => (p.x === 4000 ? { x: 5000, y: p.y } : p));
  expect(o1).toEqual(moved);
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await allEls(page)).toEqual(before);
});

test('room vertex: Ctrl-click and double-click on an edge grip insert a vertex at its midpoint; Alt-click and Delete remove one', async ({ page }) => {
  const id = await roomSetup(page);
  const before = await allEls(page);
  const o0 = before[id].outline as Array<{ x: number; y: number }>;
  const n0 = await undoCount(page);

  // Ctrl-click on edge 0 (midpoint 2000;0): new vertex after index 0.
  await clickGrip(page, 'edge:0', ['Control']);
  let o = (await el(page, id)).outline;
  expect(o).toEqual([o0[0], { x: 2000, y: 0 }, o0[1], o0[2], o0[3]]);
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await allEls(page)).toEqual(before);

  // Double-click on edge 2 (midpoint 2000;3000): inserted once, not twice.
  await clickGrip(page, 'edge:2', [], true);
  o = (await el(page, id)).outline;
  expect(o).toEqual([o0[0], o0[1], o0[2], { x: 2000, y: 3000 }, o0[3]]);
  expect(await undoCount(page)).toBe(n0 + 1);

  // Alt-click removes the inserted vertex (index 3).
  await clickGrip(page, 'vertex:3', ['Alt']);
  expect((await el(page, id)).outline).toEqual(o0);
  expect(await undoCount(page)).toBe(n0 + 2);
  await undo(page, 2);
  expect(await allEls(page)).toEqual(before);

  // Delete on the hovered vertex (no click): removes vertex 2 -> triangle.
  const v = await gripCenter(page, 'vertex:2');
  await page.mouse.move(v.x, v.y);
  await page.getByTestId('canvas').focus();
  await expect(page.getByTestId('grip-hint')).toBeVisible();
  await page.keyboard.press('Delete');
  expect((await el(page, id)).outline).toEqual([o0[0], o0[1], o0[3]]);
  expect(await undoCount(page)).toBe(n0 + 1);
  expect(await el(page, id)).not.toBeNull(); // the room itself was not deleted
  await undo(page);
  expect(await allEls(page)).toEqual(before);

  // A triangle keeps its three vertices: Alt-click refuses and records nothing.
  await select(page, [id]);
  await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { removeRoomVertex } = await import('/src/commands/geometryEdit.ts');
    useProjectStore.getState().execute(removeRoomVertex(i, 2));
  }, id);
  const tri = await allEls(page);
  const n1 = await undoCount(page);
  await clickGrip(page, 'vertex:1', ['Alt']);
  await expect(page.getByText('Ett rum behöver minst 3 hörn')).toBeVisible();
  expect(await allEls(page)).toEqual(tri);
  expect(await undoCount(page)).toBe(n1);
});

// ------------------------------------------------------------------------------------------------ doors

test('door jamb grips: each jamb resizes with the other fixed; clamp keeps 100 mm of wall; one undo each', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', '0;0', '5000;0', 'e', 'dörr');
  const p = await screen(page, 2000, 0);
  await page.mouse.dblclick(p.x, p.y);
  const [id] = await ofType(page, 'opening') as [string];
  expect((await el(page, id)).widthMm).toBe(900);
  expect((await el(page, id)).offsetAlongMm).toBe(2000); // jambs at 1550 and 2450
  await pickByClick(page, id, 2000, 0);
  const before = await allEls(page);
  const n0 = await undoCount(page);

  // End jamb to x = 3000: start jamb stays at 1550.
  await dragGrip(page, 'jamb:1', { x: 3000, y: 0 });
  expect(await el(page, id)).toMatchObject({ offsetAlongMm: 2275, widthMm: 1450 });
  expect(await undoCount(page)).toBe(n0 + 1);

  // Start jamb to x = 1000: end jamb stays at 3000.
  await dragGrip(page, 'jamb:0', { x: 1000, y: 0 });
  expect(await el(page, id)).toMatchObject({ offsetAlongMm: 2000, widthMm: 2000 });
  expect(await undoCount(page)).toBe(n0 + 2);

  // Start jamb far beyond the wall start: clamps to 100 mm of wall; end jamb still 3000.
  await dragGrip(page, 'jamb:0', { x: -1500, y: 0 });
  expect(await el(page, id)).toMatchObject({ offsetAlongMm: 1550, widthMm: 2900 });
  // End jamb far beyond the wall end: clamps to 100 mm before the end (4900); start jamb stays at 100.
  await dragGrip(page, 'jamb:1', { x: 6500, y: 0 });
  expect(await el(page, id)).toMatchObject({ offsetAlongMm: 2500, widthMm: 4800 });
  expect(await undoCount(page)).toBe(n0 + 4);

  // Dragging a jamb past the other one keeps the minimum width of 100 mm.
  await dragGrip(page, 'jamb:1', { x: -1000, y: 0 });
  expect(await el(page, id)).toMatchObject({ offsetAlongMm: 150, widthMm: 100 });

  await undo(page, 5);
  expect(await allEls(page)).toEqual(before);
});

// ------------------------------------------------------------------------------------------------ routes

type Pt = { x: number; y: number; z: number };
async function portPos(page: Page, elementId: string, portId: string): Promise<Pt> {
  return page.evaluate(async ([e, p]) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { findWorldPort } = await import('/src/networks/ports.ts');
    const w = findWorldPort(useProjectStore.getState().project!, { elementId: e!, portId: p! })!.position;
    return { x: w.x, y: w.y, z: w.z };
  }, [elementId, portId]);
}
async function centerOn(page: Page, x: number, y: number, scale = 0.12) {
  await page.evaluate(async ([cx, cy, s]) => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setCamera({ center: { x: cx!, y: cy! }, scale: s! });
  }, [x, y, scale]);
}

test('route end: attach to a compatible port, detach by dragging away, re-attach, refuse an incompatible port', async ({ page }) => {
  await loadDemo(page);
  const water = await portPos(page, 'demo-boiler-a', 'water-supply-out');
  await centerOn(page, water.x + 1500, water.y - 1500);
  const wx = Math.round(water.x);
  const wy = Math.round(water.y);
  // Free water route ending 2000 mm to the right of the port; both ends unattached.
  await cmd(page, 'ledning', 'framledning', 'd 80', `z ${Math.round(water.z)}`, `${wx + 2000};${wy - 2000}`, `${wx + 2000};${wy - 3500}`, 'e');
  const rid = await selected(page);
  expect(rid).toMatch(/^route_/);
  await selectTool(page);
  await select(page, [rid]);
  const r0 = await el(page, rid);
  expect(r0.fromPort).toBeUndefined();
  expect(r0.points[0]).toEqual({ x: wx + 2000, y: wy - 2000, z: Math.round(water.z) });
  const states: Any[] = [r0];
  const n0 = await undoCount(page);

  // 1. Attach: the end takes the port's exact position and records the port.
  await dragGrip(page, 'point:0', { x: wx + 40, y: wy + 30 });
  const r1 = await el(page, rid);
  expect(r1.fromPort).toEqual({ elementId: 'demo-boiler-a', portId: 'water-supply-out' });
  expect(r1.points[0]).toEqual({ x: round3(water.x), y: round3(water.y), z: round3(water.z) });
  expect(r1.points.slice(1)).toEqual(r0.points.slice(1));
  expect(await undoCount(page)).toBe(n0 + 1);
  states.push(r1);

  // 2. Detach: dragged to open floor the attachment goes away, the point lands on the target.
  await dragGrip(page, 'point:0', { x: wx + 2000, y: wy - 1000 });
  const r2 = await el(page, rid);
  expect(r2.fromPort).toBeUndefined();
  expect(r2.points[0]).toEqual({ x: wx + 2000, y: wy - 1000, z: Math.round(water.z) });
  expect(await undoCount(page)).toBe(n0 + 2);
  states.push(r2);

  // 3. Re-attach.
  await dragGrip(page, 'point:0', { x: wx - 30, y: wy - 20 });
  const r3 = await el(page, rid);
  expect(r3.fromPort).toEqual({ elementId: 'demo-boiler-a', portId: 'water-supply-out' });
  expect(r3.points[0]).toEqual(r1.points[0]);
  expect(await undoCount(page)).toBe(n0 + 3);

  // 4. Incompatible: drag the other end (still free) of a FUEL route onto the water port -> refused.
  await undo(page, 3);
  expect(await el(page, rid)).toEqual(r0);
  await cmd(page, 'ledning', 'bränsle', `z ${Math.round(water.z)}`, `${wx + 1500};${wy - 2500}`, `${wx + 1500};${wy - 4000}`, 'e');
  const fid = await selected(page);
  expect(fid).toMatch(/^route_/);
  expect(fid).not.toBe(rid);
  await selectTool(page);
  await select(page, [fid]);
  const f0 = await el(page, fid);
  const nf = await undoCount(page);
  const all0 = await allEls(page);
  await dragGrip(page, 'point:0', { x: wx, y: wy }, { release: false });
  await expect(page.getByTestId('grip-label')).toHaveAttribute('data-invalid', 'true');
  await expect(page.getByTestId('grip-label')).toContainText('Framledning vatten');
  await page.mouse.up();
  expect(await el(page, fid)).toEqual(f0);
  expect(await allEls(page)).toEqual(all0);
  expect(await undoCount(page)).toBe(nf);
  expect((await el(page, fid)).fromPort).toBeUndefined();
});

test('route end attaches to the port position exactly when snapping is off (drop within the pick radius)', async ({ page }) => {
  await loadDemo(page);
  const water = await portPos(page, 'demo-boiler-a', 'water-supply-out');
  await centerOn(page, water.x + 1500, water.y - 1500);
  const wx = Math.round(water.x);
  const wy = Math.round(water.y);
  await cmd(page, 'ledning', 'framledning', 'd 80', `z ${Math.round(water.z)}`, `${wx + 2000};${wy - 2000}`, `${wx + 2000};${wy - 3500}`, 'e');
  const rid = await selected(page);
  await selectTool(page);
  await select(page, [rid]);
  await page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().setSnap({ enabled: false }));
  const n0 = await undoCount(page);
  // Dropped 60 mm (7 px) beside the port: inside the 12 px pick radius but not on it.
  await dragGrip(page, 'point:0', { x: wx + 60, y: wy });
  const r = await el(page, rid);
  expect(r.fromPort).toEqual({ elementId: 'demo-boiler-a', portId: 'water-supply-out' });
  expect(r.points[0]).toEqual({ x: round3(water.x), y: round3(water.y), z: round3(water.z) });
  expect(await undoCount(page)).toBe(n0 + 1);
});

test('route points: double-click on a segment inserts (z interpolated); Alt-click and Delete remove; undo restores exactly', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'ledning', 'framledning', 'z 0', '0;0', '3000;0', 'z 1000', '3000;2000', 'e');
  const id = await selected(page);
  expect(id).toMatch(/^route_/);
  await pickByClick(page, id, 1500, 0);
  const before = await allEls(page);
  const p0 = before[id].points as Pt[];
  expect(p0.map((p) => p.z)).toEqual([0, 0, 1000]);
  const n0 = await undoCount(page);

  // Insert on segment 1 (3000;0 -> 3000;2000) at the pixel for y = 1000.
  // Whole-pixel coordinates (fractional ones are rounded differently by move and press events).
  const px0 = await screen(page, 3000, 1000);
  const px = { x: Math.round(px0.x), y: Math.round(px0.y) };
  const w = await world(page, px.x, px.y);
  await page.mouse.move(px.x, px.y);
  await page.mouse.dblclick(px.x, px.y);
  let pts = (await el(page, id)).points as Pt[];
  expect(pts).toHaveLength(4);
  expect(pts[0]).toEqual(p0[0]);
  expect(pts[1]).toEqual(p0[1]);
  expect(pts[3]).toEqual(p0[2]);
  expect(pts[2]!.x).toBe(3000);
  expect(pts[2]!.y).toBeCloseTo(round3(w.y), 2);
  expect(pts[2]!.z).toBeCloseTo(round3(w.y / 2), 2); // 0 -> 1000 over 2000 mm
  expect(await undoCount(page)).toBe(n0 + 1);

  // Alt-click removes it again.
  await clickGrip(page, 'point:2', ['Alt']);
  expect((await el(page, id)).points).toEqual(p0);
  expect(await undoCount(page)).toBe(n0 + 2);
  await undo(page, 2);
  expect(await allEls(page)).toEqual(before);

  // Delete on the hovered middle point.
  const v = await gripCenter(page, 'point:1');
  await page.mouse.move(v.x, v.y);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Delete');
  expect((await el(page, id)).points).toEqual([p0[0], p0[2]]);
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await allEls(page)).toEqual(before);

  // Delete on an end point of a 2-point route is refused (routes keep two points).
  await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { removeRoutePoint } = await import('/src/commands/geometryEdit.ts');
    useProjectStore.getState().execute(removeRoutePoint(i, 1));
  }, id);
  const two = await allEls(page);
  const n2 = await undoCount(page);
  const e = await gripCenter(page, 'point:0');
  await page.mouse.move(e.x, e.y);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Delete');
  await expect(page.getByText('En ledning behöver minst 2 punkter')).toBeVisible();
  expect(await allEls(page)).toEqual(two);
  expect(await undoCount(page)).toBe(n2);
});

test('route tool: Enter from canvas focus finishes the route with the clicked points as one command', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'ledning', 'framledning');
  for (const [x, y] of [[0, 0], [3000, 0], [3000, 2000]] as const) await clickWorld(page, x, y);
  const n0 = await undoCount(page);
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  expect(focused).toBe('canvas');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Ledning skapad: 3 punkter/)).toBeVisible();
  const [id] = await ofType(page, 'route') as [string];
  expect((await el(page, id)).points).toEqual([{ x: 0, y: 0, z: 2500 }, { x: 3000, y: 0, z: 2500 }, { x: 3000, y: 2000, z: 2500 }]); // 2500 = tool default height
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await ofType(page, 'route')).toHaveLength(0);
});

// ------------------------------------------------------------------------------------------------ components

/** Place the first library component at 4000;3000 and return its id and size. */
async function placeComponent(page: Page) {
  await page.getByText('Bibliotek', { exact: true }).click();
  await page.locator('[data-testid^="lib-"]').first().click();
  await cmd(page, '4000;3000');
  const id = await selected(page);
  expect(id).toMatch(/^comp_/);
  const size = await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const p = useProjectStore.getState().project!;
    const c = p.elements[i] as Any;
    const d = p.componentDefinitions[c.definitionId]!;
    return { w: d.widthMm, d: d.depthMm, h: d.heightMm };
  }, id);
  return { id, ...size };
}
/** World point of a local point of a rotated rectangle. */
const loc = (c: { position: { x: number; y: number }; rotationDeg: number }, lx: number, ly: number) => {
  const a = (c.rotationDeg * Math.PI) / 180;
  return { x: c.position.x + lx * Math.cos(a) - ly * Math.sin(a), y: c.position.y + lx * Math.sin(a) + ly * Math.cos(a) };
};

test('component rotate grip with Alt gives a free angle (no 15 degree snap); without Alt it snaps', async ({ page }) => {
  await newProject(page);
  const { id } = await placeComponent(page);
  await pickByClick(page, id, 4000, 3000);
  const before = await allEls(page);
  const n0 = await undoCount(page);
  const c = (await el(page, id)).position as { x: number; y: number };

  // Target about 37 degrees past the +Y axis; the expected angle is derived from the same pixel.
  const target = await screen(page, c.x - 2200, c.y + 2900);
  const tw = await world(page, target.x, target.y);
  const from = await gripCenter(page, 'rotate');
  const gripWorld = await world(page, from.x, from.y);
  const raw = { x: gripWorld.x + (tw.x - gripWorld.x), y: gripWorld.y + (tw.y - gripWorld.y) };
  const free = (Math.atan2(raw.y - c.y, raw.x - c.x) * 180) / Math.PI - 90;

  await dragGrip(page, 'rotate', { x: tw.x, y: tw.y }, { mods: ['Alt'] });
  const r = (await el(page, id)).rotationDeg as number;
  expect(r % 15).not.toBe(0);
  expect(r).toBeCloseTo(round3(((free % 360) + 360) % 360), 0);
  expect(Math.abs(r - (((free % 360) + 360) % 360))).toBeLessThan(0.3);
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await allEls(page)).toEqual(before);

  // Same drag without Alt: multiple of 15.
  await dragGrip(page, 'rotate', { x: tw.x, y: tw.y });
  const s = (await el(page, id)).rotationDeg as number;
  expect(s % 15).toBe(0);
  expect(s).toBe(Math.round((((free % 360) + 360) % 360) / 15) * 15 % 360);
});

for (const rot of [0, 90, 30]) {
  test(`component resize by side and corner keeps the opposite side fixed (rotation ${rot} deg)`, async ({ page }) => {
    await newProject(page);
    const { id, w: W, d: D } = await placeComponent(page);
    if (rot) {
      await page.evaluate(async ([i, r]) => {
        const { useProjectStore } = await import('/src/store/projectStore.ts');
        const { rotateElement } = await import('/src/commands/geometryEdit.ts');
        useProjectStore.getState().execute(rotateElement(i as string, r as number));
      }, [id, rot]);
    }
    await pickByClick(page, id, 4000, 3000);
    const c0 = await el(page, id);
    expect(c0.rotationDeg).toBe(rot);
    const before = await allEls(page);
    const n0 = await undoCount(page);

    // Side +X: grow by 700 along the element's own X axis (target = grip position + 700 along local X).
    const side = loc(c0, W / 2 + 700, 0);
    const fixedBefore = loc(c0, -W / 2, 0);
    await dragGrip(page, 'side:1:0', side);
    let c1 = await el(page, id);
    expect(c1.sizeOverride).toEqual({ widthMm: W + 700, depthMm: D, heightMm: expect.any(Number) });
    const fixedAfter = loc({ position: c1.position, rotationDeg: rot }, -c1.sizeOverride.widthMm / 2, 0);
    expect(fixedAfter.x).toBeCloseTo(fixedBefore.x, 2);
    expect(fixedAfter.y).toBeCloseTo(fixedBefore.y, 2);
    expect(await undoCount(page)).toBe(n0 + 1);

    // Corner (-X,-Y): grow by 500 in width and 300 in depth; the opposite (+X,+Y) corner stays.
    const cornerBefore = loc(c1, c1.sizeOverride.widthMm / 2, c1.sizeOverride.depthMm / 2);
    const tgt = loc(c1, -c1.sizeOverride.widthMm / 2 - 500, -c1.sizeOverride.depthMm / 2 - 300);
    await dragGrip(page, 'corner:-1:-1', tgt);
    const c2 = await el(page, id);
    expect(c2.sizeOverride.widthMm).toBe(W + 1200);
    expect(c2.sizeOverride.depthMm).toBe(D + 300);
    const cornerAfter = loc(c2, c2.sizeOverride.widthMm / 2, c2.sizeOverride.depthMm / 2);
    expect(cornerAfter.x).toBeCloseTo(cornerBefore.x, 2);
    expect(cornerAfter.y).toBeCloseTo(cornerBefore.y, 2);
    expect(c2.rotationDeg).toBe(rot);
    expect(await undoCount(page)).toBe(n0 + 2);

    // Property grid shows the new size.
    await expect.poll(async () => (await page.getByRole('textbox', { name: 'Bredd', exact: true }).inputValue()).replace(/\s/g, '')).toBe(String(W + 1200));

    await undo(page, 2);
    expect(await allEls(page)).toEqual(before);
  });
}

// Esc must restore every kind of grip drag exactly.
test('Esc during a grip drag restores the element map exactly and records nothing (obstacle side, rotate, room vertex, door jamb, route point)', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 1000;500', '2000;2000');
  const obst = await selected(page);
  await cmd(page, 'rum', '6000;0', '10000;0', '10000;3000', '6000;3000', 'c');
  const room = await selected(page);
  await cmd(page, 'vägg', '0;-4000', '5000;-4000', 'e', 'dörr');
  await centerOn(page, 2500, -2000, 0.12);
  const dp = await screen(page, 2000, -4000);
  await page.mouse.dblclick(dp.x, dp.y);
  const door = (await ofType(page, 'opening'))[0]!;
  await cmd(page, 'ledning', 'framledning', '0;-1500', '3000;-1500', 'e');
  const route = await selected(page);
  const cases: Array<[string, string, string, { x: number; y: number }, { x: number; y: number }]> = [
    [obst, 'side:1:0', 'obstacle side', { x: 2500, y: 2000 }, { x: 3200, y: 2000 }],
    [obst, 'rotate', 'rotate', { x: 2000, y: 2900 }, { x: 600, y: 2400 }],
    [room, 'vertex:2', 'room vertex', { x: 10000, y: 3000 }, { x: 11000, y: 3500 }],
    [door, 'jamb:1', 'door jamb', { x: 2450, y: -4000 }, { x: 3200, y: -4000 }],
    [route, 'point:1', 'route point', { x: 3000, y: -1500 }, { x: 3600, y: -1000 }],
  ];
  for (const [id, key, name, at, to] of cases) {
    await selectTool(page);
    await centerOn(page, 5000, -1000, 0.08);
    await clickWorld(page, at.x, at.y);
    if ((await selected(page)) !== id) await select(page, [id]);
    const before = await allEls(page);
    const n0 = await undoCount(page);
    await dragGrip(page, key, to, { release: false });
    await expect(page.getByTestId('grip-label'), name).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('grip-label'), name).toHaveCount(0);
    await page.mouse.up();
    expect(await allEls(page), name).toEqual(before);
    expect(await undoCount(page), name).toBe(n0);
    expect(await selection(page), name).toEqual([id]);
  }
});

// ------------------------------------------------------------------------------------------------ downstream of a resized component

/** Component resized by its +X side grip into an obstacle; snapping off so the dragged size is exact. */
async function resizedComponentScenario(page: Page) {
  await newProject(page);
  const { id, w: W, d: D, h: H } = await placeComponent(page);
  const gap = 300;
  const ox = 4000 + W / 2 + gap + 250; // obstacle 500 wide, 300 mm clear of the component's +X side
  await cmd(page, 'hinder', 's 500;500', `${ox};3000`);
  await centerOn(page, 4000, 3000, 0.08);
  await pickByClick(page, id, 4000, 3000);
  await page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().setSnap({ enabled: false }));
  // grow (500) > gap (300) so the true body hits the obstacle, but grow < 2 * gap so a body of the OLD size around the moved centre would not.
  const grow = gap + 200;
  const collisions = () => page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { analyzeAll } = await import('/src/analysis/index.ts');
    return analyzeAll(useProjectStore.getState().project!).filter((i) => i.ruleId === 'layout.collision' && i.elementIds.length === 2).length;
  });
  expect(await collisions()).toBe(0);
  await dragGrip(page, 'side:1:0', { x: 4000 + W / 2 + grow, y: 3000 });
  const c = await el(page, id);
  expect(c.sizeOverride).toEqual({ widthMm: W + grow, depthMm: D, heightMm: H });
  expect(c.position).toEqual({ x: 4000 + grow / 2, y: 3000 });
  return { id, W, D, H, grow, collisions };
}
async function exportCsv(page: Page) {
  await page.getByRole('menuitem', { name: 'Arkiv' }).click();
  await page.getByRole('menuitem', { name: 'Exportera ritning och data' }).hover();
  await page.getByRole('menuitem', { name: /Förteckningar \(CSV\)/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Exportera' });
  await expect(dlg).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportera', exact: true }).click()]);
  const text = fs.readFileSync((await dl.path())!, 'utf8');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  return text;
}

test('resized component: analysis sees the new body (collision appears) and 3D uses the new size', async ({ page }) => {
  const { id, W, D, H, grow, collisions } = await resizedComponentScenario(page);
  expect(await collisions()).toBe(1);
  const solid = await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { buildSceneModel } = await import('/src/render3d/sceneModel.ts');
    const it = buildSceneModel(useProjectStore.getState().project!, {}).find((x: Any) => x.elementId === i && x.role === 'component') as Any;
    const sh = it.shape;
    return sh.kind === 'cylinder' ? { w: sh.radiusXMm * 2, d: sh.radiusYMm * 2, h: sh.heightMm } : { w: sh.size.x, d: sh.size.y, h: sh.size.z };
  }, id);
  expect(solid).toEqual({ w: W + grow, d: D, h: H });
  await undo(page);
  expect(await collisions()).toBe(0);
});

test('resized component: the CSV schedule (real export) lists the new size', async ({ page }) => {
  const { W, D, H, grow } = await resizedComponentScenario(page);
  const csv = await exportCsv(page);
  const cols = csv.split(/\r?\n/).map((l) => l.split(';')).find((c) => c[4] === String(4000 + grow / 2));
  expect(cols, `component row in CSV:\n${csv}`).toBeTruthy();
  expect(cols![8]).toBe(`${W + grow}×${D}×${H}`);
});

test('resized component: the SVG plan at 1:100 draws the new width', async ({ page }) => {
  const { W, grow } = await resizedComponentScenario(page);
  const svg = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { buildPlanSvg } = await import('/src/export/planSvg.ts');
    return buildPlanSvg(useProjectStore.getState().project!, { alternativeId: null, scale: 100, includeDimensions: false, includeIssues: false, lang: 'sv', date: new Date(0) });
  });
  const circles = [...svg.matchAll(/<circle [^>]*\br="([\d.]+)"/g)].map((m) => Number(m[1])).filter((r) => r > 1);
  const ellipses = [...svg.matchAll(/<ellipse [^>]*\brx="([\d.]+)"/g)].map((m) => Number(m[1]));
  const polys = [...svg.matchAll(/<polygon points="([^"]+)"/g)].map((m) => m[1]!.trim().split(/\s+/).map((q) => q.split(',').map(Number) as [number, number]));
  const widths = [...circles.map((r) => 2 * r), ...ellipses.map((r) => 2 * r), ...polys.map((pl) => Math.max(...pl.map((q) => q[0]!)) - Math.min(...pl.map((q) => q[0]!)))];
  // 1:100 -> 0.01 paper mm per world mm; the component is the widest solid on this sheet.
  expect(Math.max(...widths)).toBeCloseTo((W + grow) * 0.01, 2);
});

// ------------------------------------------------------------------------------------------------ alternatives & select-all

test('alternative switch with a selection: shared element stays selected, an element of the other alternative is deselected, undo of the switch does not resurrect it', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 800;800', '1000;1000');
  const shared = await selected(page);
  await cmd(page, 'hinder', 's 800;800', '3000;1000');
  const onlyA = await selected(page);
  await cmd(page, 'hinder', 's 800;800', '5000;1000');
  const onlyB = await selected(page);
  for (const name of ['A', 'B']) {
    await page.getByTestId('alt-new').click();
    await page.getByTestId('alt-name-input').fill(name);
    await page.getByTestId('alt-dialog-ok').click();
  }
  const ids = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const p = useProjectStore.getState().project!;
    return Object.fromEntries(p.alternatives.map((a) => [a.name, a.id]));
  });
  await page.evaluate(async ([a, b, ia, ib]) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setElementAlternatives } = await import('/src/commands/alternatives.ts');
    const ex = useProjectStore.getState().execute;
    ex(setElementAlternatives([a!], [ia!]));
    ex(setElementAlternatives([b!], [ib!]));
  }, [onlyA, onlyB, ids.A, ids.B]);
  const picker = page.getByTestId('alt-picker');
  await picker.selectOption({ label: 'A' });
  // A shows shared + onlyA. Select both by really clicking them.
  await selectTool(page);
  await clickWorld(page, 1000, 1000);
  await clickWorld(page, 3000, 1000, ['Control']);
  expect((await selection(page)).sort()).toEqual([shared, onlyA].sort());

  await picker.selectOption({ label: 'B' });
  expect(await selection(page)).toEqual([shared]);
  await expect(page.getByTestId('grips')).toBeVisible(); // the one remaining selected element has grips
  expect(await page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().project!.activeAlternativeId)).toBe(ids.B);

  // Clicking where A's element would be selects nothing in B.
  await selectTool(page);
  await clickWorld(page, 3000, 1000);
  expect(await selection(page)).toEqual([]);
  await clickWorld(page, 5000, 1000);
  expect(await selection(page)).toEqual([onlyB]);

  // Undo of the switch (palette undo) goes back to A and must not select anything invisible.
  await undo(page);
  expect(await page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().project!.activeAlternativeId)).toBe(ids.A);
  expect(await selection(page)).toEqual([]);
});

test('Ctrl+A selects every visible element; Delete removes the unlocked ones, keeps the locked ones selected with a notice; one undo restores all', async ({ page }) => {
  await newProject(page);
  const made: string[] = [];
  for (const x of [1000, 2500, 4000, 5500]) {
    await cmd(page, 'hinder', 's 600;600', `${x};1000`);
    made.push(await selected(page));
  }
  await page.evaluate(async (ids) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setLocked } = await import('/src/commands/elements.ts');
    useProjectStore.getState().execute(setLocked(ids, true));
  }, [made[1]!, made[3]!]);
  await selectTool(page);
  const before = await allEls(page);
  const n0 = await undoCount(page);

  await page.getByTestId('canvas').focus();
  await page.keyboard.press(`${MOD}+a`);
  expect((await selection(page)).sort()).toEqual([...made].sort());

  await page.keyboard.press('Delete');
  const after = await allEls(page);
  expect(Object.keys(after).sort()).toEqual([made[1]!, made[3]!].sort());
  expect((await selection(page)).sort()).toEqual([made[1]!, made[3]!].sort());
  await expect(page.locator('.pp-notice')).toContainText('2 låsta objekt ändrades inte');
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect(await allEls(page)).toEqual(before);
});

test('Select all from the Edit menu then Delete behaves the same with locked elements', async ({ page }) => {
  await newProject(page);
  const made: string[] = [];
  for (const x of [1000, 2500, 4000]) {
    await cmd(page, 'hinder', 's 600;600', `${x};1000`);
    made.push(await selected(page));
  }
  await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setLocked } = await import('/src/commands/elements.ts');
    useProjectStore.getState().execute(setLocked([i], true));
  }, made[1]!);
  await selectTool(page);
  const before = await allEls(page);
  await page.getByRole('menuitem', { name: 'Redigera' }).click();
  await page.getByRole('menuitem', { name: 'Markera alla' }).click();
  expect((await selection(page)).sort()).toEqual([...made].sort());
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Delete');
  expect(Object.keys(await allEls(page))).toEqual([made[1]!]);
  expect(await selection(page)).toEqual([made[1]!]);
  await expect(page.locator('.pp-notice')).toContainText('1 låsta objekt ändrades inte');
  await undo(page);
  expect(await allEls(page)).toEqual(before);
});

test('after undoing an alternative switch, Delete must not remove an element that is hidden in the active alternative', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 800;800', '3000;1000');
  const onlyB = await selected(page);
  for (const name of ['A', 'B']) {
    await page.getByTestId('alt-new').click();
    await page.getByTestId('alt-name-input').fill(name);
    await page.getByTestId('alt-dialog-ok').click();
  }
  const bId = await page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().project!.alternatives.find((a) => a.name === 'B')!.id);
  await page.evaluate(async ([o, b]) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setElementAlternatives } = await import('/src/commands/alternatives.ts');
    useProjectStore.getState().execute(setElementAlternatives([o!], [b!]));
  }, [onlyB, bId]);
  const picker = page.getByTestId('alt-picker');
  const active = () => page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().project!.activeAlternativeId);
  await picker.selectOption({ label: 'A' });
  await picker.selectOption({ label: 'B' });
  await selectTool(page);
  await clickWorld(page, 3000, 1000);
  expect(await selection(page)).toEqual([onlyB]);
  await undo(page); // back to A through the switch command (not the toolbar), which keeps the selection
  expect(await active()).not.toBe(bId);
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Delete');
  expect(await el(page, onlyB), 'element hidden in the active alternative survived Delete').not.toBeNull();
});
