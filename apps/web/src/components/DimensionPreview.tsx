import type { Dieline } from 'carton-core';
import { segmentPaths } from 'carton-core';
import { useId, useMemo } from 'react';
import { dimBands, round1 } from '@/lib/dimBands.ts';

const GAP = 5; // mm, dimension line offset from the shape
const TICK = 1.6; // mm, extension-line overshoot past the dimension line

/** one carton's flat blank with proper dimension-line callouts for L, W, H
 * and the open flap — so it's visually unambiguous which physical edge each
 * value controls, instead of a floating "L 90 · W 35 · H 120" text blob. */
export function DimensionPreview({ dieline, label }: { dieline: Dieline; label?: string }) {
  const uid = useId();
  const paths = useMemo(() => segmentPaths(dieline.segments), [dieline]);
  const bands = useMemo(() => dimBands(dieline), [dieline]);
  const { w, h } = dieline.bbox;
  const pad = 30;

  const renderW = 280;
  return (
    <div className="bg-muted/30 w-fit rounded-md border p-2">
      {label && <div className="mb-1 max-w-[280px] truncate text-xs font-medium">{label}</div>}
      <svg
        viewBox={`-2 -2 ${w + pad + 2} ${h + pad + 2}`}
        style={{ width: renderW, height: (renderW * (h + pad + 2)) / (w + pad + 2) }}
      >
        <title>Dimension diagram</title>
        <defs>
          <marker id={`${uid}-arrow`} viewBox="0 0 8 8" refX="4" refY="4" markerWidth={4} markerHeight={4} orient="auto">
            <path d="M0,0 L8,4 L0,8 Z" fill="var(--muted-foreground)" />
          </marker>
        </defs>
        {paths.map((p) => (
          <path key={p.type} d={p.d} stroke={p.color} strokeWidth={0.5} fill="none" />
        ))}
        {bands ? (
          <>
            <HDim x0={bands.l.minX} x1={bands.l.maxX} y={h + GAP} label="L" value={dieline.product.L} arrow={uid} />
            <HDim x0={bands.w.minX} x1={bands.w.maxX} y={h + GAP} label="W" value={dieline.product.W} arrow={uid} />
            <VDim y0={bands.l.minY} y1={bands.l.maxY} x={w + GAP} label="H" value={dieline.product.D} arrow={uid} />
            {bands.flap && (
              <VDim
                y0={bands.flap.minY}
                y1={bands.flap.maxY}
                x={w + GAP}
                label="Open flap"
                value={Math.abs(bands.flap.maxY - bands.flap.minY)}
                arrow={uid}
                dashed
              />
            )}
          </>
        ) : (
          <text x={w / 2} y={h + 14} textAnchor="middle" fontSize={6.5} fill="var(--muted-foreground)">
            L {round1(dieline.product.L)} · W {round1(dieline.product.W)} · H {round1(dieline.product.D)}
          </text>
        )}
      </svg>
    </div>
  );
}

function HDim({ x0, x1, y, label, value, arrow, dashed }: { x0: number; x1: number; y: number; label: string; value: number; arrow: string; dashed?: boolean }) {
  const mid = (x0 + x1) / 2;
  return (
    <g stroke="var(--muted-foreground)" strokeWidth={0.3} fill="none">
      <line x1={x0} y1={y - TICK} x2={x0} y2={y + TICK} />
      <line x1={x1} y1={y - TICK} x2={x1} y2={y + TICK} />
      <line
        x1={x0}
        y1={y}
        x2={x1}
        y2={y}
        strokeDasharray={dashed ? '1.5 1' : undefined}
        markerStart={`url(#${arrow}-arrow)`}
        markerEnd={`url(#${arrow}-arrow)`}
      />
      <text x={mid} y={y + 6} textAnchor="middle" fontSize={5.5} fill="var(--foreground)" stroke="none">
        {label} {round1(value)}
      </text>
    </g>
  );
}

function VDim({ y0, y1, x, label, value, arrow, dashed }: { y0: number; y1: number; x: number; label: string; value: number; arrow: string; dashed?: boolean }) {
  const lo = Math.min(y0, y1);
  const hi = Math.max(y0, y1);
  const mid = (lo + hi) / 2;
  return (
    <g stroke="var(--muted-foreground)" strokeWidth={0.3} fill="none">
      <line x1={x - TICK} y1={lo} x2={x + TICK} y2={lo} />
      <line x1={x - TICK} y1={hi} x2={x + TICK} y2={hi} />
      <line
        x1={x}
        y1={lo}
        x2={x}
        y2={hi}
        strokeDasharray={dashed ? '1.5 1' : undefined}
        markerStart={`url(#${arrow}-arrow)`}
        markerEnd={`url(#${arrow}-arrow)`}
      />
      <text
        x={x + 4.5}
        y={mid}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={5.5}
        fill="var(--foreground)"
        stroke="none"
        transform={`rotate(-90 ${x + 4.5} ${mid})`}
      >
        {label} {round1(value)}
      </text>
    </g>
  );
}
