/** Live "W × D mm · area" label for rectangle drafts (room rectangle mode, obstacle tool). */
import type { Vec2 } from '@/domain/schema';
import { add, rotate, sub } from '@/geometry';
import { formatNumber, t } from '@/i18n';
import { useUiStore } from '@/store/uiStore';
import { Label } from '../../ElementViews';

/** Rectangle from two opposite corners, edges along the frame rotated by `rotationDeg`. */
export function rectCorners(a: Vec2, b: Vec2, rotationDeg = 0): Vec2[] {
  const l = rotate(sub(b, a), -rotationDeg);
  return [{ ...a }, add(a, rotate({ x: l.x, y: 0 }, rotationDeg)), { ...b }, add(a, rotate({ x: 0, y: l.y }, rotationDeg))];
}

/** Width × depth (and area) of the rectangle a–b, drawn at its centre. */
export function RectSizeLabel({ a, b, rotationDeg = 0 }: { a: Vec2; b: Vec2; rotationDeg?: number }) {
  const lang = useUiStore.getState().language;
  const l = rotate(sub(b, a), -rotationDeg);
  const w = Math.abs(l.x);
  const d = Math.abs(l.y);
  if (w <= 0 && d <= 0) return null;
  return (
    <Label
      at={{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }} size={11} halo={4}
      text={t('canvas.rectSize', { w: formatNumber(lang, w, 0), d: formatNumber(lang, d, 0), a: formatNumber(lang, (w * d) / 1e6, 2) })}
    />
  );
}
