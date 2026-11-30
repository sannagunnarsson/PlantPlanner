/**
 * Command factories for grip (direct manipulation) edits on the 2D canvas. Each finished drag
 * produces exactly one of these commands, so one drag = one undo step. Invalid requests (locked
 * element, self-intersecting outline, opening that does not fit, size <= 0) are no-ops; the
 * canvas validates with the pure helpers in geometry/grips first to give feedback.
 */
import type { Command } from '@/store/projectStore';
import type { Element, Id, Project, Vec2, Vec3 } from '@/domain/schema';
import {
  effectiveComponentSize, insertRoomVertexOutline, moveRoomEdgeOutline, moveRoomVertexOutline, normalizeAngleDeg, isWallPlanValid, outlineProblem, planWallEdit,
  removeRoomVertexOutline, nextDoorSwing, roundMm, roundVec, validateOpeningOnWall, type WallEditPlan,
} from '@/geometry';
import { isEditable } from './elements';
import { reattachRoutes } from '@/networks/follow';

type PortRef = { elementId: Id; portId: Id };

const editable = (d: Project, id: Id): Element | null => {
  const el = d.elements[id];
  return el && isEditable(d, el) ? el : null;
};

// ---- rectangles / rotation ---------------------------------------------------------------------

const validSize = (v: number) => Number.isFinite(v) && v > 0;

/**
 * Resize an obstacle or component to a new centre and plan size (grip resize keeps the opposite
 * side fixed via `position`). Components get a per-instance `sizeOverride` (height kept); their
 * ports/zones follow via geometry.adaptLocalToSize and attached routes are re-attached.
 */
export function resizeRect(id: Id, r: { position: Vec2; widthMm: number; depthMm: number }): Command {
  return {
    label: 'Resize',
    labelKey: 'canvas.cmd.resize',
    apply: (d) => {
      const el = editable(d, id);
      if (!el || (el.type !== 'obstacle' && el.type !== 'component')) return;
      if (!validSize(r.widthMm) || !validSize(r.depthMm)) return;
      if (el.type === 'obstacle') {
        el.position = roundVec(r.position);
        el.widthMm = roundMm(r.widthMm);
        el.depthMm = roundMm(r.depthMm);
        return;
      }
      const def = d.componentDefinitions[el.definitionId];
      if (!def) return;
      const cur = effectiveComponentSize(el, def);
      el.position = roundVec(r.position);
      el.sizeOverride = { widthMm: roundMm(r.widthMm), depthMm: roundMm(r.depthMm), heightMm: cur.heightMm };
      reattachRoutes(d, [id]);
    },
  };
}

/**
 * Set a component instance's size (width/depth/height, mm) keeping its centre, or `null` to reset
 * to the component type's size. Ports and zones follow (adaptLocalToSize); attached routes re-attach.
 */
export function setComponentSize(id: Id, size: { widthMm: number; depthMm: number; heightMm: number } | null): Command {
  return {
    label: 'Resize component',
    labelKey: 'canvas.cmd.componentSize',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'component') return;
      if (size === null) delete el.sizeOverride;
      else {
        if (!validSize(size.widthMm) || !validSize(size.depthMm) || !validSize(size.heightMm)) return;
        el.sizeOverride = { widthMm: roundMm(size.widthMm), depthMm: roundMm(size.depthMm), heightMm: roundMm(size.heightMm) };
      }
      reattachRoutes(d, [id]);
    },
  };
}

/** Set the rotation of an obstacle or component about its centre. Attached routes follow. */
export function rotateElement(id: Id, rotationDeg: number): Command {
  return {
    label: 'Rotate',
    labelKey: 'canvas.cmd.rotate',
    apply: (d) => {
      const el = editable(d, id);
      if (!el || (el.type !== 'obstacle' && el.type !== 'component') || !Number.isFinite(rotationDeg)) return;
      el.rotationDeg = roundMm(normalizeAngleDeg(rotationDeg));
      if (el.type === 'component') reattachRoutes(d, [id]);
    },
  };
}

// ---- walls -------------------------------------------------------------------------------------

