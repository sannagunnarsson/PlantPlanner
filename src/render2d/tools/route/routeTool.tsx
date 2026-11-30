/**
 * Route tool: polyline of a technical network with a z (elevation) per point.
 *
 *   network   keyword (bränsle, framledning, retur, ventilation, rökgas, el, egen) or start on a port
 *   options   "d 80" diameter, "z 2400" elevation applied to the following points
 *   points    click/snap, x;y, @dx;dy, @len<ang, plain length, "=" (same XY as the previous point)
 *   ports     a point on a compatible port uses its exact XYZ; ending on a port finishes the route;
 *             an incompatible end port is rejected (Enter still finishes the route unattached)
 * One finished route = one command.
 */
import type { NetworkKind, Vec2, Vec3 } from '@/domain/schema';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { addElements } from '@/commands/elements';
import { sub } from '@/geometry';
import { canConnect } from '@/networks/compat';
import { listWorldPorts } from '@/networks/ports';
import type { WorldPort } from '@/networks/types';
import { routeMetrics } from '@/networks/routes';
import { Label, ScreenFrame } from '../../ElementViews';
import { NETWORK_COLOR } from '../../drawStyle';
import { registerTool } from '../registry';
import type { InteractiveTool, ToolContext } from '../types';
import { lengthOption, looksLikePoint, matchOption, parsePointInput } from '../draw/input';
import { PGroup, PLine, PVertex, ACCENT } from '../draw/preview';
import {
  buildRoute, decideAttach, findPortAt, initialDiameter, initialZ, isSameXyWord, layerForNetwork, parseNetworkKeyword,
  phaseForAttachments, pushPoint3, samePoint3, segmentReadout, to3, DEFAULT_DIAMETER_MM, DEFAULT_Z_MM,
} from './logic';

const END_WORDS = new Set(['e', 'end', 'klar', 'slut']);
const PORT_PICK_PX = 12;
const PORT_TYPED_TOL_MM = 20;
const fmt = (n: number, d = 0) => formatNumber(useUiStore.getState().language, n, d);
const netName = (n: NetworkKind) => t(`shell.network.${n}`);
const xy = (p: Vec3): Vec2 => ({ x: p.x, y: p.y });

/** Network preset for the next route tool session (set by the Systems menu before activating the tool). */
let presetNetwork: NetworkKind | null = null;
export function presetRouteNetwork(n: NetworkKind | null): void {
  presetNetwork = n;
}

