import type { Dieline, ImportSeg } from 'carton-core';
import { FLUTE_PITCH, renderSegments, renderSvg } from 'carton-core';
import { Layers, Maximize2, Minus, Plus, Ruler, Waves } from 'lucide-react';
import { blankFootprint } from 'nesting';
import { type WheelEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { type Artwork, artworkSvg } from '@/lib/artwork.ts';
import { dielineExports, slug } from '@/lib/download.ts';

const PAD = 10; // must match renderSvg default padding
const PX_PER_MM = 96 / 25.4;

/** SVG dieline preview: auto-fit on load, wheel-zoom toward cursor, drag-pan, reset, export. */
export function DielineView({
  dieline,
  overlay,
  artwork = null,
  ghost,
  fitTo,
}: {
  dieline: Dieline;
  overlay?: ImportSeg[];
  artwork?: Artwork | null;
  /** a second dieline drawn as a dashed outline on top (board compare) */
  ghost?: { dieline: Dieline; color: string };
  /** fit to this size (mm) instead of the content's own, so two views can share one scale */
  fitTo?: { w: number; h: number };
}) {
  const [showBoxDims, setShowBoxDims] = useState(true);
  const [showFlutes, setShowFlutes] = useState(true);
  // corrugated only, and only when the outline says which way its flutes run
  const fluteAxis = dieline.board.material === 'corrugated' ? blankFootprint(dieline).grainAxis : 'none';
  const flutes =
    fluteAxis !== 'none' && dieline.board.flute
      ? { axis: fluteAxis, pitch: Math.max(...FLUTE_PITCH[dieline.board.flute]) }
      : undefined;
  // dimension lines would sit on top of the artwork — hide them while it's shown
  const svg = renderSvg(dieline, {
    showLabels: !artwork,
    showBoxDims: showBoxDims && !artwork,
    underlay: artwork ? artworkSvg(artwork, dieline.bbox) : undefined,
    ghost: ghost && { segments: ghost.dieline.segments, color: ghost.color },
    flutes: showFlutes && !artwork ? flutes : undefined,
  });
  const overlaySvg = overlay && overlay.length ? renderSegments(overlay, { opacity: 0.5 }) : null;
  const stage = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ scale: 1, x: 0, y: 0 });
  const [showOverlay, setShowOverlay] = useState(true);
  const drag = useRef<{ x: number; y: number } | null>(null);

  // the svg knows its own size (the dimension legend adds height below the blank)
  const size = /width="([\d.]+)mm" height="([\d.]+)mm"/.exec(svg);
  const contentPx = {
    w: (size ? Number(size[1]) : dieline.bbox.w + 2 * PAD) * PX_PER_MM,
    h: (size ? Number(size[2]) : dieline.bbox.h + 2 * PAD) * PX_PER_MM,
  };

  const fit = useCallback(() => {
    const el = stage.current;
    if (!el) return;
    const ref = fitTo ? { w: fitTo.w * PX_PER_MM, h: fitTo.h * PX_PER_MM } : contentPx;
    const s = Math.min((el.clientWidth * 0.9) / ref.w, (el.clientHeight * 0.9) / ref.h);
    setT({
      scale: s,
      x: (el.clientWidth - contentPx.w * s) / 2,
      y: (el.clientHeight - contentPx.h * s) / 2,
    });
  }, [contentPx.w, contentPx.h, fitTo?.w, fitTo?.h]);

  // refit when the blank size changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(fit, [dieline.bbox.w, dieline.bbox.h, showBoxDims, !artwork, !ghost, fitTo?.w, fitTo?.h]);

  // …and when the stage itself resizes (2D -> Split halves it, window resizes)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  const zoom = useCallback((factor: number, cx?: number, cy?: number) => {
    setT((p) => {
      const scale = Math.min(14, Math.max(0.02, p.scale * factor));
      if (cx == null || cy == null) return { ...p, scale };
      return { scale, x: cx - ((cx - p.x) * scale) / p.scale, y: cy - ((cy - p.y) * scale) / p.scale };
    });
  }, []);

  const onWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
    },
    [zoom],
  );

  useEffect(() => {
    const up = () => (drag.current = null);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  // real two-finger touchscreen pinch — the wheel handler above already
  // covers trackpad pinch (reported as `wheel`), but an actual touch pinch
  // never fires `wheel` at all, so it needs its own gesture tracking, zooming
  // toward the pinch midpoint the same way `onWheel` zooms toward the cursor.
  // Native (non-React) listener with `{ passive: false }` — a passive
  // listener can't preventDefault, so the browser's own page-zoom would fire
  // alongside (or instead of) this one.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let pinchDist: number | null = null;
    let pinchMid: { x: number; y: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const midOf = (t: TouchList, r: DOMRect) => ({
      x: (t[0]!.clientX + t[1]!.clientX) / 2 - r.left,
      y: (t[0]!.clientY + t[1]!.clientY) / 2 - r.top,
    });
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchDist = dist(e.touches);
        pinchMid = midOf(e.touches, el.getBoundingClientRect());
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || pinchDist == null || !pinchMid) return;
      e.preventDefault();
      const d = dist(e.touches);
      zoom(d / pinchDist, pinchMid.x, pinchMid.y);
      pinchDist = d;
    };
    const onTouchEnd = () => {
      pinchDist = null;
      pinchMid = null;
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [zoom]);

  const baseName = () =>
    `${slug(dieline.meta.templateName ?? dieline.style)}_${dieline.meta.blankWidth}x${dieline.meta.blankHeight}`;

  return (
    <div
      ref={stage}
      className="bg-canvas @container relative h-full min-h-0 overflow-hidden"
      onWheel={onWheel}
      onPointerDown={(e) => (drag.current = { x: e.clientX - t.x, y: e.clientY - t.y })}
      onPointerMove={(e) => {
        if (drag.current)
          setT((p) => ({ ...p, x: e.clientX - drag.current!.x, y: e.clientY - drag.current!.y }));
      }}
      onDoubleClick={fit}
    >
      {overlaySvg && showOverlay && (
        <div
          className="pointer-events-none absolute top-0 left-0 origin-top-left"
          style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})` }}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: engine output, no user HTML
          dangerouslySetInnerHTML={{ __html: overlaySvg }}
        />
      )}
      <div
        className="absolute top-0 left-0 origin-top-left [&_svg]:rounded-lg [&_svg]:bg-white [&_svg]:shadow-[0_1px_2px_rgb(0_0_0/0.06),0_12px_32px_-8px_rgb(0_0_0/0.18)]"
        style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})` }}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: engine output, no user HTML
        dangerouslySetInnerHTML={{ __html: svg }}
      />

      <div className="bg-background/95 absolute right-4 bottom-4 flex items-center gap-1 rounded-full border p-1 shadow-sm backdrop-blur">
        <Button variant="ghost" size="icon" className="size-7 rounded-full" onClick={() => zoom(1 / 1.2)}>
          <Minus />
        </Button>
        <span className="text-muted-foreground w-12 text-center text-xs tabular-nums">
          {Math.round(t.scale * 100)}%
        </span>
        <Button variant="ghost" size="icon" className="size-7 rounded-full" onClick={() => zoom(1.2)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon" className="size-7 rounded-full" onClick={fit} title="Fit">
          <Maximize2 />
        </Button>
        <div className="bg-border mx-0.5 h-5 w-px" />
        <Button
          variant={showBoxDims ? 'secondary' : 'ghost'}
          size="icon"
          className="size-7 rounded-full"
          onClick={() => setShowBoxDims((v) => !v)}
          title="Inside (orange) and outside (violet) dimensions + board cross-section"
        >
          <Ruler />
        </Button>
        {flutes && (
          <Button
            variant={showFlutes ? 'secondary' : 'ghost'}
            size="icon"
            className="size-7 rounded-full"
            onClick={() => setShowFlutes((v) => !v)}
            title="Show which way the flutes run (indicative pitch)"
          >
            <Waves />
          </Button>
        )}
        {overlaySvg && (
          <Button
            variant={showOverlay ? 'secondary' : 'ghost'}
            size="icon"
            className="size-7 rounded-full"
            onClick={() => setShowOverlay((v) => !v)}
            title="Toggle imported source overlay"
          >
            <Layers />
          </Button>
        )}
        <div className="bg-border mx-0.5 h-5 w-px" />
        {dielineExports(dieline, baseName(), artwork).map((x) => (
          <Button key={x.label} variant="ghost" size="sm" className="h-7 rounded-full px-2 text-xs" onClick={x.run} title={x.title}>
            {x.label}
          </Button>
        ))}
      </div>

      <div className="text-muted-foreground pointer-events-none absolute bottom-4 left-4 hidden text-[11px] @4xl:block">
        scroll / pinch zoom · drag pan · double-click fit
      </div>
    </div>
  );
}
