/**
 * Command factories for CAD modify operations (rotate, copy, mirror, offset, trim/extend,
 * align/distribute, resize, group). Every factory returns ONE undoable Command; locked
 * elements and elements on locked layers are skipped. All geometry comes from src/geometry.
 *
 * Openings are parametric on their host wall, so they never move on their own: they follow
 * the wall (and are copied / mirrored together with it).
 */
import { current, isDraft } from 'immer';
import type { Command } from '@/store/projectStore';
import type { Element, Id, OpeningElement, Project, Vec2, WallElement } from '@/domain/schema';
import {
  add, boundingBox, componentFootprint, dist, ensureCCW, extendToBoundary, imageToWorld, isSelfIntersecting, len,
  normalizeAngleDeg, offsetPolygon, perp, rectanglePolygon, rotate, roundMm, roundVec, scale, signedArea, trimAtCutter,
  validateOpeningOnWall, wallDirection, wallOutline, EPS, type BBox,
} from '@/geometry';
import { isEditable, newId } from './elements';
import { isElementVisible } from './visibility';
import { reattachRoutes } from '@/networks/follow';

type Doc = Project;

const plain = <T>(x: T): T => (isDraft(x) ? (current(x as never) as T) : x);
const clone = <T>(x: T): T => structuredClone(plain(x));
/** Reflect p across the infinite line through a and b. */
export function reflectPoint(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS) return { x: p.x, y: p.y };
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  const fx = a.x + t * dx;
  const fy = a.y + t * dy;
  return { x: 2 * fx - p.x, y: 2 * fy - p.y };
}

const uniq = (ids: readonly Id[]): Id[] => Array.from(new Set(ids));

// ------------------------------------------------------------------ element transforms (in place)

/** Apply `f` to every plan point of the element (not openings, which follow their host). */
function mapPoints(el: Element, f: (p: Vec2) => Vec2): void {
  const set = (p: Vec2) => {
    const q = f(p);
    p.x = roundMm(q.x);
    p.y = roundMm(q.y);
  };
  switch (el.type) {
    case 'room':
      el.outline.forEach(set);
      el.storage?.outputs.forEach((o) => set(o.position));
      break;
    case 'wall':
      set(el.start);
      set(el.end);
      break;
    case 'dimension':
      set(el.a);
      set(el.b);
      break;
    case 'route':
      el.points.forEach(set);
      break;
    case 'obstacle':
    case 'component':
    case 'reference-image':
      set(el.position);
      break;
    case 'opening':
      break;
  }
}

function rotateInPlace(el: Element, pivot: Vec2, deg: number): void {
  mapPoints(el, (p) => rotate(p, deg, pivot));
  if (el.type === 'room') {
    for (const o of el.storage?.outputs ?? []) {
      const v = rotate({ x: o.direction.x, y: o.direction.y }, deg);
      o.direction.x = v.x;
      o.direction.y = v.y;
    }
  }
  if (el.type === 'obstacle' || el.type === 'component' || el.type === 'reference-image') {
    el.rotationDeg = normalizeAngleDeg(el.rotationDeg + deg);
  }
}

/** Swing side flips when the host wall is reflected (hinge stays at the wall start side). */
const FLIP_SWING: Record<OpeningElement['swing'], OpeningElement['swing']> = {
  none: 'none',
  'left-in': 'left-out',
  'left-out': 'left-in',
  'right-in': 'right-out',
  'right-out': 'right-in',
};

/** True if mirroring supports this element (reference images are raster and cannot be mirrored). */
export const canMirror = (el: Element): boolean => el.type !== 'reference-image' && el.type !== 'opening';

