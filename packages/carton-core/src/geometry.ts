import type { Dieline, Mm, Segment, SegType } from './types.ts';
import { round3 } from './units.ts';

export const seg = (
  x1: Mm,
  y1: Mm,
  x2: Mm,
  y2: Mm,
  type: SegType,
  layer?: string,
): Segment => ({ x1, y1, x2, y2, type, ...(layer ? { layer } : {}) });

export const hline = (x1: Mm, x2: Mm, y: Mm, type: SegType, layer?: string): Segment =>
  seg(x1, y, x2, y, type, layer);

export const vline = (x: Mm, y1: Mm, y2: Mm, type: SegType, layer?: string): Segment =>
  seg(x, y1, x, y2, type, layer);

/** connect points into a chain of segments; close joins last->first */
export function chain(
  pts: readonly (readonly [Mm, Mm])[],
  type: SegType,
  layer?: string,
  close = false,
): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    out.push(seg(a[0], a[1], b[0], b[1], type, layer));
  }
  if (close && pts.length > 2) {
    const a = pts[pts.length - 1]!;
    const b = pts[0]!;
    out.push(seg(a[0], a[1], b[0], b[1], type, layer));
  }
  return out;
}

/** approximate a circle as a closed chain of `n` cut chords */
export function circle(cx: Mm, cy: Mm, r: Mm, type: SegType, layer?: string, n = 40): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 2 * Math.PI;
    const a1 = ((i + 1) / n) * 2 * Math.PI;
    out.push(seg(cx + r * Math.cos(a0), cy + r * Math.sin(a0), cx + r * Math.cos(a1), cy + r * Math.sin(a1), type, layer));
  }
  return out;
}

/** an arc from angle `a0` to `a1` (radians), approximated by chords */
export function arc(
  cx: Mm,
  cy: Mm,
  r: Mm,
  a0: number,
  a1: number,
  type: SegType,
  layer?: string,
  perQuarter = 10,
): Segment[] {
  const steps = Math.max(2, Math.ceil((perQuarter * Math.abs(a1 - a0)) / (Math.PI / 2)));
  const out: Segment[] = [];
  for (let i = 0; i < steps; i++) {
    const t0 = a0 + ((a1 - a0) * i) / steps;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / steps;
    out.push(seg(cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1), type, layer));
  }
  return out;
}

/** an arc of an ellipse centred (cx, cy) with semi-axes (rx, ry), from angle a0 to a1 (radians), as chords */
export function ellipseArc(cx: Mm, cy: Mm, rx: Mm, ry: Mm, a0: number, a1: number, type: SegType, layer?: string, steps = 16): Segment[] {
  const pts = Array.from({ length: steps + 1 }, (_, i) => {
    const t = a0 + ((a1 - a0) * i) / steps;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] as [Mm, Mm];
  });
  return chain(pts, type, layer);
}

/** a rounded 90° corner between the two axis-aligned edges meeting at (px,py); `dir` = [dx,dy] pointing into the material */
export function roundCorner(
  px: Mm,
  py: Mm,
  r: Mm,
  from: 'left' | 'right' | 'up' | 'down',
  to: 'left' | 'right' | 'up' | 'down',
  type: SegType,
  layer?: string,
): Segment[] {
  const V: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  const [fx, fy] = V[from]!;
  const [tx, ty] = V[to]!;
  const cx = px + r * -fx + r * tx;
  const cy = py + r * -fy + r * ty;
  const a0 = Math.atan2(py - cy, px - cx);
  const end = [px + r * (fx + tx), py + r * (fy + ty)];
  const a1 = Math.atan2(end[1]! - cy, end[0]! - cx);
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return arc(cx, cy, r, a0, a0 + d, type, layer, 6);
}

/** reflect segments about the vertical line x = cx / the horizontal line y = cy (symmetric styles draw one quadrant) */
export const mirrorX = (segs: Segment[], cx: Mm): Segment[] => segs.map((s) => ({ ...s, x1: 2 * cx - s.x1, x2: 2 * cx - s.x2 }));
export const mirrorY = (segs: Segment[], cy: Mm): Segment[] => segs.map((s) => ({ ...s, y1: 2 * cy - s.y1, y2: 2 * cy - s.y2 }));

/** drop zero-length and exact-duplicate segments (order-independent endpoints, same type) */
export function dedupe(segments: Segment[]): Segment[] {
  const seen = new Set<string>();
  const out: Segment[] = [];
  for (const s of segments) {
    const a: [number, number] = [round3(s.x1), round3(s.y1)];
    const b: [number, number] = [round3(s.x2), round3(s.y2)];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a];
    const key = `${s.type}|${p[0]},${p[1]}|${q[0]},${q[1]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

export function bboxOf(segments: Segment[]): { minX: Mm; minY: Mm; maxX: Mm; maxY: Mm } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  return { minX, minY, maxX, maxY };
}

/** Independently stretches a dieline along X (sx) and Y (sy) — segments, labels,
 * bbox, and the 3D fold model (panel polygons + hinge lines) all scale together
 * so the flat and folded views stay consistent with each other.
 *
 * This is a blind linear stretch, not a real resize: for a coded/template style
 * there's a formula relating L/W/D to panel widths, so a "bigger box" comes out
 * geometrically correct at any size. An exact/verbatim import has no such
 * formula — this is the only way to change its size at all, but a non-uniform
 * scale (sx !== sy) will visibly distort curves and notches (a round lid corner
 * becomes elliptical) since every point moves by the same per-axis ratio
 * regardless of what real feature it belongs to. Used for exact-import SKUs in
 * Gang Job, at the user's explicit request after being told this trade-off. */
export function scaleDieline(d: Dieline, sx: Mm, sy: Mm, product?: Partial<Dieline['product']>): Dieline {
  const segments = d.segments.map((s) => ({ ...s, x1: s.x1 * sx, y1: s.y1 * sy, x2: s.x2 * sx, y2: s.y2 * sy }));
  const labels = d.labels.map((l) => ({ ...l, x: l.x * sx, y: l.y * sy }));
  const foldModel = d.foldModel
    ? {
        root: d.foldModel.root,
        panels: d.foldModel.panels.map((p) => ({
          ...p,
          poly: p.poly.map(([x, y]) => [x * sx, y * sy] as [Mm, Mm]),
          holes: p.holes?.map((h) => h.map(([x, y]) => [x * sx, y * sy] as [Mm, Mm])),
        })),
        hinges: d.foldModel.hinges.map((h) => ({
          ...h,
          a: [h.a[0] * sx, h.a[1] * sy] as [Mm, Mm],
          b: [h.b[0] * sx, h.b[1] * sy] as [Mm, Mm],
        })),
      }
    : undefined;
  const w = round3(d.bbox.w * sx);
  const h = round3(d.bbox.h * sy);
  return {
    ...d,
    product: { ...d.product, ...product },
    segments,
    labels,
    foldModel,
    bbox: { w, h },
    meta: { ...d.meta, blankWidth: w, blankHeight: h, areaMm2: round3(w * h) },
  };
}
