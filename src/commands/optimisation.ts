/**
 * Commands for the placement optimiser (Milestone 6). Each is one undoable step.
 * Attached route END points follow the moved/copied component (reattachRoutes); intermediate
 * route points are not re-routed.
 */
import type { Command } from '@/store/projectStore';
import type { Element, Id, Vec2 } from '@/domain/schema';
import { roundVec } from '@/geometry';
import { reattachRoutes } from '@/networks/follow';
import { isEditable } from './elements';

/** Plain deep copy (works on Immer drafts; elements are JSON data). */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface PlacementTarget {
  position: Vec2;
  rotationDeg: number;
}

/** Move/rotate one component to a suggested placement. Locked components are left unchanged. */
export function applyPlacement(componentId: Id, placement: PlacementTarget): Command {
  return {
    label: 'Apply suggested placement',
    labelKey: 'opt.cmd.apply',
    apply: (d) => {
      const el = d.elements[componentId];
      if (!el || el.type !== 'component' || !isEditable(d, el)) return;
      el.position = roundVec(placement.position);
      el.rotationDeg = placement.rotationDeg;
      reattachRoutes(d, [componentId]);
    },
  };
}

export interface NewAlternativeIds {
  alternativeId: Id;
  componentId: Id;
  /** Route id -> new id for the copies of routes attached to the component. */
  routeIds: Record<Id, Id>;
}

/**
 * Create a new alternative from `sourceAlternativeId`: every element that is explicitly in the
 * source alternative joins the new one too (elements without alternativeIds are in all of them
 * anyway), except the component, which gets a copy at the suggested placement, and the routes
 * attached to it, which are copied and re-pointed at the copy. The new alternative becomes active.
 * Only valid when the component is explicitly in the source alternative (otherwise no-op).
 * Engineering inputs are not copied: the new alternative uses the automatic boiler pick.
 */
export function createAlternativeWithPlacement(
  sourceAlternativeId: Id,
  componentId: Id,
  placement: PlacementTarget,
  ids: NewAlternativeIds,
  name: string,
  description = '',
): Command {
  return {
    label: 'New alternative from suggested placement',
    labelKey: 'opt.cmd.newAlternative',
    labelVars: { name },
    apply: (d) => {
      const src = d.elements[componentId];
      if (!src || src.type !== 'component' || !src.alternativeIds.includes(sourceAlternativeId)) return;
      if (!d.alternatives.some((a) => a.id === sourceAlternativeId)) return;
      if (d.alternatives.some((a) => a.id === ids.alternativeId) || d.elements[ids.componentId]) return;
      d.alternatives.push({ id: ids.alternativeId, name, description });
      const attached = (el: Element) =>
        el.type === 'route' && (el.fromPort?.elementId === componentId || el.toPort?.elementId === componentId);
      const copies: Element[] = [];
      for (const el of Object.values(d.elements)) {
        if (!el.alternativeIds.includes(sourceAlternativeId)) continue;
        if (el.id === componentId) continue;
        if (attached(el) && el.type === 'route' && ids.routeIds[el.id]) {
          const copy = { ...clone(el), id: ids.routeIds[el.id]!, alternativeIds: [ids.alternativeId], locked: false };
          if (copy.fromPort?.elementId === componentId) copy.fromPort.elementId = ids.componentId;
          if (copy.toPort?.elementId === componentId) copy.toPort.elementId = ids.componentId;
          copies.push(copy);
          continue;
        }
        el.alternativeIds.push(ids.alternativeId);
      }
      const comp = {
        ...clone(src), id: ids.componentId, alternativeIds: [ids.alternativeId], locked: false,
        position: roundVec(placement.position), rotationDeg: placement.rotationDeg,
      };
      delete comp.groupId;
      d.elements[comp.id] = comp;
      for (const c of copies) d.elements[c.id] = c;
      reattachRoutes(d, [comp.id]);
      d.activeAlternativeId = ids.alternativeId;
    },
  };
}

/** Routes in `sourceAlternativeId` attached to the component (to pre-allocate ids for their copies). */
export function attachedRouteIds(doc: { elements: Record<Id, Element> }, sourceAlternativeId: Id, componentId: Id): Id[] {
  return Object.values(doc.elements)
    .filter((el) => el.type === 'route' && el.alternativeIds.includes(sourceAlternativeId)
      && (el.fromPort?.elementId === componentId || el.toPort?.elementId === componentId))
    .map((el) => el.id)
    .sort();
}
