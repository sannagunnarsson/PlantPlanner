import { test, expect, type Page } from '@playwright/test';

/** Modify tools: rotate 90 (context menu), mirror and copy (command line), undo. */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
  await page.getByTestId('tree-el-demo-boiler-a').click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
}

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const rotation = (page: Page) => page.getByRole('textbox', { name: 'Rotation' });
const posX = (page: Page) => page.getByRole('textbox', { name: 'Position X' });

async function command(page: Page, text: string) {
  const input = page.locator('[data-command-input]');
  await input.click();
  await input.fill(text);
  await input.press('Enter');
}

test('rotate 90 from the context menu changes rotation by 90 and undo restores it', async ({ page }) => {
  await loadDemo(page);
  const before = Number(await rotation(page).inputValue());
  await page.getByTestId('canvas').click({ button: 'right', position: { x: 8, y: 8 } });
  await page.getByTestId('menu-rotate90').click();
  await expect(rotation(page)).toHaveValue(String((before + 90) % 360));
  await page.keyboard.press(undoKey);
  await expect(rotation(page)).toHaveValue(String(before));
});

test('mirror about a vertical axis toggles mirrored and reflects X', async ({ page }) => {
  await loadDemo(page);
  const x = Number(await posX(page).inputValue());
  await command(page, 'spegla');
  await command(page, '0;0');
  await command(page, '0;1000');
  await expect(page.getByRole('checkbox', { name: 'Speglad' })).toBeChecked();
  await expect(posX(page)).toHaveValue(String(-x));
});

test('copy with a typed displacement adds an object; undo removes it', async ({ page }) => {
  await loadDemo(page);
  const count = await page.locator('[data-testid^="tree-el-"]').count();
  await command(page, 'kopiera');
  await command(page, '@0;-2500');
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count + 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press(undoKey);
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count);
});
