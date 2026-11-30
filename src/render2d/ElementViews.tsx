/**
 * Memoised SVG renderers, one per element type. They live inside the world <g> (mm units,
 * Y up). Strokes use non-scaling-stroke; text/ports use <ScreenFrame> so they stay a fixed
 * pixel size (the world <g> exposes --zs = px per mm).
 */
import { memo, type ReactNode } from 'react';
import type {
  Asset, ComponentDefinition, ComponentElement, DimensionElement, ObstacleElement, OpeningElement, ReferenceImageElement,
  RoomElement, RouteElement, WallElement, Vec2,
} from '@/domain/schema';
import { angleDeg, area, boundingBox, componentFootprint, componentTransform, normalizeAngleDeg, openingWorld, portWorld, zoneWorldPolygon, perp, scale as vscale, add } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import type { NetworkKind, Vec3 } from '@/domain/schema';
import { CATEGORY_COLOR, NETWORK_COLOR, pathOf, phaseStyle, pts } from './drawStyle';
import { componentSize, dimensionGeom, doorGeom, wallPieces } from './shapes';

const NS = 'non-scaling-stroke' as const;

/** Places children at world point `at`, drawn at screen scale (1 unit = 1 px, Y down). */
export function ScreenFrame({ at, rotateDeg = 0, children }: { at: Vec2; rotateDeg?: number; children: ReactNode }) {
  return (
    <g
      style={{
        transform: `translate(${at.x}px, ${at.y}px) scale(calc(1 / var(--zs)), calc(-1 / var(--zs)))${rotateDeg ? ` rotate(${rotateDeg}deg)` : ''}`,
      }}
    >
      {children}
    </g>
  );
}

export function Label({ at, text, size = 11, color = 'var(--color-ink)', rotateDeg, dy = 0, weight = 400, halo = 3 }: {
  at: Vec2; text: string; size?: number; color?: string; rotateDeg?: number; dy?: number; weight?: number;
  /** Paper-coloured halo width in px (drawn behind the glyphs via paint-order). */
  halo?: number;
}) {
  return (
    <ScreenFrame at={at} rotateDeg={rotateDeg}>
      <text
        textAnchor="middle"
        dominantBaseline="central"
        y={dy}
        fontSize={size}
        fontWeight={weight}
        fill={color}
        stroke="var(--color-paper)"
        strokeWidth={halo}
        strokeLinejoin="round"
        paintOrder="stroke"
        style={{ fontFamily: 'var(--font-sans)', fontFeatureSettings: "'tnum' 1" }}
      >
        {text}
      </text>
    </ScreenFrame>
  );
}

/**
 * Label that disappears when its estimated rendered width (0.6 x font px per char) exceeds the
 * element's on-screen footprint width. Subscribes to the zoom only as a boolean, so it re-renders
 * when the label starts/stops fitting, not on every zoom step.
 */
export function FitLabel({ footprintMm, ...props }: Parameters<typeof Label>[0] & { footprintMm: number }) {
  const estPx = props.text.length * 0.6 * (props.size ?? 11);
  const fits = useUiStore((s) => estPx <= footprintMm * s.camera.scale);
  return fits ? <Label {...props} /> : null;
}

export function useLang() {
  return useUiStore((s) => s.language);
}

/** element id -> connected port ids (from route fromPort/toPort), cached per `elements` object. */
const connectedCache = new WeakMap<object, Map<string, string[]>>();
function connectedPorts(elements: Record<string, { type: string }>): Map<string, string[]> {
  let m = connectedCache.get(elements);
  if (m) return m;
  m = new Map();
  for (const e of Object.values(elements)) {
    if (e.type !== 'route') continue;
    for (const r of [(e as RouteElement).fromPort, (e as RouteElement).toPort]) {
      if (!r) continue;
      const l = m.get(r.elementId);
      if (l) l.push(r.portId);
      else m.set(r.elementId, [r.portId]);
    }
  }
  connectedCache.set(elements, m);
  return m;
}

/** Port ids of `elementId` that a route is attached to; a stable string so renders only change when it does. */
export function useConnectedPortKey(elementId: string): string {
  return useProjectStore((s) => (s.project ? (connectedPorts(s.project.elements).get(elementId) ?? []).slice().sort().join('|') : ''));
}

