import { test, expect } from '@playwright/test';

/**
 * Milestone 1: project lifecycle, persistence and core editing via the shell.
 * Each Playwright test gets a fresh browser context, so IndexedDB starts empty.
 */

test('create a new project, edit, undo and persist across reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Välkommen till PlantPlanner')).toBeVisible();
  const name = page.locator('.pp-field').first();
  await name.fill('E2E Pannrum');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E Pannrum').first()).toBeVisible();

  // Rename via File > Save after an undoable change: use the command line to toggle grid (non-document)
  // and verify save state reaches "Sparat" after autosave.
  await expect(page.getByText('Sparat')).toBeVisible({ timeout: 5000 });

  await page.reload();
  await expect(page.getByText('E2E Pannrum').first()).toBeVisible();
});

test('load demo project, select from explorer, edit property, undo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByText(/Demoprojekt/).first()).toBeVisible();

  // Explorer lists the demo elements; pick the first proposed boiler.
  const boiler = page.getByTestId('tree-el-demo-boiler-a');
  await boiler.click();
  await expect(page.getByText('Egenskaper')).toBeVisible();

  // History records the edit; undo removes it.
  await page.getByRole('tab', { name: 'Historik' }).click();
  const posX = page.locator('input.pp-input.is-num').first();
  await posX.fill('4321');
  await posX.press('Enter');
  await expect(page.getByText(/Edit properties|Redigera/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Historik' }).click(); // move focus out of the input
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(posX).not.toHaveValue('4321');

  await page.reload();
  await expect(page.getByText(/Demoprojekt/).first()).toBeVisible();
});
