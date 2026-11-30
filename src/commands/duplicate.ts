/**
 * Duplicate elements (tree menu, Ctrl/Cmd+D). One undo step; the copies are new elements offset by
 * DUPLICATE_OFFSET_MM, keep alternative membership, and never keep port attachments of the original.
 */
import { current, isDraft } from 'immer';
import type { Command } from '@/store/projectStore';
import type { Element, Id, Project, Vec2 } from '@/domain/schema';
import { newId } from './elements';

export const DUPLICATE_OFFSET_MM: Vec2 = { x: 500, y: -500 };

const plain = <T>(x: T): T => (isDraft(x) ? (current(x as never) as T) : x);
const round = (n: number) => Math.round(n * 100) / 100;

function shift(el: Element, d: Vec2): void {
  const set = (p: Vec2) => { p.x = round(p.x + d.x); p.y = round(p.y + d.y); };
  switch (el.type) {
    case 'room': el.outline.forEach(set); el.storage?.outputs.forEach((o) => set(o.position)); el.storage?.refillOpenings?.forEach((r) => set(r.position)); break;
    case 'wall': set(el.start); set(el.end); break;
    case 'dimension': set(el.a); set(el.b); break;
    case 'route': el.points.forEach(set); break;
    case 'obstacle': case 'component': case 'reference-image': set(el.position); break;
    case 'opening': break; // parametric on its host wall
  }
}

/**
 * Returns the command and the ids of the primary copies (select these afterwards). Openings cannot be
 * duplicated on their own: they are copied with their wall, so a lone selected opening is ignored.
 */
export function duplicateElements(ids: readonly Id[], project: Pick<Project, 'elements'>, offset: Vec2 = DUPLICATE_OFFSET_MM): { command: Command; newIds: Id[] } {
  const primary = Array.from(new Set(ids)).filter((id) => project.elements[id] && project.elements[id]!.type !== 'opening');
  const idMap = new Map<Id, Id>(primary.map((id) => [id, newId('dup')]));
  const command: Command = {
    label: `Duplicate ${primary.length} object${primary.length === 1 ? '' : 's'}`,
    labelKey: 'cmd.duplicate',
    labelVars: { n: primary.length },
    apply: (d) => {
      const groups = new Map<Id, Id>();
      const freeLayer = d.layers.find((l) => !l.locked)?.id;
      for (const id of primary) {
        const src = d.elements[id];
        if (!src) continue;
        const c = structuredClone(plain(src)) as Element;
        c.id = idMap.get(id)!;
        c.locked = false;
        if (d.layers.find((l) => l.id === c.layerId)?.locked && freeLayer) c.layerId = freeLayer;
        if (c.groupId) {
          if (!groups.has(c.groupId)) groups.set(c.groupId, newId('grp'));
          c.groupId = groups.get(c.groupId)!;
        }
        if (c.type === 'route') { delete c.fromPort; delete c.toPort; }
        shift(c, offset);
        d.elements[c.id] = c;
        if (src.type === 'wall') {
          let k = 0;
          for (const o of Object.values(d.elements)) {
            if (o.type !== 'opening' || o.hostWallId !== id) continue;
            const oc = structuredClone(plain(o));
            oc.id = `${c.id}_o${k++}`;
            oc.hostWallId = c.id;
            oc.locked = false;
            oc.layerId = c.layerId;
            delete oc.groupId;
            oc.alternativeIds = [...c.alternativeIds];
            d.elements[oc.id] = oc;
          }
        }
      }
    },
  };
  return { command, newIds: primary.map((id) => idMap.get(id)!) };
}
