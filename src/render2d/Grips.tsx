/**
 * Direct-manipulation grips for the single selected editable element, drawn in screen space so
 * they keep a constant pixel size at every zoom. Shapes: square = point/size handle, diamond =
 * move handle (wall/opening centre, room edge), circle = rotation / door swing.
 */
import type { Grip } from '@/geometry';
import type { ViewCamera, ViewSize } from './viewTransform';
import { worldToScreen } from './viewTransform';

const S = 8;

export function Grips({ grips, cam, size, hotKey, activeKey, invalid, attachedEnds }: {
  grips: readonly Grip[];
  cam: ViewCamera;
  size: ViewSize;
  /** Grip under the cursor. */
  hotKey: string | null;
  /** Grip being dragged. */
  activeKey: string | null;
  /** Current drag result is invalid (drawn in the danger colour). */
  invalid: boolean;
  /** Route point indices attached to a port (drawn filled). */
  attachedEnds?: ReadonlySet<number>;
}) {
  return (
    <g data-testid="grips" pointerEvents="none">
      {grips.map((g) => {
        const s = worldToScreen(cam, size, g.pos);
        const active = g.key === activeKey;
        const hot = active || g.key === hotKey;
        const color = active && invalid ? 'var(--color-danger)' : 'var(--color-select)';
        const filled = hot || (g.kind === 'route-point' && attachedEnds?.has(g.index ?? -1));
        const fill = filled ? color : 'var(--color-paper)';
        const k = hot ? 1.3 : 1;
        const common = { fill, stroke: color, strokeWidth: 1.5, 'data-testid': `grip-${g.key}`, 'data-kind': g.kind };
        let shape;
        switch (g.kind) {
          case 'rotate':
          case 'opening-swing':
            shape = <circle cx={s.x} cy={s.y} r={(S / 2 + 1) * k} {...common} />;
            break;
          case 'wall-mid':
          case 'opening-move':
          case 'room-edge': {
            const r = (g.kind === 'room-edge' ? S / 2 : S / 2 + 1.5) * k;
            shape = <path d={`M${s.x} ${s.y - r}L${s.x + r} ${s.y}L${s.x} ${s.y + r}L${s.x - r} ${s.y}Z`} {...common} />;
            break;
          }
          default: {
            const h = (S / 2) * k;
            shape = <rect x={s.x - h} y={s.y - h} width={2 * h} height={2 * h} {...common} />;
          }
        }
        const stem = g.stem ? worldToScreen(cam, size, g.stem) : null;
        return (
          <g key={g.key}>
            {stem && <line x1={stem.x} y1={stem.y} x2={s.x} y2={s.y} stroke={color} strokeWidth={1} strokeDasharray="3 2" />}
            {shape}
            {g.kind === 'opening-swing' && <path d={`M${s.x - 2.5} ${s.y + 1}A3 3 0 1 1 ${s.x + 2.5} ${s.y + 1}`} fill="none" stroke={filled ? 'var(--color-paper)' : color} strokeWidth={1} />}
          </g>
        );
      })}
    </g>
  );
}
