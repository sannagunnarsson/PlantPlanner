import { test, expect, type Page } from '@playwright/test';

/**
 * Direct manipulation grips on the 2D canvas (Select tool, one editable element selected):
 * each drag previews live and commits ONE undoable command. Geometry is drawn from the command
 * line in a fresh project; screen points come from the live camera (world mm -> screen px).
 */

async function newProject(page: Page) {
  await page.goto('/');
  await page.locator('.pp-field').first().fill('E2E Grepp');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E Grepp').first()).toBeVisible();
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setCamera({ center: { x: 2000, y: 1500 }, scale: 0.12 });
  });
}

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

/** Back to the Select tool (keeps the drawing state out of the way). */
async function selectTool(page: Page) {
  await page.evaluate(async () => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    useUiStore.getState().setTool('select');
    useUiStore.getState().select([]);
  });
}

async function screen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(async ([wx, wy]) => {
    const { useUiStore } = await import('/src/store/uiStore.ts');
    const c = useUiStore.getState().camera;
    const r = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
    return { x: r.left + (wx! - c.center.x) * c.scale + r.width / 2, y: r.top + (c.center.y - wy!) * c.scale + r.height / 2 };
  }, [x, y]);
}

async function clickWorld(page: Page, x: number, y: number) {
  const p = await screen(page, x, y);
  await page.mouse.click(p.x, p.y);
}

async function gripCenter(page: Page, key: string) {
  const box = await page.getByTestId(`grip-${key}`).boundingBox();
  expect(box, `grip ${key}`).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/** Drag a grip to a world point (mouse released unless `release` is false). */
async function dragGrip(page: Page, key: string, to: { x: number; y: number }, release = true) {
  const from = await gripCenter(page, key);
  const dst = await screen(page, to.x, to.y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(dst.x, dst.y, { steps: 8 });
  await expect(page.getByTestId('grip-label')).toBeVisible();
  if (release) await page.mouse.up();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function el(page: Page, id: string): Promise<any> {
  return page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return JSON.parse(JSON.stringify(useProjectStore.getState().project!.elements[i] ?? null));
  }, id);
}
const undoCount = (page: Page) => page.evaluate(async () => (await import('/src/store/projectStore.ts')).useProjectStore.getState().undoStack.length);
const selected = (page: Page) => page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().selection[0] ?? '');
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
async function undo(page: Page) {
  await page.getByTestId('canvas').focus();
  await page.keyboard.press(undoKey);
}
const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));

test('obstacle: side + corner resize keep the opposite side; rotate handle snaps to 15°; one undo step each', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 1000;500', '2000;2000');
  const id = await selected(page);
  expect(id).toMatch(/^obst_/);
  await selectTool(page);
  await clickWorld(page, 2000, 2000);
  await expect(page.getByTestId('grips')).toBeVisible();
  const n0 = await undoCount(page);

  // Side grip: +X side to x = 2800 -> width 1300, the -X side stays at 1500.
  await dragGrip(page, 'side:1:0', { x: 2800, y: 2050 });
  let o = await el(page, id);
  expect(o.widthMm).toBe(1300);
  expect(o.depthMm).toBe(500);
  expect(o.position).toEqual({ x: 2150, y: 2000 });
  expect(await undoCount(page)).toBe(n0 + 1);
  await expect.poll(async () => num(await page.getByRole('textbox', { name: 'Bredd', exact: true }).inputValue())).toBe(1300);

  // Corner grip: (+X,+Y) corner to (3000, 2400); the opposite corner (1500, 1750) stays. Sizes follow the 100 mm grid (650 -> 700).
  await dragGrip(page, 'corner:1:1', { x: 3000, y: 2400 });
  o = await el(page, id);
  expect(o.widthMm).toBe(1500);
  expect(o.depthMm).toBe(700);
  expect(o.position).toEqual({ x: 2250, y: 2100 });
  expect(await undoCount(page)).toBe(n0 + 2);
  await expect.poll(async () => num(await page.getByRole('textbox', { name: 'Djup', exact: true }).inputValue())).toBe(700);

  // Rotation handle: drag towards -X of the centre -> 90° (15° steps).
  await dragGrip(page, 'rotate', { x: 600, y: 2150 });
  await expect(page.getByTestId('grip-label')).toHaveCount(0);
  o = await el(page, id);
  expect(o.rotationDeg).toBe(90);
  expect(await undoCount(page)).toBe(n0 + 3);

  await undo(page);
  expect((await el(page, id)).rotationDeg).toBe(0);
  await undo(page);
  await undo(page);
  o = await el(page, id);
  expect(o.widthMm).toBe(1000);
  expect(o.position).toEqual({ x: 2000, y: 2000 });
});

