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
import { area, boundingBox, centroid, componentFootprint, componentTransform, normalizeAngleDeg, openingWorld, portWorld, zoneWorldPolygon, perp, scale as vscale, add } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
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

const ROOM_FILL: Record<RoomElement['roomKind'], { color: string; opacity: number }> = {
  room: { color: 'var(--color-accent)', opacity: 0.07 },
  storage: { color: 'var(--color-draw-fuel)', opacity: 0.1 },
  culvert: { color: 'var(--color-ink-3)', opacity: 0.1 },
  shaft: { color: 'var(--color-ink-3)', opacity: 0.18 },
  outdoor: { color: 'var(--color-ok)', opacity: 0.07 },
};

export const RoomView = memo(function RoomView({ el }: { el: RoomElement }) {
  const lang = useLang();
  const f = ROOM_FILL[el.roomKind];
  const ps = phaseStyle(el.phase, 'var(--color-ink-3)', false);
  const culvert = el.roomKind === 'culvert';
  const c = centroid(el.outline);
  const m2 = area(el.outline) / 1e6;
  const bb = boundingBox(el.outline);
  const wMm = bb.maxX - bb.minX;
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
  const sz = componentSize(def);
  const color = def ? CATEGORY_COLOR[def.category] : 'var(--color-danger)';
  const ps = phaseStyle(el.phase, color, false);
  const stroke = ps.stroke;
  const m = componentTransform(el);
  const circle = def?.shape === 'cylinder';
  const r = Math.min(sz.widthMm, sz.depthMm) / 2;
  const label = el.name || def?.name || t('canvas.missingDef');
  const fb = boundingBox(componentFootprint(el, sz));
  const fpW = fb.maxX - fb.minX; // label sits at the footprint centre, so it must fit inside the footprint width
  return (
    <g>
      {def?.zones.map((z) => (
        <polygon
          key={z.id}
          points={pts(zoneWorldPolygon(el, z))}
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
        const c = NETWORK_COLOR[p.network];
        const dir = { x: pw.direction.x, y: pw.direction.y };
        const dl = Math.hypot(dir.x, dir.y) || 1;
        return (
          <ScreenFrame key={p.id} at={pw.position}>
            <line x1={0} y1={0} x2={(dir.x / dl) * 9} y2={(-dir.y / dl) * 9} stroke={c} strokeWidth={1.5} />
            <circle r={3.5} fill="var(--color-paper)" stroke={c} strokeWidth={1.5} />
          </ScreenFrame>
        );
      })}
      <FitLabel footprintMm={fpW} at={el.position} text={label} weight={500} />
    </g>
  );
});

export const RouteView = memo(function RouteView({ el }: { el: RouteElement }) {
  const color = NETWORK_COLOR[el.network];
  const ps = phaseStyle(el.phase, color, false);
  const stroke = el.phase === 'demolish' ? ps.stroke : color;
  const p = el.points.map((q) => ({ x: q.x, y: q.y }));
  return (
    <g strokeLinejoin="round" strokeLinecap="round" fill="none">
      <polyline points={pts(p)} stroke={stroke} strokeOpacity={0.28} strokeWidth={el.diameterMm} />
      <polyline points={pts(p)} stroke={stroke} strokeWidth={el.phase === 'proposed' ? 2 : 1.5} strokeDasharray={ps.dash} vectorEffect={NS} />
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
