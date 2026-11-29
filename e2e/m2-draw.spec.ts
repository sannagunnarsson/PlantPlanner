import { test, expect, type Page } from '@playwright/test';

/** Milestone 2 drawing tools driven from the command line (exact input). Fresh context per test. */

async function newProject(page: Page) {
  await page.goto('/');
  await page.locator('.pp-field').first().fill('E2E Ritning');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E Ritning').first()).toBeVisible();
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

async function undo(page: Page) {
  await cmd(page, 'undo');
}

const lastHistory = (page: Page) => page.getByTestId('history-done').first();

test('room: irregular 6-vertex outline from absolute, relative and polar input; area; undo', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'rum');
  await expect(page.getByTestId('cmd-prompt')).toContainText('Rum – första hörnet');
  await cmd(page, '0;0', '@6000;0', '@2000<90', '4000;2000', '@0;2000', '0;4000');
  await expect(page.getByTestId('tool-preview-room')).toBeVisible();
  await cmd(page, 'c');
  // Room 1 = 6000x2000 + 4000x2000 = 20 m², selected in the property grid.
  await expect(page.getByText('Rum 1 skapat, 20,00 m²')).toBeVisible();
  await expect(page.getByText('20,00', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('20,0 m²').first()).toBeVisible(); // canvas label
  await undo(page);
  await expect(page.getByText('20,0 m²')).toHaveCount(0);
});

test('room: self-intersecting outline is rejected', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'rum', '0;0', '1000;1000', '1000;0', '0;1000', 'c');
  await expect(page.getByText('Konturen korsar sig själv').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('history-done')).toHaveCount(0);
});

test('wall chain by typed lengths, door on the wall, undo each', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', 't 250', '0;-3000', '5000', '@3000<90', '@4000<180');
  await cmd(page, 'e'); // end the chain
  await expect(page.getByText('3 vägg(ar) skapade')).toBeVisible();
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(lastHistory(page)).toContainText('Lägg till 3 objekt');
  await page.getByRole('tab', { name: 'Kommandorad' }).click();

  await cmd(page, 'dörr');
  await cmd(page, 'b 1000', '2500;-3000');
  await expect(page.getByText('Dörr placerad 2 500 mm från väggstart')).toBeVisible();
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(lastHistory(page)).toContainText('Lägg till öppning');
  await expect(page.getByTestId('history-done')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Kommandorad' }).click();

  // A door that does not fit is refused with the reason.
  await cmd(page, '200;-3000');
  await expect(page.getByText(/får inte plats: går utanför väggens start/).first()).toBeVisible();

  await undo(page);
  await undo(page);
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('history-done')).toHaveCount(0);
});

test('place a library component, rotate 90°, undo', async ({ page }) => {
  await loadDemo(page);
  await page.getByText('Bibliotek', { exact: true }).click();
  const lib = page.locator('[data-testid^="lib-"]').first();
  await lib.click();
  await expect(page.getByTestId('tool-component')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space'); // +90°
  await expect(page.getByTestId('cmd-prompt')).toContainText('vinkel 90°');
  await cmd(page, '20000;3000');
  await expect(page.getByText(/placerad \(90°\)/)).toBeVisible();
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(lastHistory(page)).toContainText('Lägg till komponent');
  await expect(page.getByTestId('history-done')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Kommandorad' }).click();
  await undo(page);
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('history-done')).toHaveCount(0);
});

test('help lists supported input and the unsupported parametric constraints', async ({ page }) => {
  await newProject(page);
  await page.getByRole('tab', { name: 'Kommandorad' }).click();
  await cmd(page, 'hjälp');
  await expect(page.getByText(/Stöds inte: parametriska låsningar/)).toBeVisible();
});

test('drag-move snaps the component reference point to the grid (no odd coordinates)', async ({ page }) => {
  await loadDemo(page);
  await page.getByTestId('tree-el-demo-boiler-a').click();
  const box = await page.getByTestId('sel-outline').boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2 + 3;
  const cy = box!.y + box!.height / 2 + 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 37, cy + 23, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(lastHistory(page)).toContainText('Flytta');
  const nums = page.locator('input.pp-input.is-num');
  const x = Number((await nums.nth(0).inputValue()).replace(/\s/g, '').replace(',', '.'));
  const y = Number((await nums.nth(1).inputValue()).replace(/\s/g, '').replace(',', '.'));
  expect(x !== 6800 || y !== 4400).toBe(true);
  expect(x % 100).toBe(0);
  expect(y % 100).toBe(0);
});