test('wall end drag: length changes and the connected wall follows; Esc cancels; one undo step', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', '0;0', '4000;0', '4000;3000', 'e');
  const ids = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return Object.values(useProjectStore.getState().project!.elements).filter((e) => e.type === 'wall').map((e) => e.id);
  });
  expect(ids).toHaveLength(2);
  const [a, b] = ids as [string, string];
  await selectTool(page);
  await clickWorld(page, 2000, 0);
  expect(await selected(page)).toBe(a);
  const n0 = await undoCount(page);

  // Esc during the drag restores everything and records nothing.
  await dragGrip(page, 'end:1', { x: 5500, y: 0 }, false);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect((await el(page, a)).end).toEqual({ x: 4000, y: 0 });
  expect(await undoCount(page)).toBe(n0);
  expect(await selected(page)).toBe(a);

  await dragGrip(page, 'end:1', { x: 5000, y: 0 }, false);
  await expect(page.getByTestId('grip-label')).toContainText('L 5 000 mm');
  await page.mouse.up();
  expect((await el(page, a)).end).toEqual({ x: 5000, y: 0 });
  expect((await el(page, b)).start).toEqual({ x: 5000, y: 0 });
  expect(await undoCount(page)).toBe(n0 + 1);

  await undo(page);
  expect((await el(page, a)).end).toEqual({ x: 4000, y: 0 });
  expect((await el(page, b)).start).toEqual({ x: 4000, y: 0 });
});

test('door: double-click places one door; slide along the wall is one undo step; swing grip flips', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', '0;0', '5000;0', 'e', 'dörr');
  // Reported bug: a double-click with the door tool stacked two doors (and logged twice).
  const p = await screen(page, 2000, 0);
  await page.mouse.dblclick(p.x, p.y);
  const doors = () => page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return Object.values(useProjectStore.getState().project!.elements).filter((e) => e.type === 'opening').map((e) => e.id);
  });
  expect(await doors(page)).toHaveLength(1);
  await expect(page.getByText(/Dörr placerad/)).toHaveCount(1);
  await expect(page.getByText(/överlappar/)).toHaveCount(0);
  const id = (await doors(page))[0]!;

  await selectTool(page);
  await clickWorld(page, 2000, 0);
  expect(await selected(page)).toBe(id);
  const n0 = await undoCount(page);
  await dragGrip(page, 'move', { x: 3000, y: 80 });
  expect((await el(page, id)).offsetAlongMm).toBe(3000);
  expect(await undoCount(page)).toBe(n0 + 1);

  // Clamped at the wall end: centre stays 450 mm from the end.
  await dragGrip(page, 'move', { x: 7000, y: 0 });
  expect((await el(page, id)).offsetAlongMm).toBe(4550);

  const swing = (await el(page, id)).swing;
  await page.mouse.click(...Object.values(await gripCenter(page, 'swing')) as [number, number]);
  expect((await el(page, id)).swing).not.toBe(swing);

  await undo(page);
  await undo(page);
  await undo(page);
  expect((await el(page, id)).offsetAlongMm).toBe(2000);
});

