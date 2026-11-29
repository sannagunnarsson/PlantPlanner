/**
 * World-space connection ports: component ports (transformed from the definition) and
 * storage-room fuel outputs. Pure; no React/store.
 */
import type { Element, Id, Project } from '@/domain/schema';
import { portWorld, normalize3 } from '@/geometry';
import { isElementVisible } from '@/commands/visibility';
import type { WorldPort } from './types';

type PortDoc = Pick<Project, 'componentDefinitions'>;

/** Ports of one element (no visibility filtering). Empty for elements without ports. */
export function elementWorldPorts(doc: PortDoc, el: Element): WorldPort[] {
  if (el.type === 'component') {
    const def = doc.componentDefinitions[el.definitionId];
    if (!def) return [];
    return def.ports.map((p) => {
      const w = portWorld(el, def, p);
      return {
        elementId: el.id,
        portId: p.id,
        name: p.name,
        network: p.network,
        position: w.position,
        direction: w.direction,
        flow: p.flow,
        ...(p.diameterMm !== undefined ? { diameterMm: p.diameterMm } : {}),
        compatibleWith: [...p.compatibleWith],
      };
    });
  }
  if (el.type === 'room' && el.storage) {
    return el.storage.outputs.map((o) => ({
      elementId: el.id,
      portId: o.id,
      name: o.name,
      network: 'fuel' as const,
      position: { x: o.position.x, y: o.position.y, z: o.position.z },
      direction: normalize3(o.direction),
      flow: 'out' as const,
      compatibleWith: ['fuel' as const],
    }));
  }
  return [];
}

/** All ports of visible elements (not hidden, layer visible, in the active alternative). */
export function listWorldPorts(project: Project): WorldPort[] {
  const out: WorldPort[] = [];
  for (const el of Object.values(project.elements)) {
    if (!isElementVisible(project, el)) continue;
    out.push(...elementWorldPorts(project, el));
  }
  return out;
}

/** Look up one port by reference. Ignores visibility so hidden equipment is not reported as missing. */
export function findWorldPort(project: PortDoc & Pick<Project, 'elements'>, ref: { elementId: Id; portId: Id }): WorldPort | undefined {
  const el = project.elements[ref.elementId];
  if (!el) return undefined;
  return elementWorldPorts(project, el).find((p) => p.portId === ref.portId);
}
