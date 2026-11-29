import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface Props {
  orientation: 'vertical' | 'horizontal';
  /** Current size in px of the panel being resized. */
  size: number;
  /** +1 if dragging right/down grows the panel, -1 if it shrinks it. */
  direction: 1 | -1;
  min: number;
  max: number;
  onResize: (size: number) => void;
  label: string;
}

/** Draggable separator; also keyboard-resizable with arrow keys. */
export function Splitter({ orientation, size, direction, min, max, onResize, label }: Props) {
  const start = useRef<{ pos: number; size: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const vertical = orientation === 'vertical';
  const clamp = (v: number) => Math.min(max, Math.max(min, v));

  const onDown = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { pos: vertical ? e.clientX : e.clientY, size };
    setDrag(true);
  };
  const onMove = (e: PointerEvent) => {
    if (!start.current) return;
    const delta = (vertical ? e.clientX : e.clientY) - start.current.pos;
    onResize(clamp(start.current.size + delta * direction));
  };
  const onUp = () => {
    start.current = null;
    setDrag(false);
  };
  const onKey = (e: KeyboardEvent) => {
    const grow = vertical ? 'ArrowRight' : 'ArrowDown';
    const shrink = vertical ? 'ArrowLeft' : 'ArrowUp';
    if (e.key !== grow && e.key !== shrink) return;
    e.preventDefault();
    onResize(clamp(size + (e.key === grow ? 1 : -1) * direction * 16));
  };

  return (
    <div
      role="separator" aria-orientation={vertical ? 'vertical' : 'horizontal'} aria-label={label} tabIndex={0}
      aria-valuenow={Math.round(size)} aria-valuemin={min} aria-valuemax={max}
      className={`${vertical ? 'pp-split-v' : 'pp-split-h'}${drag ? ' is-drag' : ''}`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
    />
  );
}
