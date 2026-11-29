import type { SnapKind } from '@/geometry';
import { t } from '@/i18n';

const R = 6;

/** Snap glyph at a screen position: square endpoint/port, triangle midpoint, X intersection, circle centre... */
export function SnapMarker({ x, y, kind }: { x: number; y: number; kind: SnapKind }) {
  const common = { fill: 'none', stroke: 'var(--color-ok)', strokeWidth: 1.75 } as const;
  let glyph;
  switch (kind) {
    case 'endpoint':
      glyph = <rect x={-R} y={-R} width={2 * R} height={2 * R} {...common} />;
      break;
    case 'port':
      glyph = (
        <>
          <rect x={-R} y={-R} width={2 * R} height={2 * R} {...common} />
          <circle r={2} {...common} />
        </>
      );
      break;
    case 'midpoint':
      glyph = <path d={`M${-R} ${R - 1}L${R} ${R - 1}L0 ${-R}Z`} {...common} />;
      break;
    case 'intersection':
      glyph = <path d={`M${-R} ${-R}L${R} ${R}M${-R} ${R}L${R} ${-R}`} {...common} />;
      break;
    case 'center':
      glyph = <circle r={R} {...common} />;
      break;
    case 'perpendicular':
      glyph = <path d={`M${-R} ${-R}V${R}H${R}M${-R} 0H0V${R}`} {...common} />;
      break;
    case 'nearest':
      glyph = <path d={`M${-R} ${-R}H${R}L${-R} ${R}H${R}Z`} {...common} />;
      break;
    default:
      glyph = <path d={`M${-R} 0H${R}M0 ${-R}V${R}`} {...common} strokeWidth={1.25} />;
  }
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      {glyph}
    </g>
  );
}

export const snapLabel = (kind: SnapKind): string => t(`canvas.snap.${kind}`);