test('room vertex drag; self-intersecting result shown invalid and reverted on mouse-up', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'rum', '0;0', '4000;0', '4000;3000', '0;3000', 'c');
  const id = await selected(page);
  expect(id).toMatch(/^room_/);
  await selectTool(page);
  await clickWorld(page, 1000, 1000);
  expect(await selected(page)).toBe(id);
  const n0 = await undoCount(page);

  await dragGrip(page, 'vertex:2', { x: 5000, y: 3500 });
  expect((await el(page, id)).outline[2]).toEqual({ x: 5000, y: 3500 });
  expect(await undoCount(page)).toBe(n0 + 1);

  await dragGrip(page, 'vertex:2', { x: 2000, y: -1000 }, false);
  await expect(page.getByTestId('grip-label')).toHaveAttribute('data-invalid', 'true');
  await expect(page.getByTestId('grip-label')).toContainText('korsa sig själv');
  await page.mouse.up();
  expect((await el(page, id)).outline[2]).toEqual({ x: 5000, y: 3500 });
  expect(await undoCount(page)).toBe(n0 + 1);

  await undo(page);
  expect((await el(page, id)).outline[2]).toEqual({ x: 4000, y: 3000 });
});

test('route point drag is one undo step', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'ledning', 'framledning', '0;0', '3000;0', '3000;2000', 'e');
  const id = await selected(page);
  expect(id).toMatch(/^route_/);
  await selectTool(page);
  await clickWorld(page, 1500, 0);
  expect(await selected(page)).toBe(id);
  const n0 = await undoCount(page);
  await dragGrip(page, 'point:1', { x: 4000, y: 0 });
  const r = await el(page, id);
  expect(r.points[1]).toMatchObject({ x: 4000, y: 0 });
  expect(r.points).toHaveLength(3);
  expect(await undoCount(page)).toBe(n0 + 1);
  await undo(page);
  expect((await el(page, id)).points[1]).toMatchObject({ x: 3000, y: 0 });
});

test('obstacle tool: double-click does not report a zero size; press-drag-release draws', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder');
  const a = await screen(page, 1000, 1000);
  await page.mouse.dblclick(a.x, a.y);
  await expect(page.getByText('Storleken måste vara större än noll')).toHaveCount(0);
  await page.keyboard.press('Escape');
  const b = await screen(page, 2000, 2500);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  const id = await selected(page);
  expect(id).toMatch(/^obst_/);
  const o = await el(page, id);
  // The second corner is free: no angle snap, exactly the dragged grid corner.
  expect(o.widthMm).toBe(1000);
  expect(o.depthMm).toBe(1500);
});

test('room tool: "c" key closes the draft (does not switch tools); rectangle by typed size with walls on the inner face', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'rum');
  for (const [x, y] of [[0, 0], [3000, 0], [3000, 2000]] as const) await clickWorld(page, x, y);
  await page.keyboard.press('c');
  await expect(page.getByText(/Rum 1 skapat/)).toBeVisible();
  await expect(page.getByTestId('tool-room')).toHaveAttribute('aria-pressed', 'true');

  await cmd(page, 'v', '10000;0', '6000x4000');
  await expect(page.getByText(/Rum 2 skapat, 24,00 m²/)).toBeVisible();
  const walls = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    return Object.values(useProjectStore.getState().project!.elements).filter((e) => e.type === 'wall').map((e) => (e as { start: { x: number; y: number } }).start);
  });
  expect(walls).toHaveLength(4);
  // 200 mm walls: centreline offset 100 mm outward, so the clear interior stays 6000 x 4000.
  expect(walls).toContainEqual({ x: 9900, y: -100 });
});

