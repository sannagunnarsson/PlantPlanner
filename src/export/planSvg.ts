/**
 * Standalone plan drawing (SVG in real paper millimetres) generated from the model, never from
 * the live DOM. 1 user unit = 1 mm on paper; world mm are multiplied by 1/denominator.
 * Pure: takes a project + options, returns a string.
 */
import type { ComponentElement, Element, OpeningElement, Project, RoomElement, Vec2, WallElement } from '@/domain/schema';
import { area, boundingBox, centroid, componentFootprint, pointInPolygon, portWorld, rectanglePolygon, wallJointFills, type BBox } from '@/geometry';
import { isElementVisible } from '@/commands/visibility';
import { elementShape, componentSize, dimensionGeom, doorGeom, wallPieces } from '@/render2d/shapes';
import type { Issue, IssueSeverity } from '@/analysis/types';
import { formatNumber, translate } from '@/i18n';
import { C, CATEGORY_HEX, FONT_STACK, NETWORK_HEX } from './colors';
import { alternativeName, esc, forAlternative, isoDate, issuesFor, normaliseAlternative, xmlSafe, type AlternativeRef, type Lang } from './common';

export type PlanScale = 50 | 100 | 200 | 'fit-A3' | 'fit-A4';
export const PLAN_SCALES: readonly PlanScale[] = [50, 100, 200, 'fit-A4', 'fit-A3'];

export interface PlanSvgOptions {
  alternativeId: AlternativeRef;
  scale: PlanScale;
  includeDimensions: boolean;
  includeIssues: boolean;
  lang: Lang;
  /** Defaults to now. */
  date?: Date;
  /** Pre-computed numbered issue list (same order as the report); defaults to analyzeAll. */
  issues?: readonly Issue[];
}

export interface PlanSheet {
  svg: string;
  widthMm: number;
  heightMm: number;
  /** World mm per paper mm (100 = 1:100). */
  denominator: number;
  paper: 'A4' | 'A3' | 'A2' | 'A1' | 'A0' | 'custom';
  /** Number of issue markers drawn on the plan. */
  markerCount: number;
}

export const PAPERS = {
  A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841],
} as const satisfies Record<string, readonly [number, number]>;
type PaperName = keyof typeof PAPERS;

/** Outer margin to the sheet frame, title block height, and padding around the drawing (paper mm). */
export const FRAME_MARGIN_MM = 10;
export const TITLE_BLOCK_MM = 28;
export const DRAWING_PAD_MM = 8;
const FIT_DENOMINATORS = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000];

const MIN_ROUTE_MM = 0.4;
const FONT_NAME = 2.8;
const FONT_SMALL = 2.4;

const n3 = (v: number): string => String(Math.round(v * 1000) / 1000);

interface Tx { k: number; ox: number; oy: number; mid: Vec2 }
const px = (t: Tx, x: number) => t.ox + (x - t.mid.x) * t.k;
const py = (t: Tx, y: number) => t.oy - (y - t.mid.y) * t.k;
const P = (t: Tx, p: Vec2): string => `${n3(px(t, p.x))},${n3(py(t, p.y))}`;
const poly = (t: Tx, pts: readonly Vec2[]): string => pts.map((p) => P(t, p)).join(' ');

interface TextOpts { size?: number; weight?: number; fill?: string; anchor?: 'start' | 'middle' | 'end'; rotate?: number; halo?: boolean }
function text(x: number, y: number, s: string, o: TextOpts = {}): string {
  const size = o.size ?? FONT_NAME;
  const rot = o.rotate ? ` transform="rotate(${n3(o.rotate)} ${n3(x)} ${n3(y)})"` : '';
  const halo = o.halo ? ` stroke="${C.paper}" stroke-width="${n3(size * 0.28)}" stroke-linejoin="round" paint-order="stroke"` : '';
  return `<text x="${n3(x)}" y="${n3(y)}" dy="0.35em" font-size="${n3(size)}"${o.weight ? ` font-weight="${o.weight}"` : ''} fill="${o.fill ?? C.ink}" text-anchor="${o.anchor ?? 'middle'}"${halo}${rot}>${esc(xmlSafe(s))}</text>`;
}
/** Rough text width in mm (IBM Plex Sans averages ~0.56 em per character). */
const textWidth = (s: string, size: number): number => s.length * size * 0.56;
function truncate(s: string, size: number, maxMm: number): string {
  if (textWidth(s, size) <= maxMm) return s;
  const keep = Math.max(1, Math.floor(maxMm / (size * 0.56)) - 1);
  return s.slice(0, keep).trimEnd() + '…';
}

