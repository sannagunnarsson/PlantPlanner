import { describe, expect, it } from 'vitest';
import { Project, StorageConfig } from '@/domain/schema';
import { pointPolygonRelation } from '@/geometry';
import { createDemoProject } from './demoProject';

describe('createDemoProject', () => {
  it('parses against the Project schema', () => {
    expect(() => Project.parse(createDemoProject())).not.toThrow();
  });

  it('is labelled as demo data', () => {
    const project = createDemoProject();
    expect(project.isDemo).toBe(true);
    expect(project.name).toContain('fiktiva data');
  });

  it('has every opening hosted by an existing wall', () => {
    const project = createDemoProject();
    const openings = Object.values(project.elements).filter((el) => el.type === 'opening');
    expect(openings.length).toBeGreaterThan(0);
    for (const opening of openings) {
      if (opening.type !== 'opening') continue;
      expect(project.elements[opening.hostWallId]?.type).toBe('wall');
    }
  });

  it('references only existing component definitions', () => {
    const project = createDemoProject();
    const components = Object.values(project.elements).filter((el) => el.type === 'component');
    expect(components.length).toBeGreaterThan(0);
    for (const component of components) {
      if (component.type !== 'component') continue;
      expect(project.componentDefinitions[component.definitionId]).toBeDefined();
    }
  });

  it('references only existing alternatives', () => {
    const project = createDemoProject();
    const alternativeIds = new Set(project.alternatives.map((a) => a.id));
    expect(project.activeAlternativeId).not.toBeNull();
    expect(alternativeIds.has(project.activeAlternativeId ?? '')).toBe(true);
    for (const el of Object.values(project.elements)) {
      for (const altId of el.alternativeIds) {
        expect(alternativeIds.has(altId)).toBe(true);
      }
    }
  });

  it('has a non-rectangular boiler room with an angled edge', () => {
    const room = createDemoProject().elements['demo-room-boiler'];
    if (room?.type !== 'room') throw new Error('demo-room-boiler is missing or not a room');
    const pts = room.outline;
    expect(pts.length).toBe(6);
    const hasAngledEdge = pts.some((a, i) => {
      const b = pts[(i + 1) % pts.length];
      if (!a || !b) return false;
      return a.x !== b.x && a.y !== b.y;
    });
    expect(hasAngledEdge).toBe(true);
  });

  it('has a valid demo storage config with the output on the storage outline', () => {
    const project = createDemoProject();
    const room = project.elements['demo-room-storage'];
    expect(room?.type).toBe('room');
    if (room?.type !== 'room') return;
    const cfg = StorageConfig.parse(room.storage);
    expect(cfg.fuel.moisturePercentWetBasis).toBe(35);
    expect(cfg.fuel.bulkDensityKgPerM3).toBe(250);
    expect(cfg.features.pushFloor).toBe(true);
    expect(cfg.outputs).toHaveLength(1);
    expect(cfg.refillOpenings).toHaveLength(1);
    const out = cfg.outputs[0]!;
    expect(out.position.z).toBeCloseTo(900, -2);
    expect(pointPolygonRelation(out.position, room.outline, 300)).not.toBe('outside');
    expect(pointPolygonRelation(cfg.refillOpenings[0]!.position, room.outline, 300)).not.toBe('outside');
  });
});
