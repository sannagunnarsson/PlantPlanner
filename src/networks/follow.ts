/**
 * Port following: when equipment moves, attached route end points follow. Operates on an
 * Immer draft inside a command recipe so it is part of the same undo step.
 */
import type { Id, Project } from '@/domain/schema';
import { findWorldPort } from './ports';

/**
 * For every unlocked route whose fromPort/toPort references one of `elementIds`, move the first/last
 * point to the port's current world position. Locked routes (or routes on locked layers) are skipped;
 * checkRoute then reports 'route.endpoint-detached'. Missing ports are left alone.
 */
export function reattachRoutes(draft: Project, elementIds: readonly Id[]): void {
  if (elementIds.length === 0) return;
  const ids = new Set(elementIds);
  for (const el of Object.values(draft.elements)) {
    if (el.type !== 'route' || el.locked) continue;
    if (draft.layers.find((l) => l.id === el.layerId)?.locked) continue;
    const set = (ref: { elementId: Id; portId: Id } | undefined, index: number) => {
      if (!ref || !ids.has(ref.elementId)) return;
      const port = findWorldPort(draft, ref);
      if (!port) return;
      const p = el.points[index];
      if (!p) return;
      p.x = port.position.x;
      p.y = port.position.y;
      p.z = port.position.z;
    };
    set(el.fromPort, 0);
    set(el.toPort, el.points.length - 1);
  }
}