function applyWallPlan(d: Project, plan: WallEditPlan): void {
  if (!isWallPlanValid(plan)) return; // all or nothing: never collapse a connected wall
  for (const w of plan.walls) {
    const el = d.elements[w.id];
    if (el?.type !== 'wall' || !isEditable(d, el)) continue;
    el.start = { x: w.start.x, y: w.start.y };
    el.end = { x: w.end.x, y: w.end.y };
  }
  for (const o of plan.openings) {
    const el = d.elements[o.id];
    if (el?.type !== 'opening' || o.result !== 'clamped' || !isEditable(d, el)) continue;
    el.offsetAlongMm = o.offsetAlongMm;
  }
}

/**
 * Move one wall end (0 = start, 1 = end). Wall ends at exactly the same coordinates move with it;
 * hosted openings keep their offset and are clamped into the wall if they would stick out.
 * Zero-length results are rejected.
 */
export function setWallEndpoint(id: Id, end: 0 | 1, to: Vec2): Command {
  return {
    label: 'Edit wall end',
    labelKey: 'canvas.cmd.wallEnd',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'wall') return;
      const other = end === 0 ? el.end : el.start;
      if (Math.hypot(other.x - to.x, other.y - to.y) < 1) return;
      applyWallPlan(d, planWallEdit(d.elements, [{ wallId: id, end, to }], (e) => isEditable(d, e)));
    },
  };
}

/** Move a whole wall by `delta`; ends of other walls connected to its ends follow (stretch). */
export function moveWall(id: Id, delta: Vec2): Command {
  return {
    label: 'Move wall',
    labelKey: 'canvas.cmd.moveWall',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'wall' || (delta.x === 0 && delta.y === 0)) return;
      const plan = planWallEdit(d.elements, [
        { wallId: id, end: 0, to: { x: el.start.x + delta.x, y: el.start.y + delta.y } },
        { wallId: id, end: 1, to: { x: el.end.x + delta.x, y: el.end.y + delta.y } },
      ], (e) => isEditable(d, e));
      applyWallPlan(d, plan);
    },
  };
}

// ---- rooms -------------------------------------------------------------------------------------

function roomOutlineCommand(id: Id, label: string, labelKey: string, make: (outline: readonly Vec2[]) => Vec2[] | null): Command {
  return {
    label,
    labelKey,
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'room') return;
      const next = make(el.outline);
      if (!next || outlineProblem(next)) return;
      el.outline = next;
      reattachRoutes(d, [id]);
    },
  };
}

export const moveRoomVertex = (id: Id, index: number, to: Vec2): Command =>
  roomOutlineCommand(id, 'Move room vertex', 'canvas.cmd.roomVertex', (o) => (index >= 0 && index < o.length ? moveRoomVertexOutline(o, index, to) : null));

/** Move edge `index` (vertices index, index+1) by `distanceMm` along its left-hand normal. */
export const moveRoomEdge = (id: Id, index: number, distanceMm: number): Command =>
  roomOutlineCommand(id, 'Move room edge', 'canvas.cmd.roomEdge', (o) =>
    index >= 0 && index < o.length && Number.isFinite(distanceMm) && distanceMm !== 0 ? moveRoomEdgeOutline(o, index, distanceMm) : null);

/** Insert a vertex on edge `index` (after vertex `index`). */
export const insertRoomVertex = (id: Id, index: number, at: Vec2): Command =>
  roomOutlineCommand(id, 'Insert room vertex', 'canvas.cmd.roomInsert', (o) => (index >= 0 && index < o.length ? insertRoomVertexOutline(o, index, at) : null));

/** Remove a vertex (rooms keep at least 3). */
export const removeRoomVertex = (id: Id, index: number): Command =>
  roomOutlineCommand(id, 'Remove room vertex', 'canvas.cmd.roomRemove', (o) => (o.length > 3 && index >= 0 && index < o.length ? removeRoomVertexOutline(o, index) : null));

// ---- openings ----------------------------------------------------------------------------------

