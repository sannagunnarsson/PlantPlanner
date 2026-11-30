// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const downloads: Array<{ blob: Blob; name: string }> = [];
vi.mock('@/persistence/fileIO', () => ({ downloadBlob: (blob: Blob, name: string) => downloads.push({ blob, name }) }));

import { createDemoProject } from '@/demo/demoProject';
import { useProjectStore } from '@/store/projectStore';
import { ExportDialog } from './ExportDialog';
import { runExport } from './actions';
import { closeExportDialog, openExportDialog, useExportStore } from './exportStore';
import { pngSize } from './png';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  downloads.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => useProjectStore.getState().load(createDemoProject()));
});
afterEach(() => {
  act(() => { closeExportDialog(); root.unmount(); });
  host.remove();
});

const tabs = () => Array.from(host.querySelectorAll<HTMLElement>('[role="tab"]'));

describe('ExportDialog', () => {
  it('renders nothing until opened, then shows the four formats and selects the requested one', () => {
    act(() => root.render(<ExportDialog />));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    act(() => openExportDialog('csv'));
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(tabs().map((t) => t.textContent)).toEqual(['Plan (SVG)', 'Plan (PNG)', 'Tabell (CSV)', 'Rapport']);
    expect(tabs()[2]!.getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Komponenter');
    // Active alternative of the demo is preselected
    expect(useExportStore.getState().alternativeId).toBe('demo-alt-a');
  });

  it('plan formats show a live preview with scale and paper; report offers print and HTML download', () => {
    act(() => root.render(<ExportDialog />));
    act(() => openExportDialog('svg'));
    const img = host.querySelector('img')!;
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(host.textContent).toMatch(/Skala 1:\d+ · A3/);
    act(() => { tabs()[3]!.click(); });
    expect(host.textContent).toContain('Rapport (skriv ut / spara som PDF)');
    expect(host.textContent).toContain('Ladda ned HTML');
    expect(host.querySelector('img')).toBeNull();
  });

  it('Esc closes the dialog', () => {
    act(() => root.render(<ExportDialog />));
    act(() => openExportDialog('svg'));
    act(() => { host.querySelector('.pp-overlay')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('runExport', () => {
  it('SVG: downloads <projekt>-<alternativ>-plan.svg with the generated sheet', async () => {
    act(() => openExportDialog('svg'));
    useExportStore.getState().set({ scale: 100, alternativeId: 'demo-alt-b' });
    await runExport();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.name).toBe('Demoprojekt-pannbyte-fiktiva-data-Alt-B-Panna-B-roterad-90-plan.svg');
    const text = await downloads[0]!.blob.text();
    expect(text).toContain('<svg');
    expect(text).toContain('1:100');
    expect(useExportStore.getState().error).toBeNull();
  });

  it('CSV: downloads the chosen schedule with BOM', async () => {
    act(() => openExportDialog('csv'));
    useExportStore.getState().set({ schedule: 'routes', alternativeId: 'demo-alt-a' });
    await runExport();
    expect(downloads[0]!.name).toBe('Demoprojekt-pannbyte-fiktiva-data-Alt-A-Panna-A-ledningar.csv');
    const bytes = new Uint8Array(await downloads[0]!.blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM for Excel
    expect(await downloads[0]!.blob.text()).toMatch(/^Namn;Nät;/); // text() strips the BOM
  });

  it('report HTML download', async () => {
    act(() => openExportDialog('report'));
    await runExport('html');
    expect(downloads[0]!.name.endsWith('-rapport.html')).toBe(true);
    expect(await downloads[0]!.blob.text()).toContain('<!DOCTYPE html>');
  });
});

describe('pngSize', () => {
  it('A3 at 150/300 dpi and the cap for very large sheets', () => {
    expect(pngSize(420, 297, 150)).toMatchObject({ widthPx: 2480, heightPx: 1754, dpi: 150, capped: false });
    expect(pngSize(420, 297, 300)).toMatchObject({ widthPx: 4961, heightPx: 3508, capped: false });
    const big = pngSize(1189, 841, 300);
    expect(big.capped).toBe(true);
    expect(big.widthPx * big.heightPx).toBeLessThanOrEqual(120_000_000);
  });
});