interface Box { x0: number; y0: number; x1: number; y1: number }
/** Placed text boxes (paper mm), so optional labels can skip positions that would overprint others. */
class LabelBook {
  private boxes: Box[] = [];
  free(b: Box): boolean {
    return !this.boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
  }
  add(b: Box): void { this.boxes.push(b); }
}
/** Bounding box of a text (anchor + optional rotation about its anchor point). */
function textBox(x: number, y: number, s: string, size: number, anchor: 'start' | 'middle' | 'end', rotate = 0): Box {
  const w = textWidth(s, size);
  const h = size * 1.15;
  const cx = anchor === 'start' ? x + w / 2 : anchor === 'end' ? x - w / 2 : x;
  const r = (rotate * Math.PI) / 180;
  const ex = (Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * h) / 2;
  const ey = (Math.abs(Math.sin(r)) * w + Math.abs(Math.cos(r)) * h) / 2;
  const ox = anchor === 'middle' ? 0 : cx - x; // rotation is only used with anchor 'middle'
  return { x0: x + ox - ex, y0: y - ey, x1: x + ox + ex, y1: y + ey };
}
/** Draw a text and reserve its box. Optional texts (force = false) return '' when the spot is taken. */
function place(book: LabelBook, x: number, y: number, s: string, o: TextOpts & { force?: boolean }): string {
  const box = textBox(x, y, s, o.size ?? FONT_NAME, o.anchor ?? 'middle', o.rotate ?? 0);
  if (!o.force && !book.free(box)) return '';
  book.add(box);
  return text(x, y, s, o);
}

/** Greedy word wrap into at most `maxLines` lines; the last line is truncated with an ellipsis. */
function wrapLines(s: string, size: number, maxMm: number, maxLines: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size) <= maxMm || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const rest = lines.slice(maxLines - 1).join(' ');
    return [...lines.slice(0, maxLines - 1), truncate(rest, size, maxMm)];
  }
  return lines.map((l) => truncate(l, size, maxMm));
}

const SEVERITY_HEX: Record<IssueSeverity, string> = { collision: C.danger, warning: C.warn, 'missing-info': C.info, unverified: C.ink3 };
const ROOM_FILL: Record<RoomElement['roomKind'], { color: string; opacity: number }> = {
  room: { color: C.accent, opacity: 0.07 },
  storage: { color: C.fuel, opacity: 0.1 },
  culvert: { color: C.ink3, opacity: 0.1 },
  shaft: { color: C.ink3, opacity: 0.18 },
  outdoor: { color: C.ok, opacity: 0.07 },
};
const FLOW_ARROW = new Set(['water-supply', 'fuel', 'flue-gas']);

interface PhaseLook { stroke: string; dash?: string; fillK: number }
const phaseLook = (phase: Element['phase'], base: string, accentForProposed = true): PhaseLook =>
  phase === 'demolish' ? { stroke: C.danger, dash: '1.6 1', fillK: 0.3 }
    : phase === 'proposed' ? { stroke: accentForProposed ? C.accent : base, fillK: 1.2 }
      : { stroke: base, fillK: 1 };
const dashAttr = (d?: string) => (d ? ` stroke-dasharray="${d}"` : '');

/** World extents of everything that is drawn (plus door swings). */
function drawingExtents(project: Project, visible: Element[], includeDimensions: boolean): BBox {
  const boxes: BBox[] = [];
  for (const el of visible) {
    if (el.type === 'reference-image' || el.type === 'opening') continue;
    if (el.type === 'dimension' && !includeDimensions) continue;
    const b = elementShape(el, project)?.bbox;
    if (b) boxes.push(b);
  }
  for (const el of visible) {
    if (el.type !== 'opening') continue;
    const host = project.elements[el.hostWallId];
    if (host?.type !== 'wall') continue;
    const g = doorGeom(el, host);
    if (g) boxes.push(boundingBox([g.hinge, g.openEnd, g.closedEnd]));
  }
  if (boxes.length === 0) return { minX: 0, minY: 0, maxX: 10000, maxY: 6000 };
  return {
    minX: Math.min(...boxes.map((b) => b.minX)), minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)), maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

interface Layout { widthMm: number; heightMm: number; denominator: number; paper: PlanSheet['paper'] }

/** Decide paper size and scale. Fixed scales choose the smallest ISO landscape sheet that fits. */
export function planLayout(extentW: number, extentH: number, scale: PlanScale): Layout {
  const w = Math.max(extentW, 1);
  const h = Math.max(extentH, 1);
  const chrome = 2 * FRAME_MARGIN_MM + 2 * DRAWING_PAD_MM;
  const fits = (d: number, [W, H]: readonly [number, number]) =>
    w / d <= W - chrome && h / d <= H - chrome - TITLE_BLOCK_MM;
  if (scale === 'fit-A3' || scale === 'fit-A4') {
    const paper: PaperName = scale === 'fit-A3' ? 'A3' : 'A4';
    const d = FIT_DENOMINATORS.find((x) => fits(x, PAPERS[paper])) ?? Math.ceil(Math.max(w / (PAPERS[paper][0] - chrome), h / (PAPERS[paper][1] - chrome - TITLE_BLOCK_MM)) / 100) * 100;
    return { widthMm: PAPERS[paper][0], heightMm: PAPERS[paper][1], denominator: d, paper };
  }
  for (const name of Object.keys(PAPERS) as PaperName[]) {
    if (fits(scale, PAPERS[name])) return { widthMm: PAPERS[name][0], heightMm: PAPERS[name][1], denominator: scale, paper: name };
  }
  return {
    widthMm: Math.ceil(w / scale + chrome), heightMm: Math.ceil(h / scale + chrome + TITLE_BLOCK_MM),
    denominator: scale, paper: 'custom',
  };
}

