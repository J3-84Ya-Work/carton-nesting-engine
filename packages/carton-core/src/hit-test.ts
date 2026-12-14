import { bboxOf } from './geometry.ts';
import type { Dieline } from './types.ts';

/**
 * Even-odd point-in-shape test against a dieline's cut lines — the real carton
 * outline, not its bounding box. `lx,ly` are blank-local mm, same frame as
 * `dieline.segments` (unrotated, untranslated). Holes (hang holes, etc.) are
 * themselves closed cut loops, so the even-odd rule excludes them for free.
 */
export function pointInDieline(d: Dieline, lx: number, ly: number): boolean {
  let inside = false;
  for (const s of d.segments) {
    if (s.type !== 'cut') continue;
    if ((s.y1 > ly) !== (s.y2 > ly) && lx < ((s.x2 - s.x1) * (ly - s.y1)) / (s.y2 - s.y1) + s.x1) inside = !inside;
  }
  return inside;
}

/** material area estimate (mm²) — raster count inside the true cut outline, `cell` mm grid. */
export function trueAreaMm2(d: Dieline, cell = 3): number {
  const bb = bboxOf(d.segments);
  let hits = 0;
  for (let y = bb.minY + cell / 2; y < bb.maxY; y += cell)
    for (let x = bb.minX + cell / 2; x < bb.maxX; x += cell) if (pointInDieline(d, x, y)) hits++;
  return hits * cell * cell;
}
