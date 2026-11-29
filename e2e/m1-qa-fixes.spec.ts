import { test, expect, type Page } from '@playwright/test';

/** Regression coverage for the Milestone 1 QA findings. Fresh context per test = empty IndexedDB. */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

async function selectBoilerA(page: Page) {
  await page.getByTestId('tree-el-demo-boiler-a').click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
}

async function openCanvasMenu(page: Page) {
  // Corner of the canvas: empty space, so the existing selection is kept.
  await page.getByTestId('canvas').click({ button: 'right', position: { x: 8, y: 8 } });
  await expect(page.getByTestId('canvas-menu')).toBeVisible();
}

test('context menu Delete removes the selection and undo restores it', async ({ page }) => {
  await loadDemo(page);
  await selectBoilerA(page);
  await openCanvasMenu(page);
  await page.getByTestId('menu-delete').click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toHaveCount(0);
  await page.keyboard.press(undoKey);
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
});

test('context menu Lock blocks dragging the element', async ({ page }) => {
  await loadDemo(page);
  await selectBoilerA(page);
  await openCanvasMenu(page);
  await page.getByTestId('menu-lock').click();
  await expect(page.getByTestId('canvas-menu')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('history-done').first()).toContainText('Lås');

  const box = await page.getByTestId('sel-outline').boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 40, { steps: 6 });
  await page.mouse.up();

  await expect(page.getByText('Objektet är låst och kan inte ändras').first()).toBeVisible();
  await expect(page.getByTestId('history-done')).toHaveCount(1); // only the lock; no move
});

test('select all skips hidden elements and the inactive alternative', async ({ page }) => {
  await loadDemo(page);
  const total = Number((await page.locator('.pp-group-head .pp-count').first().textContent())?.trim());
  expect(total).toBeGreaterThan(5);

  // Panna B belongs to the inactive alternative: dimmed and not selectable in the explorer.
  const boilerB = page.getByTestId('tree-el-demo-boiler-b');
  await expect(boilerB).toHaveAttribute('aria-disabled', 'true');
  await boilerB.click({ force: true }); // aria-disabled: Playwright refuses a normal click
  await expect(boilerB).toHaveAttribute('aria-selected', 'false');

  await page.getByRole('button', { name: /^Dölj: Pannrum$/ }).click();

  await page.getByRole('menuitem', { name: 'Redigera' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Markera alla' }).or(page.getByRole('menuitem', { name: 'Markera alla' })).click();
  await expect(page.getByText(`${total - 2} objekt markerade`)).toBeVisible();
});

test('unimplemented tools are disabled with a planned tooltip and hotkeys only notify', async ({ page }) => {
  await loadDemo(page);
  // Wall/room/... are implemented in milestone 2; route (P) is still planned.
  const wallBtn = page.getByTestId('tool-route');
  await expect(wallBtn).toBeDisabled();
  await expect(wallBtn).toHaveAttribute('title', /Planerad – milstolpe 2/);
  await expect(page.getByTestId('tool-select')).toBeEnabled();

  await page.getByTestId('canvas').click({ position: { x: 8, y: 8 } });
  await page.keyboard.press('p');
  await expect(page.getByText('Ledning: planerad – milstolpe 2').first()).toBeVisible();
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
});