export function buildPlanSvg(project: Project, opts: PlanSvgOptions): string {
  return buildPlanSheet(project, opts).svg;
}

export function buildPlanSheet(project: Project, opts: PlanSvgOptions): PlanSheet {
  const { lang } = opts;
  const tr = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const altId = normaliseAlternative(project, opts.alternativeId);
  const doc = forAlternative(project, altId);
  const visible = Object.values(doc.elements).filter((el) => isElementVisible(doc, el));
  const ext = drawingExtents(doc, visible, opts.includeDimensions);
  const layout = planLayout(ext.maxX - ext.minX, ext.maxY - ext.minY, opts.scale);
  const k = 1 / layout.denominator;
  const W = layout.widthMm;
  const H = layout.heightMm;
  const M = FRAME_MARGIN_MM;
  const areaW = W - 2 * M;
  const areaH = H - 2 * M - TITLE_BLOCK_MM;
  const t: Tx = { k, ox: M + areaW / 2, oy: M + areaH / 2, mid: { x: (ext.minX + ext.maxX) / 2, y: (ext.minY + ext.maxY) / 2 } };

  const byType = <T extends Element['type']>(type: T) => visible.filter((e): e is Extract<Element, { type: T }> => e.type === type);
  const rooms = byType('room');
  const walls = byType('wall');
  const openings = byType('opening');
  const obstacles = byType('obstacle');
  const components = byType('component');
  const routes = byType('route');
  const dimensions = byType('dimension');

  const connected = new Map<string, Set<string>>();
  for (const r of routes) {
    for (const ref of [r.fromPort, r.toPort]) {
      if (!ref) continue;
      (connected.get(ref.elementId) ?? connected.set(ref.elementId, new Set()).get(ref.elementId)!).add(ref.portId);
    }
  }

  const phasesUsed = new Set<Element['phase']>();
  const out: string[] = [];

  // ---- rooms
  for (const room of rooms) {
    phasesUsed.add(room.phase);
    const f = ROOM_FILL[room.roomKind];
    const ps = phaseLook(room.phase, C.ink3, false);
    const d = 'M' + room.outline.map((p) => P(t, p).replace(',', ' ')).join('L') + 'Z';
    out.push(`<path d="${d}" fill="${f.color}" fill-opacity="${n3(f.opacity * ps.fillK)}"/>`);
    if (room.roomKind === 'culvert') out.push(`<path d="${d}" fill="url(#pp-hatch)"/>`);
    out.push(`<path d="${d}" fill="none" stroke="${room.phase === 'existing' ? C.ink3 : ps.stroke}" stroke-width="0.18"${dashAttr(room.roomKind === 'culvert' ? '1.6 1' : ps.dash)}/>`);
  }

  // ---- walls
  const openingsByWall = new Map<string, OpeningElement[]>();
  for (const o of openings) (openingsByWall.get(o.hostWallId) ?? openingsByWall.set(o.hostWallId, []).get(o.hostWallId)!).push(o);
  for (const wall of walls) {
    phasesUsed.add(wall.phase);
    const ps = phaseLook(wall.phase, C.building);
    const demolish = wall.phase === 'demolish';
    for (const piece of wallPieces(wall, openingsByWall.get(wall.id) ?? [])) {
      out.push(`<polygon points="${poly(t, piece)}" fill="${demolish ? C.danger : ps.stroke}" fill-opacity="${demolish ? 0.18 : 1}" stroke="${ps.stroke}" stroke-width="0.12"${dashAttr(ps.dash)}/>`);
    }
  }
  for (const phase of ['existing', 'proposed'] as const) {
    for (const j of wallJointFills(walls.filter((w) => w.phase === phase))) {
      out.push(`<polygon points="${poly(t, j.polygon)}" fill="${phaseLook(phase, C.building).stroke}"/>`);
    }
  }
  for (const o of openings) {
    const host = doc.elements[o.hostWallId];
    if (host?.type !== 'wall') continue;
    out.push(openingSvg(t, o, host));
  }

  // ---- obstacles
  for (const o of obstacles) {
    phasesUsed.add(o.phase);
    const ps = phaseLook(o.phase, C.building);
    const column = o.obstacleKind === 'column';
    const ring = rectanglePolygon(o.position, o.widthMm, o.depthMm, o.rotationDeg);
    out.push(`<polygon points="${poly(t, ring)}" fill="${column ? ps.stroke : C.ink3}" fill-opacity="${column ? (o.phase === 'demolish' ? 0.2 : 0.85) : 0.1}" stroke="${ps.stroke}" stroke-width="0.25"${dashAttr(ps.dash)}/>`);
    if (!column) {
      out.push(`<path d="M${P(t, ring[0]!).replace(',', ' ')}L${P(t, ring[2]!).replace(',', ' ')}M${P(t, ring[1]!).replace(',', ' ')}L${P(t, ring[3]!).replace(',', ' ')}" stroke="${ps.stroke}" stroke-width="0.15" fill="none"${dashAttr(ps.dash)}/>`);
    }
  }

  // ---- components (footprint + ports; labels are added last so routes do not cover them)
  const labels: string[] = [];
  const book = new LabelBook();
  const routeLabelJobs: Array<() => string> = [];
  for (const c of components) {
    phasesUsed.add(c.phase);
    out.push(componentSvg(doc, t, c, connected.get(c.id) ?? new Set(), labels, book));
  }
  // ---- routes
  const usedNetworks = new Set<string>();
  for (const r of routes) {
    phasesUsed.add(r.phase);
    usedNetworks.add(r.network);
    out.push(routeSvg(t, r, routeLabelJobs, book));
  }
  // ---- dimensions
  if (opts.includeDimensions) for (const d of dimensions) out.push(dimensionSvg(lang, t, d.a, d.b, d.offsetMm, book));
  // Labels by priority: component names (placed above), dimension values, route names (skipped when
  // they would overprint), then room names/areas at the first free spot inside the room.
  out.push(...labels);
  for (const job of routeLabelJobs) out.push(job());
  for (const room of rooms) out.push(roomLabel(lang, t, room, book));

  // ---- issue markers
  let markerCount = 0;
  const markerSeverities = new Set<IssueSeverity>();
  if (opts.includeIssues) {
    const issues = opts.issues ?? issuesFor(project, altId);
    issues.forEach((issue, i) => {
      if (!issue.at) return;
      markerCount++;
      markerSeverities.add(issue.severity);
      // Keep the marker next to its location, nudged away from labels that it would cover.
      let x = px(t, issue.at.x);
      let y = py(t, issue.at.y);
      const x0 = x;
      const y0 = y;
      for (const [dx, dy] of [[0, 0], [5, -5], [-5, -5], [5, 5], [-5, 5], [9, 0], [-9, 0], [0, -8]] as const) {
        const b = { x0: x0 + dx - 2.4, y0: y0 + dy - 2.4, x1: x0 + dx + 2.4, y1: y0 + dy + 2.4 };
        if (book.free(b)) { x = x0 + dx; y = y0 + dy; book.add(b); break; }
      }
      out.push(`<circle cx="${n3(x)}" cy="${n3(y)}" r="2.2" fill="${SEVERITY_HEX[issue.severity]}" stroke="${C.paper}" stroke-width="0.3"/>`);
      out.push(text(x, y, String(i + 1), { size: 2.3, weight: 600, fill: C.paper }));
    });
  }

  // ---- title block
  const legend: LegendItem[] = [];
  for (const nw of ['fuel', 'water-supply', 'water-return', 'ventilation', 'flue-gas', 'electrical', 'custom'] as const) {
    if (usedNetworks.has(nw)) legend.push({ kind: 'line', color: NETWORK_HEX[nw], label: tr(`shell.network.${nw}`) });
  }
  for (const ph of ['existing', 'proposed', 'demolish'] as const) {
    if (!phasesUsed.has(ph)) continue;
    legend.push({
      kind: 'box', color: ph === 'proposed' ? C.accent : ph === 'demolish' ? C.danger : C.building,
      dash: ph === 'demolish' ? '1.6 1' : undefined, label: tr(`shell.phase.${ph}`),
    });
  }
  for (const s of ['collision', 'warning', 'missing-info', 'unverified'] as const) {
    if (markerSeverities.has(s)) legend.push({ kind: 'dot', color: SEVERITY_HEX[s], label: tr(`route.props.sev.${s}`) });
  }

  const date = isoDate(opts.date ?? new Date());
  const titleBlock = renderTitleBlock({
    lang, W, H, M, project, altName: alternativeName(project, altId, lang), date, denominator: layout.denominator,
    paper: layout.paper, legend, k,
  });

  const title = `${project.name} – ${alternativeName(project, altId, lang)} – 1:${layout.denominator}`;
  const svg = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT_STACK)}">`,
    `<title>${esc(xmlSafe(title))}</title>`,
    `<desc>${esc(tr('exp.sheet.desc', { scale: `1:${layout.denominator}` }))}</desc>`,
    `<defs><pattern id="pp-hatch" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.6" stroke="${C.ink3}" stroke-width="0.12"/></pattern></defs>`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="${C.paper}"/>`,
    `<g id="plan" stroke-linejoin="round" stroke-linecap="round">`,
    ...out,
    `</g>`,
    titleBlock,
    `</svg>`,
  ].join('\n');
  return { svg, widthMm: W, heightMm: H, denominator: layout.denominator, paper: layout.paper, markerCount };
}

// ------------------------------------------------------------------ element renderers

function openingSvg(t: Tx, o: OpeningElement, host: WallElement): string {
  const dx = host.end.x - host.start.x;
  const dy = host.end.y - host.start.y;
  const L = Math.hypot(dx, dy);
  if (L === 0) return '';
  const d = { x: dx / L, y: dy / L };
  const nrm = { x: -d.y, y: d.x };
  const h = host.thicknessMm / 2;
  const c = { x: host.start.x + d.x * o.offsetAlongMm, y: host.start.y + d.y * o.offsetAlongMm };
  const a = { x: c.x - (d.x * o.widthMm) / 2, y: c.y - (d.y * o.widthMm) / 2 };
  const b = { x: c.x + (d.x * o.widthMm) / 2, y: c.y + (d.y * o.widthMm) / 2 };
  const off = (p: Vec2, kk: number): Vec2 => ({ x: p.x + nrm.x * kk, y: p.y + nrm.y * kk });
  const ink = o.phase === 'demolish' ? C.danger : o.phase === 'proposed' ? C.accent : C.building;
  const dash = o.phase === 'demolish' ? ' stroke-dasharray="1.6 1"' : '';
  const line = (p: Vec2, q: Vec2, w: number, extra = dash) =>
    `<line x1="${n3(px(t, p.x))}" y1="${n3(py(t, p.y))}" x2="${n3(px(t, q.x))}" y2="${n3(py(t, q.y))}" stroke="${ink}" stroke-width="${w}"${extra}/>`;
  const parts = [line(off(a, -h), off(a, h), 0.2), line(off(b, -h), off(b, h), 0.2)];
  if (o.openingKind === 'window') {
    for (const kk of [-h, -h / 3, h / 3, h]) parts.push(line(off(a, kk), off(b, kk), Math.abs(kk) === h ? 0.2 : 0.12));
  } else if (o.openingKind === 'door') {
    const g = doorGeom(o, host);
    if (g) {
      parts.push(line(g.hinge, g.openEnd, 0.3));
      // Paper space is Y-down, so the world sweep flag is mirrored.
      parts.push(`<path d="M${n3(px(t, g.closedEnd.x))} ${n3(py(t, g.closedEnd.y))}A${n3(g.radius * t.k)} ${n3(g.radius * t.k)} 0 0 ${g.sweep === 1 ? 0 : 1} ${n3(px(t, g.openEnd.x))} ${n3(py(t, g.openEnd.y))}" fill="none" stroke="${ink}" stroke-width="0.15"${dash}/>`);
    } else parts.push(line(a, b, 0.15));
  } else {
    parts.push(line(a, b, 0.12, ' stroke-dasharray="1 0.8"'));
  }
  return `<g>${parts.join('')}</g>`;
}

function componentSvg(doc: Project, t: Tx, el: ComponentElement, connectedPorts: Set<string>, labels: string[], book: LabelBook): string {
  const def = doc.componentDefinitions[el.definitionId];
  const sz = componentSize(def, el);
  const color = def ? CATEGORY_HEX[def.category] : C.danger;
  const ps = phaseLook(el.phase, color, false);
  const parts: string[] = [];
  const fillOp = n3(0.1 * ps.fillK);
  const dash = dashAttr(ps.dash ?? (def ? undefined : '1.6 1'));
  const fp = componentFootprint(el, sz);
  if (def?.shape === 'cylinder') {
    parts.push(`<ellipse cx="${n3(px(t, el.position.x))}" cy="${n3(py(t, el.position.y))}" rx="${n3((sz.widthMm / 2) * t.k)}" ry="${n3((sz.depthMm / 2) * t.k)}" transform="rotate(${n3(-el.rotationDeg)} ${n3(px(t, el.position.x))} ${n3(py(t, el.position.y))})" fill="${color}" fill-opacity="${fillOp}" stroke="${ps.stroke}" stroke-width="0.35"${dash}/>`);
  } else {
    parts.push(`<polygon points="${poly(t, fp)}" fill="${color}" fill-opacity="${fillOp}" stroke="${ps.stroke}" stroke-width="0.35"${dash}/>`);
  }
  for (const p of def?.ports ?? []) {
    const pw = portWorld(el, def, p);
    const c = NETWORK_HEX[p.network];
    const x = px(t, pw.position.x);
    const y = py(t, pw.position.y);
    const dl = Math.hypot(pw.direction.x, pw.direction.y);
    if (dl > 1e-6) parts.push(`<line x1="${n3(x)}" y1="${n3(y)}" x2="${n3(x + (pw.direction.x / dl) * 2.8)}" y2="${n3(y - (pw.direction.y / dl) * 2.8)}" stroke="${c}" stroke-width="0.3"/>`);
    parts.push(`<circle cx="${n3(x)}" cy="${n3(y)}" r="0.9" fill="${connectedPorts.has(p.id) ? c : C.paper}" stroke="${c}" stroke-width="0.3"/>`);
  }
  // Label: inside the footprint when it fits, otherwise just above it.
  const bb = boundingBox(fp);
  const label = el.name || def?.name || doc.componentDefinitions[el.definitionId]?.name || el.id;
  const wMm = (bb.maxX - bb.minX) * t.k;
  const cx = px(t, el.position.x);
  if (textWidth(label, FONT_NAME) <= wMm - 1) labels.push(place(book, cx, py(t, el.position.y), label, { weight: 500, halo: true, force: true }));
  else labels.push(place(book, cx, py(t, bb.maxY) - 2, label, { weight: 500, halo: true, force: true }));
  return `<g>${parts.join('')}</g>`;
}

function routeSvg(t: Tx, r: Extract<Element, { type: 'route' }>, labelJobs: Array<() => string>, book: LabelBook): string {
  const color = NETWORK_HEX[r.network];
  const ps = phaseLook(r.phase, color, false);
  const stroke = r.phase === 'demolish' ? ps.stroke : color;
  const pl = r.points;
  const pts = pl.map((p) => P(t, p)).join(' ');
  const parts: string[] = [
    // Pipe/duct body: width = diameter at plan scale (never thinner than a hairline).
    `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-opacity="0.28" stroke-width="${n3(Math.max(r.diameterMm * t.k, MIN_ROUTE_MM))}"/>`,
    `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${r.phase === 'proposed' ? 0.3 : 0.22}"${dashAttr(ps.dash)}/>`,
  ];
  const samePlan = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;
  for (let i = 0; i + 1 < pl.length; i++) {
    const a = pl[i]!;
    const b = pl[i + 1]!;
    const x = px(t, a.x);
    const y = py(t, a.y);
    if (samePlan(a, b) && Math.abs(b.z - a.z) > 0.5) {
      const down = b.z < a.z;
      parts.push(`<circle cx="${n3(x)}" cy="${n3(y)}" r="1.5" fill="${C.paper}" stroke="${stroke}" stroke-width="0.3"/>`);
      parts.push(down
        ? `<path d="M${n3(x - 0.7)} ${n3(y - 0.7)}L${n3(x + 0.7)} ${n3(y + 0.7)}M${n3(x + 0.7)} ${n3(y - 0.7)}L${n3(x - 0.7)} ${n3(y + 0.7)}" stroke="${stroke}" stroke-width="0.25" fill="none"/>`
        : `<circle cx="${n3(x)}" cy="${n3(y)}" r="0.5" fill="${stroke}"/>`);
    }
  }
  // Flow arrows on segments that are long enough on paper.
  if (FLOW_ARROW.has(r.network)) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i]!;
      const b = pl[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y) * t.k;
      if (len < 14) continue;
      const mx = px(t, (a.x + b.x) / 2);
      const my = py(t, (a.y + b.y) / 2);
      const ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
      parts.push(`<path transform="translate(${n3(mx)} ${n3(my)}) rotate(${n3(ang)})" d="M1.6 0L-1.3 1.1L-1.3 -1.1Z" fill="${stroke}" stroke="${C.paper}" stroke-width="0.15"/>`);
    }
  }
  // Name along the longest segment, when it fits.
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i + 1 < pl.length; i++) {
    const len = Math.hypot(pl[i + 1]!.x - pl[i]!.x, pl[i + 1]!.y - pl[i]!.y);
    if (len > bestLen) { bestLen = len; best = i; }
  }
  const name = r.name || '';
  if (best >= 0 && name && textWidth(name, FONT_SMALL) + 2 <= bestLen * t.k) {
    const a = pl[best]!;
    const b = pl[best + 1]!;
    let ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    else if (ang <= -90) ang += 180;
    const rad = (ang * Math.PI) / 180;
    const off = Math.max(r.diameterMm * t.k, MIN_ROUTE_MM) / 2 + 1.5;
    // Offset perpendicular to the segment on its "up" side.
    const lx = px(t, (a.x + b.x) / 2) + Math.sin(rad) * off;
    const ly = py(t, (a.y + b.y) / 2) - Math.cos(rad) * off;
    labelJobs.push(() => place(book, lx, ly, name, { size: FONT_SMALL, fill: C.ink2, rotate: ang, halo: true }));
  }
  // Free end markers
  for (const [p, port] of [[pl[0], r.fromPort], [pl[pl.length - 1], r.toPort]] as const) {
    if (p && !port) parts.push(`<rect x="${n3(px(t, p.x) - 0.9)}" y="${n3(py(t, p.y) - 0.9)}" width="1.8" height="1.8" fill="${C.paper}" stroke="${stroke}" stroke-width="0.25"/>`);
  }
  return `<g>${parts.join('')}</g>`;
}