/** Port marker: direction tick + circle in the network colour; filled when connected, hollow when free. */
export function PortGlyph({ at, direction, network, connected }: { at: Vec2; direction: { x: number; y: number }; network: NetworkKind; connected: boolean }) {
  const c = NETWORK_COLOR[network];
  const dl = Math.hypot(direction.x, direction.y);
  return (
    <ScreenFrame at={at}>
      {dl > 1e-6 && <line x1={0} y1={0} x2={(direction.x / dl) * 9} y2={(-direction.y / dl) * 9} stroke={c} strokeWidth={1.5} />}
      <circle r={3.5} fill={connected ? c : 'var(--color-paper)'} stroke={c} strokeWidth={1.5} />
    </ScreenFrame>
  );
}

const ROOM_FILL: Record<RoomElement['roomKind'], { color: string; opacity: number }> = {
  room: { color: 'var(--color-accent)', opacity: 0.07 },
  storage: { color: 'var(--color-draw-fuel)', opacity: 0.1 },
  culvert: { color: 'var(--color-ink-3)', opacity: 0.1 },
  shaft: { color: 'var(--color-ink-3)', opacity: 0.18 },
  outdoor: { color: 'var(--color-ok)', opacity: 0.07 },
};

export const RoomView = memo(function RoomView({ el, labelX, labelY }: { el: RoomElement; labelX: number; labelY: number }) {
  const lang = useLang();
  const f = ROOM_FILL[el.roomKind];
  const ps = phaseStyle(el.phase, 'var(--color-ink-3)', false);
  const culvert = el.roomKind === 'culvert';
  const c = { x: labelX, y: labelY };
  const m2 = area(el.outline) / 1e6;
  const bb = boundingBox(el.outline);
  const wMm = bb.maxX - bb.minX;
  const connectedOut = new Set(useConnectedPortKey(el.id).split('|'));
  const d = pathOf([el.outline]);
  return (
    <g>
      <path d={d} fill={f.color} fillOpacity={f.opacity * ps.fillK} />
      {culvert && <path d={d} fill="url(#pp-hatch)" />}
      <path
        d={d}
        fill="none"
        stroke={el.phase === 'existing' ? 'var(--color-ink-3)' : ps.stroke}
        strokeWidth={1}
        strokeDasharray={culvert ? '6 4' : ps.dash}
        vectorEffect={NS}
      />
      <FitLabel footprintMm={wMm} at={c} text={el.name} dy={-7} weight={500} color="var(--color-ink-2)" />
      <FitLabel footprintMm={wMm} at={c} text={`${formatNumber(lang, m2, 1)} m²`} dy={7} size={10} color="var(--color-ink-3)" />
      {el.storage?.outputs.map((o) => (
        <PortGlyph key={o.id} at={o.position} direction={o.direction} network="fuel" connected={connectedOut.has(o.id)} />
      ))}
      {culvert && (
        <FitLabel footprintMm={wMm} at={c} text={t('canvas.elevation', { z: formatNumber(lang, el.floorElevationMm / 1000, 2) })} dy={20} size={10} color="var(--color-ink-3)" />
      )}
    </g>
  );
});

const sameList = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export const WallView = memo(
  function WallView({ el, openings }: { el: WallElement; openings: readonly OpeningElement[] }) {
    const ps = phaseStyle(el.phase, 'var(--color-draw-building)');
    const pieces = wallPieces(el, openings);
    const demolish = el.phase === 'demolish';
    return (
      <g>
        {pieces.map((p, i) => (
          <polygon
            key={i}
            points={pts(p)}
            fill={demolish ? 'var(--color-danger)' : ps.stroke}
            fillOpacity={demolish ? 0.18 : 1}
            stroke={ps.stroke}
            strokeWidth={0.75}
            strokeDasharray={ps.dash}
            vectorEffect={NS}
          />
        ))}
      </g>
    );
  },
  (a, b) => a.el === b.el && sameList(a.openings, b.openings),
);

const hair = { vectorEffect: NS, fill: 'none' } as const;

