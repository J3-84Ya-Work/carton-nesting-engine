import type { Mm } from 'carton-core';

export interface Rect {
  key: string;
  w: Mm;
  h: Mm;
}
export interface PackedRect extends Rect {
  x: Mm;
  y: Mm;
}

/**
 * Shelf (row) packing. Sorts tall-first, fills rows left-to-right, wraps to a new
 * shelf when the row is full. Not optimal — good enough for gang layout v1.
 * ponytail: shelf packer; swap for maxrects/true-shape nesting only if waste is provably too high (PLAN §6 Phase 6).
 */
export function shelfPack(
  rects: Rect[],
  area: { w: Mm; h: Mm },
  gap: Mm,
): { packed: PackedRect[]; unpacked: string[] } {
  const eps = 1e-6;
  const sorted = [...rects].sort((a, b) => b.h - a.h || b.w - a.w);
  const packed: PackedRect[] = [];
  const unpacked: string[] = [];
  let x = 0;
  let y = 0;
  let shelfH = 0;

  for (const r of sorted) {
    if (r.w > area.w + eps || r.h > area.h + eps) {
      unpacked.push(r.key);
      continue;
    }
    if (x > 0 && x + r.w > area.w + eps) {
      // wrap to a new shelf
      y += shelfH + gap;
      x = 0;
      shelfH = 0;
    }
    if (y + r.h > area.h + eps) {
      unpacked.push(r.key);
      continue;
    }
    packed.push({ ...r, x, y });
    x += r.w + gap;
    shelfH = Math.max(shelfH, r.h);
  }
  return { packed, unpacked };
}
