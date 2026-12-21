import { useRef, type MouseEvent, type PointerEvent } from 'react';
import type { Selection } from '../state/store';

/** Drag on the backbone or a feature. Keep short clicks for the label/feature itself. */
export function useMapDrag(length: number, onSelect: (s: Selection | null) => void,
  fraction: (x: number, y: number, initial: boolean) => number | null) {
  const drag = useRef<{ id: number; start: number; x: number; y: number } | null>(null);
  const moved = useRef(false);
  function base(e: PointerEvent<SVGSVGElement>, initial: boolean) {
    const matrix = e.currentTarget.getScreenCTM();
    if (!matrix || !length) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const t = fraction(p.x, p.y, initial);
    return t === null ? null : Math.max(0, Math.min(length - 1, Math.floor(t * length)));
  }
  return {
    onPointerDown(e: PointerEvent<SVGSVGElement>) {
      if (e.button !== 0 || !e.isPrimary) return;
      moved.current = false;
      const start = base(e, true);
      if (start === null) return;
      drag.current = { id: e.pointerId, start, x: e.clientX, y: e.clientY };
      (e.target as Element).setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<SVGSVGElement>) {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      if (!moved.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      const end = base(e, false);
      if (end === null) return;
      moved.current = true;
      // Selection uses one contiguous interval, including on a circular map.
      onSelect({ start: Math.min(d.start, end), end: Math.max(d.start, end) + 1, strand: 1 });
    },
    onLostPointerCapture(e: PointerEvent<SVGSVGElement>) {
      if (drag.current?.id === e.pointerId) drag.current = null;
    },
    onClickCapture(e: MouseEvent<SVGSVGElement>) {
      if (moved.current && e.detail) e.stopPropagation();
      moved.current = false;
    },
  };
}
