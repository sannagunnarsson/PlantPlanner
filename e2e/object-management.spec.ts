import { test, expect, type Page } from '@playwright/test';

/** Object management: project tree selection / menu / rename / delete / duplicate, deletion confirmation, property validation. */

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const undoKey = `${MOD}+z`;

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
}
const row = (page: Page, id: string) => page.getByTestId(`tree-el-${id}`);
const selectedRows = (page: Page) => page.locator('[data-testid^="tree-el-"][aria-selected="true"]');
const scaleText = (page: Page) => page.locator('span[title]').filter({ hasText: /^1:\d/ }).first().textContent();

test('tree: click selects, Shift selects a range, Ctrl/Cmd toggles', async ({ page }) => {
  await loadDemo(page);
  await row(page, 'demo-chimney').click();
  await expect(selectedRows(page)).toHaveCount(1);
  await row(page, 'demo-screw-conveyor').click({ modifiers: ['Shift'] });
  // Befintlig skorsten, Panna A, Skruvtransportör (sorted by name; Panna B is not in the active alternative)
  await expect(selectedRows(page)).toHaveCount(3);
  await expect(row(page, 'demo-boiler-a')).toHaveAttribute('aria-selected', 'true');
  await row(page, 'demo-column').click({ modifiers: [MOD] });
  await expect(selectedRows(page)).toHaveCount(4);
  await row(page, 'demo-boiler-a').click({ modifiers: [MOD] });
  await expect(selectedRows(page)).toHaveCount(3);
  await expect(row(page, 'demo-boiler-a')).toHaveAttribute('aria-selected', 'false');
  // Plain click collapses back to one.
  await row(page, 'demo-screw-conveyor').click();
  await expect(selectedRows(page)).toHaveCount(1);
});

test('tree: canvas selection is reflected in the tree and its properties', async ({ page }) => {
  await loadDemo(page);
  await row(page, 'demo-boiler-a').click();
  await expect(page.getByLabel('Namn', { exact: true })).toHaveValue('Panna A 150 kW');
});

test('tree context menu: rename, duplicate, hide, lock, zoom', async ({ page }) => {
  await loadDemo(page);
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await expect(page.getByTestId('tree-menu')).toBeVisible();
  await page.getByTestId('tree-menu-rename').click();
  const input = page.getByTestId('tree-rename');
  await expect(input).toBeFocused();
  await input.fill('Ny panna');
  await input.press('Enter');
  await expect(row(page, 'demo-boiler-a')).toContainText('Ny panna');

  // Esc cancels rename.
  await row(page, 'demo-boiler-a').focus();
  await page.keyboard.press('F2');
  await page.getByTestId('tree-rename').fill('Avbruten');
  await page.getByTestId('tree-rename').press('Escape');
  await expect(row(page, 'demo-boiler-a')).toContainText('Ny panna');

  // F2 renames the focused row.
  await row(page, 'demo-boiler-a').focus();
  await page.keyboard.press('F2');
  await expect(page.getByTestId('tree-rename')).toBeFocused();
  await page.getByTestId('tree-rename').press('Escape');

  // Hide / show
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-hide').click();
  await expect(row(page, 'demo-boiler-a').getByRole('button', { name: /^Visa:/ })).toBeVisible();
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-hide').click();
  await expect(row(page, 'demo-boiler-a').getByRole('button', { name: /^Dölj:/ })).toBeVisible();

  // Lock
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-lock').click();
  await expect(row(page, 'demo-boiler-a').getByRole('button', { name: /^Lås upp:/ })).toBeVisible();
  // A locked element cannot be renamed.
  await row(page, 'demo-boiler-a').focus();
  await page.keyboard.press('F2');
  await expect(page.getByText('Objektet är låst och kan inte ändras').first()).toBeVisible();
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-lock').click();

  // Double-click selects and zooms to the object.
  const s0 = await scaleText(page);
  await row(page, 'demo-room-storage').dblclick();
  await expect.poll(() => scaleText(page)).not.toBe(s0);
  await expect(row(page, 'demo-room-storage')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');

  // Zoom to object changes the scale.
  const before = await scaleText(page);
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-zoom').click();
  await expect.poll(() => scaleText(page)).not.toBe(before);

  // Edit properties focuses the name field.
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-props').click();
  await expect(page.getByLabel('Namn', { exact: true })).toBeFocused();

  // Duplicate via menu selects the copy.
  const count = await page.locator('[data-testid^="tree-el-"]').count();
  await row(page, 'demo-boiler-a').click({ button: 'right' });
  await page.getByTestId('tree-menu-duplicate').click();
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count + 1);
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(selectedRows(page)).not.toHaveAttribute('data-testid', 'tree-el-demo-boiler-a');
});