function mirrorInPlace(el: Element, a: Vec2, b: Vec2): void {
  const axisDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  mapPoints(el, (p) => reflectPoint(p, a, b));
  switch (el.type) {
    case 'room': {
      el.outline = ensureCCW(el.outline);
      const c = Math.cos(2 * (axisDeg * Math.PI) / 180);
      const sn = Math.sin(2 * (axisDeg * Math.PI) / 180);
      for (const o of el.storage?.outputs ?? []) {
        const { x, y } = o.direction;
        o.direction.x = c * x + sn * y;
        o.direction.y = sn * x - c * y;
      }
      break;
    }
    case 'dimension':
      el.offsetMm = -el.offsetMm;
      break;
    case 'obstacle':
      el.rotationDeg = normalizeAngleDeg(2 * axisDeg - el.rotationDeg);
      break;
    case 'component':
      // L' = Refl(axis) · R(r) · M^m  =  R(2φ − r + 180) · M^(1−m)
      el.rotationDeg = normalizeAngleDeg(2 * axisDeg - el.rotationDeg + 180);
      el.mirrored = !el.mirrored;
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------ bounds

/** World bounding box of an element (walls include thickness, components their footprint). */
export function elementWorldBounds(doc: Pick<Doc, 'componentDefinitions' | 'assets'>, el: Element): BBox | null {
  switch (el.type) {
    case 'room':
      return boundingBox(el.outline);
    case 'wall': {
      const o = wallOutline(el);
      return boundingBox(o.length ? o : [el.start, el.end]);
    }
    case 'dimension':
      return boundingBox([el.a, el.b]);
    case 'route':
      return boundingBox(el.points.map((p) => ({ x: p.x, y: p.y })));
    case 'obstacle':
      return boundingBox(rectanglePolygon(el.position, el.widthMm, el.depthMm, el.rotationDeg));
    case 'component': {
      const def = doc.componentDefinitions[el.definitionId];
      return boundingBox(def ? componentFootprint(el, def) : [el.position]);
    }
    case 'reference-image': {
      const asset = doc.assets[el.assetId];
      const w = asset?.widthPx ?? 1000;
      const h = asset?.heightPx ?? 1000;
      const f = { position: el.position, rotationDeg: el.rotationDeg, mmPerPixel: el.mmPerPixel, heightPx: h };
      return boundingBox([{ x: 0, y: h }, { x: w, y: h }, { x: w, y: 0 }, { x: 0, y: 0 }].map((p) => imageToWorld(f, p)));
    }
    case 'opening':
      return null;
  }
}

export const unionBounds = (boxes: BBox[]): BBox | null =>
  boxes.length
    ? {
        minX: Math.min(...boxes.map((b) => b.minX)),
        minY: Math.min(...boxes.map((b) => b.minY)),
        maxX: Math.max(...boxes.map((b) => b.maxX)),
        maxY: Math.max(...boxes.map((b) => b.maxY)),
      }
    : null;

/** Bounding box of the selected elements (null if none has geometry). */
export function selectionBounds(doc: Pick<Doc, 'elements' | 'componentDefinitions' | 'assets'>, ids: readonly Id[]): BBox | null {
  const boxes: BBox[] = [];
  for (const id of ids) {
    const el = doc.elements[id];
    const b = el && elementWorldBounds(doc, el);
    if (b) boxes.push(b);
  }
  return unionBounds(boxes);
}

export const boundsCenter = (b: BBox): Vec2 => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });

// ------------------------------------------------------------------ groups

/** Add every visible member of the groups the given elements belong to. */
export function expandGroups(project: Project, ids: readonly Id[]): Id[] {
  const groups = new Set<Id>();
  for (const id of ids) {
    const g = project.elements[id]?.groupId;
    if (g) groups.add(g);
  }
  if (!groups.size) return [...ids];
  const out = new Set<Id>(ids);
  for (const el of Object.values(project.elements)) {
    if (el.groupId && groups.has(el.groupId) && isElementVisible(project, el)) out.add(el.id);
  }
  return Array.from(out);
}

