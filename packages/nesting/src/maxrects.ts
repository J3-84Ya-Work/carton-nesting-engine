import type { Mm } from 'carton-core';

export interface MrRect {
  key: string;
  w: Mm;
  h: Mm;
  /** allow a 90° rotation when it packs tighter */
  canRotate?: boolean;
}
export interface MrPlaced {
  key: string;
  x: Mm;
  y: Mm;
  w: Mm;
  h: Mm;
  rotated: boolean;
}

interface Free {
  x: Mm;
  y: Mm;
  w: Mm;
  h: Mm;
}

interface BestFit {
  f: Free;
  w: Mm;
  h: Mm;
  rotated: boolean;
  score: Mm;
  tie: Mm;
}

/**
 * MaxRects rectangle packing, Best-Short-Side-Fit rule. Handles mixed sizes far
 * better than a shelf packer (fills the gaps under shorter items). `gap` is the
 * knife-to-knife clearance — reserved on every side by inflating each rect.
 * ponytail: MaxRects; true-shape / common-knife nesting is PLAN §6 Phase 6.
 */
export function maxRectsPack(
  rects: MrRect[],
  area: { w: Mm; h: Mm },
  gap: Mm,
): { packed: MrPlaced[]; unpacked: string[] } {
  const eps = 1e-6;
  let free: Free[] = [{ x: 0, y: 0, w: area.w + gap, h: area.h + gap }];
  const items = [...rects].sort(
    (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
  );
  const packed: MrPlaced[] = [];
  const unpacked: string[] = [];

  for (const it of items) {
    const rw = it.w + gap;
    const rh = it.h + gap;
    let best: BestFit | null = null;
    const tryFit = (w: Mm, h: Mm, rotated: boolean) => {
      for (const f of free) {
        if (w > f.w + eps || h > f.h + eps) continue;
        const short = Math.min(f.w - w, f.h - h);
        const long = Math.max(f.w - w, f.h - h);
        if (!best || short < best.score - eps || (Math.abs(short - best.score) <= eps && long < best.tie)) {
          best = { f, w, h, rotated, score: short, tie: long };
        }
      }
    };
    tryFit(rw, rh, false);
    if (it.canRotate) tryFit(rh, rw, true);
    if (!best) {
      unpacked.push(it.key);
      continue;
    }
    const b = best as BestFit;
    const used: Free = { x: b.f.x, y: b.f.y, w: b.w, h: b.h };
    packed.push({
      key: it.key,
      x: used.x,
      y: used.y,
      w: b.w - gap,
      h: b.h - gap,
      rotated: b.rotated,
    });

    const next: Free[] = [];
    for (const f of free) next.push(...subtract(f, used, eps));
    free = prune(next, eps);
  }
  return { packed, unpacked };
}

/** split free rect `f` around the placed rect `u` (guillotine-free, up to 4 pieces) */
function subtract(f: Free, u: Free, eps: number): Free[] {
  if (u.x >= f.x + f.w - eps || u.x + u.w <= f.x + eps || u.y >= f.y + f.h - eps || u.y + u.h <= f.y + eps) {
    return [f]; // no overlap
  }
  const out: Free[] = [];
  if (u.x > f.x + eps) out.push({ x: f.x, y: f.y, w: u.x - f.x, h: f.h });
  if (u.x + u.w < f.x + f.w - eps) out.push({ x: u.x + u.w, y: f.y, w: f.x + f.w - (u.x + u.w), h: f.h });
  if (u.y > f.y + eps) out.push({ x: f.x, y: f.y, w: f.w, h: u.y - f.y });
  if (u.y + u.h < f.y + f.h - eps) out.push({ x: f.x, y: u.y + u.h, w: f.w, h: f.y + f.h - (u.y + u.h) });
  return out;
}

/** drop free rects fully contained in another */
function prune(list: Free[], eps: number): Free[] {
  const kept = list.filter((r) => r.w > eps && r.h > eps);
  return kept.filter(
    (a, i) =>
      !kept.some(
        (b, j) =>
          i !== j &&
          a.x >= b.x - eps &&
          a.y >= b.y - eps &&
          a.x + a.w <= b.x + b.w + eps &&
          a.y + a.h <= b.y + b.h + eps &&
          // keep the first of two identical rects
          !(j > i && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h),
      ),
  );
}
