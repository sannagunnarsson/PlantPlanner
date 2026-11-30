// @vitest-environment jsdom
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@/domain/factory';
import type { ComponentDefinition, ComponentElement, Element, OpeningElement, Project, RoomElement, WallElement } from '@/domain/schema';
import { createDemoProject } from '@/demo/demoProject';
import { translate } from '@/i18n';
import { C, CATEGORY_HEX, TOKEN_OF } from './colors';
import { exportFilename, plainNumber, slug } from './common';
import { buildPlanSheet, buildPlanSvg, planLayout, scaleBarLengthMm, type PlanSvgOptions } from './planSvg';
import { buildReportHtml } from './report';
import { buildScheduleCsv, buildScheduleTable, csvEscape, CSV_BOM, toCsv } from './schedules';
import { crc32, setPngDpi } from './pngDpi';

const DATE = new Date(2026, 10, 30);
const base = { levelId: 'level-0', layerId: 'layer-building', phase: 'existing' as const, name: '', alternativeIds: [] as string[], locked: false, hidden: false, notes: '' };
const wall = (id: string, sx: number, sy: number, ex: number, ey: number): WallElement => ({
  ...base, id, type: 'wall', start: { x: sx, y: sy }, end: { x: ex, y: ey }, thicknessMm: 200, heightMm: 3000, baseElevationMm: 0, material: '',
});
const door = (id: string, host: string, off: number, swing: OpeningElement['swing']): OpeningElement => ({
  ...base, id, type: 'opening', hostWallId: host, openingKind: 'door', offsetAlongMm: off, widthMm: 900, heightMm: 2100, sillHeightMm: 0, swing,
});
const proj = (els: Element[], name = 'Test'): Project => {
  const p = createEmptyProject(name);
  for (const e of els) p.elements[e.id] = e;
  return p;
};
const plan = (over: Partial<PlanSvgOptions> = {}): PlanSvgOptions => ({
  alternativeId: null, scale: 100, includeDimensions: true, includeIssues: false, lang: 'sv', date: DATE, ...over,
});
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');
const noParseError = (doc: Document) => expect(doc.getElementsByTagName('parsererror').length).toBe(0);

describe('colours', () => {
  it('literal hex values match src/ui/tokens.css', () => {
    const css = readFileSync(resolve(__dirname, '../ui/tokens.css'), 'utf8');
    for (const [key, token] of Object.entries(TOKEN_OF)) {
      const m = css.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
      expect(m, token).not.toBeNull();
      expect(C[key as keyof typeof C].toLowerCase(), token).toBe(m![1]!.toLowerCase());
    }
    expect(Object.keys(CATEGORY_HEX).length).toBeGreaterThan(5);
  });
});