export function groupElements(ids: Id[]): Command {
  const groupId = newId('grp');
  return {
    label: 'Group',
    labelKey: 'cmd.mod.group',
    apply: (d) => {
      const targets = uniq(ids).filter((id) => d.elements[id] && d.elements[id]!.type !== 'opening' && isEditable(d, d.elements[id]!));
      if (targets.length < 2) return;
      for (const id of targets) d.elements[id]!.groupId = groupId;
    },
  };
}

export function ungroupElements(ids: Id[]): Command {
  return {
    label: 'Ungroup',
    labelKey: 'cmd.mod.ungroup',
    apply: (d) => {
      const groups = new Set<Id>();
      for (const id of ids) {
        const g = d.elements[id]?.groupId;
        if (g) groups.add(g);
      }
      for (const el of Object.values(d.elements)) {
        if (el.groupId && groups.has(el.groupId) && isEditable(d, el)) delete el.groupId;
      }
    },
  };
}

// ------------------------------------------------------------------ rotate

export function rotateElements(ids: Id[], pivot: Vec2, deg: number): Command {
  return {
    label: `Rotate ${ids.length}`,
    labelKey: 'cmd.mod.rotate',
    labelVars: { n: ids.length, deg: Math.round(deg * 100) / 100 },
    apply: (d) => {
      for (const id of uniq(ids)) {
        const el = d.elements[id];
        if (el && isEditable(d, el)) rotateInPlace(el, pivot, deg);
      }
      reattachRoutes(d, ids);
    },
  };
}

// ------------------------------------------------------------------ copy

/** A copy of a locked/existing element becomes an unlocked proposed element (on an unlocked layer). */
function adoptCopy(d: Doc, src: Element, copy: Element): void {
  if (src.locked) {
    copy.locked = false;
    if (src.phase === 'existing') copy.phase = 'proposed';
  }
  if (!isEditable(d, copy)) {
    const free = d.layers.find((l) => !l.locked);
    if (free) copy.layerId = free.id;
    if (src.phase === 'existing') copy.phase = 'proposed';
  }
}

/**
 * Clone elements (walls bring their hosted openings). Does not insert them. `idMap` maps source
 * id -> new id for the primary elements; hosted openings get `<newWallId>_o<k>`.
 */
function cloneElements(d: Doc, ids: readonly Id[], idMap: Map<Id, Id>): Element[] {
  const out: Element[] = [];
  const groupMap = new Map<Id, Id>();
  const primary = uniq(ids).filter((id) => d.elements[id] && d.elements[id]!.type !== 'opening' && idMap.has(id));
  for (const id of primary) {
    const src = d.elements[id]!;
    const c = clone(src);
    c.id = idMap.get(id)!;
    if (c.groupId) {
      if (!groupMap.has(c.groupId)) groupMap.set(c.groupId, newId('grp'));
      c.groupId = groupMap.get(c.groupId)!;
    }
    if (c.type === 'route') {
      if (c.fromPort) {
        const m = idMap.get(c.fromPort.elementId);
        if (m) c.fromPort = { ...c.fromPort, elementId: m };
        else delete c.fromPort;
      }
      if (c.toPort) {
        const m = idMap.get(c.toPort.elementId);
        if (m) c.toPort = { ...c.toPort, elementId: m };
        else delete c.toPort;
      }
    }
    adoptCopy(d, src, c);
    out.push(c);
    if (src.type === 'wall') {
      let k = 0;
      for (const o of Object.values(d.elements)) {
        if (o.type !== 'opening' || o.hostWallId !== id) continue;
        const oc = clone(o);
        oc.id = `${c.id}_o${k++}`;
        oc.hostWallId = c.id;
        if (oc.groupId) delete oc.groupId;
        adoptCopy(d, o, oc);
        // Hosted copies must stay with the new wall's alternative membership.
        oc.alternativeIds = [...(c.alternativeIds ?? [])];
        out.push(oc);
      }
    }
  }
  return out;
}

