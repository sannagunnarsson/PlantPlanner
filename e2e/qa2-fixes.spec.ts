import { test, expect } from '@playwright/test';

/** QA cycle 2 usability fixes: overlay text stays inside a narrow canvas; an empty project explains itself. */
test('empty project shows guidance on the canvas; it disappears when a tool starts; prompt fits a 1024 px window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Skapa', exact: true }).click();
  await expect(page.getByTestId('canvas-empty')).toContainText('Rita ett rum (R)');
  await page.keyboard.press('r');
  await expect(page.getByTestId('canvas-empty')).toHaveCount(0);
  const prompt = page.getByTestId('tool-prompt');
  await expect(prompt).toBeVisible();
  expect(await prompt.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(true);
});

test('hovering every grip of a demo route keeps the hint inside the canvas at 1024 px', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await page.getByTestId('alt-picker').selectOption('demo-alt-b');
  const row = page.getByTestId('tree-el-demo-route-fuel-b');
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await row.dblclick();
  const grips = page.getByTestId('grips').locator('[data-testid^="grip-"]');
  await expect(grips.first()).toBeVisible();
  let seen = 0;
  for (let i = 0; i < (await grips.count()); i++) {
    const g = await grips.nth(i).boundingBox();
    if (!g) continue;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    const hint = page.getByTestId('grip-hint');
    if (!(await hint.isVisible())) continue;
    seen++;
    const [h, c] = await Promise.all([hint.boundingBox(), hint.locator('xpath=..').boundingBox()]);
    expect(h!.x).toBeGreaterThanOrEqual(c!.x);
    expect(h!.x + h!.width).toBeLessThanOrEqual(c!.x + c!.width + 1);
  }
  expect(seen).toBeGreaterThan(0);
});
