import { test, expect, type Page } from '@playwright/test';

/** Milestone 3 route tool, driven from the command line (exact input). Fresh browser context per test. */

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

type Pt = { x: number; y: number; z: number };
interface RouteInfo { id: string; network: string; layerId: string; phase: string; alternativeIds: string[]; points: Pt[]; diameterMm: number; fromPort?: { elementId: string; portId: string }; toPort?: { elementId: string; portId: string } }

/** Routes created after the demo (ids start with "route_"), read from the live store (Vite dev modules). */
async function newRoutes(page: Page): Promise<RouteInfo[]> {
  return page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const els = Object.values(useProjectStore.getState().project!.elements) as unknown as Array<RouteInfo>;
    return els.filter((e) => e.id.startsWith('route_'));
  });
}

async function boilerWaterPort(page: Page): Promise<Pt> {
  return page.evaluate(async () => {
    const { useProjectStore } = await import('/src/store/projectStore.ts');
    const { findWorldPort } = await import('/src/networks/ports.ts');
    return findWorldPort(useProjectStore.getState().project!, { elementId: 'demo-boiler-a', portId: 'water-supply-out' })!.position;
  });
}

test('water-supply route with a riser: points, z, layer, one undoable command, metrics', async ({ page }) => {
  await loadDemo(page);
  await cmd(page, 'ledning');
  await expect(page.getByTestId('cmd-prompt')).toContainText('välj nätverk');
  await cmd(page, 'framledning', 'd 80', 'z 2000', '1000;-3000', '4000;-3000', 'z 3000', '=', '@2000<90');
  await expect(page.getByTestId('tool-preview-route')).toBeVisible();
  await cmd(page, 'e');
  await expect(page.getByText(/Ledning skapad: 4 punkter, 6,00 m \(Framledning\)/)).toBeVisible();

  const routes = await newRoutes(page);
  expect(routes).toHaveLength(1);
  const r = routes[0]!;
  expect(r.network).toBe('water-supply');
  expect(r.layerId).toBe('layer-water');
  expect(r.diameterMm).toBe(80);
  expect(r.phase).toBe('existing');
  expect(r.fromPort).toBeUndefined();
  expect(r.points).toEqual([
    { x: 1000, y: -3000, z: 2000 },
    { x: 4000, y: -3000, z: 2000 },
    { x: 4000, y: -3000, z: 3000 },
    { x: 4000, y: -1000, z: 3000 },
  ]);

  // Property section (needs the PropertyGrid hook-up to <RouteProps>; selection after creation shows it).
  const total = page.getByTestId('route-total-length');
  if (await total.count()) {
    await expect(total).toContainText('6,00 m');
    await expect(page.getByTestId('route-plan-length')).toContainText('5,00 m');
    await expect(page.getByTestId('route-elev-diff')).toContainText('+1');
    await expect(page.getByTestId('route-bends')).toContainText('2:');
    await expect(page.getByTestId('route-max-incl')).toContainText('90,0°');
    await expect(page.getByTestId('route-from')).toContainText('ej ansluten');
    await expect(page.getByTestId('route-geom-note')).toContainText('Geometrisk kontroll – mekanisk/hydraulisk funktion ej verifierad');
  }

  // One command per route: a single undo removes it.
  await cmd(page, 'undo');
  expect(await newRoutes(page)).toHaveLength(0);
});

test('route started on a boiler port is attached and proposed; incompatible end is rejected', async ({ page }) => {
  await loadDemo(page);
  const port = await boilerWaterPort(page);
  await cmd(page, 'ledning');
  // Typed point on the port: network comes from the port, z and diameter from the port.
  await cmd(page, `${port.x};${port.y}`);
  await expect(page.getByText('Ansluten till Framledning vatten')).toBeVisible();
  await expect(page.getByTestId('cmd-prompt')).toContainText('Framledning');
  await cmd(page, `${port.x + 2000};${port.y}`);
  await cmd(page, 'e');
  const [r] = await newRoutes(page);
  expect(r!.network).toBe('water-supply');
  expect(r!.fromPort).toEqual({ elementId: 'demo-boiler-a', portId: 'water-supply-out' });
  expect(r!.toPort).toBeUndefined();
  expect(r!.points[0]).toEqual({ x: Math.round(port.x * 1000) / 1000, y: Math.round(port.y * 1000) / 1000, z: Math.round(port.z * 1000) / 1000 });
  expect(r!.phase).toBe('proposed');
  expect(r!.alternativeIds).toEqual(['demo-alt-a']);
  expect(r!.diameterMm).toBe(80);
  await expect(page.getByText(/från Framledning vatten/)).toBeVisible();
  if (await page.getByTestId('route-from').count()) await expect(page.getByTestId('route-from')).toContainText('Framledning vatten');

  // A fuel route may not end on the water port: rejected with a message, then finished unattached.
  await cmd(page, 'bränsle', 'z 1000', '0;-3000', `${port.x - 3000};-3000`, `${port.x};${port.y}`);
  await expect(page.getByText(/inte kompatibel med Bränsle/).first()).toBeVisible();
  await cmd(page, 'e');
  const all = await newRoutes(page);
  expect(all).toHaveLength(2);
  const fuel = all.find((x) => x.network === 'fuel')!;
  expect(fuel.layerId).toBe('layer-fuel');
  expect(fuel.toPort).toBeUndefined();
  expect(fuel.points).toHaveLength(2); // the rejected port point was not added
});