function makeIdMap(ids: readonly Id[], project?: Pick<Project, 'elements'>): Map<Id, Id> {
  const nonce = crypto.randomUUID().slice(0, 6);
  const map = new Map<Id, Id>();
  let i = 0;
  for (const id of uniq(ids)) {
    const src = project?.elements[id];
    if (project && (!src || src.type === 'opening')) continue;
    map.set(id, `cp_${nonce}_${i++}`);
  }
  return map;
}

/**
 * Copy elements displaced by `delta`. Returns the command and the ids of the new elements
 * (pass `project` to get exactly the ids that will be created; without it every non-opening id is assumed).
 */
export function copyElements(ids: Id[], delta: Vec2, project?: Pick<Project, 'elements'>): { command: Command; newIds: Id[] } {
  const idMap = makeIdMap(ids, project);
  const command: Command = {
    label: `Copy ${idMap.size}`,
    labelKey: 'cmd.mod.copy',
    labelVars: { n: idMap.size },
    apply: (d) => {
      for (const c of cloneElements(d, ids, idMap)) {
        if (c.type !== 'opening') mapPoints(c, (p) => ({ x: p.x + delta.x, y: p.y + delta.y }));
        d.elements[c.id] = c;
      }
    },
  };
  return { command, newIds: Array.from(idMap.values()) };
}

// ------------------------------------------------------------------ mirror

/**
 * Mirror about the line through axisA/axisB. Components toggle `mirrored` and reflect rotation,
 * hosted door swings flip, rooms stay CCW. With keepOriginal the mirrored result is added as copies.
 */
export function mirrorElements(ids: Id[], axisA: Vec2, axisB: Vec2, keepOriginal: boolean, project?: Pick<Project, 'elements'>): { command: Command; newIds: Id[] } {
  const idMap = keepOriginal ? makeIdMap(ids.filter((id) => !project || (project.elements[id] && canMirror(project.elements[id]!))), project) : new Map<Id, Id>();
  const degenerate = dist(axisA, axisB) <= EPS;
  const flipHostedSwings = (d: Doc, wallIds: Set<Id>, list?: Element[]) => {
    const openings = list ?? Object.values(d.elements);
    for (const o of openings) {
      if (o.type === 'opening' && wallIds.has(o.hostWallId)) o.swing = FLIP_SWING[o.swing];
    }
  };
  const command: Command = {
    label: 'Mirror',
    labelKey: keepOriginal ? 'cmd.mod.mirrorCopy' : 'cmd.mod.mirror',
    labelVars: { n: ids.length },
    apply: (d) => {
      if (degenerate) return;
      if (keepOriginal) {
        const copies = cloneElements(d, ids.filter((id) => d.elements[id] && canMirror(d.elements[id]!)), idMap);
        const walls = new Set<Id>();
        for (const c of copies) {
          if (c.type !== 'opening') mirrorInPlace(c, axisA, axisB);
          if (c.type === 'wall') walls.add(c.id);
        }
        flipHostedSwings(d, walls, copies);
        for (const c of copies) d.elements[c.id] = c;
        return;
      }
      const walls = new Set<Id>();
      for (const id of uniq(ids)) {
        const el = d.elements[id];
        if (!el || !canMirror(el) || !isEditable(d, el)) continue;
        mirrorInPlace(el, axisA, axisB);
        if (el.type === 'wall') walls.add(el.id);
      }
      flipHostedSwings(d, walls);
      reattachRoutes(d, ids);
    },
  };
  return { command, newIds: Array.from(idMap.values()) };
}

// ------------------------------------------------------------------ offset

export type OffsetSide = 'left' | 'right';

/**
 * Offset geometry for a wall (parallel copy; left = +normal of start->end) or room (CCW outline:
 * 'left' = inwards, 'right' = outwards). Returns null when invalid (zero distance, degenerate or
 * self-intersecting / inverted result).
 */
