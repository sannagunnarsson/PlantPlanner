/**
 * Reference image calibration and image <-> world mapping.
 *
 * Image pixel frame: origin top-left, +x right, +y DOWN.
 * World: `position` is the world location of the image's bottom-left corner; the image is
 * rotated CCW by rotationDeg about that corner. Local image mm: (px.x, heightPx - px.y) * mmPerPixel.
 */
import { EPS, add, dist, rotate, sub, type Vec2 } from './vec';

export interface ReferenceImageFrame {
  position: Vec2;
  rotationDeg: number;
  mmPerPixel: number;
  heightPx: number;
}

/** mm per pixel from two picked pixel points and their known real distance. Throws on invalid input. */
export function calibrateScale(p1px: Vec2, p2px: Vec2, realDistanceMm: number): number {
  const d = dist(p1px, p2px);
  if (!(d > EPS)) throw new Error('calibrateScale: the two calibration points coincide (zero pixel distance)');
  if (!(realDistanceMm > 0) || !Number.isFinite(realDistanceMm)) {
    throw new Error('calibrateScale: real distance must be a positive finite number');
  }
  return realDistanceMm / d;
}

export function imageToWorld(frame: ReferenceImageFrame, px: Vec2): Vec2 {
  const local = { x: px.x * frame.mmPerPixel, y: (frame.heightPx - px.y) * frame.mmPerPixel };
  return add(frame.position, rotate(local, frame.rotationDeg));
}

export function worldToImage(frame: ReferenceImageFrame, world: Vec2): Vec2 {
  if (!(frame.mmPerPixel > 0)) throw new Error('worldToImage: mmPerPixel must be positive');
  const local = rotate(sub(world, frame.position), -frame.rotationDeg);
  return { x: local.x / frame.mmPerPixel, y: frame.heightPx - local.y / frame.mmPerPixel };
}