export const OpeningView = memo(function OpeningView({ el, host }: { el: OpeningElement; host: WallElement }) {
  const ow = openingWorld(el, host);
  const n = perp(ow.direction);
  const h = host.thicknessMm / 2;
  const off = (p: Vec2, k: number) => add(p, vscale(n, k));
  const ink = el.phase === 'demolish' ? 'var(--color-danger)' : el.phase === 'proposed' ? 'var(--color-accent)' : 'var(--color-draw-building)';
  const dash = el.phase === 'demolish' ? '5 3' : undefined;
  const line = (a: Vec2, b: Vec2, w: number, key: string, extra?: string) => (
    <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ink} strokeWidth={w} strokeDasharray={extra ?? dash} {...hair} />
  );
  const parts: ReactNode[] = [
    line(off(ow.start, -h), off(ow.start, h), 1, 'j1'),
    line(off(ow.end, -h), off(ow.end, h), 1, 'j2'),
  ];
  if (el.openingKind === 'window') {
    for (const k of [-h, -h / 3, h / 3, h]) parts.push(line(off(ow.start, k), off(ow.end, k), k === h || k === -h ? 1 : 0.6, `w${k}`));
  } else if (el.openingKind === 'door') {
    const g = doorGeom(el, host);
    if (g) {
      parts.push(line(g.hinge, g.openEnd, 1.5, 'leaf'));
      parts.push(
        <path
          key="arc"
          d={`M${g.closedEnd.x} ${g.closedEnd.y}A${g.radius} ${g.radius} 0 0 ${g.sweep} ${g.openEnd.x} ${g.openEnd.y}`}
          stroke={ink}
          strokeWidth={0.75}
          strokeDasharray={dash}
          {...hair}
        />,
      );
    } else parts.push(line(ow.start, ow.end, 0.75, 'thr'));
  } else {
    parts.push(line(ow.start, ow.end, 0.6, 'o', '4 3'));
  }
  return <g>{parts}</g>;
});

export const ObstacleView = memo(function ObstacleView({ el }: { el: ObstacleElement }) {
  const ps = phaseStyle(el.phase, 'var(--color-draw-building)');
  const column = el.obstacleKind === 'column';
  const hw = el.widthMm / 2;
  const hd = el.depthMm / 2;
  return (
    <g transform={`translate(${el.position.x} ${el.position.y}) rotate(${el.rotationDeg})`}>
      <rect
        x={-hw} y={-hd} width={el.widthMm} height={el.depthMm}
        fill={column ? ps.stroke : 'var(--color-ink-3)'}
        fillOpacity={column ? (el.phase === 'demolish' ? 0.2 : 0.85) : 0.1}
        stroke={ps.stroke} strokeWidth={1} strokeDasharray={ps.dash} vectorEffect={NS}
      />
      {!column && (
        <path d={`M${-hw} ${-hd}L${hw} ${hd}M${-hw} ${hd}L${hw} ${-hd}`} stroke={ps.stroke} strokeWidth={0.75} strokeDasharray={ps.dash} {...hair} />
      )}
    </g>
  );
});

const ZONE_COLOR = {
  maintenance: 'var(--color-warn)',
  hatch: 'var(--color-accent)',
  'door-swing': 'var(--color-accent)',
  access: 'var(--color-ok)',
} as const;

export const ComponentView = memo(function ComponentView({ el, def }: { el: ComponentElement; def: ComponentDefinition | undefined }) {
  const sz = componentSize(def, el);
  const color = def ? CATEGORY_COLOR[def.category] : 'var(--color-danger)';
  const ps = phaseStyle(el.phase, color, false);
  const stroke = ps.stroke;
  const m = componentTransform(el);
  const circle = def?.shape === 'cylinder';
  const r = Math.min(sz.widthMm, sz.depthMm) / 2;
  const label = el.name || def?.name || t('canvas.missingDef');
  const fb = boundingBox(componentFootprint(el, sz));
  const connected = new Set(useConnectedPortKey(el.id).split('|'));
  const fpW = fb.maxX - fb.minX; // label sits at the footprint centre, so it must fit inside the footprint width
  return (
    <g>
      {def?.zones.map((z) => (
        <polygon
          key={z.id}
          points={pts(zoneWorldPolygon(el, z, def))}
          fill={ZONE_COLOR[z.kind]} fillOpacity={0.07}
          stroke={ZONE_COLOR[z.kind]} strokeWidth={1} strokeDasharray="5 4" strokeOpacity={0.8} vectorEffect={NS}
        />
      ))}
      <g transform={`matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx} ${m.ty})`}>
        {circle ? (
          <circle r={r} fill={color} fillOpacity={0.1 * ps.fillK} stroke={stroke} strokeWidth={1.5} strokeDasharray={ps.dash ?? (def ? undefined : '5 3')} vectorEffect={NS} />
        ) : (
          <rect
            x={-sz.widthMm / 2} y={-sz.depthMm / 2} width={sz.widthMm} height={sz.depthMm}
            fill={color} fillOpacity={0.1 * ps.fillK} stroke={stroke} strokeWidth={1.5}
            strokeDasharray={ps.dash ?? (def ? undefined : '5 3')} vectorEffect={NS}
          />
        )}
      </g>
      {def?.ports.map((p) => {
        const pw = portWorld(el, def, p);
        return <PortGlyph key={p.id} at={pw.position} direction={pw.direction} network={p.network} connected={connected.has(p.id)} />;
      })}
      <FitLabel footprintMm={fpW} at={el.position} text={label} weight={500} />
    </g>
  );
});

