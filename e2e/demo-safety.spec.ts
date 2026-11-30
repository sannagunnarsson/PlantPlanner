import { test, expect } from '@playwright/test';

/** Opening the demo or the example must never overwrite the user's work. */
test('loading the demo again keeps an edited demo; the example opens as a new project', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await page.getByTestId('tree-el-demo-boiler-a').click();
  const name = page.getByLabel('Namn', { exact: true });
  await name.fill('Min ändrade panna');
  await name.press('Enter');
  const arkiv = async (item: RegExp | string) => {
    await page.getByRole('menuitem', { name: 'Arkiv' }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await arkiv('Ladda demoprojekt');
  await expect(page.getByTestId('tree-el-demo-boiler-a')).not.toContainText('Min ändrade panna');
  await arkiv(/Öppna exempel/);
  await expect(page.getByText(/Exempel – enkelt pannrum/).first()).toBeVisible();
  await arkiv(/^Öppna…/);
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Demoprojekt – pannbyte (fiktiva data)')).toHaveCount(2); // edited + fresh copy
  await expect(dlg.getByText(/Exempel – enkelt pannrum/)).toHaveCount(1);
  const rows = dlg.locator('div').filter({ has: page.getByRole('button', { name: 'Öppna', exact: true }) }).filter({ hasText: 'Demoprojekt' });
  await rows.last().getByRole('button', { name: 'Öppna', exact: true }).click(); // sorted by date: oldest = edited
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toContainText('Min ändrade panna');
});