function dimensionSvg(lang: Lang, t: Tx, a: Vec2, b: Vec2, offsetMm: number, book: LabelBook): string {
  const g = dimensionGeom({ a, b, offsetMm });
  if (g.length === 0) return '';
  const sgn = Math.sign(offsetMm) || 1;
  const GAP = 100;
  const OVER = 150;
  const ext = (p: Vec2, p2: Vec2) => [
    { x: p.x + g.n.x * sgn * GAP, y: p.y + g.n.y * sgn * GAP },
    { x: p2.x + g.n.x * sgn * OVER, y: p2.y + g.n.y * sgn * OVER },
  ] as const;
  const [e1a, e1b] = ext(a, g.a2);
  const [e2a, e2b] = ext(b, g.b2);
  const ln = (p: Vec2, q: Vec2) => `<line x1="${n3(px(t, p.x))}" y1="${n3(py(t, p.y))}" x2="${n3(px(t, q.x))}" y2="${n3(py(t, q.y))}"/>`;
  const tick = (p: Vec2) => {
    const x = px(t, p.x);
    const y = py(t, p.y);
    return `<line x1="${n3(x - 0.8)}" y1="${n3(y + 0.8)}" x2="${n3(x + 0.8)}" y2="${n3(y - 0.8)}" stroke-width="0.3"/>`;
  };
  let ang = (Math.atan2(-(g.b2.y - g.a2.y), g.b2.x - g.a2.x) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  else if (ang <= -90) ang += 180;
  const rad = (ang * Math.PI) / 180;
  const mx = px(t, (g.a2.x + g.b2.x) / 2) + Math.sin(rad) * 2;
  const my = py(t, (g.a2.y + g.b2.y) / 2) - Math.cos(rad) * 2;
  return `<g stroke="${C.ink2}" stroke-width="0.15" fill="none">${ln(e1a, e1b)}${ln(e2a, e2b)}${ln(g.a2, g.b2)}${tick(g.a2)}${tick(g.b2)}</g>`
    + place(book, mx, my, formatNumber(lang, g.length, 0), { size: 2.6, rotate: ang, halo: true, force: true });
}

function roomLabel(lang: Lang, t: Tx, room: RoomElement, book: LabelBook): string {
  const bb = boundingBox(room.outline);
  const m2 = `${formatNumber(lang, area(room.outline) / 1e6, 1)} m²`;
  const name = room.name;
  const w = Math.max(textWidth(name, FONT_NAME), textWidth(m2, FONT_SMALL));
  const h = name ? 7 : 3.4;
  if (w + 3 > (bb.maxX - bb.minX) * t.k) return '';
  const paper = room.outline.map((p) => ({ x: px(t, p.x), y: py(t, p.y) }));
  const pb = boundingBox(paper);
  const draw = (x0: number, y0: number): string => {
    const parts: string[] = [];
    if (name) parts.push(text(x0, y0 + 1.5, name, { anchor: 'start', weight: 500, fill: C.ink2, halo: true }));
    parts.push(text(x0, y0 + (name ? 5.2 : 1.5), m2, { anchor: 'start', size: FONT_SMALL, fill: C.ink3, halo: true }));
    book.add({ x0, y0, x1: x0 + w, y1: y0 + h });
    return parts.join('');
  };
  // Scan the room top-to-bottom, left-to-right for the first free block that lies fully inside it.
  const STEP = 2;
  for (let y = pb.minY + 1.2; y + h <= pb.maxY - 1; y += STEP) {
    for (let x = pb.minX + 1.5; x + w <= pb.maxX - 1; x += STEP) {
      const box = { x0: x, y0: y, x1: x + w, y1: y + h };
      if (!book.free(box)) continue;
      const corners = [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }];
      if (corners.every((c) => pointInPolygon(c, paper))) return draw(x, y);
    }
  }
  // No free spot: keep the label at the room centre rather than dropping the name.
  const c = centroid(paper);
  return draw(c.x - w / 2, c.y - h / 2);
}