/** Networks whose flow direction equals the route point order. */
const FLOW_ARROW: ReadonlySet<NetworkKind> = new Set<NetworkKind>(['water-supply', 'fuel', 'flue-gas']);
/** Zoom (px/mm) from which elevation labels are drawn. */
const ROUTE_LABEL_SCALE = 0.1;
const ARROW_MIN_SEG_PX = 90;

const zText = (lang: 'sv' | 'en', z: number) => `z ${z < 0 ? '−' : '+'}${formatNumber(lang, Math.abs(z), 0)}`;
const samePlan = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y) < 0.5;

export const RouteView = memo(function RouteView({ el }: { el: RouteElement }) {
  const lang = useLang();
  // Quarter-octave zoom band: arrows/labels re-evaluate only when the zoom changes noticeably.
  const band = useUiStore((s) => Math.floor(Math.log2(s.camera.scale) * 4));
  const scale = 2 ** (band / 4);
  const color = NETWORK_COLOR[el.network];
  const ps = phaseStyle(el.phase, color, false);
  const stroke = el.phase === 'demolish' ? ps.stroke : color;
  const pl = el.points;
  const p = pl.map((q) => ({ x: q.x, y: q.y }));
  const wide = `max(calc(1.5px / var(--zs)), ${el.diameterMm}px)`;
  const labelsOn = scale >= ROUTE_LABEL_SCALE;

  const risers: Array<{ at: Vec3; down: boolean; i: number }> = [];
  for (let i = 0; i + 1 < pl.length; i++) {
    if (samePlan(pl[i]!, pl[i + 1]!) && Math.abs(pl[i + 1]!.z - pl[i]!.z) > 0.5) risers.push({ at: pl[i]!, down: pl[i + 1]!.z < pl[i]!.z, i });
  }
  const riserStart = new Set(risers.map((r) => r.i));
  const riserEnd = new Set(risers.map((r) => r.i + 1));

  const arrows: Array<{ at: Vec2; deg: number; key: number }> = [];
  if (FLOW_ARROW.has(el.network)) {
    for (let i = 0; i + 1 < pl.length; i++) {
      const a = pl[i]!;
      const b = pl[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len * scale >= ARROW_MIN_SEG_PX) arrows.push({ at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, deg: angleDeg({ x: b.x - a.x, y: b.y - a.y }), key: i });
    }
  }

  // Elevation labels: first point, last point, and every point whose z differs from the previous one (riser pairs share one label).
  const labels: Array<{ at: Vec3; text: string }> = [];
  if (labelsOn) {
    for (let i = 0; i < pl.length; i++) {
      if (riserEnd.has(i)) continue;
      const q = pl[i]!;
      const prev = pl[i - 1];
      const next = pl[i + 1];
      if (riserStart.has(i) && next) labels.push({ at: q, text: `${zText(lang, q.z)} → ${zText(lang, next.z).slice(2)}` });
      else if (i === 0 || i === pl.length - 1 || !prev || Math.abs(prev.z - q.z) > 0.5) labels.push({ at: q, text: zText(lang, q.z) });
    }
  }

  const first = pl[0];
  const last = pl[pl.length - 1];
  return (
    <g strokeLinejoin="round" strokeLinecap="round" fill="none">
      <polyline points={pts(p)} stroke={stroke} strokeOpacity={0.28} style={{ strokeWidth: wide }} strokeWidth={el.diameterMm} />
      <polyline points={pts(p)} stroke={stroke} strokeWidth={el.phase === 'proposed' ? 2 : 1.5} strokeDasharray={ps.dash} vectorEffect={NS} />
      {pl.slice(1, -1).map((q, i) =>
        riserStart.has(i + 1) || riserEnd.has(i + 1) ? null : (
          <ScreenFrame key={`b${i}`} at={q}>
            <circle r={2.5} fill={stroke} stroke="none" />
          </ScreenFrame>
        ),
      )}
      {arrows.map((a) => (
        <ScreenFrame key={`a${a.key}`} at={a.at} rotateDeg={-a.deg}>
          <path d="M5 0L-4 3.5L-4 -3.5Z" fill={stroke} stroke="var(--color-paper)" strokeWidth={0.75} />
        </ScreenFrame>
      ))}
      {risers.map((r) => (
        <ScreenFrame key={`r${r.i}`} at={r.at}>
          <circle r={5.5} fill="var(--color-paper)" stroke={stroke} strokeWidth={1.5} />
          {r.down ? <path d="M-2.6 -2.6L2.6 2.6M2.6 -2.6L-2.6 2.6" stroke={stroke} strokeWidth={1.25} /> : <circle r={1.8} fill={stroke} stroke="none" />}
        </ScreenFrame>
      ))}
      {[{ q: first, port: el.fromPort }, { q: last, port: el.toPort }].map(({ q, port }, i) =>
        q && !port ? (
          <ScreenFrame key={`e${i}`} at={q}>
            <rect x={-3.5} y={-3.5} width={7} height={7} fill="var(--color-paper)" stroke={stroke} strokeWidth={1.25} />
          </ScreenFrame>
        ) : null,
      )}
      {labels.map((l, i) => (
        <Label key={`l${i}`} at={l.at} text={l.text} dy={-13} size={10} color="var(--color-ink-2)" />
      ))}
    </g>
  );
});

