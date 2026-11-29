/**
 * 2D/3D vector helpers. All functions are pure and return new objects.
 * Conventions: mm, degrees CCW positive, 0° = +X.
 */
import type { Vec2, Vec3 } from '../domain/schema';

export type { Vec2, Vec3 };

/** Default absolute tolerance (mm, or unitless for parameters). */
export const EPS = 1e-6;

export const nearlyEqual = (a: number, b: number, eps: number = EPS): boolean => Math.abs(a - b) <= eps;
export const nearlyZero = (a: number, eps: number = EPS): boolean => Math.abs(a) <= eps;

/** Round a coordinate/length to 0.001 mm so trig/float noise (e.g. 2999.9999999) never reaches stored geometry. */
export const roundMm = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r; // no -0
};
/** roundMm applied to both components. */
export const roundVec = (p: { x: number; y: number }): Vec2 => ({ x: roundMm(p.x), y: roundMm(p.y) });

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/** Normalise an angle to [0, 360). */
export function normalizeAngleDeg(deg: number): number {
  const r = deg % 360;
  const n = r < 0 ? r + 360 : r;
  return n === 360 || Object.is(n, -0) ? 0 : n;
}

/** cos/sin in degrees, exact (0, ±1) for multiples of 90°. */
export function cosSinDeg(deg: number): { cos: number; sin: number } {
  const n = normalizeAngleDeg(deg);
  if (n === 0) return { cos: 1, sin: 0 };
  if (n === 90) return { cos: 0, sin: 1 };
  if (n === 180) return { cos: -1, sin: 0 };
  if (n === 270) return { cos: 0, sin: -1 };
  const r = degToRad(n);
  return { cos: Math.cos(r), sin: Math.sin(r) };
}

// ---------------------------------------------------------------- Vec2
export const vec2 = (x: number, y: number): Vec2 => ({ x, y });
export const ZERO2: Readonly<Vec2> = Object.freeze({ x: 0, y: 0 });

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const neg = (a: Vec2): Vec2 => ({ x: -a.x, y: -a.y });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
/** 2D cross product (z component of a×b). Positive if b is CCW from a. */
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const lenSq = (a: Vec2): number => a.x * a.x + a.y * a.y;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const distSq = (a: Vec2, b: Vec2): number => lenSq(sub(a, b));
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Unit vector; returns (0,0) for a (near) zero vector. */
export function normalize(a: Vec2): Vec2 {
  const l = len(a);
  return l <= EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}
/** Rotate 90° CCW. */
export const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });
/** Rotate by `deg` CCW around `origin` (default world origin). Exact for multiples of 90°. */
export function rotate(a: Vec2, deg: number, origin: Vec2 = ZERO2): Vec2 {
  const { cos, sin } = cosSinDeg(deg);
  const x = a.x - origin.x;
  const y = a.y - origin.y;
  return { x: origin.x + x * cos - y * sin, y: origin.y + x * sin + y * cos };
}
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const midpoint = (a: Vec2, b: Vec2): Vec2 => lerp(a, b, 0.5);
/** Direction angle of a vector in degrees, [0, 360). (0,0) yields 0. */
export const angleDeg = (a: Vec2): number => normalizeAngleDeg(radToDeg(Math.atan2(a.y, a.x)));
/** Signed angle from a to b in degrees, (-180, 180]. */
export function angleBetweenDeg(a: Vec2, b: Vec2): number {
  return radToDeg(Math.atan2(cross(a, b), dot(a, b)));
}
/** Unit vector at `deg`. */
export function fromAngleDeg(deg: number, length = 1): Vec2 {
  const { cos, sin } = cosSinDeg(deg);
  return { x: cos * length, y: sin * length };
}
export const vecNearlyEqual = (a: Vec2, b: Vec2, eps: number = EPS): boolean =>
  Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;

// ---------------------------------------------------------------- Vec3
export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const dist3 = (a: Vec3, b: Vec3): number => len3(sub3(a, b));
export function normalize3(a: Vec3): Vec3 {
  const l = len3(a);
  return l <= EPS ? { x: 0, y: 0, z: 0 } : { x: a.x / l, y: a.y / l, z: a.z / l };
}
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});
export const vec3NearlyEqual = (a: Vec3, b: Vec3, eps: number = EPS): boolean =>
  Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs(a.z - b.z) <= eps;
export const toVec2 = (a: Vec3): Vec2 => ({ x: a.x, y: a.y });
export const toVec3 = (a: Vec2, z = 0): Vec3 => ({ x: a.x, y: a.y, z });
