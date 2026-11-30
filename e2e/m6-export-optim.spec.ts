import { test, expect, type Page } from '@playwright/test';

/** Milestone 6: export dialog (SVG/CSV downloads via Arkiv menu) and placement optimiser (run, apply, undo). */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}

async function openExport(page: Page, item: RegExp) {
  await page.getByRole('menuitem', { name: 'Arkiv' }).click();
  await page.getByRole('menuitem', { name: 'Exportera ritning och data' }).hover();
  await page.getByRole('menuitem', { name: item }).click();
  await expect(page.getByRole('dialog', { name: 'Exportera' })).toBeVisible();
}

test('SVG plan export downloads a scaled SVG file', async ({ page }) => {
  await loadDemo(page);
  await openExport(page, /Planritning \(SVG\)/);
  const dlg = page.getByRole('dialog', { name: 'Exportera' });
  await expect(dlg.getByRole('tab', { name: 'Plan (SVG)' })).toHaveAttribute('aria-selected', 'true');
  const [download] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportera', exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.svg$/);
  const path = await download.path();
  const fs = await import('node:fs');
  const text = fs.readFileSync(path!, 'utf8');
  expect(text).toContain('<svg');
  expect(text).toMatch(/width="[\d.]+mm"/);
});

test('CSV schedule export downloads a CSV with a header row', async ({ page }) => {
  await loadDemo(page);
  await openExport(page, /Förteckningar \(CSV\)/);
  const dlg = page.getByRole('dialog', { name: 'Exportera' });
  await expect(dlg.getByRole('tab', { name: 'Tabell (CSV)' })).toHaveAttribute('aria-selected', 'true');
  const [download] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportera', exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const fs = await import('node:fs');
  const text = fs.readFileSync((await download.path())!, 'utf8');
  expect(text.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('optimiser runs, shows a heuristic disclaimer, applies a candidate and undo restores the position', async ({ page }) => {
  await loadDemo(page);
  await page.getByTestId('alt-picker').selectOption('demo-alt-a');
  await page.getByTestId('tree-el-demo-boiler-a').click();
  await page.getByRole('menuitem', { name: 'Analys' }).click();
  await page.getByRole('menuitem', { name: 'Föreslå placering…' }).click();
  const panel = page.getByTestId('optimiser-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('opt-disclaimer')).toContainText('Heuristisk');
  await expect(page.getByTestId('opt-component')).toHaveValue('demo-boiler-a');

  const posX = page.getByRole('textbox', { name: 'Position X', exact: true });
  const posY = page.getByRole('textbox', { name: 'Position Y', exact: true });
  const x0 = await posX.inputValue();
  const y0 = await posY.inputValue();

  await page.getByTestId('opt-run').click();
  await expect(page.getByTestId('opt-results')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('opt-row').first()).toBeVisible();
  await expect(page.getByTestId('opt-current-row')).toBeVisible();

  await page.getByTestId('opt-row').first().click();
  await expect(page.getByTestId('opt-detail')).toBeVisible();
  await page.getByTestId('opt-apply').click();
  await expect.poll(async () => `${await posX.inputValue()},${await posY.inputValue()}`).not.toBe(`${x0},${y0}`);
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  await expect(posX).toHaveValue(x0);
  await expect(posY).toHaveValue(y0);
  // QA fix: after undo the result matches the project again, so it is usable without re-running.
  await expect(page.getByTestId('opt-apply')).toBeEnabled();
  // QA fix: changing a run setting clears the old result.
  await page.getByTestId('opt-rot-90').click();
  await expect(page.getByTestId('opt-results')).toHaveCount(0);
});
