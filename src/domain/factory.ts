import { SCHEMA_VERSION, type Layer, type Project } from './schema';
import { newId } from '@/commands/elements';

/** Default discipline layers. Colours follow the drawing palette in src/ui/tokens.css. */
export const DEFAULT_LAYERS: Layer[] = [
  { id: 'layer-building', name: 'Building', color: '#2b3540', visible: true, locked: false },
  { id: 'layer-equipment', name: 'Equipment', color: '#2f5d8a', visible: true, locked: false },
  { id: 'layer-fuel', name: 'Fuel feed', color: '#8a5a2b', visible: true, locked: false },
  { id: 'layer-water', name: 'Water', color: '#c8352e', visible: true, locked: false },
  { id: 'layer-ventilation', name: 'Ventilation', color: '#2e8a57', visible: true, locked: false },
  { id: 'layer-flue', name: 'Flue gas', color: '#6b6f76', visible: true, locked: false },
  { id: 'layer-electrical', name: 'Electrical', color: '#c27c0e', visible: true, locked: false },
  { id: 'layer-annotation', name: 'Annotation', color: '#55606b', visible: true, locked: false },
  { id: 'layer-reference', name: 'Reference', color: '#9aa3ad', visible: true, locked: false },
];

export function createEmptyProject(name: string): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('prj'),
    name,
    description: '',
    isDemo: false,
    createdAt: now,
    updatedAt: now,
    levels: [{ id: 'level-0', name: 'Plan 0', elevationMm: 0 }],
    layers: structuredClone(DEFAULT_LAYERS),
    alternatives: [],
    activeAlternativeId: null,
    elements: {},
    componentDefinitions: {},
    assets: {},
    analysis: {},
  };
}
