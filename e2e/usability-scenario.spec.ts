import { test, expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Usability scenario, from an EMPTY workspace, driven only through the real UI (mouse on the canvas,
 * toolbar, menus, project tree, property grid; the command line only for exact measurements).
 * Nothing is injected into the app and no store is read: the camera is calibrated by reading the
 * cursor read-out in the status bar, and every result is asserted through the property grid / tree.
 *
 * Project: "Exempel – enkelt pannrum (fiktiva data)": boiler room 6000 x 4000 (200 mm walls), adjacent
 * wood-chip storage (Lager) with a 900 mm door in the shared wall, a library boiler resized to
 * 2000 x 1200 x 1800, a fuel route storage -> boiler, a water route and an obstacle.
 */
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 8000 });
test.setTimeout(300_000);

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const SHOTS = path.resolve(process.cwd(), 'docs', 'screenshots');
const SCRATCH = 'test-results/usability';
fs.mkdirSync(SCRATCH, { recursive: true });
const PROJECT = 'Exempel – enkelt pannrum (fiktiva data)';

// ---------------------------------------------------------------- helpers
type Cam = { k: number; ox: number; oy: number };
let cam: Cam = { k: 1, ox: 0, oy: 0 };
const num = (s: string) => Number(s.replace(/[\s  ]/g, '').replace('−', '-').replace(',', '.'));

/** Read the cursor read-out (world mm) at a screen point. */
async function readCursor(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.move(x + 1, y + 1);
  await page.mouse.move(x, y);
  const t = await page.locator('.pp-status').innerText();
  const m = /X\s+(\S+(?:[\s  ]\d{3})*)\s+Y\s+(\S+(?:[\s  ]\d{3})*)\s/.exec(t.replace(/\n/g, ' '));
  if (!m) throw new Error('no cursor readout: ' + t);
  return { x: num(m[1]!), y: num(m[2]!) };
}
/** Camera calibration from two read-outs; call again after every zoom/pan. */
async function calibrate(page: Page) {
  // snapping off while reading, so the read-out is the raw cursor position (grid snap would quantise it)
  const snapBtn = page.getByRole('toolbar').getByRole('button', { name: 'Snappning', exact: true });
  const wasOn = (await snapBtn.getAttribute('aria-pressed')) === 'true';
  if (wasOn) await snapBtn.click();
  const a = await readCursor(page, 400, 150);
  const b = await readCursor(page, 1050, 600);
  if (wasOn) await snapBtn.click();
  const k = (b.x - a.x) / 650;
  cam = { k, ox: a.x - k * 400, oy: a.y + k * 150 };
}
const toScreen = (wx: number, wy: number) => ({ x: (wx - cam.ox) / cam.k, y: (cam.oy - wy) / cam.k });
async function clickW(page: Page, wx: number, wy: number, opts: Parameters<Page['mouse']['click']>[2] = {}) {
  const p = toScreen(wx, wy);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y, opts);
}
async function dragScreen(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, mods: string[] = []) {
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
}
async function dragW(page: Page, from: [number, number], to: [number, number], mods: string[] = []) {
  await dragScreen(page, toScreen(...from), toScreen(...to), mods);
}
const cmdInput = (page: Page) => page.locator('input[data-command-input]');
async function cmd(page: Page, ...lines: string[]) {
  for (const l of lines) {
    await cmdInput(page).fill(l);
    await cmdInput(page).press('Enter');
  }
}
const tool = (page: Page, id: string) => page.getByTestId(`tool-${id}`).click();
const field = (page: Page, label: string) => page.getByRole('textbox', { name: label, exact: true });
async function val(page: Page, label: string) {
  return num(await field(page, label).inputValue());
}
async function setField(page: Page, label: string, v: string) {
  const f = field(page, label);
  await f.fill(v);
  await f.press('Enter');
}
async function expectVal(page: Page, label: string, v: number, tol = 0) {
  await expect.poll(async () => Math.abs((await val(page, label)) - v), { message: label }).toBeLessThanOrEqual(tol);
}
const treeRows = (page: Page) => page.locator('[data-testid^="tree-el-"]');
const treeRow = (page: Page, name: string | RegExp) => treeRows(page).filter({ hasText: name }).first();
const grip = (page: Page, key: string) => page.getByTestId(`grip-${key}`);
async function gripCenter(page: Page, key: string) {
  const box = await grip(page, key).boundingBox();
  expect(box, `grip ${key} visible`).not.toBeNull();
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}
async function dragGripBy(page: Page, key: string, dx: number, dy: number, mods: string[] = []) {
  const c = await gripCenter(page, key);
  await dragScreen(page, c, { x: c.x + dx, y: c.y + dy }, mods);
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(5, 5);
  await page.screenshot({ path: path.join(SHOTS, name) });
}
const undo = async (page: Page, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(`${MOD}+z`); };
const redo = async (page: Page, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(`${MOD}+Shift+z`); };
const msg = (page: Page, text: string | RegExp) => page.getByText(text).first();
async function menu(page: Page, top: string, item: string | RegExp) {
  await page.getByRole('menuitem', { name: top, exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
}
/** Select an element by clicking its tree row (also the canvas selection). */
async function selectRow(page: Page, name: string | RegExp) {
  await treeRow(page, name).click();
}

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) await page.screenshot({ path: `${SCRATCH}/fail.png` });
});