export function offsetResult(el: Element, distanceMm: number, side: OffsetSide): { start: Vec2; end: Vec2 } | Vec2[] | null {
  if (!(distanceMm > EPS) || !Number.isFinite(distanceMm)) return null;
  if (el.type === 'wall') {
    const dir = wallDirection(el);
    if (len(dir) <= EPS) return null;
    const off = scale(perp(dir), side === 'left' ? distanceMm : -distanceMm);
    return { start: add(el.start, off), end: add(el.end, off) };
  }
  if (el.type === 'room') {
    const ccw = ensureCCW(el.outline);
    const out = offsetPolygon(ccw, side === 'right' ? distanceMm : -distanceMm);
    if (out.length < 3 || isSelfIntersecting(out)) return null;
    const a0 = signedArea(ccw);
    const a1 = signedArea(out);
    if (a1 <= EPS) return null;
    if (side === 'left' && a1 >= a0) return null; // shrink must shrink
    if (side === 'right' && a1 <= a0) return null;
    return out;
  }
  return null;
}

export const canOffset = (el: Element): boolean => el.type === 'wall' || el.type === 'room';

export function offsetElement(id: Id, distanceMm: number, side: OffsetSide): { command: Command; newId: Id } {
  const newElId = `of_${crypto.randomUUID().slice(0, 8)}`;
  return {
    newId: newElId,
    command: {
      label: 'Offset',
      labelKey: 'cmd.mod.offset',
      apply: (d) => {
        const src = d.elements[id];
        if (!src || !canOffset(src)) return;
        const res = offsetResult(plain(src), distanceMm, side);
        if (!res) return;
        const c = clone(src);
        c.id = newElId;
        delete c.groupId;
        adoptCopy(d, src, c);
        if (c.type === 'wall' && !Array.isArray(res)) {
          c.start = roundVec(res.start);
          c.end = roundVec(res.end);
        } else if (c.type === 'room' && Array.isArray(res)) {
          c.outline = res.map(roundVec);
        } else return;
        d.elements[c.id] = c;
      },
    },
  };
}

// ------------------------------------------------------------------ trim / extend

function setWallEnds(d: Doc, wall: WallElement, start: Vec2, end: Vec2): void {
  const oldLen = dist(wall.start, wall.end);
  const shiftStart = dist(wall.start, start);
  // Distance along the old wall from old start to the new start (signed: positive = start moved inwards).
  const dir = wallDirection(wall);
  const along = (start.x - wall.start.x) * dir.x + (start.y - wall.start.y) * dir.y;
  wall.start = roundVec(start);
  wall.end = roundVec(end);
  if (shiftStart > EPS && Math.abs(along) > EPS) {
    for (const o of Object.values(d.elements)) if (o.type === 'opening' && o.hostWallId === wall.id) o.offsetAlongMm -= along;
  }
  // Openings that no longer fit on the shortened wall are removed with the cut-off part.
  if (dist(wall.start, wall.end) < oldLen - EPS) {
    for (const o of Object.values(d.elements)) {
      if (o.type === 'opening' && o.hostWallId === wall.id && !validateOpeningOnWall(o, wall).ok) delete d.elements[o.id];
    }
  }
}

/** Pure trim result: new wall end points or null if the boundary does not cross the wall. */
export function trimWallResult(wall: WallElement, boundary: WallElement, pick: Vec2, infinite = false): { start: Vec2; end: Vec2 } | null {
  if (wall.id === boundary.id) return null;
  const r = trimAtCutter({ a: wall.start, b: wall.end }, { a: boundary.start, b: boundary.end }, pick, infinite);
  return r ? { start: r.a, end: r.b } : null;
}

/** Pure extend result: new wall end points or null if it cannot reach the boundary. */
export function extendWallResult(wall: WallElement, boundary: WallElement, infinite = false): { start: Vec2; end: Vec2 } | null {
  if (wall.id === boundary.id) return null;
  const r = extendToBoundary({ a: wall.start, b: wall.end }, { a: boundary.start, b: boundary.end }, infinite);
  return r ? { start: r.a, end: r.b } : null;
}

