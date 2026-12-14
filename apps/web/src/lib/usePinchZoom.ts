import { useEffect, useRef } from 'react';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Pinch-to-zoom for a scrollable layout view: trackpad pinch (browsers report
 * it as `wheel` with `ctrlKey: true`) and real two-finger touchscreen pinch,
 * both zooming in place. Uses native (non-React) listeners with
 * `{ passive: false }` — React's synthetic wheel/touch handlers are passive
 * by default, which silently no-ops `preventDefault` and lets the browser's
 * own page-zoom/scroll fire instead of ours.
 *
 * Single-finger touch is left untouched (only `touches.length === 2` calls
 * `preventDefault`), so normal scroll/pan panning still works.
 */
export function usePinchZoom<T extends HTMLElement>(setZoom: (updater: (z: number) => number) => void, min = 0.3, max = 3) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return; // plain scroll — leave it to the browser
      e.preventDefault();
      setZoom((z) => clamp(round2(z - e.deltaY * 0.01), min, max));
    };

    let pinchDist: number | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinchDist = dist(e.touches);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || pinchDist == null) return;
      e.preventDefault();
      const d = dist(e.touches);
      setZoom((z) => clamp(round2(z * (d / pinchDist!)), min, max));
      pinchDist = d;
    };
    const onTouchEnd = () => {
      pinchDist = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [setZoom, min, max]);
  return ref;
}
