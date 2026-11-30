/**
 * Grip drag evaluation for the 2D viewport: turns (element, grip, snapped target, modifiers) into
 * a live preview (element overrides), a live label with real values, an optional error and the
 * single command to execute on mouse-up. Geometry lives in geometry/grips; commands in
 * commands/geometryEdit. No React here.
 */
import type { Command } from '@/store/projectStore';
import type { Element, Id, OpeningElement, Project, RouteElement, Vec2, Vec3, WallElement } from '@/domain/schema';
import {
  ROTATE_STEP_DEG, angleDeg, dist, effectiveComponentSize, edgeDragDistance, isWallPlanValid, moveRoomEdgeOutline, moveRoomVertexOutline, outlineProblem, planWallEdit,
  resizeOpeningByJamb, resizeRectByGrip, rotationFromGrip, slideOpeningTo, sub, type Grip, type SnapResult,
} from '@/geometry';
import { isEditable } from '@/commands/elements';
import {
  moveRoomEdge, moveRoomVertex, moveWall, resizeOpening, resizeRect, rotateElement, setRoutePoint, setWallEndpoint, slideOpening,
} from '@/commands/geometryEdit';
import { canConnect } from '@/networks/compat';
import { listWorldPorts } from '@/networks/ports';
import { formatNumber, t, type Lang } from '@/i18n';
import { decideAttach, findPortAt } from './tools/route/logic';

export interface GripEditInput {
  project: Project;
  el: Element;
  grip: Grip;
  /** Grab-corrected, snapped target point (world mm). */
  target: Vec2;
  /** Grab-corrected target before snapping. */
  raw: Vec2;
  snap: SnapResult | null;
  /** Screen px per mm. */
  scale: number;
  shift: boolean;
  alt: boolean;
  lang: Lang;
  /** Grid step for resized dimensions (snap + grid on); whole mm when absent. */
  sizeStepMm?: number;
}

export interface GripEdit {
  /** Preview copies of every element the edit changes. */
  overrides: Record<Id, Element>;
  /** Live label (real values). */
  label: string;
  /** Translated reason the result is invalid; mouse-up then reverts. */
  error: string | null;
  /** Non-blocking warning shown with the label and after commit. */
  warning: string | null;
  command: Command | null;
}

/** Port pick tolerance for route end points (same as the route tool). */
export const PORT_PICK_PX = 12;

const f0 = (lang: Lang, v: number) => formatNumber(lang, v, 0);

/** Wall/opening overrides and warnings from a wall edit plan. */
function wallPreview(project: Project, plan: ReturnType<typeof planWallEdit>) {
  const overrides: Record<Id, Element> = {};
  for (const w of plan.walls) {
    const el = project.elements[w.id] as WallElement;
    overrides[w.id] = { ...el, start: w.start, end: w.end };
  }
  let clamped = 0;
  let invalid = 0;
  for (const o of plan.openings) {
    const el = project.elements[o.id] as OpeningElement;
    if (o.result === 'clamped') {
      clamped++;
      overrides[o.id] = { ...el, offsetAlongMm: o.offsetAlongMm };
    } else if (o.result === 'invalid') invalid++;
  }
  const parts: string[] = [];
  if (clamped) parts.push(t('canvas.grip.openingsClamped', { n: clamped }));
  if (invalid) parts.push(t('canvas.grip.openingsInvalid', { n: invalid }));
  return { overrides, warning: parts.length ? parts.join(' · ') : null };
}