export function trimWall(wallId: Id, boundaryWallId: Id, pickPoint: Vec2, infinite = false): Command {
  return {
    label: 'Trim',
    labelKey: 'cmd.mod.trim',
    apply: (d) => {
      const w = d.elements[wallId];
      const b = d.elements[boundaryWallId];
      if (w?.type !== 'wall' || b?.type !== 'wall' || !isEditable(d, w)) return;
      const r = trimWallResult(plain(w), plain(b), pickPoint, infinite);
      if (r) setWallEnds(d, w, r.start, r.end);
    },
  };
}

export function extendWall(wallId: Id, boundaryWallId: Id, _pickPoint?: Vec2, infinite = false): Command {
  return {
    label: 'Extend',
    labelKey: 'cmd.mod.extend',
    apply: (d) => {
      const w = d.elements[wallId];
      const b = d.elements[boundaryWallId];
      if (w?.type !== 'wall' || b?.type !== 'wall' || !isEditable(d, w)) return;
      const r = extendWallResult(plain(w), plain(b), infinite);
      if (r) setWallEnds(d, w, r.start, r.end);
    },
  };
}

// ------------------------------------------------------------------ align / distribute

export type AlignMode = 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY';
export const ALIGN_MODES: AlignMode[] = ['left', 'right', 'top', 'bottom', 'centerX', 'centerY'];

const translateInPlace = (el: Element, delta: Vec2) => mapPoints(el, (p) => ({ x: p.x + delta.x, y: p.y + delta.y }));

export function alignElements(ids: Id[], mode: AlignMode, reference: 'first' | 'selection-bounds' = 'selection-bounds'): Command {
  return {
    label: 'Align',
    labelKey: 'cmd.mod.align',
    labelVars: { n: ids.length },
    apply: (d) => {
      const items: Array<{ el: Element; box: BBox }> = [];
      for (const id of uniq(ids)) {
        const el = d.elements[id];
        const box = el && elementWorldBounds(d, plain(el));
        if (el && box) items.push({ el, box });
      }
      if (items.length < 2) return;
      const ref = reference === 'first' ? items[0]!.box : unionBounds(items.map((i) => i.box))!;
      for (const { el, box } of items) {
        if (!isEditable(d, el)) continue;
        let dx = 0;
        let dy = 0;
        switch (mode) {
          case 'left': dx = ref.minX - box.minX; break;
          case 'right': dx = ref.maxX - box.maxX; break;
          case 'centerX': dx = (ref.minX + ref.maxX) / 2 - (box.minX + box.maxX) / 2; break;
          case 'top': dy = ref.maxY - box.maxY; break;
          case 'bottom': dy = ref.minY - box.minY; break;
          case 'centerY': dy = (ref.minY + ref.maxY) / 2 - (box.minY + box.maxY) / 2; break;
        }
        if (dx !== 0 || dy !== 0) translateInPlace(el, { x: dx, y: dy });
      }
      reattachRoutes(d, ids);
    },
  };
}

/** Equal gaps between bounding boxes along an axis; the outermost two stay put. Needs >= 3 editable elements. */
export function distributeElements(ids: Id[], axis: 'x' | 'y'): Command {
  return {
    label: 'Distribute',
    labelKey: 'cmd.mod.distribute',
    labelVars: { n: ids.length },
    apply: (d) => {
      const items: Array<{ el: Element; min: number; max: number }> = [];
      for (const id of uniq(ids)) {
        const el = d.elements[id];
        if (!el || !isEditable(d, el)) continue;
        const b = elementWorldBounds(d, plain(el));
        if (b) items.push({ el, min: axis === 'x' ? b.minX : b.minY, max: axis === 'x' ? b.maxX : b.maxY });
      }
      if (items.length < 3) return;
      items.sort((p, q) => p.min + p.max - (q.min + q.max));
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const sizes = items.reduce((s, i) => s + (i.max - i.min), 0);
      const gap = (last.max - first.min - sizes) / (items.length - 1);
      let cursor = first.max + gap;
      for (let i = 1; i < items.length - 1; i++) {
        const it = items[i]!;
        const shift = cursor - it.min;
        if (shift !== 0) translateInPlace(it.el, axis === 'x' ? { x: shift, y: 0 } : { x: 0, y: shift });
        cursor += it.max - it.min + gap;
      }
      reattachRoutes(d, ids);
    },
  };
}

