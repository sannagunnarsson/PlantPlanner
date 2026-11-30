import { isElementVisible } from '@/commands/visibility';
import type { Project } from '@/domain/schema';

/**
 * Storage outputs and refill openings. Render inside the viewport's world <g> (world mm, Y-up:
 * the parent flips Y, so text is counter-flipped here). `scale` = px per mm, keeps glyphs ~constant on screen.
 */
export function StorageOverlay({ project, scale, isolateIds = [] }: { project: Project; scale: number; isolateIds?: string[] }) {
  const px = 1 / (scale || 1);
  const iso = isolateIds.length ? new Set(isolateIds) : null;
  // Same visibility rules as the rest of the plan: hidden, layer, active alternative, isolate.
  const rooms = Object.values(project.elements).filter(
    (e) => e.type === 'room' && e.roomKind === 'storage' && !!e.storage && isElementVisible(project, e) && (!iso || iso.has(e.id)),
  );
  const color = 'var(--color-draw-fuel)';
  const textStyle = { fontSize: 10 * px, fill: color, paintOrder: 'stroke', stroke: 'var(--color-paper)', strokeWidth: 3 * px, pointerEvents: 'none' as const };
  return (
    <g data-testid="storage-overlay" style={{ pointerEvents: 'none' }}>
      {rooms.map((room) => {
        if (room.type !== 'room' || !room.storage) return null;
        const xs = room.outline.map((v) => v.x);
        // Small on screen: the output text would cover the room name. The values stay in the property panel.
        const labelFits = (Math.max(...xs) - Math.min(...xs)) * scale >= 260;
        return (
          <g key={room.id}>
            {room.storage.refillOpenings.map((r) => (
              <g key={r.id}>
                <line x1={r.position.x - r.widthMm / 2} y1={r.position.y} x2={r.position.x + r.widthMm / 2} y2={r.position.y}
                  stroke={color} strokeWidth={3 * px} strokeDasharray={`${8 * px} ${5 * px}`} />
                <g transform={`translate(${r.position.x} ${r.position.y}) scale(1 -1)`}>
                  <text x={0} y={-8 * px} textAnchor="middle" style={textStyle}>{r.name}</text>
                </g>
              </g>
            ))}
            {room.storage.outputs.map((o) => {
              const ang = (Math.atan2(o.direction.y, o.direction.x) * 180) / Math.PI;
              const s = 7 * px;
              return (
                <g key={o.id}>
                  <g transform={`translate(${o.position.x} ${o.position.y}) rotate(${ang})`}>
                    <path d={`M ${s * 1.4} 0 L ${-s} ${s} L ${-s} ${-s} Z`} fill={color} stroke="var(--color-paper)" strokeWidth={px} />
                  </g>
                  {labelFits && <g transform={`translate(${o.position.x} ${o.position.y}) scale(1 -1)`}>
                    <text x={s * 2} y={-s * 0.6} style={textStyle}>{`${o.name} z=${Math.round(o.position.z)}`}</text>
                  </g>}
                </g>
              );
            })}
          </g>
        );
      })}
    </g>
  );
}
