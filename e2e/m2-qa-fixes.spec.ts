import { test, expect, type Page } from '@playwright/test';

/** Milestone 2 QA fixes: group click-select, Esc from the command line, isolate bar, dimension sign, reference panel layout. */

async function newProject(page: Page) {
  await page.goto('/');
  await page.locator('.pp-field').first().fill('E2E QA');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E QA').first()).toBeVisible();
}

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

async function menu(page: Page, top: string, item: string) {
  await page.getByRole('menuitem', { name: top, exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

const center = async (page: Page, testId: string) => {
  const b = (await page.getByTestId(testId).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

async function groupOfTwo(page: Page) {
  await newProject(page);
  await cmd(page, 'hinder', 's 1000;1000', '2000;2000');
  const a = await center(page, 'sel-outline');
  await cmd(page, '8000;2000');
  const b = await center(page, 'sel-outline');
  await page.getByTestId('tool-select').click();
  await menu(page, 'Redigera', 'Markera alla');
  await menu(page, 'Ändra', 'Gruppera');
  await page.keyboard.press('Escape');
  return { a, b };
}

test('clicking a group member selects the whole group and drag-move moves all members', async ({ page }) => {
  const { a } = await groupOfTwo(page);
  await page.mouse.click(a.x, a.y);
  await expect(page.getByText('2 objekt').first()).toBeVisible();
  // Second plain click on a selected member must not collapse the group.
  await page.mouse.click(a.x, a.y);
  await expect(page.getByText('2 objekt').first()).toBeVisible();
  const before = await center(page, 'sel-outline');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 40, { steps: 6 });
  await page.mouse.up();
  const after = await center(page, 'sel-outline');
  expect(after.x - before.x).toBeGreaterThan(30);
  expect(after.y - before.y).toBeGreaterThan(30);
});

test('Esc in the command line cancels one wall step, then exits the tool', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'vägg', '0;0', '3000;0');
  await expect(page.getByTestId('cmd-prompt')).toContainText('nästa punkt');
  const input = page.locator('input[data-command-input]');
  await input.focus();
  await input.press('Escape');
  // chain cancelled: prompt back to first point, tool still active
  await expect(page.getByTestId('cmd-prompt')).toContainText('ange startpunkt');
  await expect(page.getByRole('status').getByText('Verktyg: Vägg')).toBeVisible();
  await input.focus();
  await input.press('Escape');
  await expect(page.getByRole('status').getByText('Verktyg: Markera')).toBeVisible();
});

test('isolate bar appears and ending isolation restores', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 1000;1000', '2000;2000', '8000;2000');
  await page.getByTestId('tool-select').click();
  await expect(page.getByTestId('isolate-bar')).toHaveCount(0);
  await menu(page, 'Ändra', 'Isolera');
  await expect(page.getByTestId('isolate-bar')).toContainText('Isolerat: 1 objekt');
  await expect(page.getByTestId('isolate-badge')).toBeVisible();
  await page.getByTestId('isolate-bar').getByRole('button', { name: 'Avsluta isolering' }).click();
  await expect(page.getByTestId('isolate-bar')).toHaveCount(0);
  await expect(page.getByTestId('isolate-badge')).toHaveCount(0);
});

for (const [typed, side] of [['600', 'left'], ['-600', 'opposite (right)']] as const) {
  test(`typed dimension offset ${typed} keeps its sign: ${side} of a to b`, async ({ page }) => {
    await newProject(page);
    await cmd(page, 'mått', '0;0', '4000;0', typed);
    await page.locator('[data-testid^="tree-el-"]').first().click();
    await expect(page.getByRole('textbox', { name: 'Måttlinjeavstånd' })).toHaveValue(typed);
  });
}

test('obstacle defaults to kind Hinder with a numbered name; keyword makes a column', async ({ page }) => {
  await newProject(page);
  await cmd(page, 'hinder', 's 500;500', '1000;1000');
  await expect(page.getByRole('textbox', { name: 'Namn' })).toHaveValue('Hinder 1');
  await cmd(page, 'pelare', '3000;1000');
  await expect(page.getByRole('textbox', { name: 'Namn' })).toHaveValue('Pelare 1');
});

test('snap popover toggles snap types and angle step; planned route tooltip names milestone 3', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('status-snap').click();
  const pop = page.getByTestId('snap-popover');
  await expect(pop).toBeVisible();
  await pop.getByTestId('snap-nearest').check();
  await pop.getByTestId('snap-angle').selectOption('45');
  await expect(pop.getByTestId('snap-nearest')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(page.getByTestId('tool-route')).toHaveAttribute('title', /milstolpe 3/);
  await expect(page.getByTestId('tool-obstacle')).toBeVisible();
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFklEQVR42mP8z8Dwn4EIwDiqkL4KAcT9GO0U4BxoAAAAAElFTkSuQmCC',
  'base64',
);

test('reference image panel: warning does not overlap other rows', async ({ page }) => {
  await newProject(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Arkiv', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Importera underlag (bild/PDF)…', exact: true }).click();
  await (await chooser).setFiles({ name: 'plan.png', mimeType: 'image/png', buffer: PNG });
  const warn = page.getByTestId('ref-uncalibrated-warning');
  await expect(warn).toBeVisible();
  const locked = page.locator('.pp-prop', { hasText: 'Låst' }).last();
  const w = (await warn.boundingBox())!;
  const l = (await locked.boundingBox())!;
  expect(w.y + w.height).toBeLessThanOrEqual(l.y + 1);
  expect(await page.getByTestId('ref-scale').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test('file menu import entry does not wrap', async ({ page }) => {
  await newProject(page);
  await page.getByRole('menuitem', { name: 'Arkiv', exact: true }).click();
  const item = page.getByRole('menuitem', { name: 'Importera underlag (bild/PDF)…', exact: true });
  const h = (await item.boundingBox())!.height;
  expect(h).toBeLessThan(26);
});
