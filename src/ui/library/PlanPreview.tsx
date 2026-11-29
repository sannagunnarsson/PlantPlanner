import { useMemo } from 'react';
import { useT } from '@/i18n';
import { NETWORK_COLOR } from '@/render2d/drawStyle';
import { directionFrom, parseNum, type FormModel } from './editorModel';

const SIZE = 230;
const PAD = 16;

/** Small live top view of a component type: footprint, zones (dashed), ports (network colour + direction tick). Origin at centre. */
export function PlanPreview({ form }: { form: FormModel }) {
  const t = useT();
  const geom = useMemo(() => {
    const w = parseNum(form.widthMm), d = parseNum(form.depthMm);
    const okFoot = !!w && !!d && w > 0 && d > 0;
    const hw = okFoot ? w / 2 : 500, hd = okFoot ? d / 2 : 500;
    let ext = Math.max(hw, hd);
    const zones = form.zones.flatMap((z) => {
      const cx = parseNum(z.cx), cy = parseNum(z.cy), zw = parseNum(z.width), zd = parseNum(z.depth);
      if (cx === undefined || cy === undefined || !zw || !zd || [cx, cy, zw, zd].some(Number.isNaN)) return [];
      ext = Math.max(ext, Math.abs(cx) + zw / 2, Math.abs(cy) + zd / 2);
      return [{ id: z.id, cx, cy, w: zw, d: zd }];
    });
    const ports = form.ports.flatMap((p) => {
      const x = parseNum(p.x) ?? 0, y = parseNum(p.y) ?? 0;
      if (Number.isNaN(x) || Number.isNaN(y)) return [];
      ext = Math.max(ext, Math.abs(x), Math.abs(y));
      const dir = directionFrom(parseNum(p.angleDeg) || 0, p.vertical);
      return [{ id: p.id, x, y, dir, network: p.network, name: p.name }];
    });
    const scale = (SIZE / 2 - PAD) / (ext || 1);
    return { okFoot, hw, hd, zones, ports, scale, extMm: ext * 2 };
  }, [form]);
  const c = SIZE / 2;
  const { scale } = geom;
  const sx = (x: number) => c + x * scale;
  const sy = (y: number) => c - y * scale;
  return (
    <figure className="lib-preview" aria-label={t('lib.preview')} data-testid="lib-preview">
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={t('lib.preview')}>
        <line x1={0} y1={c} x2={SIZE} y2={c} style={{ stroke: 'var(--color-draw-grid-major)' }} />
        <line x1={c} y1={0} x2={c} y2={SIZE} style={{ stroke: 'var(--color-draw-grid-major)' }} />
        {geom.zones.map((z) => (
          <rect key={z.id} x={sx(z.cx - z.w / 2)} y={sy(z.cy + z.d / 2)} width={z.w * scale} height={z.d * scale}
            style={{ fill: 'var(--color-accent-soft)', fillOpacity: 0.5, stroke: 'var(--color-accent)', strokeDasharray: '4 3' }} />
        ))}
        {form.shape === 'cylinder'
          ? <ellipse cx={c} cy={c} rx={geom.hw * scale} ry={geom.hd * scale} style={{ fill: 'var(--color-chrome-2)', stroke: 'var(--color-draw-building)', strokeWidth: 1.5, opacity: geom.okFoot ? 1 : 0.4 }} />
          : <rect x={sx(-geom.hw)} y={sy(geom.hd)} width={geom.hw * 2 * scale} height={geom.hd * 2 * scale} style={{ fill: 'var(--color-chrome-2)', stroke: 'var(--color-draw-building)', strokeWidth: 1.5, opacity: geom.okFoot ? 1 : 0.4 }} />}
        {geom.ports.map((p) => {
          const col = NETWORK_COLOR[p.network];
          const hx = p.dir.x, hy = p.dir.y;
          const horiz = Math.hypot(hx, hy) > 0.3;
          return (
            <g key={p.id}>
              {horiz && <line x1={sx(p.x)} y1={sy(p.y)} x2={sx(p.x) + hx * 12} y2={sy(p.y) - hy * 12} style={{ stroke: col, strokeWidth: 2 }} />}
              {!horiz && <circle cx={sx(p.x)} cy={sy(p.y)} r={6} style={{ fill: 'none', stroke: col, strokeWidth: 1.5, strokeDasharray: p.dir.z < 0 ? '2 2' : undefined }} />}
              <circle cx={sx(p.x)} cy={sy(p.y)} r={3.5} style={{ fill: col, stroke: 'var(--color-paper)' }}><title>{p.name}</title></circle>
            </g>
          );
        })}
        <circle cx={c} cy={c} r={1.5} style={{ fill: 'var(--color-ink-2)' }} />
      </svg>
      <figcaption className="pp-muted">{t('lib.previewCaption', { w: Math.round(geom.extMm) })}</figcaption>
    </figure>
  );
}