export const DimensionView = memo(function DimensionView({ el }: { el: DimensionElement }) {
  const lang = useLang();
  const g = dimensionGeom(el);
  if (g.length === 0) return null;
  const ink = 'var(--color-ink-2)';
  const GAP = 100;
  const OVER = 150;
  const ext = (p: Vec2, p2: Vec2) => {
    const sgn = Math.sign(el.offsetMm) || 1;
    return [add(p, vscale(g.n, sgn * GAP)), add(p2, vscale(g.n, sgn * OVER))] as const;
  };
  const [e1a, e1b] = ext(el.a, g.a2);
  const [e2a, e2b] = ext(el.b, g.b2);
  const ang = Math.atan2(g.d.y, g.d.x) * (180 / Math.PI);
  const readable = normalizeAngleDeg(ang) > 90 && normalizeAngleDeg(ang) <= 270 ? ang + 180 : ang;
  const mid = { x: (g.a2.x + g.b2.x) / 2, y: (g.a2.y + g.b2.y) / 2 };
  const tick = (p: Vec2) => {
    const k = 8; // px, drawn via ScreenFrame so the slash is always 45 deg on screen
    return (
      <ScreenFrame key={`${p.x},${p.y}`} at={p}>
        <line x1={-k / 2} y1={k / 2} x2={k / 2} y2={-k / 2} stroke={ink} strokeWidth={1.5} />
      </ScreenFrame>
    );
  };
  return (
    <g stroke={ink} strokeWidth={0.75} {...hair}>
      <line x1={e1a.x} y1={e1a.y} x2={e1b.x} y2={e1b.y} {...hair} />
      <line x1={e2a.x} y1={e2a.y} x2={e2b.x} y2={e2b.y} {...hair} />
      <line x1={g.a2.x} y1={g.a2.y} x2={g.b2.x} y2={g.b2.y} {...hair} />
      {tick(g.a2)}
      {tick(g.b2)}
      <Label at={mid} text={formatNumber(lang, g.length, 0)} rotateDeg={-readable} dy={-9} size={11} color="var(--color-ink)" halo={5} />
    </g>
  );
});

export const ReferenceImageView = memo(function ReferenceImageView({ el, asset }: { el: ReferenceImageElement; asset: Asset | undefined }) {
  if (!asset) return null;
  const k = el.mmPerPixel;
  return (
    <image
      href={asset.dataUrl}
      width={asset.widthPx}
      height={asset.heightPx}
      opacity={el.opacity}
      preserveAspectRatio="none"
      transform={`translate(${el.position.x} ${el.position.y}) rotate(${el.rotationDeg}) translate(0 ${asset.heightPx * k}) scale(${k} ${-k})`}
    />
  );
});
