import type { Dieline } from 'carton-core';
import type { InterlockPlacement, Press, Sheet } from 'nesting';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { DielineGlyph } from '@/components/DielineGlyph.tsx';
import { usePinchZoom } from '@/lib/usePinchZoom.ts';

/** press sheet with the real carton dieline placed in every up (interlocked layout) */
export function ImposeSheetView({
  dieline,
  placements,
  sheet,
  press,
  printable,
  caption,
  flute,
}: {
  dieline: Dieline;
  placements: InterlockPlacement[];
  sheet: Sheet;
  press: Press;
  printable: { w: number; h: number };
  caption: string;
  /** corrugated: which way the sheet's flutes run, which way the blank's do, and the flute pitch (mm) */
  flute?: { sheetAxis: 'w' | 'h'; blankAxis: 'w' | 'h' | 'none'; pitch: number };
}) {
  const pad = 20;
  const [zoom, setZoom] = useState(1);
  const pinchRef = usePinchZoom<HTMLDivElement>(setZoom);
  return (
    <div className="relative h-full min-h-0">
      <div className="bg-background/95 absolute top-3 right-3 z-10 flex items-center gap-1 rounded-full border p-1 px-2 text-xs shadow-sm backdrop-blur">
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
        // 1 = whole sheet fits; margin:auto keeps every edge reachable when zoomed (see SheetView)
        style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%`, flex: 'none', margin: 'auto' }}
      >
        <title>Imposition layout</title>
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
        {flute && (
          <>
            <defs>
              <pattern id="sheet-flutes" width={flute.pitch} height={flute.pitch} patternUnits="userSpaceOnUse">
                <path
                  d={flute.sheetAxis === 'h' ? `M${flute.pitch / 2},0 V${flute.pitch}` : `M0,${flute.pitch / 2} H${flute.pitch}`}
                  stroke="#a07a3c"
                  strokeWidth={Math.max(0.15, flute.pitch * 0.2)}
                />
              </pattern>
            </defs>
            <rect x={0} y={0} width={sheet.w} height={sheet.h} fill="url(#sheet-flutes)" opacity={0.2} />
          </>
        )}
        {placements.map((p, i) => {
          // the blank's own flute axis, turned by however this up sits on the sheet
          const placed = flute && flute.blankAxis !== 'none' ? (p.rot % 180 === 0 ? flute.blankAxis : flute.blankAxis === 'w' ? 'h' : 'w') : null;
          return (
            <DielineGlyph
              key={i}
              dieline={dieline}
              x={p.x}
              y={p.y}
              rot={p.rot}
              arrow={flute && flute.blankAxis !== 'none' ? { axis: flute.blankAxis, color: placed === flute.sheetAxis ? '#15803d' : '#dc2626' } : undefined}
            />
          );
        })}
        <text x={sheet.w / 2} y={-6} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
          {caption}
        </text>
        {flute && (
          <text x={sheet.w / 2} y={sheet.h + 14} textAnchor="middle" fontSize={Math.max(9, sheet.w / 90)} fill="var(--muted-foreground)">
            {flute.sheetAxis === 'h' ? '↕ flutes run up–down' : '↔ flutes run across'} on this sheet
            {flute.blankAxis === 'none' ? ' · this outline has no flute rule, so any way up is allowed' : ' · green arrow = blank flutes match, red = cross-flute'}
          </text>
        )}
      </svg>
      </div>
    </div>
  );
}