// ------------------------------------------------------------------ title block

interface LegendItem { kind: 'line' | 'box' | 'dot'; color: string; dash?: string; label: string }

/** Scale bar length (world mm) whose paper length is the largest "nice" value up to ~50 mm. */
export function scaleBarLengthMm(denominator: number): number {
  const nice = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  let best = nice[0]!;
  for (const n of nice) if (n / denominator <= 50) best = n;
  return best;
}

function renderTitleBlock(a: {
  lang: Lang; W: number; H: number; M: number; project: Project; altName: string; date: string; denominator: number;
  paper: string; legend: LegendItem[]; k: number;
}): string {
  const { lang, W, H, M, project } = a;
  const tr = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const x0 = M;
  const w = W - 2 * M;
  const y0 = H - M - TITLE_BLOCK_MM;
  const parts: string[] = [];
  parts.push(`<rect x="${M}" y="${M}" width="${w}" height="${H - 2 * M}" fill="none" stroke="${C.ink}" stroke-width="0.35"/>`);
  parts.push(`<line x1="${x0}" y1="${y0}" x2="${x0 + w}" y2="${y0}" stroke="${C.ink}" stroke-width="0.35"/>`);
  // columns: info | scale | legend | notes
  const c1 = x0;
  const c2 = x0 + Math.round(w * 0.3);
  const c3 = x0 + Math.round(w * 0.5);
  const c4 = x0 + Math.round(w * 0.78);
  for (const cx of [c2, c3, c4]) parts.push(`<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${H - M}" stroke="${C.ruleStrong}" stroke-width="0.2"/>`);
  const label = (x: number, y: number, s: string) => text(x, y, s, { size: 1.9, fill: C.ink3, anchor: 'start' });

  // info column
  const iw = c2 - c1 - 6;
  parts.push(label(c1 + 3, y0 + 3.2, tr('exp.sheet.project')));
  wrapLines(project.name, 3.4, iw, 2).forEach((line, i) => parts.push(text(c1 + 3, y0 + 7 + i * 4, line, { size: 3.4, weight: 600, anchor: 'start' })));
  parts.push(label(c1 + 3, y0 + 15.6, tr('exp.sheet.alternative')));
  parts.push(text(c1 + 3, y0 + 19.2, truncate(a.altName, 3, iw), { size: 3, weight: 500, anchor: 'start' }));
  parts.push(label(c1 + 3, y0 + 24.6, tr('exp.sheet.date')));
  parts.push(text(c1 + 13, y0 + 24.6, a.date, { size: 3, anchor: 'start' }));

  // scale column
  parts.push(label(c2 + 3, y0 + 3.2, tr('exp.sheet.scale')));
  parts.push(text(c2 + 3, y0 + 8, `1:${a.denominator}`, { size: 5, weight: 600, anchor: 'start' }));
  parts.push(text(c2 + 3, y0 + 12.6, tr('exp.sheet.paper', { paper: a.paper === 'custom' ? tr('exp.sheet.custom') : a.paper }), { size: 2.4, fill: C.ink2, anchor: 'start' }));
  // scale bar: 4 equal segments
  const barMm = scaleBarLengthMm(a.denominator);
  const barPaper = barMm * a.k;
  const bx = c2 + 3;
  const by = y0 + 19;
  const seg = barPaper / 4;
  for (let i = 0; i < 4; i++) {
    parts.push(`<rect x="${n3(bx + i * seg)}" y="${by}" width="${n3(seg)}" height="1.6" fill="${i % 2 === 0 ? C.ink : C.paper}" stroke="${C.ink}" stroke-width="0.2"/>`);
  }
  const mLabel = (mm: number) => `${formatNumber(lang, mm / 1000, mm % 1000 === 0 ? 0 : 1)}${mm === barMm ? ' m' : ''}`;
  parts.push(text(bx, by + 4.2, '0', { size: 2.2 }));
  parts.push(text(bx + barPaper / 2, by + 4.2, mLabel(barMm / 2), { size: 2.2 }));
  parts.push(text(bx + barPaper, by + 4.2, mLabel(barMm), { size: 2.2 }));

  // legend column
  parts.push(label(c3 + 3, y0 + 3.2, tr('exp.sheet.legend')));
  const colW = (c4 - c3 - 6) / 2;
  a.legend.slice(0, 14).forEach((it, i) => {
    const col = Math.floor(i / 7);
    const row = i % 7;
    const lx = c3 + 3 + col * colW;
    const ly = y0 + 7.4 + row * 3.1;
    const sw = (() => {
      if (it.kind === 'line') return `<line x1="${lx}" y1="${ly}" x2="${lx + 5}" y2="${ly}" stroke="${it.color}" stroke-width="0.6"/>`;
      if (it.kind === 'dot') return `<circle cx="${lx + 2.5}" cy="${ly}" r="1.1" fill="${it.color}"/>`;
      return `<line x1="${lx}" y1="${ly}" x2="${lx + 5}" y2="${ly}" stroke="${it.color}" stroke-width="0.5"${dashAttr(it.dash)}/>`;
    })();
    parts.push(sw + text(lx + 6.5, ly, truncate(it.label, 2.3, colW - 8), { size: 2.3, anchor: 'start' }));
  });

  // notes column
  const nx = c4 + 3;
  let ny = y0 + 5;
  if (project.isDemo) {
    parts.push(text(nx, ny, truncate(tr('exp.sheet.demo'), 3.2, x0 + w - nx - 3), { size: 3.2, weight: 600, fill: C.danger, anchor: 'start' }));
    ny += 5.2;
  }
  parts.push(text(nx, ny, truncate(tr('exp.sheet.notForConstruction'), 3.2, x0 + w - nx - 3), { size: 3.2, weight: 600, anchor: 'start' }));
  ny += 5.2;
  parts.push(text(nx, ny, truncate(tr('exp.sheet.estimateNote'), 2.2, x0 + w - nx - 3), { size: 2.2, fill: C.ink2, anchor: 'start' }));
  return `<g id="title-block">${parts.join('')}</g>`;
}
