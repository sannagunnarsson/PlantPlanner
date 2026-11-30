import { test, expect, type Page } from '@playwright/test';

/** Milestone 7: create, assign, rename and delete design alternatives. */

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

async function addAlt(page: Page, name: string) {
  await page.getByTestId('alt-new').click();
  await page.getByTestId('alt-name-input').fill(name);
  await page.getByTestId('alt-dialog-ok').click();
  await expect(page.getByTestId('alt-picker').locator('option:checked')).toHaveText(name);
}

test('create alternatives, assign boilers, switch, rename, undo and delete', async ({ page }) => {
  await page.goto('/');
  await page.locator('.pp-field').first().fill('E2E Alternativ');
  await page.getByRole('button', { name: 'Skapa' }).click();
  await expect(page.getByText('E2E Alternativ').first()).toBeVisible();

  // Picker is available without any alternatives; default name is "Alternativ N".
  const picker = page.getByTestId('alt-picker');
  await expect(picker).toBeVisible();
  await expect(page.getByTestId('alt-rename')).toBeDisabled();
  await page.getByTestId('alt-new').click();
  await expect(page.getByTestId('alt-name-input')).toHaveValue('Alternativ 1');
  await page.keyboard.press('Escape');

  // Two boilers from the library, placed while no alternative exists (shared).
  await page.getByText('Bibliotek', { exact: true }).click();
  const boiler = page.locator('button.lib-main-btn').first();
  await boiler.click();
  await cmd(page, '5000;3000');
  await boiler.click();
  await cmd(page, '12000;3000');
  await page.keyboard.press('Escape');
  await page.getByText('Projekt', { exact: true }).first().click();
  const items = page.locator('[data-testid^="tree-el-"]');
  await expect(items).toHaveCount(2);
  const id1 = (await items.nth(0).getAttribute('data-testid'))!.replace('tree-el-', '');
  const id2 = (await items.nth(1).getAttribute('data-testid'))!.replace('tree-el-', '');

  await addAlt(page, 'Alt A');
  await addAlt(page, 'Alt B');
  await picker.selectOption({ label: 'Alla (jämför)' });

  // Shared by default; assign boiler 1 to A and boiler 2 to B via the property grid.
  const alts = page.getByTestId('prop-alternatives');
  await page.getByTestId(`tree-el-${id1}`).click();
  await expect(alts).toContainText('Alla alternativ (gemensamt)');
  await alts.getByLabel('Alt A').check();
  await expect(alts).not.toContainText('Alla alternativ (gemensamt)');
  await page.getByTestId(`tree-el-${id2}`).click();
  await alts.getByLabel('Alt B').check();

  // Switching the picker changes which tree items are enabled.
  await picker.selectOption({ label: 'Alt A' });
  await expect(page.getByTestId(`tree-el-${id1}`)).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId(`tree-el-${id2}`)).toHaveAttribute('aria-disabled', 'true');
  await picker.selectOption({ label: 'Alt B' });
  await expect(page.getByTestId(`tree-el-${id1}`)).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId(`tree-el-${id2}`)).not.toHaveAttribute('aria-disabled', 'true');

  // Rename the active alternative, then undo.
  await page.getByTestId('alt-rename').click();
  await page.getByTestId('alt-name-input').fill('Pelletspanna');
  await page.getByTestId('alt-dialog-ok').click();
  await expect(picker.locator('option:checked')).toHaveText('Pelletspanna');
  await page.getByRole('button', { name: 'Ångra' }).first().click();
  await expect(picker.locator('option:checked')).toHaveText('Alt B');

  // Delete Alt B with confirmation: its boiler goes, the other stays.
  await page.getByTestId('alt-delete').click();
  await expect(page.getByRole('dialog')).toContainText('1 element');
  await page.getByTestId('alt-delete-confirm').click();
  await expect(picker.locator('option')).toHaveText(['Alt A', 'Alla (jämför)']);
  await picker.selectOption({ label: 'Alla (jämför)' });
  await expect(page.getByTestId(`tree-el-${id2}`)).toHaveCount(0);
  await expect(page.getByTestId(`tree-el-${id1}`)).toHaveCount(1);
});
