import type { Dieline } from 'carton-core';
import { pointInDieline, segmentPaths, trueAreaMm2 } from 'carton-core';
import type { Press } from 'nesting';
import { Copy, Minus, Plus, Redo2, RotateCw, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DielineGlyph } from '@/components/DielineGlyph.tsx';
import { allowedRots, type GrainAxis, grainAlongSheet, type Rot } from '@/lib/manualGrain.ts';
import { usePinchZoom } from '@/lib/usePinchZoom.ts';

export type { Rot };
export interface Placement {
  id: string;
  index: number; // which SKU row
  x: number;
  y: number;
  rot: Rot;
}
export interface ManualSku {
  label: string;
  dieline: Dieline;
  grainLock: boolean;
  /** which way this blank's grain / flutes run on the blank itself */
  grainAxis: GrainAxis;
}

const uid = () => Math.random().toString(36).slice(2, 9);
const SNAP = 6; // mm — snap distance when dragging
const GRID = 10; // mm — grid overlay spacing

/** footprint of a placed blank in sheet space, accounting for rotation */
function foot(sku: ManualSku | undefined, rot: Rot) {
  if (!sku) return { w: 0, h: 0 };
  const { w, h } = sku.dieline.bbox;
  return rot === 90 || rot === 270 ? { w: h, h: w } : { w, h };
}

/** sheet-space point -> blank-local mm (inverse of DielineGlyph's placement transform) */
function toLocal(sx: number, sy: number, pl: { x: number; y: number; rot: Rot }, w: number, h: number): [number, number] {
  switch (pl.rot) {
    case 0:
      return [sx - pl.x, sy - pl.y];
    case 90:
      return [sy - pl.y, pl.x + h - sx];
    case 180:
      return [pl.x + w - sx, pl.y + h - sy];
    default:
      return [pl.y + w - sy, sx - pl.x]; // 270
  }
}
/** the DielineGlyph placement transform, as a string, for overlays that must line up with it */
function glyphTransform(pl: { x: number; y: number; rot: Rot }, w: number, h: number): string {
  switch (pl.rot) {
    case 0:
      return `translate(${pl.x} ${pl.y})`;
    case 90:
      return `translate(${pl.x + h} ${pl.y}) rotate(90)`;
    case 180:
      return `translate(${pl.x + w} ${pl.y + h}) rotate(180)`;
    default:
      return `translate(${pl.x} ${pl.y + w}) rotate(270)`; // 270
  }
}
/** snap v to the nearest target within tol; reports whether it actually caught one */
function trySnap(v: number, targets: number[], tol = SNAP): { v: number; hit: boolean } {
  let best = v;
  let bd = tol;
  let hit = false;
  for (const t of targets) {
    const d = Math.abs(v - t);
    if (d < bd) {
      bd = d;
      best = t;
      hit = true;
    }
  }
  return { v: best, hit };
}

type Drag =
  | { kind: 'move'; id: string; dx: number; dy: number; group: string[]; starts: Map<string, { x: number; y: number }> }
  | { kind: 'marquee'; x0: number; y0: number; additive: boolean };

/**
 * Manual gang board — drop SKUs onto the sheet, drag to move (snaps to the knife
 * gap off neighbours, multi-select drags together), rotate, duplicate, undo/redo,
 * zoom, and a grid/ruler toggle. Selection, dragging and clash detection all read
 * the real cut outline, not the bounding box — two blanks whose boxes touch in
 * the knife gap (true-shape interlocking) are not flagged as clashing, and
 * clicking in a cut-away notch doesn't grab the blank.
 */
