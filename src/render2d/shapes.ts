/**
 * Pure per-element 2D geometry used for hit testing, box select, extents, grips and
 * outlines. Shapes are cached per element object (Immer structural sharing keeps them valid).
 */
import type { Asset, ComponentDefinition, ComponentElement, DimensionElement, Element, Id, OpeningElement, Project, Vec2, WallElement } from '@/domain/schema';
import {
  add, boundingBox, centroid, cross, imageToWorld, normalize, openingWorld, perp, rectanglePolygon, scale, sub,
  componentFootprint, effectiveComponentSize, wallDirection, wallLength, wallOutline, type BBox,
} from '@/geometry';

export type ShapeDoc = Pick<Project, 'elements' | 'componentDefinitions' | 'assets'>;

export interface ShapeLine {
  pts: Vec2[];
  /** Half the drawn width in world mm (pipes); 0 for hairlines. */
  halfWidth: number;
}
export interface Shape {
  rings: Vec2[][];
  lines: ShapeLine[];
  bbox: BBox;
  /** Points offered as grips (vertices / centre). */
  grips: Vec2[];
}

const MIN_COMPONENT = 500;

/** Plan size of a component: the instance's effective size (size override, else definition), or a placeholder without a definition. */
export function componentSize(def: ComponentDefinition | undefined, el?: Pick<ComponentElement, 'sizeOverride'>): { widthMm: number; depthMm: number } {
  if (!def) return { widthMm: MIN_COMPONENT, depthMm: MIN_COMPONENT };
  return el ? effectiveComponentSize(el, def) : def;
}

export function dimensionGeom(el: Pick<DimensionElement, 'a' | 'b' | 'offsetMm'>) {
  const d = normalize(sub(el.b, el.a));
  const n = perp(d);
  const a2 = add(el.a, scale(n, el.offsetMm));
  const b2 = add(el.b, scale(n, el.offsetMm));
  const length = Math.hypot(el.b.x - el.a.x, el.b.y - el.a.y);
  return { d, n, a2, b2, length };
}

export function referenceImageRing(el: Extract<Element, { type: 'reference-image' }>, asset: Asset | undefined): Vec2[] {
  const w = asset?.widthPx ?? 1000;
  const h = asset?.heightPx ?? 1000;
  const frame = { position: el.position, rotationDeg: el.rotationDeg, mmPerPixel: el.mmPerPixel, heightPx: h };
  return [
    imageToWorld(frame, { x: 0, y: h }),
    imageToWorld(frame, { x: w, y: h }),
    imageToWorld(frame, { x: w, y: 0 }),
    imageToWorld(frame, { x: 0, y: 0 }),
  ];
}

function make(rings: Vec2[][], lines: ShapeLine[], grips: Vec2[]): Shape {
  const pts: Vec2[] = [...rings.flat(), ...lines.flatMap((l) => l.pts)];
  let bbox = boundingBox(pts);
  const hw = Math.max(0, ...lines.map((l) => l.halfWidth));
  if (hw > 0) bbox = { minX: bbox.minX - hw, minY: bbox.minY - hw, maxX: bbox.maxX + hw, maxY: bbox.maxY + hw };
  return { rings, lines, bbox, grips };
}

function computeShape(el: Element, doc: ShapeDoc): Shape | null {
  switch (el.type) {
    case 'room':
      return make([el.outline.slice()], [], [...el.outline, centroid(el.outline)]);
    case 'wall': {
      const ring = wallOutline(el);
      if (!ring.length) return null;
      return make([ring], [], [el.start, el.end, add(el.start, scale(sub(el.end, el.start), 0.5))]);
    }
    case 'opening': {
      const host = doc.elements[el.hostWallId];
      if (!host || host.type !== 'wall' || wallLength(host) === 0) return null;
      const ow = openingWorld(el, host);
      return make([ow.polygon], [], [ow.center]);
    }
    case 'obstacle':
      return make([rectanglePolygon(el.position, el.widthMm, el.depthMm, el.rotationDeg)], [], [el.position]);
    case 'component': {
      const def = doc.componentDefinitions[el.definitionId];
      const sz = componentSize(def, el);
      return make([componentFootprint(el, sz)], [], [el.position]);
    }
    case 'route': {
      const pts = el.points.map((p) => ({ x: p.x, y: p.y }));
      return make([], [{ pts, halfWidth: el.diameterMm / 2 }], pts);
    }
    case 'dimension': {
      const g = dimensionGeom(el);
      return make(
        [],
        [
          { pts: [el.a, g.a2], halfWidth: 0 },
          { pts: [el.b, g.b2], halfWidth: 0 },
          { pts: [g.a2, g.b2], halfWidth: 0 },
        ],
        [el.a, el.b, g.a2, g.b2],
      );
    }
    case 'reference-image': {
      const ring = referenceImageRing(el, doc.assets[el.assetId]);
      return make([ring], [], [ring[3]!]);
    }
  }
}

