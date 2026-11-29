/** Pure picking and box selection over element shapes. */
import type { Element, Id, Vec2 } from '@/domain/schema';
import { distancePointSegment, pointInPolygon, segmentsIntersect } from '@/geometry';
import { elementShape, type Shape, type ShapeDoc } from './shapes';

/** Lower number = picked first when several elements are under the cursor. */
export const PICK_PRIORITY: Record<Element['type'], number> = {
  component: 0,
  route: 1,
  obstacle: 2,
  opening: 3,
  wall: 4,
  dimension: 5,
  room: 6,
  'reference-image': 7,
};

export function shapeContainsPoint(shape: Shape, p: Vec2, tolMm: number): boolean {
  const b = shape.bbox;
  if (p.x < b.minX - tolMm || p.x > b.maxX + tolMm || p.y < b.minY - tolMm || p.y > b.maxY + tolMm) return false;
  for (const ring of shape.rings) {
    if (pointInPolygon(p, ring, true)) return true;
    for (let i = 0; i < ring.length; i++) {
      if (distancePointSegment(p, ring[i]!, ring[(i + 1) % ring.length]!) <= tolMm) return true;
    }
  }
  for (const line of shape.lines) {
    for (let i = 0; i + 1 < line.pts.length; i++) {
      if (distancePointSegment(p, line.pts[i]!, line.pts[i + 1]!) <= line.halfWidth + tolMm) return true;
    }
  }
  return false;
}

/** Topmost element at world point `p`; `tolMm` is the pick tolerance in world mm. */
export function pickAt(elements: readonly Element[], doc: ShapeDoc, p: Vec2, tolMm: number): Id | null {
  let best: { id: Id; pri: number; area: number } | null = null;
  for (const el of elements) {
    const shape = elementShape(el, doc);
    if (!shape || !shapeContainsPoint(shape, p, tolMm)) continue;
    const pri = PICK_PRIORITY[el.type];
    const area = (shape.bbox.maxX - shape.bbox.minX) * (shape.bbox.maxY - shape.bbox.minY);
    if (!best || pri < best.pri || (pri === best.pri && area < best.area)) best = { id: el.id, pri, area };
  }
  return best?.id ?? null;
}

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export const rectFrom = (a: Vec2, b: Vec2): Rect => ({
  minX: Math.min(a.x, b.x),
  minY: Math.min(a.y, b.y),
  maxX: Math.max(a.x, b.x),
  maxY: Math.max(a.y, b.y),
});

const inRect = (r: Rect, p: Vec2) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;

export function shapeIntersectsRect(shape: Shape, r: Rect): boolean {
  const b = shape.bbox;
  if (b.maxX < r.minX || b.minX > r.maxX || b.maxY < r.minY || b.minY > r.maxY) return false;
  const corners: Vec2[] = [
    { x: r.minX, y: r.minY },
    { x: r.maxX, y: r.minY },
    { x: r.maxX, y: r.maxY },
    { x: r.minX, y: r.maxY },
  ];
  const segs: Array<[Vec2, Vec2]> = [];
  for (const ring of shape.rings) for (let i = 0; i < ring.length; i++) segs.push([ring[i]!, ring[(i + 1) % ring.length]!]);
  for (const line of shape.lines) for (let i = 0; i + 1 < line.pts.length; i++) segs.push([line.pts[i]!, line.pts[i + 1]!]);
  for (const [a, c] of segs) {
    if (inRect(r, a) || inRect(r, c)) return true;
    for (let i = 0; i < 4; i++) if (segmentsIntersect(a, c, corners[i]!, corners[(i + 1) % 4]!)) return true;
  }
  return false;
}

/**
 * AutoCAD convention: dragging left->right is a window (element fully inside),
 * right->left is a crossing (any intersection).
 */
export function boxSelect(elements: readonly Element[], doc: ShapeDoc, rect: Rect, mode: 'window' | 'crossing'): Id[] {
  const out: Id[] = [];
  for (const el of elements) {
    const shape = elementShape(el, doc);
    if (!shape) continue;
    const b = shape.bbox;
    const inside = b.minX >= rect.minX && b.maxX <= rect.maxX && b.minY >= rect.minY && b.maxY <= rect.maxY;
    if (mode === 'window' ? inside : inside || shapeIntersectsRect(shape, rect)) out.push(el.id);
  }
  return out;
}