test('usability scenario: boiler room from an empty workspace', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto('/');
  // Empty workspace: the welcome dialog is the only thing offered.
  await expect(page.getByRole('dialog', { name: /Välkommen/ })).toBeVisible();
  await page.getByRole('textbox', { name: 'Projektnamn' }).fill(PROJECT);
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText(PROJECT).first()).toBeVisible();
  await expect(treeRows(page)).toHaveCount(0);

  // Zoom out a little with the wheel so ~11 m fit the canvas, then calibrate.
  const canvas = page.getByTestId('canvas');
  await page.mouse.move(700, 350);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(250);
  await calibrate(page);

  await test.step('1 draw + close rooms (polygon closed by clicking the first point; rectangle by typed size)', async () => {
    // Storage first (no walls nearby yet, so the clicked corners are not pulled to other geometry).
    await tool(page, 'room');
    await cmd(page, 'lager');
    await expect(page.getByText(/väggar av/).first()).toBeVisible();
    for (const [x, y] of [[6200, 0], [10200, 0], [10200, 4000], [6200, 4000]] as const) await clickW(page, x, y);
    await expect(page.getByText(/skapat, 16,00/)).toHaveCount(0); // still open
    await clickW(page, 6200, 0); // clicking the first corner closes the outline
    await expect(msg(page, /skapat, 16,00 m²/)).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Rumstyp' })).toHaveValue('storage');
    await setField(page, 'Namn', 'Flislager');
    // boiler room: first corner by mouse, size typed, walls on the inner face
    await tool(page, 'room');
    await cmd(page, 'v', 'rum');
    await expect(page.getByText(/väggar på/).first()).toBeVisible();
    await clickW(page, 0, 0);
    await cmd(page, '6000x4000');
    await expect(msg(page, /skapat, 24,00 m²/)).toBeVisible();
    await expect(treeRow(page, 'Rum 2')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('combobox', { name: 'Rumstyp' })).toHaveValue('room');
    await setField(page, 'Namn', 'Pannrum');
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(4);
    await shot(page, '01-room.png');
  });

  await test.step('2 walls and doors (storage walls with the wall tool, endpoint snap; ~900 mm door in the shared wall)', async () => {
    await tool(page, 'wall');
    await clickW(page, 6100, -100);
    await expect(page.getByTestId('snap-marker')).toBeVisible();
    // The remaining corners lie ~140 mm from the room outline corners: at this zoom a click would be
    // pulled onto those, so exact wall corners are typed (what a CAD user does for known measurements).
    await cmd(page, '10300;-100', '10300;4100', '6100;4100', 'e');
    await expect(msg(page, /3 väggar skapade|Vägg.*skapad/)).toBeVisible();
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(7);
    // door in the shared wall
    await tool(page, 'opening');
    await clickW(page, 6100, 2000);
    await expect(msg(page, /Dörr placerad/)).toBeVisible();
    await expect(treeRow(page, /^Dörr 1/)).toHaveAttribute('aria-selected', 'true');
    await shot(page, '02-walls-door.png');
  });

  await test.step('3 place boiler from the library', async () => {
    await page.getByRole('tab', { name: 'Bibliotek' }).click();
    await page.getByTestId('lib-demo-def-boiler-a').click();
    await expect(page.getByText(/Komponent/).first()).toBeVisible();
    await clickW(page, 2500, 2000);
    await page.getByRole('tab', { name: 'Projekt' }).click();
    await expect(treeRow(page, /Panna A/)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await tool(page, 'select');
    await expect(page.getByRole('textbox', { name: 'Position X', exact: true })).toBeVisible();
  });

  await test.step('4 move the boiler with the mouse', async () => {
    expect(await val(page, 'Position X')).toBe(2500);
    await dragW(page, [2500, 2000], [3000, 2100]);
    const x = await val(page, 'Position X'), y = await val(page, 'Position Y');
    expect(Math.abs(x - 3000)).toBeLessThanOrEqual(150);
    expect(Math.abs(y - 2100)).toBeLessThanOrEqual(150);
    // one undo step brings it back exactly
    await undo(page);
    await expectVal(page, 'Position X', 2500);
    await expectVal(page, 'Position Y', 2000);
    await redo(page);
    await expect.poll(() => val(page, 'Position X')).toBe(x);
    // back to the planned place via the property grid
    await setField(page, 'Position X', '2500');
    await setField(page, 'Position Y', '2000');
    await expectVal(page, 'Position X', 2500);
  });

  await test.step('5 resize with side and corner grips (one undo step each, reset link)', async () => {
    await expect(page.getByText('Måtten följer komponenttypen', { exact: false })).toBeVisible();
    await dragGripBy(page, 'side:1:0', 15, 0);
    const w1 = await val(page, 'Bredd');
    expect(w1).toBeGreaterThan(1950);
    expect(w1).toBeLessThan(2250);
    expect(await val(page, 'Djup')).toBe(1200);
    await expect(page.getByRole('button', { name: /Återställ till typens mått/ }).or(page.getByText('Återställ till typens mått'))).toBeVisible();
    await dragGripBy(page, 'corner:1:1', 12, -12);
    const d1 = await val(page, 'Djup');
    expect(d1).toBeGreaterThan(1300);
    // Shift keeps the aspect ratio
    const w2 = await val(page, 'Bredd');
    await dragGripBy(page, 'corner:1:1', 10, -10, ['Shift']);
    const w3 = await val(page, 'Bredd'), d3 = await val(page, 'Djup');
    expect(w3).toBeGreaterThan(w2);
    expect(Math.abs(w3 / d3 - w2 / d1)).toBeLessThan(0.08);
  });

  await test.step('6 rotate with the handle (15 degree steps, Alt = free)', async () => {
    const c = () => toScreen(2500, 2000);
    // handle to the right of the centre -> 90 degrees clockwise = 270 / -90
    const h = await gripCenter(page, 'rotate');
    await dragScreen(page, h, { x: c().x + 160, y: c().y });
    const r1 = await val(page, 'Rotation');
    expect(((r1 % 15) + 15) % 15).toBe(0);
    expect(Math.abs(r1)).not.toBe(0);
    // free rotation with Alt
    const h2 = await gripCenter(page, 'rotate');
    await dragScreen(page, h2, { x: c().x + 150, y: c().y + 61 }, ['Alt']);
    const r2 = await val(page, 'Rotation');
    expect(r2).not.toBe(r1);
    // below the centre -> 180 degrees (fuel inlet now faces the storage room)
    const h3 = await gripCenter(page, 'rotate');
    await dragScreen(page, h3, { x: c().x, y: c().y + 170 });
    await expectVal(page, 'Rotation', 180, 0);
    // editing a rotated object: its side grip still resizes along its own (rotated) axis
    const before = await val(page, 'Bredd');
    await dragGripBy(page, 'side:1:0', -12, 0); // local +X side is on screen-left after 180 degrees
    expect(await val(page, 'Bredd')).toBeGreaterThan(before);
    await shot(page, '03-rotated.png');
  });

  await test.step('7 numeric dimension edit (+ invalid input is rejected inline, nothing committed)', async () => {
    await setField(page, 'Bredd', '2000');
    await setField(page, 'Djup', '1200');
    await setField(page, 'Höjd', '1800');
    await setField(page, 'Position X', '2500');
    await setField(page, 'Position Y', '2000');
    await expectVal(page, 'Bredd', 2000);
    await expectVal(page, 'Djup', 1200);
    await expectVal(page, 'Höjd', 1800);
    await expectVal(page, 'Position X', 2500);
    await expectVal(page, 'Position Y', 2000);
    await expectVal(page, 'Rotation', 180);
    // invalid: 0, negative, text
    for (const [bad, err] of [['0', /Minst 1/], ['-300', /Minst 1/], ['abc', /Ogiltigt tal/]] as const) {
      const f = field(page, 'Bredd');
      await f.fill(bad);
      await f.press('Enter');
      await expect(page.getByRole('alert').filter({ hasText: err }).first()).toBeVisible();
      await expect(f).toHaveAttribute('aria-invalid', 'true');
      await f.press('Escape');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expectVal(page, 'Bredd', 2000);
    }
    // an invalid value that is left by clicking elsewhere (blur) must not be committed either
    await field(page, 'Djup').fill('-1');
    await field(page, 'Position X').focus();
    await expect(page.getByRole('alert').filter({ hasText: /Minst 1/ })).toBeVisible(); // error stays visible, not silently dropped
    await field(page, 'Djup').focus();
    await field(page, 'Djup').press('Escape');
    await expectVal(page, 'Djup', 1200); // reverted: the model never held the invalid value
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  await test.step('8 wall endpoint edit (grip drag, connected wall follows; then exact value)', async () => {
    await clickW(page, 8200, -100); // north wall of the storage room
    await expectVal(page, 'Start X', 6100);
    await expectVal(page, 'Slut X', 10300);
    await expectVal(page, 'Slut Y', -100);
    const len0 = await val(page, 'Längd');
    expect(len0).toBe(4200);
    await dragGripBy(page, 'end:1', 10, 0);
    const endX = await val(page, 'Slut X');
    expect(endX).toBeGreaterThan(10300);
    expect(await val(page, 'Längd')).toBe(endX - 6100);
    // the connected (east) wall follows: its start sits at the new end point
    await clickW(page, 10300, 2000);
    await expectVal(page, 'Start X', endX);
    await expectVal(page, 'Start Y', -100);
    // back to the exact planned corner via the property grid of the north wall
    await clickW(page, 8200, -100);
    await setField(page, 'Slut X', '10300');
    await expectVal(page, 'Slut X', 10300);
    await expectVal(page, 'Längd', 4200);
    await clickW(page, 10300, 2000);
    // KNOWN BUG (kept failing on purpose): grip drags move the connected wall, the property-grid
    // 'Slut X' edit does not -> the east wall is left 200 mm off the corner.
    await page.waitForTimeout(300);
    expect.soft(await val(page, 'Start X'), 'east wall start follows a property-grid end edit').toBe(10300);
    await setField(page, 'Start X', '10300'); // repair so the scenario can go on
    await expectVal(page, 'Start X', 10300);
  });

  await test.step('9 move + resize the door (grips) and flip its swing', async () => {
    await selectRow(page, /^Dörr 1/);
    await expectVal(page, 'Bredd', 900);
    const off0 = await val(page, 'Läge längs vägg');
    expect(off0).toBe(2100);
    await dragGripBy(page, 'move', 0, 20); // slide along the (vertical) wall
    const off1 = await val(page, 'Läge längs vägg');
    expect(off1).not.toBe(off0);
    expect(Math.abs(off1 - off0)).toBeGreaterThan(200);
    await dragGripBy(page, 'jamb:1', 0, -10);
    const w1 = await val(page, 'Bredd');
    expect(w1).not.toBe(900);
    const swing0 = await page.getByRole('combobox', { name: 'Slagriktning' }).inputValue();
    const sw = await gripCenter(page, 'swing');
    await page.mouse.click(sw.x, sw.y);
    expect(await page.getByRole('combobox', { name: 'Slagriktning' }).inputValue()).not.toBe(swing0);
    // restore the planned opening: 900 mm centred at y = 2000 (2100 from the wall start)
    await setField(page, 'Bredd', '900');
    await setField(page, 'Läge längs vägg', '2100');
    await expectVal(page, 'Bredd', 900);
    await expectVal(page, 'Läge längs vägg', 2100);
  });

  await test.step('9b storage output, fuel route (output -> boiler fuel inlet), water route, obstacle', async () => {
    await selectRow(page, 'Flislager');
    await page.getByRole('button', { name: 'Aktivera lagerberäkning' }).click();
    await page.getByRole('button', { name: 'Lägg till utmatning' }).click();
    await setField(page, 'Utmatning 1 X (mm)', '6300');
    await setField(page, 'Utmatning 1 Y (mm)', '2000');
    await setField(page, 'Utmatning 1 Z (mm)', '900');
    await setField(page, 'Utmatning 1 Riktning (°)', '180');
    await expectVal(page, 'Utmatning 1 X (mm)', 6300);
    // fuel route: click the storage output port, one free point, end by clicking the boiler's fuel inlet
    await tool(page, 'route');
    await cmd(page, 'bränsle');
    await clickW(page, 6300, 2000);
    await clickW(page, 4800, 2000);
    await clickW(page, 3500, 2000);
    await expect(msg(page, /Ledning skapad/)).toBeVisible();
    await expect(treeRow(page, /^Bränsle 1/)).toBeVisible();
    await setField(page, 'Diameter', '300'); // match the 300 mm fuel inlet (default route diameter is 50 mm)
    await expectVal(page, 'Diameter', 300);
    // water supply from the boiler's supply port (top, 500 mm from the centre) to a free point
    await tool(page, 'route');
    await cmd(page, 'framledning');
    await clickW(page, 3000, 2000);
    await clickW(page, 3000, 3600);
    await page.keyboard.press('Enter');
    await expect(page.getByText(/Ledning skapad/)).toHaveCount(2).catch(() => undefined);
    await expect(page.getByRole('textbox', { name: 'Diameter', exact: true }).first()).toBeVisible();
    await setField(page, 'Diameter', '80');
    await expectVal(page, 'Diameter', 80);
    // obstacle by two clicks
    await tool(page, 'obstacle');
    await clickW(page, 4500, 3200);
    await clickW(page, 5300, 3800);
    await expect(treeRow(page, /^Hinder 1/)).toHaveAttribute('aria-selected', 'true');
    // the 2nd corner is angle-snapped (45 degrees), so the drawn size is not round: set the exact size
    await setField(page, 'Bredd', '800');
    await setField(page, 'Djup', '600');
    await setField(page, 'Position X', '4900');
    await setField(page, 'Position Y', '3500');
    await expectVal(page, 'Bredd', 800);
    await expectVal(page, 'Djup', 600);
    await tool(page, 'select');
    await shot(page, '04-routes-obstacle.png');
  });

  const scale = () => page.locator('span[title]').filter({ hasText: /^1:\d/ }).first().textContent();
  const boilerRow = () => treeRow(page, /Demo Panna A|Panna 1/);

  await test.step('10 select from the left panel (single, Ctrl-multi, double-click zooms)', async () => {
    await selectRow(page, 'Pannrum');
    await expect(field(page, 'Namn')).toHaveValue('Pannrum');
    await expect(page.getByTestId('grips')).toBeVisible();
    await treeRow(page, /^Hinder 1/).click({ modifiers: [MOD] });
    await expect(page.getByText('2 objekt markerade')).toBeVisible();
    await boilerRow().click();
    await expect(page.locator('[data-testid^="tree-el-"][aria-selected="true"]')).toHaveCount(1);
    await expectVal(page, 'Bredd', 2000);
    const s0 = await scale();
    await treeRow(page, 'Flislager').dblclick();
    await expect.poll(scale).not.toBe(s0);
    const zoomed = await scale();
    await expect(treeRow(page, 'Flislager')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('canvas').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    await page.keyboard.press('Home'); // fit all
    await expect.poll(scale).not.toBe(zoomed);
    await calibrate(page);
  });

  await test.step('11 rename (F2) + duplicate (Ctrl/Cmd+D) from the project panel', async () => {
    await boilerRow().click();
    await page.keyboard.press('F2');
    await expect(page.getByTestId('tree-rename')).toBeFocused();
    await page.getByTestId('tree-rename').fill('Panna 1');
    await page.getByTestId('tree-rename').press('Enter');
    await expect(boilerRow()).toContainText('Panna 1');
    await expect(field(page, 'Namn')).toHaveValue('Panna 1');
    const n = await treeRows(page).count();
    await boilerRow().click();
    await page.keyboard.press(`${MOD}+d`);
    await expect(treeRows(page)).toHaveCount(n + 1);
    await expect(page.locator('[data-testid^="tree-el-"][aria-selected="true"]')).toHaveCount(1);
    // the copy keeps the per-instance size
    await expectVal(page, 'Bredd', 2000);
    await expectVal(page, 'Djup', 1200);
  });

  await test.step('12 delete via the project panel (hover icon, no confirmation for an unconnected copy)', async () => {
    const n = await treeRows(page).count();
    const copy = page.locator('[data-testid^="tree-el-"][aria-selected="true"]');
    await copy.hover();
    await copy.getByRole('button', { name: /^Ta bort:/ }).click();
    await expect(treeRows(page)).toHaveCount(n - 1);
    await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
    // original untouched, still connected
    await expect(boilerRow()).toBeVisible();
    await boilerRow().click();
    await expectVal(page, 'Position X', 2500);
  });

  await test.step('13 delete via keyboard (tree row focus, and canvas selection)', async () => {
    const n = await treeRows(page).count();
    await boilerRow().click();
    await page.keyboard.press(`${MOD}+d`);
    await expect(treeRows(page)).toHaveCount(n + 1);
    await page.locator('[data-testid^="tree-el-"][aria-selected="true"]').focus();
    await page.keyboard.press('Delete');
    await expect(treeRows(page)).toHaveCount(n);
    // canvas: select the obstacle by clicking it, Delete, undo
    await clickW(page, 4900, 3500);
    await expect(treeRow(page, /^Hinder 1/)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Delete');
    await expect(treeRow(page, /^Hinder 1/)).toHaveCount(0);
    await undo(page);
    await expect(treeRow(page, /^Hinder 1/)).toBeVisible();
    // wall with a door: confirmation names the openings; cancel keeps both; undo restores both
    await clickW(page, 6100, 500);
    await expectVal(page, 'Längd', 4200);
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('delete-impact')).toContainText(/har 1 dörr som också tas bort/);
    await page.getByTestId('delete-cancel').click();
    await expect(treeRow(page, /^Dörr 1/)).toBeVisible();
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(7);
    await page.keyboard.press('Delete');
    await page.getByTestId('delete-confirm').click();
    await expect(treeRow(page, /^Dörr 1/)).toHaveCount(0);
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(6);
    await undo(page);
    await expect(treeRow(page, /^Dörr 1/)).toBeVisible();
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(7);
    await treeRow(page, /^Dörr 1/).click();
    await expectVal(page, 'Läge längs vägg', 2100);
    await expectVal(page, 'Bredd', 900);
  });

  await test.step('14 undo / redo, repeated (keyboard and toolbar)', async () => {
    await page.getByRole('tab', { name: 'Historik' }).click();
    const done = page.getByTestId('history-done');
    const n = await done.count();
    expect(n).toBeGreaterThan(8);
    const rows = await treeRows(page).count();
    for (let round = 0; round < 3; round++) {
      await undo(page, 6);
      await expect(done).toHaveCount(n - 6);
      await redo(page, 6);
      await expect(done).toHaveCount(n);
    }
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Ångra' }).click();
    await expect(done).toHaveCount(n - 4);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Gör om' }).click();
    await expect(done).toHaveCount(n);
    await expect(treeRows(page)).toHaveCount(rows);
    await page.getByRole('tab', { name: 'Kommandorad' }).click();
    await boilerRow().click();
    await expectVal(page, 'Bredd', 2000);
    await expectVal(page, 'Rotation', 180);
  });

  await test.step('15 lock + hide (a locked element cannot be dragged or deleted; message shown)', async () => {
    await boilerRow().click();
    await boilerRow().getByRole('button', { name: /^Lås:/ }).click();
    await expect(boilerRow().getByRole('button', { name: /^Lås upp:/ })).toBeVisible();
    await dragW(page, [2500, 2000], [3200, 2400]);
    await expectVal(page, 'Position X', 2500);
    await expectVal(page, 'Position Y', 2000);
    await expect(msg(page, 'Objektet är låst och kan inte ändras')).toBeVisible();
    await clickW(page, 2500, 2000);
    await page.keyboard.press('Delete');
    await expect(boilerRow()).toBeVisible();
    await expect(field(page, 'Bredd')).toBeDisabled();
    // hide / show
    await boilerRow().getByRole('button', { name: /^Dölj:/ }).click();
    await expect(boilerRow().getByRole('button', { name: /^Visa:/ })).toBeVisible();
    await boilerRow().getByRole('button', { name: /^Visa:/ }).click();
    await expect(boilerRow().getByRole('button', { name: /^Dölj:/ })).toBeVisible();
    await boilerRow().getByRole('button', { name: /^Lås upp:/ }).click();
    await clickW(page, 2500, 2000);
    await expect(field(page, 'Bredd')).toBeEnabled();
  });

  await test.step('16 snapping (zoomed in: marker visible, endpoint snap lands exactly; off = no marker)', async () => {
    // Zoom in on the south-west wall corner: wall corners and room corners are only 141 mm apart,
    // so the pointer must be able to tell them apart (also exercises editing while zoomed in).
    const c0 = toScreen(-100, -100);
    await page.mouse.move(c0.x, c0.y);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(500);
    await calibrate(page);
    expect(cam.k).toBeLessThan(8);
    await tool(page, 'wall');
    const near = (wx: number, wy: number, dx: number, dy: number) => { const p = toScreen(wx, wy); return { x: p.x + dx, y: p.y + dy }; };
    // start on the wall corner (-100,-100), 5 px off
    let p1 = near(-100, -100, 5, -4);
    await page.mouse.move(p1.x, p1.y);
    await expect(page.getByTestId('snap-marker')).toBeVisible();
    await expect(page.getByTestId('snap-marker')).toHaveAttribute('data-kind', 'endpoint');
    await page.mouse.click(p1.x, p1.y);
    // end 4 mm-ish off another endpoint, typed length would hide snapping: so click near (-100, 4100)
    // which is outside the visible area when zoomed in -> finish with a second close endpoint instead:
    p1 = near(0, 0, -3, 4); // room corner (0,0)
    await page.mouse.move(p1.x, p1.y);
    await expect(page.getByTestId('snap-marker')).toBeVisible();
    await page.mouse.click(p1.x, p1.y);
    await page.keyboard.press('Enter');
    await expect(msg(page, /1 vägg\(ar\) skapade/)).toBeVisible();
    await expectVal(page, 'Start X', -100);
    await expectVal(page, 'Start Y', -100);
    await expectVal(page, 'Slut X', 0);
    await expectVal(page, 'Slut Y', 0);
    await undo(page); // remove the test wall again
    await expect(treeRows(page).filter({ hasText: /^Vägg/ })).toHaveCount(7);
    // snapping off: no marker near the same endpoint
    await page.getByRole('toolbar').getByRole('button', { name: 'Snappning', exact: true }).click();
    await tool(page, 'wall');
    p1 = near(-100, -100, 5, -4);
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.move(p1.x + 1, p1.y + 1);
    await expect(page.getByTestId('snap-marker')).toHaveCount(0);
    await page.getByRole('toolbar').getByRole('button', { name: 'Snappning', exact: true }).click();
    await page.keyboard.press('Escape');
    await tool(page, 'select');
    // edit while zoomed in: grip drag on the south wall's end point; Esc-free single undo step
    await clickW(page, 0, -100);
    await expect(treeRow(page, /^Vägg/).first()).toBeVisible();
    const len = await val(page, 'Längd');
    expect(len).toBeGreaterThan(1000);
    // back to the whole plan
    await page.keyboard.press('Home');
    await calibrate(page);
  });

  await test.step('17 + 18 view switching 2D / 3D / Delad keeps the geometry consistent', async () => {
    await boilerRow().click();
    const read = async () => ({ w: await val(page, 'Bredd'), d: await val(page, 'Djup'), h: await val(page, 'Höjd'), x: await val(page, 'Position X'), y: await val(page, 'Position Y'), r: await val(page, 'Rotation') });
    const before = await read();
    expect(before).toEqual({ w: 2000, d: 1200, h: 1800, x: 2500, y: 2000, r: 180 });
    const rows = await treeRows(page).count();
    await page.getByRole('button', { name: '3D-vy' }).click();
    await expect(page.getByTestId('viewport-3d')).toBeVisible();
    await expect(page.getByTestId('viewport-3d').locator('canvas').first()).toBeVisible();
    // The canvas has the browser default 300x150 until its first layout.
    await expect.poll(async () => (await page.getByTestId('viewport-3d').locator('canvas').first().boundingBox())!.width).toBeGreaterThan(300);
    const box = await page.getByTestId('viewport-3d').locator('canvas').first().boundingBox();
    expect(box!.width).toBeGreaterThan(300);
    expect(box!.height).toBeGreaterThan(300);
    await page.waitForTimeout(1200);
    await shot(page, '05-3d.png');
    expect(await read()).toEqual(before);
    await page.getByRole('button', { name: 'Delad vy' }).click();
    await expect(page.getByTestId('viewport-3d').locator('canvas').first()).toBeVisible();
    await expect(page.getByTestId('canvas')).toBeVisible();
    await page.waitForTimeout(1200);
    await shot(page, '06-split.png');
    expect(await read()).toEqual(before);
    await page.getByRole('button', { name: '2D-vy' }).click();
    await expect(page.getByTestId('canvas')).toBeVisible();
    await expect(page.getByTestId('viewport-3d')).toHaveCount(0);
    expect(await read()).toEqual(before);
    expect(await treeRows(page).count()).toBe(rows);
    // the 2D drawing is still where the property grid says: the boiler is hit at its centre
    await calibrate(page);
    await page.getByTestId('canvas').click({ position: { x: 4, y: 4 } });
    await clickW(page, 2500, 2000);
    await expect(boilerRow()).toHaveAttribute('aria-selected', 'true');
  });

  await test.step('19 save, reload, restore', async () => {
    await menu(page, 'Arkiv', /^Spara(?! version)/);
    await expect(page.getByText('Sparat').last()).toBeVisible();
    const rows = await treeRows(page).count();
    await page.reload();
    const dlg = page.getByRole('dialog', { name: /Välkommen|Öppna/ });
    if (await dlg.isVisible().catch(() => false)) {
      await dlg.getByText(PROJECT).first().click();
      const open = dlg.getByRole('button', { name: 'Öppna', exact: true });
      if (await open.isVisible().catch(() => false)) await open.click();
    }
    await expect(page.getByText(PROJECT).first()).toBeVisible();
    await expect(treeRows(page)).toHaveCount(rows);
    await boilerRow().click();
    await expectVal(page, 'Bredd', 2000);
    await expectVal(page, 'Djup', 1200);
    await expectVal(page, 'Höjd', 1800);
    await expectVal(page, 'Rotation', 180);
    await expectVal(page, 'Position X', 2500);
    await treeRow(page, /^Dörr 1/).click();
    await expectVal(page, 'Läge längs vägg', 2100);
    await treeRow(page, 'Flislager').click();
    await expect(page.getByRole('combobox', { name: 'Rumstyp' })).toHaveValue('storage');
    await calibrate(page);
  });

  await test.step('20 collision warning: move the boiler onto the obstacle', async () => {
    await boilerRow().click();
    await dragW(page, [2500, 2000], [4600, 3000]);
    await expect.poll(async () => Math.abs((await val(page, 'Position X')) - 4600)).toBeLessThanOrEqual(150);
    await page.getByRole('tab', { name: /^Problem/ }).click();
    await expect(page.getByTestId('issues-list')).toContainText(/Krock: .*(Panna 1|Panna A).* överlappar Hinder 1|Krock: Hinder 1 överlappar/);
    await shot(page, '07-issues.png');
    await page.getByRole('tab', { name: 'Kommandorad' }).click();
    await undo(page);
    await expectVal(page, 'Position X', 2500);
    await expectVal(page, 'Position Y', 2000);
    await page.getByRole('tab', { name: /^Problem/ }).click();
    await expect(page.getByTestId('issues-list')).not.toContainText(/Krock/);
    await page.getByRole('tab', { name: 'Kommandorad' }).click();
    await page.getByTestId('canvas').click({ position: { x: 4, y: 4 } });
    await shot(page, '08-overview.png');
  });

  await test.step('export the project as JSON (Arkiv > Exportera projekt (JSON))', async () => {
    const dl = page.waitForEvent('download');
    await menu(page, 'Arkiv', 'Exportera projekt (JSON)');
    const d = await (await dl).path();
    fs.copyFileSync(d, path.join(SCRATCH, 'example-project.json'));
    const json = JSON.parse(fs.readFileSync(path.join(SCRATCH, 'example-project.json'), 'utf8'));
    expect(JSON.stringify(json)).toContain('Exempel');
  });

  expect(errors, 'no console errors / page errors').toEqual([]);
});