interface CacheEntry {
  dep1: unknown;
  dep2: unknown;
  shape: Shape | null;
}
const cache = new WeakMap<Element, CacheEntry>();

/** Shape for an element (cached by element identity + the objects it depends on). */
export function elementShape(el: Element, doc: ShapeDoc): Shape | null {
  let dep1: unknown;
  let dep2: unknown;
  if (el.type === 'component') dep1 = doc.componentDefinitions[el.definitionId];
  else if (el.type === 'opening') dep1 = doc.elements[el.hostWallId];
  else if (el.type === 'reference-image') dep1 = doc.assets[el.assetId];
  const hit = cache.get(el);
  if (hit && hit.dep1 === dep1 && hit.dep2 === dep2) return hit.shape;
  const shape = computeShape(el, doc);
  cache.set(el, { dep1, dep2, shape });
  return shape;
}

/** Wall centreline pieces (as polygons) with opening spans removed. */
export function wallPieces(wall: WallElement, openings: readonly OpeningElement[]): Vec2[][] {
  const L = wallLength(wall);
  if (L <= 0) return [];
  const spans = openings
    .map((o) => [Math.max(0, o.offsetAlongMm - o.widthMm / 2), Math.min(L, o.offsetAlongMm + o.widthMm / 2)] as const)
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  const keep: Array<[number, number]> = [];
  let cur = 0;
  for (const [a, b] of spans) {
    if (a > cur) keep.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < L) keep.push([cur, L]);
  const d = wallDirection(wall);
  const h = scale(perp(d), wall.thicknessMm / 2);
  return keep.map(([a, b]) => {
    const p0 = add(wall.start, scale(d, a));
    const p1 = add(wall.start, scale(d, b));
    return [sub(p0, h), sub(p1, h), add(p1, h), add(p0, h)];
  });
}

export interface DoorGeom {
  hinge: Vec2;
  /** Leaf end when open (90°). */
  openEnd: Vec2;
  /** Leaf end when closed (at the other jamb). */
  closedEnd: Vec2;
  radius: number;
  /** SVG arc sweep flag in world (Y-up) user space. */
  sweep: 0 | 1;
}

/**
 * Door swing convention: `left-*` hinges at the wall-start side of the opening, `right-*` at the
 * wall-end side; `*-in` swings to the left-hand side of the wall direction (+normal), `*-out` to
 * the right-hand side.
 */
export function doorGeom(o: OpeningElement, wall: WallElement): DoorGeom | null {
  if (o.swing === 'none') return null;
  const ow = openingWorld(o, wall);
  const left = o.swing.startsWith('left');
  const side = o.swing.endsWith('in') ? 1 : -1;
  const hinge = left ? ow.start : ow.end;
  const closedEnd = left ? ow.end : ow.start;
  const n = perp(ow.direction);
  const openEnd = add(hinge, scale(n, side * o.widthMm));
  const sweep = cross(sub(closedEnd, hinge), sub(openEnd, hinge)) > 0 ? 1 : 0;
  return { hinge, openEnd, closedEnd, radius: o.widthMm, sweep };
}

export function elementBounds(el: Element, doc: ShapeDoc): BBox | null {
  return elementShape(el, doc)?.bbox ?? null;
}

export type { Id };
