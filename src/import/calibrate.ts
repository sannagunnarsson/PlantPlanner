/** Pure calibration of a reference image from two picked world points and their real distance. */
import { calibrateScale, rotate, worldToImage, type Vec2 } from '@/geometry';
import type { Asset, ReferenceImageElement } from '@/domain/schema';

export interface CalibrationResult {
  mmPerPixel: number;
  position: Vec2;
  /** Distance between the two points measured with the OLD scale (mm). */
  measuredMm: number;
}

/**
 * New scale from two points picked on the image (world mm) and their real distance (mm).
 * Rotation is kept; the position is adjusted so p1 stays fixed in world space.
 */
export function calibrateReferenceImage(
  el: Pick<ReferenceImageElement, 'position' | 'rotationDeg' | 'mmPerPixel'>,
  asset: Pick<Asset, 'heightPx'>,
  p1World: Vec2,
  p2World: Vec2,
  realMm: number,
): CalibrationResult {
  const frame = { position: el.position, rotationDeg: el.rotationDeg, mmPerPixel: el.mmPerPixel, heightPx: asset.heightPx };
  const p1px = worldToImage(frame, p1World);
  const p2px = worldToImage(frame, p2World);
  const s = calibrateScale(p1px, p2px, realMm);
  const local = { x: p1px.x * s, y: (asset.heightPx - p1px.y) * s };
  const rot = rotate(local, el.rotationDeg);
  const position = { x: p1World.x - rot.x, y: p1World.y - rot.y };
  const measuredMm = Math.hypot(p2px.x - p1px.x, p2px.y - p1px.y) * el.mmPerPixel;
  return { mmPerPixel: s, position, measuredMm };
}
