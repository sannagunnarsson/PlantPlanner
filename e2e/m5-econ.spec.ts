import { test, expect, type Page } from '@playwright/test';

/** Milestone 5: energy/economics workspace (open via Analys menu, edit + undo, tabs, missing inputs, Esc). */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}

async function openEcon(page: Page) {
  await page.getByRole('menuitem', { name: 'Analys' }).click();
  await page.getByRole('menuitem', { name: 'Energi och ekonomi' }).click();
  await expect(page.getByTestId('econ-sheet')).toBeVisible();
}

const demand = (page: Page) => page.getByTestId('econ-sheet').getByRole('textbox', { name: 'Årligt värmebehov', exact: true });

test('opens from the Analys menu, shows the demo banner and renders every tab', async ({ page }) => {
  await loadDemo(page);
  await openEcon(page);
  const sheet = page.getByTestId('econ-sheet');
  await expect(page.getByTestId('econ-demo-banner')).toContainText('fiktiva demodata');
  await expect(page.getByTestId('econ-inputs')).toBeVisible();
  // Every input carries a source tag; demo inputs say Demo.
  await expect(sheet.locator('[data-tag="demo"]').first()).toBeVisible();

  await sheet.getByRole('tab', { name: 'Energi' }).click();
  await expect(page.getByTestId('econ-energy-table')).toBeVisible();
  await expect(page.getByTestId('econ-energy-table').locator('tbody tr').first().locator('td.is-num').first()).toHaveText(/\d/);
  await expect(sheet.locator('svg[role="img"]')).toHaveCount(1);
  await page.getByTestId('econ-monthly-toggle').click();
  await expect(page.getByTestId('econ-monthly-table').locator('tbody tr')).toHaveCount(12);

  await sheet.getByRole('tab', { name: 'Ekonomi' }).click();
  await expect(page.getByTestId('econ-economy-table')).toBeVisible();
  await page.getByTestId('econ-baseline').selectOption('demo-alt-a');
  await expect(page.getByTestId('econ-economy-table')).toContainText('referens');

  await sheet.getByRole('tab', { name: 'Känslighet' }).click();
  await expect(page.getByTestId('econ-sensitivity').locator('svg[role="img"]')).toHaveCount(2);

  await sheet.getByRole('tab', { name: 'Spårbarhet' }).click();
  await expect(page.getByTestId('econ-resolved')).toBeVisible();
  await expect(page.getByTestId('econ-limitations').locator('li').first()).toBeVisible();
});

test('editing a field is undoable and marks the value as an estimate', async ({ page }) => {
  await loadDemo(page);
  await openEcon(page);
  const before = await demand(page).inputValue();
  expect(before).not.toBe('');
  await demand(page).fill('987');
  await demand(page).press('Enter');
  await expect(demand(page)).toHaveValue('987');
  const row = page.getByTestId('econ-sheet').locator('.pp-econ-frow', { has: page.getByRole('textbox', { name: 'Årligt värmebehov', exact: true }) });
  await expect(row.locator('[data-tag]')).toHaveAttribute('data-tag', 'estimate');
  await page.keyboard.press('Control+z');
  await expect(demand(page)).toHaveValue(before);
  await expect(row.locator('[data-tag]')).toHaveAttribute('data-tag', 'demo');
});

test('missing inputs are listed instead of results and link back to the field', async ({ page }) => {
  await loadDemo(page);
  await openEcon(page);
  await demand(page).fill('');
  await demand(page).press('Enter');
  const sheet = page.getByTestId('econ-sheet');
  await sheet.getByRole('tab', { name: 'Energi' }).click();
  await expect(page.getByTestId('econ-noresult')).toBeVisible();
  await expect(page.getByTestId('econ-energy-table')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Årligt värmebehov saknas.' }).click();
  await expect(sheet.getByRole('tab', { name: 'Indata' })).toHaveAttribute('aria-selected', 'true');
  await expect(demand(page)).toBeFocused();
});

test('Esc and the close button close the sheet without touching the canvas state', async ({ page }) => {
  await loadDemo(page);
  await page.getByTestId('tree-el-demo-boiler-a').click();
  const sel = () => page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().selection);
  const selected = await sel();
  expect(selected.length).toBeGreaterThan(0);
  await openEcon(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('econ-sheet')).toHaveCount(0);
  expect(await sel()).toEqual(selected);
  await expect(page.locator('[data-canvas]')).toBeVisible();
  await openEcon(page);
  await page.getByTestId('econ-close').click();
  await expect(page.getByTestId('econ-sheet')).toHaveCount(0);
});

test('QA fixes: undersized boiler is stated with figures; fuel price is cleared when its unit changes', async ({ page }) => {
  await loadDemo(page);
  await openEcon(page);
  const sheet = page.getByTestId('econ-sheet');
  await sheet.getByRole('tab', { name: 'Energi' }).click();
  await expect(page.getByTestId('econ-undersized')).toHaveCount(1);
  await expect(page.getByTestId('econ-undersized')).toContainText('150 kW');
  await expect(page.getByTestId('econ-undersized')).toContainText('168 kW');

  await sheet.getByRole('tab', { name: 'Indata' }).click();
  const price = sheet.getByRole('textbox', { name: 'Bränslepris', exact: true });
  await expect(price).toHaveValue('250');
  await sheet.locator('[data-field="econ.fuelPriceBasis"]').selectOption('perM3Loose');
  await expect(price).toHaveValue('');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(price).toHaveValue('250');
});