export function computeGripEdit(i: GripEditInput): GripEdit {
  const { project, el, grip, target, lang } = i;
  const none = (label: string, error: string | null = null): GripEdit => ({ overrides: {}, label, error, warning: null, command: null });
  switch (grip.kind) {
    case 'rect-side':
    case 'rect-corner': {
      let rect: { position: Vec2; widthMm: number; depthMm: number; rotationDeg: number };
      if (el.type === 'obstacle') rect = el;
      else if (el.type === 'component' && project.componentDefinitions[el.definitionId]) {
        rect = { position: el.position, rotationDeg: el.rotationDeg, ...effectiveComponentSize(el, project.componentDefinitions[el.definitionId]!) };
      } else return none('');
      const r = resizeRectByGrip(rect, grip.sx ?? 0, grip.sy ?? 0, target, {
        keepAspect: i.shift,
        // Object snaps (a wall face, another corner) keep their exact distance; otherwise the size follows the grid.
        stepMm: i.snap && i.snap.kind !== 'grid' ? 1 : i.sizeStepMm,
      });
      const preview: Element = el.type === 'obstacle'
        ? { ...el, ...r }
        : { ...(el as Extract<Element, { type: 'component' }>), position: r.position, sizeOverride: { widthMm: r.widthMm, depthMm: r.depthMm, heightMm: effectiveComponentSize(el as Extract<Element, { type: 'component' }>, project.componentDefinitions[(el as Extract<Element, { type: 'component' }>).definitionId]!).heightMm } };
      return {
        overrides: { [el.id]: preview },
        label: t('canvas.grip.size', { w: f0(lang, r.widthMm), d: f0(lang, r.depthMm) }) + (i.shift ? `  ${t('canvas.grip.aspect')}` : ''),
        error: null,
        warning: null,
        command: resizeRect(el.id, r),
      };
    }
    case 'rotate': {
      if (el.type !== 'obstacle' && el.type !== 'component') return none('');
      const deg = rotationFromGrip(el.position, i.raw, i.alt ? 0 : ROTATE_STEP_DEG);
      if (deg === null) return none('');
      const v = formatNumber(lang, deg, i.alt ? 1 : 0);
      return {
        overrides: { [el.id]: { ...el, rotationDeg: deg } },
        label: t(i.alt ? 'canvas.grip.rotateFree' : 'canvas.grip.rotate', { v, step: ROTATE_STEP_DEG }),
        error: null,
        warning: null,
        command: rotateElement(el.id, deg),
      };
    }
    case 'wall-end': {
      if (el.type !== 'wall') return none('');
      const end = (grip.index === 1 ? 1 : 0) as 0 | 1;
      const other = end === 0 ? el.end : el.start;
      const L = dist(other, target);
      const a = end === 1 ? angleDeg(sub(target, other)) : angleDeg(sub(other, target));
      const label = t('canvas.grip.wall', { l: f0(lang, L), a: formatNumber(lang, a, 1) });
      if (L < 1) return none(label, t('canvas.grip.zeroLength'));
      const plan = planWallEdit(project.elements, [{ wallId: el.id, end, to: target }], (e) => isEditable(project, e));
      if (!isWallPlanValid(plan)) return none(label, t('canvas.grip.zeroLength'));
      const pv = wallPreview(project, plan);
      return { overrides: pv.overrides, label, error: null, warning: pv.warning, command: setWallEndpoint(el.id, end, target) };
    }
    case 'wall-mid': {
      if (el.type !== 'wall') return none('');
      const delta = sub(target, grip.pos);
      const plan = planWallEdit(project.elements, [
        { wallId: el.id, end: 0, to: { x: el.start.x + delta.x, y: el.start.y + delta.y } },
        { wallId: el.id, end: 1, to: { x: el.end.x + delta.x, y: el.end.y + delta.y } },
      ], (e) => isEditable(project, e));
      if (!isWallPlanValid(plan)) return none('', t('canvas.grip.zeroLength'));
      const pv = wallPreview(project, plan);
      return {
        overrides: pv.overrides,
        label: t('canvas.moveDelta', { dx: f0(lang, delta.x), dy: f0(lang, delta.y) }),
        error: null,
        warning: pv.warning,
        command: moveWall(el.id, delta),
      };
    }
    case 'room-vertex':
    case 'room-edge': {
      if (el.type !== 'room' || grip.index === undefined) return none('');
      let outline: Vec2[];
      let label: string;
      let command: Command;
      if (grip.kind === 'room-vertex') {
        outline = moveRoomVertexOutline(el.outline, grip.index, target);
        label = t('canvas.grip.vertex', { x: f0(lang, target.x), y: f0(lang, target.y) });
        command = moveRoomVertex(el.id, grip.index, target);
      } else {
        const d = edgeDragDistance(el.outline, grip.index, grip.pos, target);
        outline = moveRoomEdgeOutline(el.outline, grip.index, d);
        label = t('canvas.grip.edge', { v: f0(lang, d) });
        command = moveRoomEdge(el.id, grip.index, d);
      }
      const prob = outlineProblem(outline);
      return {
        overrides: { [el.id]: { ...el, outline } },
        label,
        error: prob ? t(`canvas.grip.outline.${prob}`) : null,
        warning: null,
        command: prob ? null : command,
      };
    }
    case 'opening-move':
    case 'opening-jamb': {
      if (el.type !== 'opening') return none('');
      const host = project.elements[el.hostWallId];
      if (host?.type !== 'wall') return none('');
      const r = grip.kind === 'opening-move'
        ? slideOpeningTo(el, host, target)
        : resizeOpeningByJamb(el, host, grip.index === 1 ? 1 : 0, target);
      const label = grip.kind === 'opening-move'
        ? t('canvas.grip.offset', { v: f0(lang, r.offsetAlongMm) })
        : t('canvas.grip.openingWidth', { w: f0(lang, r.widthMm), v: f0(lang, r.offsetAlongMm) });
      const error = r.ok ? null : t('canvas.opening.invalid', { kind: t(`shell.openingKind.${el.openingKind}`), reason: t(`canvas.fit.${r.reason}`) });
      return {
        overrides: { [el.id]: { ...el, offsetAlongMm: r.offsetAlongMm, widthMm: r.widthMm } },
        label,
        error,
        warning: null,
        command: !r.ok ? null : grip.kind === 'opening-move' ? slideOpening(el.id, r.offsetAlongMm, r.widthMm) : resizeOpening(el.id, r.offsetAlongMm, r.widthMm),
      };
    }
    case 'route-point':
      return routePointEdit(i, el);
    default:
      return none('');
  }
}

