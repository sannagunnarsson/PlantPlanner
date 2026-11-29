/**
 * Technical network contracts. Pure types; implementation in this folder.
 * Ports come from component definitions (transformed to world) and from storage outputs.
 */
import type { Id, NetworkKind, Vec3 } from '@/domain/schema';

export interface WorldPort {
  /** Owning element (component or storage room). */
  elementId: Id;
  portId: Id;
  name: string;
  network: NetworkKind;
  position: Vec3;
  /** Unit vector, world frame. */
  direction: Vec3;
  flow: 'in' | 'out' | 'bidirectional';
  diameterMm?: number;
  compatibleWith: NetworkKind[];
}

export interface RouteSegmentMetrics {
  index: number;
  lengthMm: number;
  /** Plan (XY) length. */
  planLengthMm: number;
  /** z(end) − z(start). */
  riseMm: number;
  /** Inclination from horizontal, degrees (positive = rising). */
  inclinationDeg: number;
}

export interface RouteBend {
  /** Index of the vertex where the bend occurs. */
  vertex: number;
  /** Deflection angle between consecutive segments in 3D, degrees (0 = straight). */
  angleDeg: number;
}

export interface RouteMetrics {
  segments: RouteSegmentMetrics[];
  totalLengthMm: number;
  totalPlanLengthMm: number;
  /** z(last) − z(first). */
  elevationDifferenceMm: number;
  minZMm: number;
  maxZMm: number;
  /** Bends with deflection > tolerance (default 1°). */
  bends: RouteBend[];
}