export function createRouteTool(): InteractiveTool {
  let network: NetworkKind | null = presetNetwork;
  presetNetwork = null;
  let points: Vec3[] = [];
  let z = DEFAULT_Z_MM;
  let typedZ: number | null = null;
  let typedD: number | null = null;
  let diameter = DEFAULT_DIAMETER_MM;
  let fromPort: WorldPort | null = null;
  let cursor: Vec2 | null = null;
  let hover: { port: WorldPort; ok: boolean } | null = null;
  let restoreOrtho = false;
  let portCache: { project: unknown; ports: WorldPort[] } | null = null;

  const portsOf = (ctx: ToolContext): WorldPort[] => {
    if (portCache?.project !== ctx.project) portCache = { project: ctx.project, ports: listWorldPorts(ctx.project) };
    return portCache.ports;
  };

  const resetRoute = () => {
    points = [];
    fromPort = null;
    hover = null;
  };

  const finish = (ctx: ToolContext, toPort: WorldPort | null): boolean => {
    if (points.length < 2 || !network) {
      ctx.error(t('route.err.tooFew'));
      return false;
    }
    const refs = [fromPort ? { elementId: fromPort.elementId, portId: fromPort.portId } : undefined, toPort ? { elementId: toPort.elementId, portId: toPort.portId } : undefined];
    const { phase, alternativeIds } = phaseForAttachments(ctx.project, refs, ctx.activeAlternativeId);
    const route = buildRoute({
      network, points, diameterMm: diameter, levelId: ctx.levelId, phase, alternativeIds,
      layerId: layerForNetwork(network, new Set(ctx.project.layers.map((l) => l.id)), ctx.layerFor('route')),
      ...(refs[0] ? { fromPort: refs[0] } : {}), ...(refs[1] ? { toPort: refs[1] } : {}),
    });
    const nRoutes = Object.values(ctx.project.elements).filter((e) => e.type === 'route').length;
    route.name = `${netName(network)} ${nRoutes + 1}`;
    ctx.execute(addElements([route]));
    ctx.select([route.id]);
    const att = (fromPort ? t('route.created.from', { port: fromPort.name }) : '') + (toPort ? t('route.created.to', { port: toPort.name }) : '');
    ctx.print(t('route.created', { n: route.points.length, len: fmt(routeMetrics(route).totalLengthMm / 1000, 2), net: netName(network), att }));
    resetRoute();
    ctx.refresh();
    return true;
  };

  /** Add a point at plan position `at`, attaching to a port when one is there. */
  const addAt = (at: Vec2, ctx: ToolContext, o: { sourceIds?: readonly string[]; tolMm: number; plain?: boolean; pointer?: boolean }) => {
    const port = o.plain ? null : findPortAt(portsOf(ctx), at, o.tolMm, { zHint: z, ...(o.sourceIds ? { sourceIds: o.sourceIds } : {}) });
    const decision = decideAttach(port, network, canConnect);
    if (points.length === 0) {
      if (decision.kind === 'reject') {
        ctx.error(t('route.err.startIncompat', { port: decision.port.name, pnet: netName(decision.port.network), net: netName(network!) }));
        return;
      }
      if (decision.kind === 'attach') {
        network ??= decision.port.network;
        fromPort = decision.port;
        z = initialZ(decision.port, typedZ);
        diameter = initialDiameter(decision.port, typedD);
        points = [{ ...decision.port.position }];
        ctx.print(t('route.attached', { port: decision.port.name }));
      } else {
        if (!network) {
          ctx.error(t('route.err.chooseNet'));
          return;
        }
        points = [to3(at, z)];
      }
      ctx.refresh();
      return;
    }
    if (decision.kind === 'reject') {
      ctx.error(t('route.err.endIncompat', { port: decision.port.name, pnet: netName(decision.port.network), net: netName(network!) }));
      return;
    }
    if (decision.kind === 'attach' && !(fromPort && decision.port.elementId === fromPort.elementId && decision.port.portId === fromPort.portId)) {
      points = pushPoint3(points, { ...decision.port.position });
      finish(ctx, decision.port);
      return;
    }
    const p = to3(at, z);
    if (samePoint3(points[points.length - 1]!, p)) {
      // A repeated click (e.g. the second half of a double-click that finishes the route) is ignored silently.
      if (!o.pointer) ctx.error(t('route.err.dup'));
      return;
    }
    points = pushPoint3(points, p);
    ctx.refresh();
  };

  const prompt = (): string => {
    if (points.length === 0) {
      return network
        ? t('route.prompt.start', { net: netName(network), d: fmt(diameter), z: fmt(z) })
        : t('route.prompt.chooseNet');
    }
    return t('route.prompt.next', { net: netName(network!), d: fmt(diameter), z: fmt(z) });
  };

  return {
    id: 'route',
    prompt,
    anchor: () => (points.length ? xy(points[points.length - 1]!) : null),
    onActivate: () => {
      const ui = useUiStore.getState();
      restoreOrtho = !ui.snap.ortho;
      if (restoreOrtho) ui.setSnap({ ortho: true });
    },
    onDeactivate: () => {
      resetRoute();
      const ui = useUiStore.getState();
      if (restoreOrtho && ui.snap.ortho) ui.setSnap({ ortho: false });
      restoreOrtho = false;
    },
    onPointerDown: (p, ctx) => addAt(p.world, ctx, { pointer: true, tolMm: PORT_PICK_PX / ctx.scale, ...(p.snap?.kind === 'port' ? { sourceIds: p.snap.sourceIds } : {}) }),
    ownLabel: () => points.length > 0,
    onPointerMove: (p, ctx) => {
      cursor = p.world;
      const port = findPortAt(portsOf(ctx), p.world, PORT_PICK_PX / ctx.scale, { zHint: z, ...(p.snap?.kind === 'port' ? { sourceIds: p.snap.sourceIds } : {}) });
      hover = port ? { port, ok: decideAttach(port, network, canConnect).kind === 'attach' } : null;
      ctx.refresh();
    },
    onDoubleClick: (_p, ctx) => {
      if (points.length >= 2) finish(ctx, null);
    },
    onKey: (key, ctx) => {
      if (key === 'Enter') {
        if (points.length === 0) return false;
        if (points.length === 1) {
          resetRoute();
          ctx.refresh();
          return true;
        }
        return finish(ctx, null) || true;
      }
      if (key === 'Escape') {
        if (points.length === 0) return false;
        resetRoute();
        ctx.refresh();
        return true;
      }
      if (key === 'Backspace') {
        if (points.length === 0) return false;
        points = points.slice(0, -1);
        if (points.length === 0) fromPort = null;
        ctx.refresh();
        return true;
      }
      return false;
    },
    onInput: (text, ctx) => {
      const s = text.trim().toLowerCase();
      const net = parseNetworkKeyword(s);
      if (net) {
        if (points.length > 0) ctx.error(t(fromPort ? 'route.err.netLocked' : 'route.err.netStarted', { net: netName(network!) }));
        else {
          network = net;
          ctx.print(t('route.net.chosen', { net: netName(net) }));
          ctx.refresh();
        }
        return true;
      }
      if (END_WORDS.has(s)) {
        if (points.length >= 2) finish(ctx, null);
        else resetRoute();
        ctx.refresh();
        return true;
      }
      const zv = matchOption(s, ['z']);
      if (zv !== null) {
        if (zv === '') ctx.print(t('route.opt.z', { v: fmt(z) }));
        else {
          const r = lengthOption(s, ['z'], false);
          if (!r || !r.ok) ctx.error(t('route.err.noZ'));
          else {
            z = r.value;
            typedZ = r.value;
            ctx.print(t('route.opt.z', { v: fmt(z) }));
            ctx.refresh();
          }
        }
        return true;
      }
      const dv = lengthOption(s, ['d', 'dia', 'diameter', 'ø']);
      if (dv) {
        if (!dv.ok) ctx.error(t(`canvas.err.${dv.error}`));
        else {
          diameter = dv.value;
          typedD = dv.value;
          ctx.print(t('route.opt.d', { v: fmt(dv.value) }));
          ctx.refresh();
        }
        return true;
      }
      if (isSameXyWord(s)) {
        if (points.length === 0) ctx.error(t('route.err.noPrev'));
        else addAt(xy(points[points.length - 1]!), ctx, { tolMm: 0, plain: true });
        return true;
      }
      if (!looksLikePoint(s)) return false;
      const last = points.length ? xy(points[points.length - 1]!) : null;
      const prev = points.length > 1 ? xy(points[points.length - 2]!) : null;
      const r = parsePointInput(s, last, cursor, last && prev ? sub(last, prev) : undefined);
      if (!r.ok) {
        ctx.error(t(`canvas.err.${r.error}`));
        return true;
      }
      addAt(r.point, ctx, { tolMm: PORT_TYPED_TOL_MM });
      return true;
    },
    preview: () => {
      const color = network ? NETWORK_COLOR[network] : ACCENT;
      const last = points[points.length - 1];
      const end: Vec3 | null = cursor && last ? (hover ? hover.port.position : to3(cursor, z)) : null;
      const ro = last && end ? segmentReadout(last, end) : null;
      return (
        <PGroup testId="tool-preview-route">
          {points.length >= 2 && (
            <polyline
              points={points.map((q) => `${q.x},${q.y}`).join(' ')} fill="none" stroke={color} strokeOpacity={0.28}
              strokeWidth={diameter} strokeLinejoin="round" strokeLinecap="round"
            />
          )}
          {points.slice(1).map((q, i) => <PLine key={i} a={xy(points[i]!)} b={xy(q)} color={color} width={1.5} />)}
          {last && end && <PLine a={xy(last)} b={xy(end)} color={color} width={1.5} dashed />}
          {points.map((q, i) => <PVertex key={`v${i}`} at={xy(q)} color={color} size={5} />)}
          {last && end && ro && ro.lengthMm > 0.5 && (
            <Label
              at={{ x: (last.x + end.x) / 2, y: (last.y + end.y) / 2 }} dy={16} size={11} halo={4}
              text={t('route.live', { len: fmt(ro.lengthMm), inc: fmt(ro.inclinationDeg, 1), z: fmt(end.z) })}
            />
          )}
          {hover && (
            <ScreenFrame at={hover.port.position}>
              <circle r={9} fill={hover.ok ? 'var(--color-ok)' : 'var(--color-danger)'} fillOpacity={0.18} stroke={hover.ok ? 'var(--color-ok)' : 'var(--color-danger)'} strokeWidth={2} />
            </ScreenFrame>
          )}
        </PGroup>
      );
    },
  };
}

registerTool('route', createRouteTool);
