import type { Id, Project } from '@/domain/schema';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { isElementVisible } from '@/commands/visibility';
import { elementShape } from './shapes';
import { fitBox, type ViewSize, type WorldBox } from './viewTransform';

/** Bounding box of all visible elements, or null when there is nothing to show. */
export function projectExtents(project: Project): WorldBox | null {
  let box: WorldBox | null = null;
  for (const el of Object.values(project.elements)) {
    if (!isElementVisible(project, el)) continue;
    const b = elementShape(el, project)?.bbox;
    if (!b || !isFinite(b.minX)) continue;
    box = box
      ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }
      : { ...b };
  }
  return box;
}

/** Bounding box of the given elements (hidden ones included: zooming to an object must work for any row), or null. */
export function elementsExtents(project: Project, ids: readonly Id[]): WorldBox | null {
  let box: WorldBox | null = null;
  for (const id of ids) {
    const el = project.elements[id];
    const b = el ? elementShape(el, project)?.bbox : undefined;
    if (!b || !isFinite(b.minX)) continue;
    box = box
      ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }
      : { ...b };
  }
  return box;
}

/** Last measured viewport size (set by Viewport2D) so non-React callers can fit. */
let lastSize: ViewSize = { w: 0, h: 0 };
export const setViewportSize = (s: ViewSize) => void (lastSize = s);
export const getViewportSize = (): ViewSize => lastSize;

/** Fit the camera to the visible extents. Returns false if nothing to fit or size unknown. */
export function fitToExtents(size: ViewSize = lastSize): boolean {
  const project = useProjectStore.getState().project;
  if (!project || size.w < 10 || size.h < 10) return false;
  const box = projectExtents(project);
  if (!box) return false;
  useUiStore.getState().setCamera(fitBox(box, size, 48));
  return true;
}

/** Zoom to the given elements (Zoom Object). Returns false if none has geometry or the viewport size is unknown. */
export function fitToElements(ids: readonly Id[], size: ViewSize = lastSize): boolean {
  const project = useProjectStore.getState().project;
  if (!project || size.w < 10 || size.h < 10) return false;
  const box = elementsExtents(project, ids);
  if (!box) return false;
  // Pad single small objects so they are not magnified to the full viewport.
  useUiStore.getState().setCamera(fitBox(box, size, 96));
  return true;
}
