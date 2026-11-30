import { describe, expect, it } from 'vitest';
import type { ComponentDefinition, PortDef, ZoneDef } from '../domain/schema';
import {
  applyToPoint, compose, componentFootprint, componentLocalToWorld, fromPlacement, invert, portWorld, rotation,
  translation, zoneWorldPolygon, effectiveComponentSize, adaptLocalToSize, zoneWorldZRange,
} from './transform';
import { boundingBox, signedArea } from './polygon';
import { vec3NearlyEqual } from './vec';

const port: PortDef = {
  id: 'p1', name: 'Out', network: 'water-supply', local: { x: 500, y: 0, z: 1200 },
  direction: { x: 1, y: 0, z: 0 }, flow: 'out', compatibleWith: [], parameters: {},
};
const def = { widthMm: 1000, depthMm: 600 } as Pick<ComponentDefinition, 'widthMm' | 'depthMm'>;
const inst = (rotationDeg: number, mirrored: boolean) => ({ position: { x: 2000, y: 1000 }, rotationDeg, mirrored, baseElevationMm: 100 });

describe('Transform2D', () => {
  it('compose and invert', () => {
    const m = compose(translation({ x: 10, y: 0 }), rotation(90));
    expect(applyToPoint(m, { x: 1, y: 0 })).toEqual({ x: 10, y: 1 });
    const back = applyToPoint(invert(m), { x: 10, y: 1 });
    expect(back.x).toBeCloseTo(1);
    expect(back.y).toBeCloseTo(0);
  });
  it('mirror is applied before rotation', () => {
    expect(applyToPoint(fromPlacement({ x: 0, y: 0 }, 90, true), { x: 1, y: 0 })).toEqual({ x: 0, y: -1 });
  });
});

describe('component transforms', () => {
  it('local to world with rotation and elevation', () => {
    expect(componentLocalToWorld(inst(90, false), { x: 500, y: 0, z: 1200 })).toEqual({ x: 2000, y: 1500, z: 1300 });
    expect(componentLocalToWorld(inst(180, false), { x: 500, y: 100, z: 0 })).toEqual({ x: 1500, y: 900, z: 100 });
  });
  it('mirrored port transform flips local X for position and direction', () => {
    const w = portWorld(inst(0, true), undefined, port);
    expect(w.position).toEqual({ x: 1500, y: 1000, z: 1300 });
    expect(vec3NearlyEqual(w.direction, { x: -1, y: 0, z: 0 })).toBe(true);
    const w90 = portWorld(inst(90, true), undefined, port);
    expect(w90.position).toEqual({ x: 2000, y: 500, z: 1300 });
    expect(vec3NearlyEqual(w90.direction, { x: 0, y: -1, z: 0 })).toBe(true);
  });
  it('footprint is CCW for any rotation / mirror', () => {
    for (const r of [0, 37, 90, 180, -90]) {
      for (const m of [false, true]) {
        const fp = componentFootprint(inst(r, m), def);
        expect(signedArea(fp)).toBeCloseTo(600000, 4);
      }
    }
    expect(componentFootprint(inst(90, false), def)[0]).toEqual({ x: 2300, y: 500 });
  });
  it('zone polygon follows mirror and is CCW', () => {
    const zone: ZoneDef = { id: 'z', name: 'Service', kind: 'maintenance', center: { x: 1000, y: 0 }, widthMm: 400, depthMm: 200, minZMm: 0, maxZMm: 2000 };
    const zp = zoneWorldPolygon(inst(0, true), zone);
    expect(signedArea(zp)).toBeCloseTo(80000);
    const xs = zp.map((p) => p.x);
    expect(Math.min(...xs)).toBe(800);
    expect(Math.max(...xs)).toBe(1200);
  });
});

describe('component size override', () => {
  const def = { widthMm: 2000, depthMm: 1000, heightMm: 1500 };
  const inst = { position: { x: 0, y: 0 }, rotationDeg: 0, mirrored: false, baseElevationMm: 0, sizeOverride: null };
  const big = { ...inst, sizeOverride: { widthMm: 4000, depthMm: 1000, heightMm: 3000 } };
  it('effective size: override else definition', () => {
    expect(effectiveComponentSize(inst, def)).toEqual(def);
    expect(effectiveComponentSize(big, def)).toEqual(big.sizeOverride);
    expect(componentFootprint(big, def)[2]).toEqual({ x: 2000, y: 500 });
  });
  it('ports on/inside the body scale; outside points keep their distance to the face', () => {
    expect(adaptLocalToSize(big, def, { x: 1000, y: 0, z: 750 })).toEqual({ x: 2000, y: 0, z: 1500 });
    expect(adaptLocalToSize(big, def, { x: 1500, y: 0, z: 2000 })).toEqual({ x: 2500, y: 0, z: 3500 });
    expect(adaptLocalToSize(inst, def, { x: 1500, y: 0, z: 0 })).toEqual({ x: 1500, y: 0, z: 0 });
  });
  it('zones keep clearance depth, scale along the body', () => {
    const zone = { id: 'z', name: '', kind: 'maintenance' as const, center: { x: 0, y: -1000 }, widthMm: 2000, depthMm: 1000, minZMm: 0, maxZMm: 1500 };
    const bb = boundingBox(zoneWorldPolygon(big, zone, def));
    expect(bb).toEqual({ minX: -2000, maxX: 2000, minY: -1500, maxY: -500 });
    expect(zoneWorldZRange(big, zone, def)).toEqual({ minZ: 0, maxZ: 3000 });
  });
});
