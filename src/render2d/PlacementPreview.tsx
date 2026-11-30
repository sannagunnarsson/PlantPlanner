/**
 * Ghost footprint + zones of the hovered/selected placement suggestion (optimiser panel).
 * Render inside the viewport's world <g> (Y-up); `scale` = px per mm so strokes stay constant on screen.
 */
import type { ComponentElement, Project } from '@/domain/schema';
import { componentFootprint, zoneWorldPolygon } from '@/geometry';
import { isResultStale, useOptimStore } from '@/ui/optimisation/optimStore';

const path = (pts: Array<{ x: number; y: number }>) => `M ${pts.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`;

export function PlacementPreview({ project, scale }: { project: Project; scale: number }) {
  const open = useOptimStore((s) => s.open);
  const result = useOptimStore((s) => s.result);
  const resultProject = useOptimStore((s) => s.resultProject);
  const index = useOptimStore((s) => s.previewIndex ?? s.selectedIndex);
  if (!open || !result || index === null || isResultStale(resultProject, project)) return null;
  const cand = result.candidates[index];
  const el = project.elements[result.componentId];
  if (!cand || !el || el.type !== 'component') return null;
  const def = project.componentDefinitions[el.definitionId];
  if (!def) return null;
  const inst: ComponentElement = { ...el, position: cand.position, rotationDeg: cand.rotationDeg };
  const px = 1 / (scale || 1);
  const fp = componentFootprint(inst, def);
  return (
    <g data-testid="placement-preview" style={{ pointerEvents: 'none' }}>
      {def.zones.map((z) => (
        <path key={z.id} d={path(zoneWorldPolygon(inst, z))} fill="var(--color-accent)" fillOpacity={0.06}
          stroke="var(--color-accent)" strokeWidth={1 * px} strokeDasharray={`${4 * px} ${3 * px}`} />
      ))}
      <path d={path(fp)} fill="var(--color-select)" fillOpacity={0.14} stroke="var(--color-select)" strokeWidth={2 * px} strokeDasharray={`${6 * px} ${3 * px}`} />
      <circle cx={cand.position.x} cy={cand.position.y} r={3 * px} fill="var(--color-select)" />
    </g>
  );
}
