import { test, expect, type Page } from '@playwright/test';

/** Milestone 3: component type editor in the Library panel. */

async function newProject(page: Page) {
  await page.goto('/');
  await page.locator('.pp-field').first().fill('E2E Bibliotek');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E Bibliotek').first()).toBeVisible();
  await page.getByText('Bibliotek', { exact: true }).click();
}

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

test('create a boiler type with 2 ports, place it, edit width, delete is refused while used', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('libui-new').click();
  const ed = page.getByTestId('lib-editor');
  await expect(ed).toBeVisible();

  // General
  await page.getByTestId('lib-f-name').fill('Testpanna');
  await page.getByTestId('lib-f-category').selectOption('boiler');
  // Technical data: boiler keys pre-listed empty (unknown), not invented
  await page.getByTestId('lib-tab-tech').click();
  await expect(page.getByTestId('lib-param-nominalPowerKw')).toHaveValue('');
  await expect(page.getByTestId('lib-param-nominalPowerKw')).toHaveAttribute('placeholder', 'saknas');
  // Geometry
  await page.getByTestId('lib-tab-geometry').click();
  await page.getByTestId('lib-f-width').fill('2000');
  await page.getByTestId('lib-f-depth').fill('1500');
  await page.getByTestId('lib-f-height').fill('2200');
  await expect(page.getByTestId('lib-preview')).toBeVisible();
  // Ports
  await page.getByTestId('lib-tab-ports').click();
  await page.getByTestId('lib-port-add').click();
  await page.getByTestId('lib-port-0-name').fill('Framledning');
  await page.getByTestId('lib-port-0-network').selectOption('water-supply');
  await page.getByTestId('lib-port-add').click();
  await page.getByTestId('lib-port-1-name').fill('Bränsle in');
  await page.getByTestId('lib-port-1-network').selectOption('fuel');
  await page.getByTestId('lib-port-1-x').fill('-1500'); // outside footprint -> soft warning only
  await expect(page.getByTestId('lib-port-1-warn')).toBeVisible();
  await page.getByTestId('lib-save').click();
  await expect(ed).toHaveCount(0);

  // Appears in the library under Pannor; place it via the command line.
  const item = page.locator('[data-testid^="lib-def_"]').first();
  await expect(item).toContainText('Testpanna');
  await item.click();
  await expect(page.getByTestId('tool-component')).toHaveAttribute('aria-pressed', 'true');
  await cmd(page, '5000;3000');
  const el = page.locator('[data-testid^="tree-el-"]').first();
  await page.getByText('Projekt', { exact: true }).first().click();
  await expect(el).toBeVisible();
  await el.click();
  const outline = page.getByTestId('sel-outline');
  const w0 = (await outline.boundingBox())!.width;

  // Edit width: placed instance follows.
  await page.getByText('Bibliotek', { exact: true }).click();
  await item.hover();
  await page.locator('[data-testid^="lib-edit-def_"]').first().click();
  await expect(page.getByTestId('lib-usage-banner')).toContainText('Används av 1 objekt');
  await page.getByTestId('lib-tab-geometry').click();
  await page.getByTestId('lib-f-width').fill('3000');
  await page.getByTestId('lib-save').click();
  await expect(page.getByTestId('lib-editor')).toHaveCount(0);
  const w1 = (await outline.boundingBox())!.width;
  expect(w1 / w0).toBeGreaterThan(1.4);
  expect(w1 / w0).toBeLessThan(1.6);

  // Delete is refused while used.
  await item.hover();
  await page.locator('[data-testid^="lib-del-def_"]').first().click();
  await expect(page.getByText(/Kan inte ta bort Testpanna: används av 1 objekt/)).toBeVisible();
  await expect(item).toBeVisible();
});

test('invalid save shows field errors and keeps the editor open', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('libui-new').click();
  await page.getByTestId('lib-f-name').fill('');
  await page.getByTestId('lib-save').click();
  await expect(page.getByTestId('lib-editor')).toBeVisible();
  await expect(page.getByTestId('lib-errors')).toBeVisible();
  await page.getByTestId('lib-f-name').fill('Ok');
  await page.getByTestId('lib-tab-geometry').click();
  await page.getByTestId('lib-f-width').fill('');
  await page.getByTestId('lib-save').click();
  await expect(page.getByText('Ange ett tal').first()).toBeVisible();
});
