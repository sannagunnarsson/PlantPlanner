import type { Element, Project } from '@/domain/schema';

type Doc = Pick<Project, 'elements' | 'layers' | 'activeAlternativeId'>;

/** Element belongs to the active design alternative (no alternative restriction = all alternatives). */
export function inActiveAlternative(doc: Pick<Project, 'activeAlternativeId'>, el: Pick<Element, 'alternativeIds'>): boolean {
  const alt = doc.activeAlternativeId;
  return alt === null || el.alternativeIds.length === 0 || el.alternativeIds.includes(alt);
}

/** Element is drawn/pickable: not hidden, layer visible, in active alternative, host wall visible. */
export function isElementVisible(doc: Doc, el: Element): boolean {
  if (el.hidden) return false;
  const layer = doc.layers.find((l) => l.id === el.layerId);
  if (layer && !layer.visible) return false;
  if (!inActiveAlternative(doc, el)) return false;
  if (el.type === 'opening') {
    const host = doc.elements[el.hostWallId];
    if (!host || !isElementVisible(doc, host)) return false;
  }
  return true;
}

export function visibleElements(doc: Doc): Element[] {
  return Object.values(doc.elements).filter((e) => isElementVisible(doc, e));
}