export function ManualSheet({
  sheetW,
  sheetH,
  sheetName,
  grain,
  press,
  skus,
  placements,
  knifeGap,
  onChange,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  sheetW: number;
  sheetH: number;
  sheetName: string;
  grain: 'w' | 'h';
  press: Press;
  skus: ManualSku[];
  placements: Placement[];
  knifeGap: number;
  onChange: (p: Placement[], opts?: { record?: boolean }) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [armed, setArmed] = useState<number | null>(null); // SKU index queued for click-to-place
  const [zoom, setZoom] = useState(1);
  const pinchRef = usePinchZoom<HTMLDivElement>(setZoom);
  const [showGrid, setShowGrid] = useState(false);
  const [showGrain, setShowGrain] = useState(false);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number; rot: Rot } | null>(null);
  const drag = useRef<Drag | null>(null);
  // fresh mirrors for the always-bound window listeners
  const stateRef = useRef({ placements, skus, knifeGap, press, sheetW, sheetH, grain });
  stateRef.current = { placements, skus, knifeGap, press, sheetW, sheetH, grain };

  const pad = 24;
  const printX0 = press.sideLay;
  const printY0 = press.gripper;
  const printX1 = sheetW - press.sideLay;
  const printY1 = sheetH - press.sideLay;
  const printArea = Math.max(1, (printX1 - printX0) * (printY1 - printY0));

  // true material area per SKU dieline — cached by object identity, only
  // recomputed when a SKU's dieline is actually rebuilt (e.g. its L/W/D changed)
  const areaCache = useRef(new Map<Dieline, number>());
  const trueArea = (d: Dieline) => {
    let a = areaCache.current.get(d);
    if (a == null) {
      a = trueAreaMm2(d);
      areaCache.current.set(d, a);
    }
    return a;
  };
  // the cut outline as one SVG path (evenodd fill = the real shape) for the true-shape tint
  const cutPathCache = useRef(new Map<Dieline, string>());
  const cutPathOf = (d: Dieline) => {
    let p = cutPathCache.current.get(d);
    if (p == null) {
      p = segmentPaths(d.segments).find((s) => s.type === 'cut')?.d ?? '';
      cutPathCache.current.set(d, p);
    }
    return p;
  };

  // pointer (client) -> sheet mm
  const toMm = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const skuOf = (pl: Placement) => skus[pl.index];
  /** the turns this SKU may take: grain-locked ones keep their grain along the sheet's */
  const rotsOf = (sku: ManualSku) => allowedRots(sku.grainAxis, sku.grainLock, grain);
  const placedFoot = (pl: Placement) => foot(skuOf(pl), pl.rot);

  const commit = (next: Placement[]) => onChange(next);

  const addAt = (index: number, x: number, y: number) => {
    const sku = skus[index];
    if (!sku) return;
    const rot = rotsOf(sku)[0]!; // starts the grain-legal way up
    const f = foot(sku, rot);
    const nx = clamp(x - f.w / 2, printX0, printX1 - f.w);
    const ny = clamp(y - f.h / 2, printY0, printY1 - f.h);
    const id = uid();
    commit([...placements, { id, index, x: round(nx), y: round(ny), rot }]);
    setSel(new Set([id]));
  };

  const duplicateSelected = () => {
    if (!sel.size) return;
    const clones: Placement[] = [];
    for (const p of placements) {
      if (!sel.has(p.id)) continue;
      const f = placedFoot(p);
      clones.push({
        id: uid(),
        index: p.index,
        x: clamp(p.x + 12, printX0, Math.max(printX0, printX1 - f.w)),
        y: clamp(p.y + 12, printY0, Math.max(printY0, printY1 - f.h)),
        rot: p.rot,
      });
    }
    commit([...placements, ...clones]);
    setSel(new Set(clones.map((c) => c.id)));
  };
  const deleteSelected = () => {
    if (!sel.size) return;
    commit(placements.filter((p) => !sel.has(p.id)));
    setSel(new Set());
  };

  // ---- drag / marquee: window listeners bound once, read fresh state via ref ----
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const g = drag.current;
      if (!g) return;
      const st = stateRef.current;
      const pX0 = st.press.sideLay;
      const pY0 = st.press.gripper;
      const pX1 = st.sheetW - st.press.sideLay;
      const pY1 = st.sheetH - st.press.sideLay;
      const ft = (pl: Placement) => foot(st.skus[pl.index]!, pl.rot);
      const m = toMm(e);

      if (g.kind === 'marquee') {
        setMarquee({ x0: g.x0, y0: g.y0, x1: m.x, y1: m.y });
        return;
      }
      const pl = st.placements.find((p) => p.id === g.id);
      if (!pl) return;
      if (g.kind === 'move') {
        const leadStart = g.starts.get(g.id)!;
        const f = ft(pl);
        let x = m.x - g.dx;
        let y = m.y - g.dy;
        const others = st.placements.filter((p) => !g.group.includes(p.id));
        const xs: number[] = [pX0, pX1 - f.w];
        const ys: number[] = [pY0, pY1 - f.h];
        for (const o of others) {
          const of = ft(o);
          xs.push(o.x + of.w + st.knifeGap, o.x - f.w - st.knifeGap, o.x);
          ys.push(o.y + of.h + st.knifeGap, o.y - f.h - st.knifeGap, o.y);
        }
        const sx = trySnap(x, xs);
        const sy = trySnap(y, ys);
        x = clamp(sx.v, pX0, Math.max(pX0, pX1 - f.w));
        y = clamp(sy.v, pY0, Math.max(pY0, pY1 - f.h));

        // rotate-to-interlock nudge: only for a lone, non-grain-locked blank —
        // would rotating 90° here snap tighter (more edges catching) than the
        // current orientation? if so, surface a ghost; press R to accept it.
        if (g.group.length === 1) {
          const sku = st.skus[pl.index];
          if (sku && allowedRots(sku.grainAxis, sku.grainLock, st.grain).length === 4) {
            const altRot = ((pl.rot + 90) % 360) as Rot;
            const altF = foot(sku, altRot);
            const axs: number[] = [pX0, pX1 - altF.w];
            const ays: number[] = [pY0, pY1 - altF.h];
            for (const o of others) {
              const of = ft(o);
              axs.push(o.x + of.w + st.knifeGap, o.x - altF.w - st.knifeGap, o.x);
              ays.push(o.y + of.h + st.knifeGap, o.y - altF.h - st.knifeGap, o.y);
            }
            const cx = x + f.w / 2 - altF.w / 2;
            const cy = y + f.h / 2 - altF.h / 2;
            const asx = trySnap(cx, axs);
            const asy = trySnap(cy, ays);
            const curScore = (sx.hit ? 1 : 0) + (sy.hit ? 1 : 0);
            const altScore = (asx.hit ? 1 : 0) + (asy.hit ? 1 : 0);
            setGhost(
              altScore > curScore
                ? {
                    id: pl.id,
                    x: clamp(asx.v, pX0, Math.max(pX0, pX1 - altF.w)),
                    y: clamp(asy.v, pY0, Math.max(pY0, pY1 - altF.h)),
                    rot: altRot,
                  }
                : null,
            );
          }
        } else {
          setGhost(null);
        }

        const ddx = x - leadStart.x;
        const ddy = y - leadStart.y;
        onChange(
          st.placements.map((p) => {
            if (!g.group.includes(p.id)) return p;
            const s0 = g.starts.get(p.id)!;
            const pf = ft(p);
            const nx = clamp(s0.x + ddx, pX0, Math.max(pX0, pX1 - pf.w));
            const ny = clamp(s0.y + ddy, pY0, Math.max(pY0, pY1 - pf.h));
            return { ...p, x: round(nx), y: round(ny) };
          }),
          { record: false },
        );
      }
    };
    const up = () => {
      if (drag.current?.kind === 'marquee') {
        // capture from the current drag now — by the time the setMarquee updater
        // below actually runs, drag.current may already be null (this handler can
        // fire twice for one release, e.g. duplicate pointerup events)
        const { additive } = drag.current;
        setMarquee((mq) => {
          if (mq) {
            const st = stateRef.current;
            const x0 = Math.min(mq.x0, mq.x1);
            const x1 = Math.max(mq.x0, mq.x1);
            const y0 = Math.min(mq.y0, mq.y1);
            const y1 = Math.max(mq.y0, mq.y1);
            const caught = st.placements.filter((p) => {
              const f = foot(st.skus[p.index], p.rot);
              return p.x < x1 && p.x + f.w > x0 && p.y < y1 && p.y + f.h > y0;
            });
            setSel((prev) => {
              const next = additive ? new Set(prev) : new Set<string>();
              for (const c of caught) next.add(c.id);
              return next;
            });
          }
          return null;
        });
      }
      drag.current = null;
      setGhost(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [onChange]);

  // keyboard: delete, duplicate, undo/redo, accept the rotate-to-interlock ghost
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        onRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && sel.size) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key.toLowerCase() === 'r' && ghost && drag.current?.kind === 'move') {
        const g = ghost;
        commit(placements.map((p) => (p.id === g.id ? { ...p, x: g.x, y: g.y, rot: g.rot } : p)));
        setGhost(null);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, placements, ghost, onUndo, onRedo]);

  // true-shape hit test at a sheet-space point: topmost placement whose real cut
  // outline (not bbox) contains the point
  const hitTest = (sx: number, sy: number): Placement | null => {
    for (let i = placements.length - 1; i >= 0; i--) {
      const pl = placements[i]!;
      const sku = skuOf(pl);
      if (!sku) continue;
      const { w, h } = sku.dieline.bbox;
      const [lx, ly] = toLocal(sx, sy, pl, w, h);
      if (lx < -1 || ly < -1 || lx > w + 1 || ly > h + 1) continue; // cheap bbox pre-check
      if (pointInDieline(sku.dieline, lx, ly)) return pl;
    }
    return null;
  };

  const rotate = (pl: Placement) => {
    const sku = skuOf(pl);
    if (!sku) return;
    // a blank sitting cross-grain (an older saved layout) isn't in the list, so the first press puts it right
    const order = rotsOf(sku);
    const nextRot = order[(order.indexOf(pl.rot) + 1) % order.length]!;
    const f = foot(skuOf(pl), nextRot);
    commit(
      placements.map((p) =>
        p.id === pl.id
          ? {
              ...p,
              rot: nextRot,
              x: clamp(p.x, printX0, Math.max(printX0, printX1 - f.w)),
              y: clamp(p.y, printY0, Math.max(printY0, printY1 - f.h)),
            }
          : p,
      ),
    );
  };

  // ---- readout: fill % (true material area), true-shape clashes, off-sheet ----
  let placedArea = 0;
  const bad = useMemo(() => {
    const s = new Set<string>();
    for (const p of placements) {
      const f = placedFoot(p);
      if (p.x < printX0 - 0.5 || p.y < printY0 - 0.5 || p.x + f.w > printX1 + 0.5 || p.y + f.h > printY1 + 0.5)
        s.add(p.id);
    }
    // broad phase: bbox intersection (no gap — a close-but-clear bbox is fine,
    // true-shape nesting relies on that). narrow phase: raster the intersection
    // for real material overlap. ponytail: no formal min-bridge check between
    // disjoint shapes, only hard overlap is flagged — good enough for a manual nudge.
    for (let i = 0; i < placements.length; i++)
      for (let j = i + 1; j < placements.length; j++) {
        const a = placements[i]!;
        const b = placements[j]!;
        const skuA = skuOf(a);
        const skuB = skuOf(b);
        if (!skuA || !skuB) continue;
        const fa = foot(skuA, a.rot);
        const fb = foot(skuB, b.rot);
        const x0 = Math.max(a.x, b.x);
        const x1 = Math.min(a.x + fa.w, b.x + fb.w);
        const y0 = Math.max(a.y, b.y);
        const y1 = Math.min(a.y + fa.h, b.y + fb.h);
        if (x1 <= x0 || y1 <= y0) continue;
        const cell = 3;
        let hit = false;
        for (let y = y0 + cell / 2; y < y1 && !hit; y += cell) {
          for (let x = x0 + cell / 2; x < x1; x += cell) {
            const [laX, laY] = toLocal(x, y, a, skuA.dieline.bbox.w, skuA.dieline.bbox.h);
            const [lbX, lbY] = toLocal(x, y, b, skuB.dieline.bbox.w, skuB.dieline.bbox.h);
            if (pointInDieline(skuA.dieline, laX, laY) && pointInDieline(skuB.dieline, lbX, lbY)) {
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          s.add(a.id);
          s.add(b.id);
        }
      }
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, skus]);
  for (const p of placements) {
    const sku = skuOf(p);
    if (sku) placedArea += trueArea(sku.dieline);
  }
  const fill = (placedArea / printArea) * 100;
  // grain-locked blanks sitting across the sheet's grain (only an older saved layout or a hand edit can put one there)
  const cross = new Set(
    placements.filter((p) => {
      const sku = skuOf(p);
      return sku && !rotsOf(sku).includes(p.rot);
    }).map((p) => p.id),
  );

  // actual footprint of ink on the sheet — the smallest press sheet this arrangement would fit on
  const consumed = placements.length
    ? {
        w: Math.min(
          sheetW,
          Math.max(...placements.map((p) => p.x + placedFoot(p).w)) + press.sideLay,
        ),
        h: Math.min(sheetH, Math.max(...placements.map((p) => p.y + placedFoot(p).h)) + press.sideLay),
      }
    : null;

  const gridLinesX: number[] = [];
  const gridLinesY: number[] = [];
  if (showGrid) {
    for (let x = 0; x <= sheetW; x += GRID) gridLinesX.push(x);
    for (let y = 0; y <= sheetH; y += GRID) gridLinesY.push(y);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs">
        <span className="text-muted-foreground font-medium uppercase">Drag a SKU onto the sheet</span>
        {skus.map((s, i) => (
          <button
            key={i}
            type="button"
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))}
            onClick={() => setArmed((a) => (a === i ? null : i))}
            className={`rounded-md border px-2 py-1 font-medium ${
              armed === i ? 'border-primary bg-accent' : 'hover:bg-accent border-input'
            }`}
          >
            {s.label}
            <span className="text-muted-foreground ml-1 tabular-nums">
              {round(s.dieline.bbox.w)}×{round(s.dieline.bbox.h)}
            </span>
          </button>
        ))}

        <div className="ml-auto flex items-center gap-1">
          {sel.size > 0 && (
            <>
              <span className="text-muted-foreground mr-1 tabular-nums">{sel.size} selected</span>
              <button
                type="button"
                title="Duplicate (⌘D)"
                onClick={duplicateSelected}
                className="hover:bg-accent rounded p-1"
              >
                <Copy className="size-3.5" />
              </button>
              <button
                type="button"
                title="Delete (⌫)"
                onClick={deleteSelected}
                className="hover:bg-accent text-destructive rounded p-1"
              >
                <Trash2 className="size-3.5" />
              </button>
              <span className="bg-border mx-1 h-4 w-px" />
            </>
          )}
          <button
            type="button"
            title="Undo (⌘Z)"
            disabled={!canUndo}
            onClick={onUndo}
            className="hover:bg-accent rounded p-1 disabled:opacity-30"
          >
            <Undo2 className="size-3.5" />
          </button>
          <button
            type="button"
            title="Redo (⌘⇧Z)"
            disabled={!canRedo}
            onClick={onRedo}
            className="hover:bg-accent rounded p-1 disabled:opacity-30"
          >
            <Redo2 className="size-3.5" />
          </button>
          <span className="bg-border mx-1 h-4 w-px" />
          <button
            type="button"
            title="Grid & rulers"
            onClick={() => setShowGrid((v) => !v)}
            className={`rounded border px-1.5 py-0.5 ${showGrid ? 'border-primary bg-accent' : 'border-input hover:bg-accent'}`}
          >
            grid
          </button>
          <button
            type="button"
            title="Show which way each blank's grain runs (green = along the sheet's grain, red = across)"
            onClick={() => setShowGrain((v) => !v)}
            className={`rounded border px-1.5 py-0.5 ${showGrain ? 'border-primary bg-accent' : 'border-input hover:bg-accent'}`}
          >
            grain
          </button>
          <button
            type="button"
            title="Zoom out"
            onClick={() => setZoom((z) => clamp(round2(z - 0.15), 0.3, 3))}
            className="hover:bg-accent rounded p-1"
          >
            <Minus className="size-3.5" />
          </button>
          <span className="w-9 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            title="Zoom in"
            onClick={() => setZoom((z) => clamp(round2(z + 0.15), 0.3, 3))}
            className="hover:bg-accent rounded p-1"
          >
            <Plus className="size-3.5" />
          </button>
          <button type="button" onClick={() => setZoom(1)} className="hover:bg-accent rounded px-1 py-0.5">
            reset
          </button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-b px-4 py-1 text-xs">
        <span className="tabular-nums">
          {placements.length} blanks · true fill{' '}
          <span className={fill < 50 ? 'text-destructive' : 'text-foreground font-medium'}>{fill.toFixed(1)}%</span>
          {consumed && (
            <>
              {' '}
              · consumed {Math.ceil(consumed.w)} × {Math.ceil(consumed.h)} mm
            </>
          )}
          {bad.size > 0 && <span className="text-destructive"> · {bad.size} clashing/off-sheet</span>}
          {cross.size > 0 && (
            <span className="text-amber-600" title="Grain-locked blanks turned against the sheet's grain. Select one and press the rotate button to put it right.">
              {' '}
              · {cross.size} cross-grain
            </span>
          )}
        </span>
      </div>

      <div
        ref={pinchRef}
        className="bg-muted/40 flex min-h-0 flex-1 items-center justify-center overflow-auto p-6"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const i = Number(e.dataTransfer.getData('text/plain'));
          if (Number.isInteger(i)) {
            const m = toMm(e);
            addAt(i, m.x, m.y);
          }
        }}
      >
        {/** biome-ignore lint/a11y/noStaticElementInteractions: SVG board */}
        <svg
          ref={svgRef}
          viewBox={`${-pad} ${-pad} ${sheetW + 2 * pad} ${sheetH + 2 * pad}`}
          style={{
            width: sheetW * zoom,
            height: sheetH * zoom,
            flex: 'none',
            cursor: armed != null ? 'crosshair' : 'default',
          }}
          onPointerDown={(e) => {
            const m = toMm(e);
            if (armed != null) {
              addAt(armed, m.x, m.y);
              setArmed(null);
              return;
            }
            const hit = hitTest(m.x, m.y);
            if (hit) {
              if (e.shiftKey) {
                setSel((prev) => {
                  const next = new Set(prev);
                  if (next.has(hit.id)) next.delete(hit.id);
                  else next.add(hit.id);
                  return next;
                });
                return;
              }
              const group = sel.has(hit.id) && sel.size > 1 ? [...sel] : [hit.id];
              setSel(new Set(group));
              const starts = new Map(
                group.flatMap((id) => {
                  const p = placements.find((pp) => pp.id === id);
                  return p ? [[id, { x: p.x, y: p.y }] as const] : [];
                }),
              );
              drag.current = { kind: 'move', id: hit.id, dx: m.x - hit.x, dy: m.y - hit.y, group, starts };
              return;
            }
            drag.current = { kind: 'marquee', x0: m.x, y0: m.y, additive: e.shiftKey };
            setMarquee({ x0: m.x, y0: m.y, x1: m.x, y1: m.y });
            if (!e.shiftKey) setSel(new Set());
          }}
        >
          <title>Manual gang sheet</title>
          <rect x={0} y={0} width={sheetW} height={sheetH} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1} />
          <rect x={0} y={0} width={sheetW} height={press.gripper} fill="var(--muted-foreground)" opacity={0.25} />
          <rect
            x={printX0}
            y={printY0}
            width={printX1 - printX0}
            height={printY1 - printY0}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeWidth={0.8}
            strokeDasharray="4 3"
          />

          {showGrid && (
            <g stroke="var(--border)" strokeWidth={0.3} opacity={0.7}>
              {gridLinesX.map((x) => (
                <line key={`gx${x}`} x1={x} y1={0} x2={x} y2={sheetH} />
              ))}
              {gridLinesY.map((y) => (
                <line key={`gy${y}`} x1={0} y1={y} x2={sheetW} y2={y} />
              ))}
            </g>
          )}
          {showGrid && (
            <g fontSize={5} fill="var(--muted-foreground)">
              {gridLinesX
                .filter((x) => x % 50 === 0)
                .map((x) => (
                  <text key={`rx${x}`} x={x} y={-2}>
                    {x}
                  </text>
                ))}
              {gridLinesY
                .filter((y) => y % 50 === 0)
                .map((y) => (
                  <text key={`ry${y}`} x={-14} y={y + 2}>
                    {y}
                  </text>
                ))}
            </g>
          )}

          {placements.map((pl) => {
            const sku = skuOf(pl);
            if (!sku) return null;
            const f = placedFoot(pl);
            const isSel = sel.has(pl.id);
            const clash = bad.has(pl.id);
            const t = glyphTransform(pl, sku.dieline.bbox.w, sku.dieline.bbox.h);
            return (
              <g key={pl.id}>
                <DielineGlyph
                  dieline={sku.dieline}
                  x={pl.x}
                  y={pl.y}
                  rot={pl.rot}
                  arrow={
                    showGrain && sku.grainAxis !== 'none'
                      ? { axis: sku.grainAxis, color: grainAlongSheet(sku.grainAxis, pl.rot, grain) ? '#15803d' : '#dc2626' }
                      : undefined
                  }
                />
                <text
                  x={pl.x + f.w / 2}
                  y={pl.y + f.h / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={Math.min(9, Math.max(3, Math.min(f.w, f.h) * 0.12))}
                  fill="var(--foreground)"
                  opacity={0.6}
                  style={{ pointerEvents: 'none' }}
                >
                  {sku.label}
                </text>
                {(isSel || clash || cross.has(pl.id)) && (
                  <path
                    d={cutPathOf(sku.dieline)}
                    transform={t}
                    fillRule="evenodd"
                    fill={clash ? 'var(--destructive)' : cross.has(pl.id) && !isSel ? '#d97706' : 'var(--primary)'}
                    fillOpacity={clash ? 0.18 : cross.has(pl.id) && !isSel ? 0.22 : 0.1}
                    stroke="none"
                  />
                )}
                {isSel && sel.size === 1 && (
                  // rotate / delete — native SVG so it stays sized in mm
                  <g transform={`translate(${pl.x} ${pl.y - 15})`} onPointerDown={(e) => e.stopPropagation()}>
                    <g style={{ cursor: 'pointer' }} onClick={() => rotate(pl)}>
                      <rect width={12} height={12} rx={2} fill="var(--secondary)" stroke="var(--border)" strokeWidth={0.4} />
                      <RotateCw x={2} y={2} width={8} height={8} color="var(--foreground)" />
                    </g>
                    <g
                      style={{ cursor: 'pointer' }}
                      transform="translate(15 0)"
                      onClick={() => {
                        commit(placements.filter((p) => p.id !== pl.id));
                        setSel(new Set());
                      }}
                    >
                      <rect width={12} height={12} rx={2} fill="var(--secondary)" stroke="var(--border)" strokeWidth={0.4} />
                      <Trash2 x={2} y={2} width={8} height={8} color="var(--destructive)" />
                    </g>
                  </g>
                )}
                {isSel && sel.size > 1 && (
                  <rect x={pl.x} y={pl.y} width={f.w} height={f.h} fill="none" stroke="var(--primary)" strokeWidth={0.6} strokeDasharray="3 2" />
                )}
              </g>
            );
          })}

          {ghost &&
            (() => {
              const gPl = placements.find((p) => p.id === ghost.id);
              const gSku = gPl && skuOf(gPl);
              if (!gSku) return null;
              return (
                <g opacity={0.75}>
                  <path
                    d={cutPathOf(gSku.dieline)}
                    transform={glyphTransform(ghost, gSku.dieline.bbox.w, gSku.dieline.bbox.h)}
                    fillRule="evenodd"
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={1}
                    strokeDasharray="5 3"
                  />
                  <text x={ghost.x} y={ghost.y - 4} fontSize={7} fill="var(--primary)" fontWeight={600}>
                    press R to rotate here — tighter fit
                  </text>
                </g>
              );
            })()}

          {marquee && (
            <rect
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              fill="var(--primary)"
              fillOpacity={0.08}
              stroke="var(--primary)"
              strokeWidth={0.6}
              strokeDasharray="3 2"
            />
          )}

          <text x={sheetW / 2} y={-8} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
            {sheetName} · {sheetW} × {sheetH} mm · grain {grain === 'w' ? '↔' : '↕'}
          </text>
        </svg>
      </div>
    </div>
  );
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
function round(v: number) {
  return Math.round(v * 10) / 10;
}
function round2(v: number) {
  return Math.round(v * 100) / 100;
}
