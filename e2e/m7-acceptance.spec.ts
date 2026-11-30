import { test, expect, type Page } from '@playwright/test';

/** Milestone 7: full acceptance scenario through the real UI, starting from a NEW empty project. */

async function cmd(page: Page, ...lines: string[]) {
  const input = page.locator('input[data-command-input]');
  for (const l of lines) {
    await input.fill(l);
    await input.press('Enter');
  }
}

const prop = (page: Page, label: string | RegExp) => page.getByRole('textbox', { name: label, exact: typeof label === 'string' });

test('M7 acceptance scenario', async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(10_000);

  await test.step('1. create a new empty project', async () => {
    await page.goto('/');
    await page.locator('.pp-field').first().fill('M7 Acceptans');
    await page.getByRole('button', { name: 'Skapa' }).click();
    await expect(page.getByText('M7 Acceptans').first()).toBeVisible();
    await expect(page.getByTestId('alt-picker').locator('option')).toHaveCount(1); // only "Alla" until alternatives exist
  });

  await test.step('2. irregular boiler room with typed measurements', async () => {
    await cmd(page, 'rum', 'väggar på', 'mittlinje', '0;0', '8000;0', '8000;4000', '5000;7000', '0;7000', 'c');
    await expect(page.getByText(/Rum 1 skapat, 51,50 m²/)).toBeVisible();
    await expect(page.getByTestId('room-vertices')).toBeVisible();
    await expect(page.getByLabel('Hörn 4 X', { exact: true })).toHaveValue('5000');
    await expect(page.getByLabel('Hörn 4 Y', { exact: true })).toHaveValue('7000');
  });

  await test.step('2b. dimensions in the property grid', async () => {
    await expect(page.getByText('51,50', { exact: true }).first()).toBeVisible(); // area m²
    await expect(page.getByText('28,24', { exact: true }).first()).toBeVisible(); // perimeter m
    await expect(page.getByText('5', { exact: true }).first()).toBeVisible(); // vertex count
  });

  await test.step('2c. angled wall is 4242.6 mm', async () => {
    // Walls were created with the room; pick the angled one by clicking its midpoint in the explorer list.
    const walls = page.locator('[data-testid^="tree-el-"]').filter({ hasText: /Vägg/ });
    await expect(walls).toHaveCount(5);
    const lengths: Record<string, string> = {};
    for (let i = 0; i < 5; i++) {
      await walls.nth(i).click();
      const name = ((await walls.nth(i).textContent()) ?? '').trim();
      await expect(walls.nth(i)).toHaveAttribute('aria-selected', 'true');
      lengths[name] = await page.getByLabel('Längd', { exact: true }).inputValue();
    }
    expect(Object.values(lengths).sort()).toEqual(['4000', '4242.6', '5000', '7000', '8000'].sort());
    const angled = Object.keys(lengths).find((k) => lengths[k] === '4242.6')!;
    await walls.filter({ hasText: angled }).first().click();
    await expect(page.getByLabel('Vinkel', { exact: true })).toHaveValue('135');
  });

  await test.step('3. storage room set up as fuel storage', async () => {
    await cmd(page, 'rum', 'lager', '8000;0', '14000;0', '14000;4000', '8000;4000', 'c');
    await expect(page.getByText(/Rum 2 skapat, 24,00 m²/)).toBeVisible();
    await page.getByRole('button', { name: 'Aktivera lagerberäkning' }).click();
  });

  await test.step('3b. storage output + results', async () => {
    await page.getByRole('button', { name: 'Lägg till utmatning' }).click();
    await prop(page, 'Utmatning 1 X (mm)').fill('8300');
    await prop(page, 'Utmatning 1 X (mm)').press('Enter');
    await prop(page, 'Utmatning 1 Y (mm)').fill('2000');
    await prop(page, 'Utmatning 1 Y (mm)').press('Enter');
    await prop(page, 'Utmatning 1 Z (mm)').fill('900');
    await prop(page, 'Utmatning 1 Z (mm)').press('Enter');
    await prop(page, 'Utmatning 1 Riktning (°)').fill('180');
    await prop(page, 'Utmatning 1 Riktning (°)').press('Enter');
    await expect(page.getByTestId('storage-output')).toHaveCount(1);
    await expect(page.getByTestId('storage-results')).toBeVisible();
  });

  await test.step('4a. door on the boiler room wall', async () => {
    await cmd(page, 'dörr', 'b 1000', '2500;0');
    await expect(page.getByText('Dörr placerad 2 500 mm från väggstart')).toBeVisible();
  });

  await test.step('4b. culvert (room kind Kulvert, below floor)', async () => {
    await cmd(page, 'rum', 'kulvert', 'z -1500', '-2500;1000', '-500;1000', '-500;6000', '-2500;6000', 'c');
    await expect(page.getByText(/Rum 3 skapat, 10,00 m²/)).toBeVisible();
    await expect(page.getByLabel('Rumstyp', { exact: true })).toHaveValue('culvert');
  });

  await test.step('5. existing water, ventilation and chimney', async () => {
    // Water + ventilation routes are created as phase existing by the route tool.
    await cmd(page, 'ledning', 'framledning', 'd 80', 'z 2000', '1000;6500', '4000;6500', 'e');
    await expect(page.getByText(/Ledning skapad: 2 punkter, 3,00 m \(Framledning\)/)).toBeVisible();
    await expect(page.getByLabel('Fas', { exact: true })).toHaveValue('existing');
    await cmd(page, 'ledning', 'ventilation', 'd 300', 'z 2600', '1000;5800', '4000;5800', 'e');
    await expect(page.getByText(/Ledning skapad: 2 punkter, 3,00 m \(Ventilation\)/)).toBeVisible();
    // Chimney from the library, then phase -> existing.
    await page.getByText('Bibliotek', { exact: true }).click();
    await page.getByTestId('lib-demo-def-chimney').click();
    await cmd(page, '1000;6000');
    await expect(page.getByText(/Demo Skorsten Ø400 placerad/)).toBeVisible();
    await page.getByLabel('Fas', { exact: true }).selectOption('existing');
    await expect(page.getByLabel('Fas', { exact: true })).toHaveValue('existing');
    await page.keyboard.press('Escape');
  });

  await test.step('6. lock all existing elements', async () => {
    await page.getByRole('menuitem', { name: 'Redigera' }).click();
    await page.getByRole('menuitem', { name: 'Markera alla' }).click();
    await page.getByRole('menuitem', { name: 'Ändra' }).click();
    await page.getByRole('menuitem', { name: 'Lås markering' }).click();
    await page.getByText('Projekt', { exact: true }).first().click();
    expect(await page.locator('[data-testid^="tree-el-"]').count()).toBeGreaterThan(10);
    await page.getByText('Bibliotek', { exact: true }).click();
    // Every element is now locked (multi-selection shows a checked, non-mixed lock box).
    await expect(page.getByLabel('Låst', { exact: true })).toBeChecked();
    await expect(page.getByLabel('Låst', { exact: true })).not.toHaveJSProperty('indeterminate', true);
  });

  await test.step('7. two boilers from the library', async () => {
    await page.keyboard.press('Escape');
    await page.getByTestId('lib-demo-def-boiler-a').click();
    await cmd(page, '180', '6800;2000');
    await expect(page.getByText(/Demo Panna A 150 kW placerad \(180°\)/)).toBeVisible();
    await page.getByTestId('lib-demo-def-boiler-b').click();
    await cmd(page, '90', '3500;3500');
    await expect(page.getByText(/Demo Panna B 200 kW placerad \(90°\)/)).toBeVisible();
  });

  await test.step('6b. locked elements are really read-only', async () => {
    await page.getByText('Projekt', { exact: true }).first().click();
    await page.locator('[data-testid^="tree-el-"]').filter({ hasText: 'Rum 1' }).first().click();
    await expect(page.getByLabel('Rumstyp', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Låst', { exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
  });

  await test.step('8. place and rotate boilers; design alternatives', async () => {
    const boilerB = page.locator('[data-testid^="tree-el-"]').filter({ hasText: 'Demo Panna B' }).first();
    await boilerB.click();
    await expect(page.getByLabel('Rotation', { exact: true })).toHaveValue('90');
    await page.getByLabel('Rotation', { exact: true }).fill('270');
    await page.getByLabel('Rotation', { exact: true }).press('Enter');
    await expect(page.getByLabel('Rotation', { exact: true })).toHaveValue('270');
    // Design alternatives: Alt A holds boiler A, Alt B holds boiler B.
    const picker = page.getByTestId('alt-picker');
    for (const name of ['Alt A', 'Alt B']) {
      await page.getByTestId('alt-new').click();
      await page.getByTestId('alt-name-input').fill(name);
      await page.getByTestId('alt-dialog-ok').click();
      await expect(picker.locator('option:checked')).toHaveText(name);
    }
    await picker.selectOption({ label: 'Alla (jämför)' });
    const alts = page.getByTestId('prop-alternatives');
    const boilerA = page.locator('[data-testid^="tree-el-"]').filter({ hasText: 'Demo Panna A' }).first();
    await boilerA.click();
    await alts.getByLabel('Alt A').check();
    await boilerB.click();
    await alts.getByLabel('Alt B').check();
    await picker.selectOption({ label: 'Alt A' });
    await expect(boilerA).not.toHaveAttribute('aria-disabled', 'true');
    await expect(boilerB).toHaveAttribute('aria-disabled', 'true');
  });

  await test.step('9. route storage output -> boiler fuel input', async () => {
    await cmd(page, 'ledning', '8300;2000');
    await expect(page.getByText(/Ansluten till/)).toBeVisible();
    await cmd(page, '7700;2000');
    await expect(page.getByText(/Ledning skapad/).last()).toBeVisible();
    await expect(page.getByTestId('route-from')).toContainText('Utmatning');
    await expect(page.getByTestId('route-to')).toContainText('Bränsleinmatning');
  });

  await test.step('10. collisions and clearances in the Problem tab', async () => {
    await page.getByRole('menuitem', { name: 'Analys' }).click();
    await page.getByRole('menuitem', { name: 'Kontrollera layout' }).click();
    await expect(page.getByRole('tab', { name: /Problem/ })).toHaveAttribute('aria-selected', 'true');
    const rows = page.locator('[data-testid="issues-list"] [role="option"]');
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    await expect(page.getByTestId('issue-count')).toHaveText(String(n));
    await expect(page.getByTestId('issue-marker').first()).toBeVisible();
    await rows.first().click();
    await expect(rows.first()).toHaveClass(/is-focused/);
  });

  await test.step('11. inspect in 3D and back to 2D', async () => {
    const mode = (label: string) => page.getByRole('group', { name: 'Vyläge' }).getByRole('button').filter({ hasText: new RegExp(`^${label}$`) });
    await mode('3D').click();
    const v3d = page.getByTestId('viewport-3d');
    await expect(v3d.locator('canvas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('v3d-loading')).toHaveCount(0, { timeout: 20_000 });
    const box = await v3d.locator('canvas').boundingBox();
    expect(box!.width).toBeGreaterThan(300);
    await page.getByTestId('v3d-preset-top').click();
    await page.getByTestId('v3d-preset-iso').click();
    await mode('2D').click();
    await expect(v3d).toHaveCount(0);
    await expect(page.locator('[data-canvas]')).toBeVisible();
  });

  await test.step('12. energy, fuel and lifecycle cost comparison', async () => {
    await page.getByRole('menuitem', { name: 'Analys' }).click();
    await page.getByRole('menuitem', { name: 'Energi och ekonomi' }).click();
    await expect(page.getByTestId('econ-sheet')).toBeVisible();
    const sheet = page.getByTestId('econ-sheet');
    const fill = async (label: string, value: string) => {
      const f = sheet.getByRole('textbox', { name: label, exact: true });
      await f.fill(value);
      await f.press('Enter');
      await expect.poll(async () => (await f.inputValue()).replace(/\D/g, '')).toBe(value);
    };
    // Clearly fictional test values (not real prices or demand).
    await fill('Årligt värmebehov', '500');
    await fill('Effektbehov (topp)', '140');
    await fill('Distributionsförluster', '5');
    await fill('Kalkylränta (real)', '4');
    await fill('Real prisökning bränsle', '1');
    await fill('Real prisökning el', '1');
    await fill('Elpris', '1');
    await fill('Bränslepris', '300');
    // Per-alternative inputs (boiler is resolved automatically: one proposed boiler per alternative).
    await sheet.getByRole('tab', { name: 'Indata' }).click();
    for (const alt of ['Alt A', 'Alt B']) {
      for (const [label, value] of [
        ['Eleffekt i drift', '2'], ['Byggnadsåtgärder', '100000'], ['Ändring bränslematning', '50000'],
        ['Underhåll', '20000'], ['Livslängd', '20'], ['Inköp', alt === 'Alt A' ? '800000' : '950000'], ['Installation', '200000'],
      ] as const) await fill(`${label} – ${alt}`, value);
    }
    await sheet.getByRole('tab', { name: 'Energi' }).click();
    const energy = page.getByTestId('econ-energy-table');
    await expect(energy).toContainText('Alt A');
    await expect(energy).toContainText('Alt B');
    await expect(energy.locator('tbody tr').first().locator('td.is-num').first()).toHaveText(/\d/);
    await sheet.getByRole('tab', { name: 'Ekonomi' }).click();
    const econ = page.getByTestId('econ-economy-table');
    await expect(econ).toContainText('Alt A');
    await expect(econ).toContainText('Alt B');
    await expect(econ.locator('td.is-num').first()).toHaveText(/\d/);
    await expect(page.getByTestId('econ-noresult')).toHaveCount(0);
    await page.screenshot({ path: 'test-results/m7-econ.png' });
    await page.getByTestId('econ-close').click();
  });

  const treeIds = async () => {
    await page.getByText('Projekt', { exact: true }).first().click();
    const ids = await page.locator('[data-testid^="tree-el-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
    return ids.sort();
  };
  let idsBefore: string[] = [];

  await test.step('13a. save and reopen after a page reload', async () => {
    idsBefore = await treeIds();
    expect(idsBefore.length).toBeGreaterThan(18);
    await page.getByRole('menuitem', { name: 'Arkiv' }).click();
    await page.getByRole('menuitem', { name: /^Spara(?! version)/ }).click();
    await expect(page.getByText('Sparat').first()).toBeVisible();
    await page.reload();
    await expect(page.getByText('M7 Acceptans').first()).toBeVisible({ timeout: 15_000 });
    expect(await treeIds()).toEqual(idsBefore);
    // Locked flag, storage setup and typed room geometry survived.
    await page.locator('[data-testid^="tree-el-"]').filter({ hasText: 'Rum 2' }).first().click();
    await expect(page.getByLabel('Rumstyp', { exact: true })).toHaveValue('storage');
    await expect(page.getByLabel('Låst', { exact: true })).toBeChecked();
    await expect(page.getByTestId('storage-output')).toHaveCount(1);
    await page.locator('[data-testid^="tree-el-"]').filter({ hasText: 'Rum 1' }).first().click();
    await expect(page.getByText('51,50', { exact: true }).first()).toBeVisible();
  });

  await test.step('13b. JSON export and re-import', async () => {
    await page.getByRole('menuitem', { name: 'Arkiv' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Exportera projekt (JSON)' }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const fs = await import('node:fs');
    const file = (await download.path())!;
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(JSON.stringify(json)).toContain('M7 Acceptans');
    await page.getByRole('menuitem', { name: 'Arkiv' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Importera projekt (JSON)…' }).click()]);
    await chooser.setFiles(file);
    await expect(page.getByText(/importerad|Importerade/i).first()).toBeVisible();
    expect(await treeIds()).toEqual(idsBefore);
  });

  await test.step('14. export SVG and CSV', async () => {
    const fs = await import('node:fs');
    const openExport = async (item: RegExp) => {
      await page.getByRole('menuitem', { name: 'Arkiv' }).click();
      await page.getByRole('menuitem', { name: 'Exportera ritning och data' }).hover();
      await page.getByRole('menuitem', { name: item }).click();
      await expect(page.getByRole('dialog', { name: 'Exportera' })).toBeVisible();
    };
    const dl = async () => {
      const dlg = page.getByRole('dialog', { name: 'Exportera' });
      const [d] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportera', exact: true }).click()]);
      return d;
    };
    await openExport(/Planritning \(SVG\)/);
    const svgDl = await dl();
    expect(svgDl.suggestedFilename()).toMatch(/\.svg$/);
    const svg = fs.readFileSync((await svgDl.path())!, 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toMatch(/width="[\d.]+mm"/);
    expect(svg).toContain('M7 Acceptans');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Exportera' })).toBeHidden();

    await openExport(/Förteckningar \(CSV\)/);
    const csvDl = await dl();
    expect(csvDl.suggestedFilename()).toMatch(/\.csv$/);
    const csv = fs.readFileSync((await csvDl.path())!, 'utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff); // UTF-8 BOM
    // Exported for the active alternative (Alt A): boiler A only.
    expect(csv).toContain('Demo Panna A 150 kW');
    expect(csv).not.toContain('Demo Panna B 200 kW');
    // Choosing "Alla" in the dialog exports every alternative.
    await page.getByRole('dialog', { name: 'Exportera' }).getByRole('combobox', { name: 'Alternativ' }).selectOption({ index: 0 });
    const allCsv = fs.readFileSync((await (await dl()).path())!, 'utf8');
    expect(allCsv.split(/\r?\n/).filter(Boolean).length).toBeGreaterThanOrEqual(4); // header + 2 boilers + chimney
    expect(allCsv).toContain('Demo Panna A 150 kW');
    expect(allCsv).toContain('Demo Panna B 200 kW');
    // Rooms schedule: boiler room, fuel storage and culvert.
    await page.getByRole('dialog', { name: 'Exportera' }).getByRole('combobox').last().selectOption({ label: 'Rum' });
    const roomsCsv = fs.readFileSync((await (await dl()).path())!, 'utf8');
    for (const r of ['Rum 1', 'Rum 2', 'Rum 3']) expect(roomsCsv).toContain(r);
    expect(roomsCsv).toContain('Rum 1;Rum;51,5;');
    await page.keyboard.press('Escape');
  });
});
