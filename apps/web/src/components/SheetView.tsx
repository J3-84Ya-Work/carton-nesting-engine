import type { Dieline } from 'carton-core';
import type { GangResult, Press } from 'nesting';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { DielineGlyph } from '@/components/DielineGlyph.tsx';
import { dimBands, round1 } from '@/lib/dimBands.ts';
import { usePinchZoom } from '@/lib/usePinchZoom.ts';

const GRID = 10; // mm

/** top-down view of one press sheet with the gang layout — real carton outlines */
export function SheetView({
  result,
  press,
  dielines,
  labels,
}: {
  result: GangResult;
  press: Press;
  dielines: Dieline[];
  /** content/SKU name per dieline index, shown centred on each placed blank */
  labels?: string[];
}) {
  const { sheet, printable, placements } = result;
  const pad = 20;
  const [showGrid, setShowGrid] = useState(false);
  const [zoom, setZoom] = useState(1);
  const pinchRef = usePinchZoom<HTMLDivElement>(setZoom);
  const gridX: number[] = [];
  const gridY: number[] = [];
  if (showGrid) {
    for (let x = 0; x <= sheet.w; x += GRID) gridX.push(x);
    for (let y = 0; y <= sheet.h; y += GRID) gridY.push(y);
  }

  return (
    <div className="relative h-full">
      <div className="bg-background/95 absolute top-3 right-3 z-10 flex items-center gap-1 rounded-full border p-1 px-2 text-xs shadow-sm backdrop-blur">
        <button
          type="button"
          onClick={() => setShowGrid((v) => !v)}
          className={`rounded border px-1.5 py-0.5 ${showGrid ? 'border-primary bg-accent' : 'border-input hover:bg-accent'}`}
        >
          grid
        </button>
        <button type="button" onClick={() => setZoom((z) => Math.max(0.3, Math.round((z - 0.15) * 100) / 100))} className="hover:bg-accent rounded p-1">
          <Minus className="size-3.5" />
        </button>
        <span className="w-9 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100))} className="hover:bg-accent rounded p-1">
          <Plus className="size-3.5" />
        </button>
        <button type="button" onClick={() => setZoom(1)} className="hover:bg-accent rounded px-1 py-0.5" title="Fit the whole sheet">
          fit
        </button>
      </div>
      <div ref={pinchRef} className="bg-canvas flex h-full overflow-auto p-6">
      <svg
        viewBox={`${-pad} ${-pad} ${sheet.w + 2 * pad} ${sheet.h + 2 * pad}`}
        // zoom is relative to "whole sheet fits" (1 = fit); margin:auto centres
        // it when smaller and, unlike flex centring, keeps every edge
        // scroll-reachable once zoomed past the container
        style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%`, flex: 'none', margin: 'auto' }}
      >
        <title>Gang sheet layout</title>
        <rect x={0} y={0} width={sheet.w} height={sheet.h} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1} />
        <rect x={0} y={0} width={sheet.w} height={press.gripper} fill="var(--muted-foreground)" opacity={0.25} />
        <rect
          x={press.sideLay}
          y={press.gripper}
          width={printable.w}
          height={printable.h}
          fill="none"
          stroke="var(--muted-foreground)"
          strokeWidth={0.8}
          strokeDasharray="4 3"
        />
        {showGrid && (
          <>
            <g stroke="var(--border)" strokeWidth={0.3} opacity={0.7}>
              {gridX.map((x) => (
                <line key={`gx${x}`} x1={x} y1={0} x2={x} y2={sheet.h} />
              ))}
              {gridY.map((y) => (
                <line key={`gy${y}`} x1={0} y1={y} x2={sheet.w} y2={y} />
              ))}
            </g>
            <g fontSize={5} fill="var(--muted-foreground)">
              {gridX
                .filter((x) => x % 50 === 0)
                .map((x) => (
                  <text key={`rx${x}`} x={x} y={-2}>
                    {x}
                  </text>
                ))}
              {gridY
                .filter((y) => y % 50 === 0)
                .map((y) => (
                  <text key={`ry${y}`} x={-14} y={y + 2}>
                    {y}
                  </text>
                ))}
            </g>
          </>
        )}
        {placements.map((p, i) => {
          const d = dielines[p.index];
          if (!d) return null;
          const rotated = p.rot === 90 || p.rot === 270;
          const fw = rotated ? d.bbox.h : d.bbox.w;
          const fh = rotated ? d.bbox.w : d.bbox.h;
          const label = labels?.[p.index];
          const font = clampFont(Math.min(fw, fh));
          // which number is length/width/height, right on the shape it
          // describes — the flat blank's own edges don't map to L/W/H the
          // same way for every style (a coded box's L becomes a specific
          // panel width, an exact import has no such formula at all), so
          // this labels the three values plainly rather than pointing at a
          // specific edge that isn't reliably the same edge for every SKU.
          // A packed multi-up sheet has no room for full dimension-line
          // arrows (see DimensionPreview, used in the SKU editor instead) —
          // this stays plain text, just with the open flap depth added when
          // this style has a real one (see dimBands).
          const flapDepth = dimBands(d)?.flap;
          const dims = d.product.L > 0 || d.product.W > 0 || d.product.D > 0
            ? `L ${round1(d.product.L)} · W ${round1(d.product.W)} · H ${round1(d.product.D)}${flapDepth ? ` · Flap ${round1(Math.abs(flapDepth.maxY - flapDepth.minY))}` : ''}`
            : null;
          return (
            <g key={i}>
              <DielineGlyph dieline={d} x={p.x} y={p.y} rot={p.rot} />
              {label && (
                <text
                  x={p.x + fw / 2}
                  y={p.y + fh / 2 - (dims ? font * 0.6 : 0)}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={font}
                  fill="var(--foreground)"
                  opacity={0.6}
                  style={{ pointerEvents: 'none' }}
                >
                  {label}
                </text>
              )}
              {dims && (
                <text
                  x={p.x + fw / 2}
                  y={p.y + fh / 2 + font * 0.9}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={font * 0.75}
                  fill="var(--foreground)"
                  opacity={0.5}
                  style={{ pointerEvents: 'none' }}
                >
                  {dims}
                </text>
              )}
            </g>
          );
        })}
        <text x={sheet.w / 2} y={-6} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
          {sheet.name ?? 'sheet'} · {sheet.w} × {sheet.h} mm · grain {sheet.grain === 'w' ? '↔' : '↕'}
        </text>
      </svg>
      </div>
    </div>
  );
}

/** label font size scaled to the blank's shorter side, clamped to stay legible without overrunning tiny cartons */
function clampFont(shortSide: number): number {
  return Math.min(9, Math.max(3, shortSide * 0.12));
}