test('duplicate with Ctrl/Cmd+D, delete the copy with the hover icon, then with the Delete key', async ({ page }) => {
  await loadDemo(page);
  const count = await page.locator('[data-testid^="tree-el-"]').count();
  await row(page, 'demo-boiler-a').click();
  await page.keyboard.press(`${MOD}+d`);
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count + 1);
  const copy = selectedRows(page);
  await expect(copy).toHaveCount(1);
  // Hover-revealed delete icon (copy has no ports: no confirmation).
  await copy.hover();
  await copy.getByRole('button', { name: /^Ta bort:/ }).click();
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count);
  await expect(page.getByTestId('delete-confirm')).toHaveCount(0);
  await page.keyboard.press(undoKey);
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count + 1);
  await page.keyboard.press(`${MOD}+Shift+z`);
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count);

  // Delete key on a focused tree row.
  await row(page, 'demo-boiler-a').click();
  await page.keyboard.press(`${MOD}+d`);
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count + 1);
  await selectedRows(page).focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-testid^="tree-el-"]')).toHaveCount(count);
});

test('deleting a wall with a door asks for confirmation; undo restores both', async ({ page }) => {
  await loadDemo(page);
  const wall = row(page, 'demo-wall-shared');
  await wall.getByRole('button', { name: /^Lås upp:/ }).click(); // existing building fabric is locked
  await wall.click();
  await wall.hover();
  await wall.getByRole('button', { name: /^Ta bort:/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('delete-impact')).toContainText('öppningar som också tas bort');
  // Cancel keeps everything.
  await page.getByTestId('delete-cancel').click();
  await expect(wall).toBeVisible();
  await expect(row(page, 'demo-door-shared')).toBeVisible();
  // Confirm removes wall and openings.
  await page.keyboard.press('Delete');
  await page.getByTestId('delete-confirm').click();
  await expect(wall).toHaveCount(0);
  await expect(row(page, 'demo-door-shared')).toHaveCount(0);
  // One undo step restores both.
  await page.keyboard.press(undoKey);
  await expect(wall).toBeVisible();
  await expect(row(page, 'demo-door-shared')).toBeVisible();
  await expect(row(page, 'demo-fuel-opening')).toBeVisible();
});

test('deleting equipment with an attached route warns and detaches the route', async ({ page }) => {
  await loadDemo(page);
  await row(page, 'demo-boiler-a').click();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('delete-impact')).toContainText('kopplas loss');
  await page.getByTestId('delete-confirm').click();
  await expect(row(page, 'demo-boiler-a')).toHaveCount(0);
  await expect(row(page, 'demo-route-flue-gas')).toBeVisible(); // route kept
  await page.keyboard.press(undoKey);
  await expect(row(page, 'demo-boiler-a')).toBeVisible();
});

test('locked element: delete is blocked with a message', async ({ page }) => {
  await loadDemo(page);
  await row(page, 'demo-column').click();
  await page.keyboard.press('Delete');
  await expect(page.getByText('Objektet är låst och kan inte ändras').first()).toBeVisible();
  await expect(row(page, 'demo-column')).toBeVisible();
  await row(page, 'demo-column').hover();
  await row(page, 'demo-column').getByRole('button', { name: /^Ta bort:/ }).click();
  await expect(row(page, 'demo-column')).toBeVisible();
});

test('property fields: invalid input shows an inline error and does not commit; Esc reverts; wall thickness is editable', async ({ page }) => {
  await loadDemo(page);
  const wall = row(page, 'demo-wall-shared');
  await wall.getByRole('button', { name: /^Lås upp:/ }).click();
  await wall.click();
  const thickness = page.getByLabel('Tjocklek', { exact: true });
  await expect(thickness).not.toHaveValue(''); // shown immediately on selection
  const original = await thickness.inputValue();

  await thickness.fill('abc');
  await thickness.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Ogiltigt tal' })).toBeVisible();
  await expect(thickness).toHaveAttribute('aria-invalid', 'true');
  await expect(thickness).toBeFocused();

  await thickness.fill('0');
  await thickness.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'Minst 1' })).toBeVisible();

  // Esc reverts and does not commit.
  await thickness.press('Escape');
  await expect(thickness).toHaveValue(original);
  await expect(page.getByRole('alert').filter({ hasText: 'Ogiltigt' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('history-done').filter({ hasText: 'Redigera egenskaper' })).toHaveCount(0);

  // Valid value commits on Enter.
  await thickness.focus();
  await thickness.fill('350');
  await thickness.press('Enter');
  await expect(thickness).toHaveValue('350');
  await expect(page.getByTestId('history-done').filter({ hasText: 'Redigera egenskaper' })).toHaveCount(1);
});