// ------------------------------------------------------------------ resize

export interface ResizeSpec {
  widthMm?: number;
  depthMm?: number;
  lengthMm?: number;
}

/**
 * Resize by exact dimensions. Walls: `lengthMm` keeps the start point. Obstacles: width/depth keep the centre.
 * Openings: width. Components take their size from the component definition and cannot be resized per instance.
 */
export const canResize = (el: Element): boolean => el.type === 'wall' || el.type === 'obstacle' || el.type === 'opening';

export function resizeElement(id: Id, spec: ResizeSpec): Command {
  return {
    label: 'Resize',
    labelKey: 'cmd.mod.resize',
    apply: (d) => {
      const el = d.elements[id];
      if (!el || !isEditable(d, el)) return;
      const ok = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v) && v > 0;
      if (el.type === 'wall' && ok(spec.lengthMm)) {
        const dir = wallDirection(el);
        const u = len(dir) > EPS ? dir : { x: 1, y: 0 };
        el.end = roundVec({ x: el.start.x + u.x * spec.lengthMm, y: el.start.y + u.y * spec.lengthMm });
      } else if (el.type === 'obstacle') {
        if (ok(spec.widthMm)) el.widthMm = spec.widthMm;
        if (ok(spec.depthMm)) el.depthMm = spec.depthMm;
      } else if (el.type === 'opening' && ok(spec.widthMm)) {
        el.widthMm = spec.widthMm;
      }
    },
  };
}

/** Move one wall end so the wall gets the given length and/or angle (degrees CCW). Start point stays. */
export function setWallLengthAngle(id: Id, lengthMm: number, angleDeg: number): Command {
  return {
    label: 'Edit wall',
    labelKey: 'cmd.editProps',
    apply: (d) => {
      const el = d.elements[id];
      if (el?.type !== 'wall' || !isEditable(d, el) || !(lengthMm > 0)) return;
      const u = rotate({ x: 1, y: 0 }, angleDeg);
      el.end = roundVec({ x: el.start.x + u.x * lengthMm, y: el.start.y + u.y * lengthMm });
    },
  };
}

/** Replace a room outline (property grid vertex edits); rejects invalid outlines. Returns an error key or null. */
export function validateOutline(outline: readonly Vec2[]): 'tooFew' | 'selfIntersecting' | null {
  if (outline.length < 3) return 'tooFew';
  if (isSelfIntersecting(outline) || Math.abs(signedArea(outline)) <= EPS) return 'selfIntersecting';
  return null;
}

export function setRoomOutline(id: Id, outline: Vec2[]): Command {
  return {
    label: 'Edit room',
    labelKey: 'cmd.editProps',
    apply: (d) => {
      const el = d.elements[id];
      if (el?.type !== 'room' || !isEditable(d, el) || validateOutline(outline)) return;
      el.outline = outline.map((p) => ({ x: p.x, y: p.y }));
    },
  };
}

/** Rotate 90° CCW about the centre of the selection bounds (quick command). */
export function rotateSelection90(project: Project, ids: Id[], deg = 90): Command | null {
  const b = selectionBounds(project, ids);
  return b ? rotateElements(ids, boundsCenter(b), deg) : null;
}
