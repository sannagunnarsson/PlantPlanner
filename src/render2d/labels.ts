/** Label placement helpers (screen text only; never affects geometry). */
import type { ComponentDefinition, Element, Id, Vec2 } from '@/domain/schema';
import { boundingBox, centroid, componentFootprint, pointInPolygon, rectanglePolygon, type BBox } from '@/geometry';

const CLEAR_MM = 450;
const STEPS = 12;

/** Boxes of equipment, obstacles and plan route segments that room labels should avoid. */
export function labelObstacles(els: readonly Element[], defs: Readonly<Record<Id, ComponentDefinition>>): BBox[] {
  const out: BBox[] = [];
  for (const e of els) {
    if (e.type === 'obstacle') out.push(boundingBox(rectanglePolygon(e.position, e.widthMm, e.depthMm, e.rotationDeg)));
    else if (e.type === 'component' && defs[e.definitionId]) out.push(boundingBox(componentFootprint(e, defs[e.definitionId]!)));
    else if (e.type === 'route') {
      for (let i = 0; i + 1 < e.points.length; i++) out.push(boundingBox([e.points[i]!, e.points[i + 1]!]));
    }
  }
  return out;
}

/** The free point in the room closest to its centroid; the centroid itself when nothing is in the way or nothing is free. */
export function roomLabelPoint(outline: readonly Vec2[], boxes: readonly BBox[]): Vec2 {
  const c = centroid(outline as Vec2[]);
  const gap = (p: Vec2, b: BBox) => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minY - p.y, 0, p.y - b.maxY));
  const free = (p: Vec2) => boxes.every((b) => gap(p, b) >= CLEAR_MM);
  if (free(c)) return c;
  const bb = boundingBox(outline as Vec2[]);
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (let i = 1; i < STEPS; i++) {
    for (let j = 1; j < STEPS; j++) {
      const p = { x: bb.minX + ((bb.maxX - bb.minX) * i) / STEPS, y: bb.minY + ((bb.maxY - bb.minY) * j) / STEPS };
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d < bestD && free(p) && pointInPolygon(p, outline as Vec2[])) { best = p; bestD = d; }
    }
  }
  return best ?? c;
}

/** CSS placement of a cursor label: on the side of the point with more room, wrapping instead of leaving the canvas. */
export function floatAt(at: Vec2, size: { w: number; h: number }, dx: number, dy: number) {
  const right = at.x > size.w / 2;
  const x = right ? { right: Math.max(4, size.w - at.x + dx) } : { left: Math.max(4, at.x + dx) };
  const y = at.y > size.h - 90 ? { bottom: Math.max(4, size.h - at.y + Math.abs(dy)) } : { top: Math.max(4, at.y + dy) };
  return { position: 'absolute' as const, ...x, ...y, width: 'max-content' as const, maxWidth: Math.max(80, (right ? at.x : size.w - at.x) - dx - 4) };
}
