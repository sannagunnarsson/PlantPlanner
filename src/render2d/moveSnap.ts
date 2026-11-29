/**
 * Drag-move snapping (pure). The moving selection is snapped by a reference grip of the
 * grabbed geometry (nearest vertex/endpoint/centre to the grab point), not by the raw cursor,
 * so a moved component lands exactly on the grid or on another object's endpoint.
 */
import { dist, findSnap, type SnapCandidates, type SnapResult, type SnapSettings, type Vec2 } from '@/geometry';

/** Nearest reference point of the moving set to `grab`; `grab` itself if the set has none. */
export function moveReference(refPoints: readonly Vec2[], grab: Vec2): Vec2 {
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const p of refPoints) {
    const d = dist(p, grab);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best ? { x: best.x, y: best.y } : { x: grab.x, y: grab.y };
}

/** Delta that moves `ref` to the snapped position of `ref + (cursor - grab)`. */
export function snappedMoveDelta(
  ref: Vec2,
  grab: Vec2,
  cursor: Vec2,
  cands: SnapCandidates,
  settings: (Omit<SnapSettings, 'from'> & { enabled: boolean }),
  toleranceMm: number,
): { delta: Vec2; snap: SnapResult | null } {
  const target = { x: ref.x + (cursor.x - grab.x), y: ref.y + (cursor.y - grab.y) };
  const snap = settings.enabled ? findSnap(target, cands, { ...settings, from: undefined }, toleranceMm) : null;
  const p = snap?.point ?? target;
  return { delta: { x: p.x - ref.x, y: p.y - ref.y }, snap };
}
