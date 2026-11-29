import { test, expect, type Page } from '@playwright/test';

/** Milestone 4: issue inspector (filters, click zoom/select, keyboard, Analys menu). */

async function loadDemo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ladda demoprojekt' }).click();
  await expect(page.getByTestId('tree-el-demo-boiler-a')).toBeVisible();
  await page.getByRole('tab', { name: /Problem/ }).click();
}

/** Switch to Alt B (has a route issue) and make sure the list has at least one row. */
const camera = (page: Page) => page.evaluate(async () => {
  const { useUiStore } = await import('/src/store/uiStore.ts');
  const c = useUiStore.getState().camera;
  return { x: c.center.x, y: c.center.y, s: c.scale };
});

test('inspector lists issues, filters by severity and source, only-selection', async ({ page }) => {
  await loadDemo(page);
  const rows = page.locator('[data-testid="issues-list"] [role="option"]');
  const total = await rows.count();
  expect(total).toBeGreaterThan(0);
  await expect(page.getByTestId('issue-count')).toHaveText(String(total));
  await expect(page.getByTestId('issue-marker')).toHaveCount(total);

  // Source filters partition the list; the tab count stays the unfiltered number.
  await page.getByTestId('insp-src-route').click();
  const nRoute = await rows.count();
  await page.getByTestId('insp-src-layout').click();
  const nLayout = (await rows.count()) || 0;
  expect(nRoute + nLayout).toBe(total);
  await expect(page.getByTestId('issue-count')).toHaveText(String(total));
  await page.getByTestId('insp-src-all').click();
  await expect(rows).toHaveCount(total);

  // Severity toggle: hiding every severity empties the list but not the tab count.
  for (const s of ['collision', 'warning', 'missing-info', 'unverified']) await page.getByTestId(`insp-sev-${s}`).click();
  await expect(page.getByTestId('insp-nomatch')).toBeVisible();
  await expect(page.getByTestId('issue-count')).toHaveText(String(total));
  await expect(page.getByTestId('issue-marker')).toHaveCount(0);
  await page.getByTestId('insp-sev-warning').click();
  const nWarn = Number(await page.getByTestId('insp-count-warning').innerText());
  await expect(rows).toHaveCount(nWarn);
  for (const s of ['collision', 'missing-info', 'unverified']) await page.getByTestId(`insp-sev-${s}`).click();
  await expect(rows).toHaveCount(total);

  // Only selection: nothing selected -> empty; selecting a row's elements brings it back.
  await page.getByTestId('insp-only-selection').check();
  await expect(rows).toHaveCount(0);
  await page.getByTestId('insp-only-selection').uncheck();
  await rows.first().click();
  await page.getByTestId('insp-only-selection').check();
  expect(await rows.count()).toBeGreaterThan(0);
  await page.getByTestId('insp-only-selection').uncheck();

  // Marker toggle.
  await page.getByTestId('insp-markers').uncheck();
  await expect(page.getByTestId('issue-overlay')).toHaveCount(0);
  await page.getByTestId('insp-markers').check();
  await expect(page.getByTestId('issue-marker').first()).toBeVisible();
});

test('click row focuses, selects and zooms; keyboard Up/Down/Enter', async ({ page }) => {
  await loadDemo(page);
  const rows = page.locator('[data-testid="issues-list"] [role="option"]');
  const first = rows.first();
  const cam0 = await camera(page);
  await first.click();
  await expect(first).toHaveClass(/is-focused/);
  await expect(page.getByTestId('issue-focus-outline').first()).toBeVisible();
  const cam1 = await camera(page);
  expect(cam1.s !== cam0.s || cam1.x !== cam0.x || cam1.y !== cam0.y).toBe(true);
  const selected = await page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().selection.length);
  expect(selected).toBeGreaterThan(0);

  // Pan away, then Enter re-zooms to the focused issue.
  await page.evaluate(async () => (await import('/src/store/uiStore.ts')).useUiStore.getState().setCamera({ center: { x: -50000, y: -50000 } }));
  await page.getByTestId('issues-list').focus();
  await page.keyboard.press('Enter');
  const cam2 = await camera(page);
  expect(Math.abs(cam2.x - cam1.x)).toBeLessThan(1);

  // Down/Up move the focused row; Up on the first stays put.
  if ((await rows.count()) > 1) {
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toHaveClass(/is-focused/);
    await expect(first).not.toHaveClass(/is-focused/);
    await page.keyboard.press('ArrowUp');
  }
  await expect(first).toHaveClass(/is-focused/);
  await page.keyboard.press('ArrowUp');
  await expect(first).toHaveClass(/is-focused/);
});

test('Analys > Kontrollera layout opens the Problem tab', async ({ page }) => {
  await loadDemo(page);
  await page.getByRole('tab', { name: 'Historik' }).click();
  await expect(page.getByTestId('issues-list')).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Analys' }).click();
  await page.getByRole('menuitem', { name: 'Kontrollera layout' }).click();
  await expect(page.getByRole('tab', { name: /Problem/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('issues-list')).toBeVisible();
});
