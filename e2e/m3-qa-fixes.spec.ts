import { test, expect, type Page } from '@playwright/test';

/** Milestone 3 QA fixes: alternative picker, network submenu, route default name, issue count. */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

test('alternative picker switches Alt A/B, is undoable and updates issues', async ({ page }) => {
  await loadDemo(page);
  const picker = page.getByTestId('alt-picker');
  await expect(picker).toHaveValue('demo-alt-a');
  await expect(page.getByTestId('tree-el-demo-boiler-b')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('issue-count')).toHaveText(/^\d+$/);

  await picker.selectOption('demo-alt-b');
  await expect(page.getByTestId('tree-el-demo-boiler-b')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('tree-el-demo-route-fuel-b')).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('tab', { name: /Problem/ }).click();
  await expect(page.getByTestId('issues-list')).toContainText('400');

  await page.getByRole('tab', { name: 'Historik' }).click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(picker).toHaveValue('demo-alt-a');
});

test('Systems menu presets the route network; new routes get a readable default name', async ({ page }) => {
  await loadDemo(page);
  await page.getByRole('menuitem', { name: 'System' }).click();
  await page.getByRole('menuitem', { name: 'Ledning för nät' }).hover();
  await page.getByRole('menuitem', { name: 'Framledning' }).click();
  await cmd(page, '1000;1000', '3000;1000', '');
  const name = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const els = Object.values(useProjectStore.getState().project!.elements) as Array<{ id: string; type: string; name: string; network?: string }>;
    const r = els.find((e) => e.type === 'route' && e.id.startsWith('route_'));
    return r ? `${r.network}|${r.name}` : '';
  });
  expect(name).toMatch(/^water-supply\|Framledning \d+$/);
});
