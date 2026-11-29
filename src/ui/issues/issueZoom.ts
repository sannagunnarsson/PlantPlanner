import type { Issue } from '@/analysis/types';
import type { Project } from '@/domain/schema';
import { elementBounds } from '@/render2d/shapes';
import { fitBox } from '@/render2d/viewTransform';
import { getViewportSize } from '@/render2d/fit';
import { useUiStore } from '@/store/uiStore';
import { padBox, unionBox, type Box } from './issueModel';

/** World bounds of an issue: union of its (existing) elements, else a point box around `at`. */
export function issueBounds(project: Project, issue: Issue): Box | null {
  const boxes: Box[] = [];
  for (const id of issue.elementIds) {
    const el = project.elements[id];
    const b = el && elementBounds(el, project);
    if (b) boxes.push(b);
  }
  const u = unionBox(boxes);
  if (u) return u;
  return issue.at ? { minX: issue.at.x, minY: issue.at.y, maxX: issue.at.x, maxY: issue.at.y } : null;
}

/** Zoom the 2D camera to the issue with a margin; falls back to centring when the viewport size is unknown. */
export function zoomToIssue(project: Project, issue: Issue): void {
  const box = issueBounds(project, issue);
  if (!box) return;
  const padded = padBox(box);
  const size = getViewportSize();
  const ui = useUiStore.getState();
  if (size.w < 10 || size.h < 10) ui.setCamera({ center: { x: (padded.minX + padded.maxX) / 2, y: (padded.minY + padded.maxY) / 2 } });
  else ui.setCamera(fitBox(padded, size, 24));
}

/** Zoom to a single element (used by the element chips). */
export function zoomToBox(box: Box): void {
  const size = getViewportSize();
  const padded = padBox(box);
  const ui = useUiStore.getState();
  if (size.w < 10 || size.h < 10) ui.setCamera({ center: { x: (padded.minX + padded.maxX) / 2, y: (padded.minY + padded.maxY) / 2 } });
  else ui.setCamera(fitBox(padded, size, 24));
}
