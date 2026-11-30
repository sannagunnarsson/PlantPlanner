import type { SnapKind } from '@/geometry';
import { t } from '@/i18n';

const R = 6;

/**
 * Snap glyph (12 px) at a screen position, accent colour with a paper halo so it stays visible on
 * walls: square endpoint, L wall-face corner, triangle midpoint, X intersection, circle centre, perpendicular symbol,
 * hourglass nearest, diamond port.
 */
export function SnapMarker({ x, y, kind }: { x: number; y: number; kind: SnapKind }) {
  let d: string;
  switch (kind) {
    case 'endpoint':
      d = `M${-R} ${-R}H${R}V${R}H${-R}Z`;
      break;
    case 'face-corner':
      d = `M${-R} ${R}V${-R}H${R}`;
      break;
    case 'port':
      d = `M0 ${-R - 1}L${R + 1} 0L0 ${R + 1}L${-R - 1} 0Z`;
      break;
    case 'midpoint':
      d = `M${-R} ${R - 1}H${R}L0 ${-R}Z`;
      break;
    case 'intersection':
      d = `M${-R} ${-R}L${R} ${R}M${-R} ${R}L${R} ${-R}`;
      break;
    case 'center':
      d = `M${-R} 0A${R} ${R} 0 1 0 ${R} 0A${R} ${R} 0 1 0 ${-R} 0Z`;
      break;
    case 'perpendicular':
      d = `M${-R} ${-R}V${R}H${R}M${-R} ${R - 6}H${-R + 6}V${R}`;
      break;
    case 'nearest':
      d = `M${-R} ${-R}H${R}L${-R} ${R}H${R}Z`;
      break;
    default:
      d = `M${-R} 0H${R}M0 ${-R}V${R}`;
  }
  const common = { d, fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" data-testid="snap-marker" data-kind={kind}>
      <path {...common} stroke="var(--color-paper)" strokeWidth={5} />
      <path {...common} stroke="var(--color-accent)" strokeWidth={2} />
    </g>
  );
}

export const snapLabel = (kind: SnapKind): string => t(`canvas.snap.${kind}`);