test('route tool: Enter finishes a clicked route; a component can be resized by its grips', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'ledning', 'framledning');
  for (const [x, y] of [[0, -1000], [3000, -1000]] as const) await clickWorld(page, x, y);
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Ledning skapad: 2 punkter/)).toBeVisible();

  await page.getByText('Bibliotek', { exact: true }).click();
  await page.locator('[data-testid^="lib-"]').first().click();
  await cmd(page, '2000;2000');
  const id = await selected(page);
  expect(id).toMatch(/^comp_/);
  await selectTool(page);
  await clickWorld(page, 2000, 2000);
  const side = await gripCenter(page, 'side:1:0');
  const before = await el(page, id);
  expect(before.sizeOverride ?? null).toBeNull();
  const dst = { x: side.x + 60, y: side.y };
  await page.mouse.move(side.x, side.y);
  await page.mouse.down();
  await page.mouse.move(dst.x, dst.y, { steps: 6 });
  await page.mouse.up();
  const after = await el(page, id);
  expect(after.sizeOverride.widthMm).toBeGreaterThan(400);
  expect(await undoCount(page)).toBeGreaterThan(0);
  await undo(page);
  expect((await el(page, id)).sizeOverride ?? null).toBeNull();
});

test('Ctrl/Cmd+Z with a draft removes its last point and leaves the project alone', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 400;400', '6000;6000');
  const n0 = await undoCount(page);
  for (const tool of ['vägg', 'rum']) {
    await cmd(page, tool);
    for (const [x, y] of [[0, 0], [3000, 0], [3000, 2000]] as const) await clickWorld(page, x, y);
    const vertices = page.getByTestId(/tool-preview-(wall|room)/).locator('[data-testid="draft-vertex"], circle, rect');
    const before = await vertices.count();
    await page.keyboard.press(undoKey);
    expect(await vertices.count()).toBeLessThan(before);
    expect(await undoCount(page)).toBe(n0);
    await page.keyboard.press(undoKey);
    await page.keyboard.press(undoKey);
    expect(await undoCount(page)).toBe(n0);
  }
  // No draft left: normal project undo. From the empty command line it removes typed draft points too.
  await cmd(page, '0;0', '1000;0');
  await page.keyboard.press(undoKey);
  await page.keyboard.press(undoKey);
  expect(await undoCount(page)).toBe(n0);
  await undo(page);
  expect(await undoCount(page)).toBe(n0 - 1);
});

test('dragging a locked element shows the notice, no grips, nothing moves', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 1000;1000', '2000;2000');
  const id = await selected(page);
  await page.evaluate(async (i) => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setLocked } = await import('/src/commands/elements.ts');
    useProjectStore.getState().execute(setLocked([i], true));
  }, id);
  await selectTool(page);
  const a = await screen(page, 2000, 2000);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.pp-notice')).toContainText('låst');
  await expect(page.getByTestId('grips')).toHaveCount(0);
  expect((await el(page, id)).position).toEqual({ x: 2000, y: 2000 });
});

test('grips do not linger when another alternative is activated', async ({ page }) => {
  await newProject(page);
  for (const name of ['A', 'B']) {
    await page.getByTestId('alt-new').click();
    await page.getByTestId('alt-name-input').fill(name);
    await page.getByTestId('alt-dialog-ok').click();
  }
  await page.getByText('Bibliotek', { exact: true }).click();
  await page.locator('[data-testid^="lib-"]').first().click();
  await cmd(page, '2000;2000');
  const id = await selected(page);
  const picker = page.getByTestId('alt-picker');
  const pickSelected = async () => {
    await selectTool(page);
    await clickWorld(page, 2000, 2000);
    expect(await selected(page)).toBe(id);
    await expect(page.getByTestId('grips')).toBeVisible();
  };
  await pickSelected();
  await picker.selectOption({ label: 'A' });
  await expect(page.getByTestId('grips')).toHaveCount(0);
  expect(await selected(page)).toBe('');
  // Same without the toolbar's deselect (undo, command): the grips are still gone.
  await picker.selectOption({ label: 'B' });
  await pickSelected();
  await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { setActiveAlternative } = await import('/src/commands/alternatives.ts');
    const s = useProjectStore.getState();
    s.execute(setActiveAlternative(s.project!.alternatives.find((a) => a.name === 'A')!.id));
  });
  await expect(page.getByTestId('grips')).toHaveCount(0);
});
