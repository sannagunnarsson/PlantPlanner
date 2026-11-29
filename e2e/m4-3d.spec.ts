import { test, expect, type Page } from '@playwright/test';

/** Milestone 4: synchronized 3D view. WebGL may be software-rendered in headless Chromium, so assertions stay DOM-level. */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}

const viewModeButton = (page: Page, label: string) => page.getByRole('group', { name: 'Vyläge' }).getByRole('button').filter({ hasText: new RegExp(`^${label}$`) });

test('3D and split modes mount a WebGL canvas; 3D hides the 2D plan', async ({ page }) => {
  await loadDemo(page);
  await viewModeButton(page, '3D').click();
  const v3d = page.getByTestId('viewport-3d');
  await expect(v3d.locator('canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-canvas]')).toBeHidden();

  await viewModeButton(page, 'Delad').click();
  await expect(v3d.locator('canvas')).toBeVisible();
  await expect(page.locator('[data-canvas]')).toBeVisible();
  const a = await page.locator('[data-canvas]').boundingBox();
  const b = await v3d.boundingBox();
  expect(a && b && Math.abs(a.width - b.width) < 4).toBeTruthy(); // 50/50

  await viewModeButton(page, '2D').click();
  await expect(v3d).toHaveCount(0);
});

test('view presets, zones and section controls respond', async ({ page }) => {
  await loadDemo(page);
  await viewModeButton(page, '3D').click();
  await expect(page.getByTestId('viewport-3d').locator('canvas')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('v3d-preset-top').click();
  await page.getByTestId('v3d-preset-iso').click();
  await page.getByTestId('v3d-fit').click();

  const zones = page.getByTestId('v3d-zones');
  await zones.click();
  await expect(zones).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('v3d-hsection').click();
  const cut = page.getByTestId('v3d-cut-height');
  await expect(cut).toHaveValue('1500');
  await cut.fill('2000');
  await cut.press('Enter');
  await expect(cut).toHaveValue('2000');

  await page.getByTestId('v3d-vsection').click();
  await expect(page.getByTestId('v3d-position')).toBeVisible();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.getByTestId('v3d-preset-side').click();
  expect(errors).toEqual([]);
});

test('selection made in the explorer survives switching to 3D and back', async ({ page }) => {
  await loadDemo(page);
  await page.getByTestId('tree-el-demo-boiler-a').click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
  await viewModeButton(page, '3D').click();
  await expect(page.getByTestId('viewport-3d').locator('canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
  await viewModeButton(page, 'Delad').click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
});

test('3D loading note clears after the first frame; cut-height field stays in place when off', async ({ page }) => {
  await loadDemo(page);
  await viewModeButton(page, '3D').click();
  await expect(page.getByTestId('viewport-3d').locator('canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('v3d-loading')).toHaveCount(0, { timeout: 20_000 });
  const cut = page.getByTestId('v3d-cut-height');
  await expect(cut).toBeDisabled();
  await page.getByTestId('v3d-hsection').click();
  await expect(cut).toBeEnabled();
});