function routePointEdit(i: GripEditInput, el: Element): GripEdit {
  const { project, grip, target, lang } = i;
  if (el.type !== 'route' || grip.index === undefined) return { overrides: {}, label: '', error: null, warning: null, command: null };
  const idx = grip.index;
  const old = el.points[idx]!;
  const isEnd = idx === 0 || idx === el.points.length - 1;
  const key = idx === 0 ? 'fromPort' : 'toPort';
  let p: Vec3 = { x: target.x, y: target.y, z: old.z };
  let attach: { elementId: Id; portId: Id } | null | undefined;
  let status = '';
  let error: string | null = null;
  if (isEnd) {
    const port = findPortAt(listWorldPorts(project), target, PORT_PICK_PX / i.scale, {
      zHint: old.z, ...(i.snap?.kind === 'port' ? { sourceIds: i.snap.sourceIds } : {}),
    });
    const decision = decideAttach(port, el.network, canConnect);
    if (decision.kind === 'attach') {
      p = { ...decision.port.position };
      attach = { elementId: decision.port.elementId, portId: decision.port.portId };
      status = t('canvas.grip.attach', { port: decision.port.name });
    } else if (decision.kind === 'reject') {
      error = t('canvas.grip.portReject', { port: decision.port.name });
    } else if (el[key]) {
      attach = null;
      status = t('canvas.grip.detach');
    }
  }
  const points = el.points.map((q, k) => (k === idx ? p : q));
  const next: RouteElement = { ...el, points };
  if (attach) next[key] = attach;
  else if (attach === null) delete next[key];
  const prev = el.points[idx === 0 ? 1 : idx - 1]!;
  const label = [t('canvas.grip.vertex', { x: f0(lang, p.x), y: f0(lang, p.y) }), t('canvas.dyn.length', { v: f0(lang, Math.hypot(p.x - prev.x, p.y - prev.y)) }), status]
    .filter(Boolean).join('  ');
  return { overrides: { [el.id]: next }, label, error, warning: null, command: error ? null : setRoutePoint(el.id, idx, p, attach) };
}