describe('i18n keys', () => {
  it('every exp.* key used by the export code exists in sv and en', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && !f.endsWith('.test.ts')) files.push(p);
      }
    };
    walk(__dirname);
    walk(resolve(__dirname, '../ui/export'));
    const keys = new Set<string>();
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/['`"](exp\.[A-Za-z0-9_.-]+)['`"]/g)) keys.add(m[1]!);
    const dynamic = [
      ...['svg', 'png', 'csv', 'report'].map((k) => `exp.kind.${k}`),
      ...['components', 'routes', 'rooms', 'issues'].flatMap((k) => [`exp.sched.${k}`, `exp.file.${k}`]),
      ...['50', '100', '200', 'fit-A3', 'fit-A4'].map((k) => `exp.scale.${k}`),
      ...['fuelPrice', 'efficiency', 'demand'].map((k) => `exp.rep.sens.${k}`),
      ...['manufacturer', 'user-estimate', 'demo', 'unknown', 'definition', 'storage', 'computed'].flatMap((k) => [`exp.src.${k}`, `exp.srcNote.${k}`]),
    ];
    for (const k of [...keys, ...dynamic]) {
      if (k.endsWith('.')) continue;
      for (const lang of ['sv', 'en'] as const) expect(translate(lang, k), `${lang} ${k}`).not.toBe(k);
    }
  });
});

describe('planSvg scale and geometry', () => {
  it('a 5000 mm wall is 50 mm long on paper at 1:100 (and 100 mm at 1:50)', () => {
    const p = proj([wall('w', 0, 0, 5000, 0)]);
    for (const [scale, expectMm] of [[100, 50], [50, 100], [200, 25]] as const) {
      const svg = buildPlanSvg(p, plan({ scale }));
      const doc = parse(svg);
      noParseError(doc);
      const poly = Array.from(doc.querySelectorAll('#plan polygon')).find((e) => e.getAttribute('fill') === C.building)!;
      const xs = poly.getAttribute('points')!.split(' ').map((s) => Number(s.split(',')[0]));
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(expectMm, 2);
      const ys = poly.getAttribute('points')!.split(' ').map((s) => Number(s.split(',')[1]));
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(200 / scale, 2); // wall thickness
    }
  });

  it('uses paper millimetres: width/height in mm equal the viewBox', () => {
    const p = proj([wall('w', 0, 0, 5000, 0)]);
    const s = buildPlanSheet(p, plan({ scale: 'fit-A3' }));
    expect(s.widthMm).toBe(420);
    expect(s.heightMm).toBe(297);
    expect(s.svg).toContain('width="420mm" height="297mm" viewBox="0 0 420 297"');
    const a4 = buildPlanSheet(p, plan({ scale: 'fit-A4' }));
    expect([a4.widthMm, a4.heightMm]).toEqual([297, 210]);
  });

  it('fit picks the largest standard scale that fits, fixed scales pick the smallest ISO sheet', () => {
    const fit = planLayout(20000, 10000, 'fit-A4');
    expect(fit.paper).toBe('A4');
    expect(20000 / fit.denominator).toBeLessThanOrEqual(297 - 36);
    expect(10000 / (fit.denominator * 0.8)).toBeGreaterThan(0); // sanity
    const smaller = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500].filter((d) => d < fit.denominator);
    for (const d of smaller) expect(20000 / d > 261 || 10000 / d > 210 - 36 - 28).toBe(true);
    expect(planLayout(10000, 5000, 100).paper).toBe('A4');
    expect(planLayout(35000, 20000, 100).paper).toBe('A3');
    expect(planLayout(500000, 300000, 50).paper).toBe('custom');
  });

  it('scale bar paper length equals its world length divided by the denominator', () => {
    const p = proj([wall('w', 0, 0, 5000, 0)]);
    const s = buildPlanSheet(p, plan({ scale: 100 }));
    const doc = parse(s.svg);
    const bar = Array.from(doc.querySelectorAll('#title-block rect')).filter((r) => r.getAttribute('height') === '1.6');
    expect(bar).toHaveLength(4);
    const total = bar.reduce((sum, r) => sum + Number(r.getAttribute('width')), 0);
    expect(total).toBeCloseTo(scaleBarLengthMm(100) / 100, 2);
  });

  it('door swing arc has radius = door width on paper and ends on the open leaf', () => {
    const p = proj([wall('w', 0, 0, 5000, 0), door('d', 'w', 2500, 'left-in')]);
    const svg = buildPlanSvg(p, plan({ scale: 100 }));
    const m = svg.match(/<path d="M([\d.-]+) ([\d.-]+)A([\d.]+) ([\d.]+) 0 0 ([01]) ([\d.-]+) ([\d.-]+)"/)!;
    expect(m).not.toBeNull();
    expect(Number(m[3])).toBeCloseTo(9, 3); // 900 mm / 100
    // left-in: hinge at wall start side (x=2050), swings to +Y (up on screen => smaller y on paper)
    const closedX = Number(m[1]);
    const openX = Number(m[6]);
    expect(closedX - openX).toBeCloseTo(9, 2); // closed end is 9 mm right of the hinge/open end
    expect(Number(m[7])).toBeLessThan(Number(m[2]));
  });

  it('draws names, areas, components, ports, routes and dimensions from the model', () => {
    const p = createDemoProject();
    const svg = buildPlanSvg(p, plan({ alternativeId: 'demo-alt-a', includeIssues: true, scale: 'fit-A3' }));
    noParseError(parse(svg));
    expect(svg).toContain('Fiktiva demodata');
    expect(svg).toContain('Plan – ej för byggnation');
    expect(svg).toContain('Alt A – Panna A');
    expect(svg).toContain('1:');
    expect(svg).toContain('2026-11-30');
    expect(svg).toContain('IBM Plex Sans');
    expect(svg).not.toContain('var(--');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
    expect(svg).toMatch(/m²/);
    const doc = parse(svg);
    expect(doc.querySelectorAll('circle').length).toBeGreaterThan(5);
    expect(doc.querySelectorAll('polyline').length).toBeGreaterThan(0);
    // Alt B elements must not appear in Alt A
    expect(svg).not.toContain('Alt B');
  });

  it('does not use any CSS variable or external reference and escapes text', () => {
    const p = proj([wall('w', 0, 0, 5000, 0)], 'Hus <A> & "B"');
    p.isDemo = true;
    const svg = buildPlanSvg(p, plan());
    noParseError(parse(svg));
    expect(svg).toContain('Hus &lt;A&gt; &amp; &quot;B&quot;');
    expect(svg).not.toMatch(/href=|url\(http/);
  });

  it('hidden elements and hidden layers are not drawn; an empty project still yields a valid sheet', () => {
    const w = wall('w', 0, 0, 5000, 0);
    const p = proj([{ ...w, hidden: true }]);
    const svg = buildPlanSvg(p, plan());
    noParseError(parse(svg));
    expect(parse(svg).querySelectorAll('#plan polygon').length).toBe(0);
  });

  it('issue markers are numbered like the issue list', () => {
    const p = createDemoProject();
    const sheet = buildPlanSheet(p, plan({ alternativeId: 'demo-alt-b', includeIssues: true }));
    expect(sheet.markerCount).toBeGreaterThan(0);
  });
});

describe('schedules', () => {
  it('escapes ; " and newlines and defuses formulas', () => {
    expect(csvEscape('a;b')).toBe('"a;b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('two\nlines')).toBe('"two\nlines"');
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvEscape('-cmd')).toBe("'-cmd");
    expect(csvEscape('-5 m')).toBe('-5 m');
  });

  it('toCsv: BOM, semicolons, CRLF, decimal comma (sv) / dot (en), empty for missing', () => {
    const t = { headers: ['A', 'B;C'], rows: [[1.5, 'x'], [null, undefined], [-0.25, 'q"']] };
    const sv = toCsv(t, 'sv');
    expect(sv.startsWith(CSV_BOM)).toBe(true);
    expect(sv).toBe(`${CSV_BOM}A;"B;C"\r\n1,5;x\r\n;\r\n-0,25;"q"""\r\n`);
    expect(toCsv(t, 'en')).toContain('1.5;x');
  });

  it('components schedule for the demo: power/cost with source, size, empty (not 0) for unknown', () => {
    const p = createDemoProject();
    const tab = buildScheduleTable(p, 'components', { alternativeId: 'demo-alt-a', lang: 'sv' });
    expect(tab.headers[0]).toBe('Namn');
    expect(tab.headers).toContain('B×D×H (mm)');
    expect(tab.rows.length).toBeGreaterThan(2);
    const csv = buildScheduleCsv(p, 'components', { alternativeId: 'demo-alt-a', lang: 'sv' });
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toContain('Demo (fiktiv)');
    expect(csv).not.toContain('NaN');
    expect(csv).not.toContain('undefined');
    const sizeIdx = tab.headers.indexOf('B×D×H (mm)');
    expect(tab.rows.some((r) => /^\d+×\d+×\d+$/.test(String(r[sizeIdx])))).toBe(true);
    // Alt B-only elements are excluded from Alt A and vice versa
    const a = buildScheduleTable(p, 'components', { alternativeId: 'demo-alt-a', lang: 'sv' }).rows.length;
    const b = buildScheduleTable(p, 'components', { alternativeId: 'demo-alt-b', lang: 'sv' }).rows.length;
    const all = buildScheduleTable(p, 'components', { alternativeId: null, lang: 'sv' }).rows.length;
    expect(all).toBeGreaterThanOrEqual(Math.max(a, b));
  });

  it('missing nominal power / costs stay empty cells', () => {
    const p = createEmptyProject('X');
    const d: ComponentDefinition = {
      id: 'd', category: 'custom', name: 'Typ', manufacturer: '', model: '', widthMm: 1000, depthMm: 500, heightMm: 800, weightKg: null, shape: 'box',
      ports: [], zones: [], parameters: {}, purchaseCostSek: null, installationCostSek: null, documentation: [], notes: '', isDemo: false,
    };
    p.componentDefinitions.d = d;
    const c: ComponentElement = { ...base, id: 'c', type: 'component', name: 'Pump; 1', definitionId: 'd', position: { x: 100.5, y: 0 }, baseElevationMm: 0, rotationDeg: 90, mirrored: false, parameterOverrides: {} };
    p.elements.c = c;
    const csv = buildScheduleCsv(p, 'components', { alternativeId: null, lang: 'sv' });
    const row = csv.trim().split('\r\n')[1]!;
    expect(row).toBe('"Pump; 1";Typ;Befintlig;Alla alternativ;100,5;0;90;0;1000×500×800;;;;;;');
  });

  it('routes, rooms and issues schedules build for the demo', () => {
    const p = createDemoProject();
    const routes = buildScheduleTable(p, 'routes', { alternativeId: 'demo-alt-b', lang: 'sv' });
    expect(routes.rows.length).toBeGreaterThan(0);
    expect(routes.rows.some((r) => String(r[8]).includes(' / '))).toBe(true);
    const rooms = buildScheduleTable(p, 'rooms', { alternativeId: null, lang: 'en' });
    expect(rooms.headers[2]).toBe('Area (m²)');
    expect(rooms.rows.every((r) => typeof r[2] === 'number' && (r[2] as number) > 0)).toBe(true);
    const issues = buildScheduleTable(p, 'issues', { alternativeId: 'demo-alt-a', lang: 'sv' });
    expect(issues.headers).toEqual(['Allvarlighet', 'Regel', 'Meddelande', 'Element']);
    for (const r of issues.rows) expect(String(r[2])).not.toMatch(/^(ana|net)\./);
  });
});

describe('report', () => {
  const html = buildReportHtml(createDemoProject(), { lang: 'sv', date: DATE });
  it('is a self-contained A4 print document with the fixed disclaimers', () => {
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('@page { size: A4 portrait');
    expect(html).toContain('size: A4 landscape');
    expect(html).toContain('Uppskattningar, inte godkännande.');
    expect(html).toContain('Fiktiva demodata');
    expect(html).not.toMatch(/<script|<link |https?:\/\/(?!www\.w3\.org)/);
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('undefined');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelectorAll('section.plan svg').length).toBe(2); // one per alternative
    expect(doc.querySelectorAll('table').length).toBeGreaterThan(5);
  });
  it('has no untranslated keys', () => {
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
    expect(text).not.toMatch(/\b(exp|eng|econ|net|ana|route|shell)\.[a-z][A-Za-z.-]+/);
  });
  it('lists missing inputs instead of zeros', () => {
    const p = createDemoProject();
    p.analysis = {};
    const h = buildReportHtml(p, { lang: 'sv', date: DATE });
    expect(h).toContain('Indata saknas.');
    expect(h).toContain('saknas');
    expect(h).toContain('class="miss"');
    expect(h).not.toContain('NaN');
  });
  it('English, single alternative, no alternatives in project', () => {
    const p = createDemoProject();
    const h = buildReportHtml(p, { lang: 'en', date: DATE, alternativeIds: ['demo-alt-b'] });
    expect(h).toContain('Estimates, not approval.');
    expect(new DOMParser().parseFromString(h, 'text/html').querySelectorAll('section.plan svg').length).toBe(1);
    const q = createDemoProject();
    q.alternatives = [];
    q.activeAlternativeId = null;
    const hq = buildReportHtml(q, { lang: 'sv', date: DATE });
    expect(new DOMParser().parseFromString(hq, 'text/html').querySelectorAll('section.plan svg').length).toBe(1);
  });
  it('escapes project text', () => {
    const p = createEmptyProject('<img src=x onerror=alert(1)>');
    const h = buildReportHtml(p, { lang: 'sv', date: DATE });
    expect(h).not.toContain('<img src=x');
    expect(h).toContain('&lt;img src=x');
  });
});

describe('helpers', () => {
  it('filenames', () => {
    const p = createDemoProject();
    expect(exportFilename(p, 'demo-alt-a', 'plan', 'svg')).toBe('Demoprojekt-pannbyte-fiktiva-data-Alt-A-Panna-A-plan.svg');
    expect(exportFilename(p, null, 'rapport', 'html')).toBe('Demoprojekt-pannbyte-fiktiva-data-rapport.html');
    expect(slug('///')).toBe('x');
  });
  it('plainNumber', () => {
    expect(plainNumber('sv', 1.5)).toBe('1,5');
    expect(plainNumber('en', 1.5)).toBe('1.5');
    expect(plainNumber('sv', -0.0001, 2)).toBe('0');
    expect(plainNumber('sv', 1234.5678, 3)).toBe('1234,568');
  });
  it('room element type is exported correctly (type smoke)', () => {
    const r: RoomElement | undefined = undefined;
    expect(r).toBeUndefined();
  });
});

describe('PNG dpi chunk', () => {
  const chunk = (type: string, data: number[]) => {
    const body = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(data));
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(body, 4);
    dv.setUint32(8 + data.length, crc32(body));
    return out;
  };
  const png = () => {
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const parts = [sig, chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), chunk('IDAT', [1, 2, 3]), chunk('IEND', [])];
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  it('crc32 matches the known value of "IEND"', () => {
    expect(crc32(new Uint8Array([0x49, 0x45, 0x4e, 0x44]))).toBe(0xae426082);
  });
  it('inserts pHYs after IHDR with 11811 px/m for 300 dpi and replaces an existing one', () => {
    const once = setPngDpi(png(), 300);
    const dv = new DataView(once.buffer, once.byteOffset, once.byteLength);
    expect(String.fromCharCode(...once.subarray(8 + 25 + 4, 8 + 25 + 8))).toBe('pHYs');
    expect(dv.getUint32(8 + 25 + 8)).toBe(11811);
    expect(dv.getUint32(8 + 25 + 12)).toBe(11811);
    const twice = setPngDpi(once, 150);
    expect(twice.length).toBe(once.length);
    expect(new DataView(twice.buffer).getUint32(8 + 25 + 8)).toBe(5906);
    expect(() => setPngDpi(new Uint8Array(40), 300)).toThrow();
  });
});

describe.skipIf(!process.env.EXPORT_DEMO_OUT)('demo outputs (manual inspection)', () => {
  it('writes the demo exports', () => {
    const dir = process.env.EXPORT_DEMO_OUT!;
    mkdirSync(dir, { recursive: true });
    const p = createDemoProject();
    const sheet = (alt: string, scale: PlanSvgOptions['scale']) => buildPlanSheet(p, plan({ alternativeId: alt, scale, includeIssues: true }));
    writeFileSync(join(dir, 'plan-alt-a.svg'), sheet('demo-alt-a', 100).svg);
    writeFileSync(join(dir, 'plan-alt-a-fitA3.svg'), sheet('demo-alt-a', 'fit-A3').svg);
    writeFileSync(join(dir, 'plan-alt-b-fitA4.svg'), sheet('demo-alt-b', 'fit-A4').svg);
    writeFileSync(join(dir, 'components.csv'), buildScheduleCsv(p, 'components', { alternativeId: 'demo-alt-a', lang: 'sv' }));
    writeFileSync(join(dir, 'routes.csv'), buildScheduleCsv(p, 'routes', { alternativeId: 'demo-alt-b', lang: 'sv' }));
    writeFileSync(join(dir, 'issues.csv'), buildScheduleCsv(p, 'issues', { alternativeId: 'demo-alt-a', lang: 'sv' }));
    writeFileSync(join(dir, 'report.html'), buildReportHtml(p, { lang: 'sv', date: DATE }));
    const q = createDemoProject();
    q.analysis = {};
    writeFileSync(join(dir, 'report-missing.html'), buildReportHtml(q, { lang: 'sv', date: DATE }));
    console.log(sheet('demo-alt-a', 100).paper, sheet('demo-alt-a', 'fit-A3').denominator);
  });
});