/** Set an opening's offset and width along its host wall; rejected when it would not fit. */
export function placeOpeningOnHost(id: Id, offsetAlongMm: number, widthMm: number, label = 'Move opening', labelKey = 'canvas.cmd.slideOpening'): Command {
  return {
    label,
    labelKey,
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'opening' || !(widthMm > 0)) return;
      const host = d.elements[el.hostWallId];
      if (host?.type !== 'wall') return;
      const next = { ...el, offsetAlongMm: roundMm(offsetAlongMm), widthMm: roundMm(widthMm) };
      if (!validateOpeningOnWall(next, host).ok) return;
      el.offsetAlongMm = next.offsetAlongMm;
      el.widthMm = next.widthMm;
    },
  };
}

export const slideOpening = (id: Id, offsetAlongMm: number, widthMm: number): Command =>
  placeOpeningOnHost(id, offsetAlongMm, widthMm, 'Move opening', 'canvas.cmd.slideOpening');

export const resizeOpening = (id: Id, offsetAlongMm: number, widthMm: number): Command =>
  placeOpeningOnHost(id, offsetAlongMm, widthMm, 'Resize opening', 'canvas.cmd.resizeOpening');

/** Cycle a door's swing (left-in -> right-in -> right-out -> left-out). */
export function flipSwing(id: Id): Command {
  return {
    label: 'Flip door swing',
    labelKey: 'canvas.cmd.flipSwing',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'opening' || el.openingKind !== 'door') return;
      el.swing = nextDoorSwing(el.swing);
    },
  };
}

// ---- routes ------------------------------------------------------------------------------------

/**
 * Move route point `index` to `to` (plan x/y; z kept unless `to` has z). For an end point,
 * `attach` = port to attach to (point takes the port's exact position), `null` = detach,
 * `undefined` = leave the attachment as is.
 */
export function setRoutePoint(id: Id, index: number, to: Vec2 | Vec3, attach?: PortRef | null): Command {
  return {
    label: 'Move route point',
    labelKey: 'canvas.cmd.routePoint',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'route') return;
      const p = el.points[index];
      if (!p) return;
      // Refuse a target on a neighbouring point: it would create a zero-length segment.
      const target = { x: roundMm(to.x), y: roundMm(to.y), z: 'z' in to ? roundMm(to.z) : p.z };
      const same = (q: Vec3 | undefined) => !!q && q.x === target.x && q.y === target.y && q.z === target.z;
      if (same(el.points[index - 1]) || same(el.points[index + 1])) return;
      p.x = roundMm(to.x);
      p.y = roundMm(to.y);
      if ('z' in to) p.z = roundMm(to.z);
      const last = el.points.length - 1;
      if (attach === undefined || (index !== 0 && index !== last)) return;
      const key = index === 0 ? 'fromPort' : 'toPort';
      if (attach) el[key] = { elementId: attach.elementId, portId: attach.portId };
      else delete el[key];
    },
  };
}

/** Insert a point on segment `segment` (between points segment and segment+1); z interpolated. */
export function insertRoutePoint(id: Id, segment: number, at: Vec2): Command {
  return {
    label: 'Insert route point',
    labelKey: 'canvas.cmd.routeInsert',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'route') return;
      const a = el.points[segment];
      const b = el.points[segment + 1];
      if (!a || !b) return;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const t = L > 0 ? Math.min(1, Math.max(0, ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / (L * L))) : 0.5;
      el.points.splice(segment + 1, 0, { x: roundMm(at.x), y: roundMm(at.y), z: roundMm(a.z + (b.z - a.z) * t) });
    },
  };
}

/** Remove a route point (routes keep at least 2). Removing an end point drops its port attachment. */
export function removeRoutePoint(id: Id, index: number): Command {
  return {
    label: 'Remove route point',
    labelKey: 'canvas.cmd.routeRemove',
    apply: (d) => {
      const el = editable(d, id);
      if (el?.type !== 'route' || el.points.length <= 2 || index < 0 || index >= el.points.length) return;
      const last = el.points.length - 1;
      el.points.splice(index, 1);
      if (index === 0) delete el.fromPort;
      if (index === last) delete el.toPort;
    },
  };
}
