import type { Dieline, Segment } from 'carton-core';
import { blankFootprint, r1, r2 } from './footprint.ts';
import type { FootprintOpts, GangResult, Placement, Press, Sheet } from './types.ts';

export interface NestItem {
  dieline: Dieline;
  ups: number;
  label?: string;
  grainLock?: boolean;
  footprint?: FootprintOpts;
}

export interface NestOpts {
  /** bridge / nick width between adjacent cut lines on a custom die (mm). 0 = common knife. Default 1. */
  dieRuleGap?: number;
  /** column resolution (mm). Smaller = tighter nest, slower. Default 1. */
  bucket?: number;
  allowRotate?: boolean;
}

type Rot = 0 | 90 | 180 | 270;

interface ColProfile {
  nCols: number;
  /** per-column distance from the blank's top edge to the first cut (mm) */
  top: number[];
  /** per-column distance from the blank's top edge to the last cut (mm) */
  bot: number[];
  w: number;
  h: number;
}

const tf = (rot: Rot, x: number, y: number): [number, number] =>
  rot === 0 ? [x, y] : rot === 90 ? [y, -x] : rot === 180 ? [-x, -y] : [-y, x];

/**
 * Per-column [firstCut, lastCut] vertical extent of a blank at a given rotation.
 * Buckets are exactly `bw` wide (aligned to the sheet grid), last one partial.
 */
function columnProfile(segs: Segment[], rot: Rot, bw: number): ColProfile {
  const pts = segs.flatMap((s) => [tf(rot, s.x1, s.y1), tf(rot, s.x2, s.y2)]);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const nCols = Math.max(1, Math.ceil(w / bw - 1e-9));
  const top = new Array<number>(nCols).fill(Number.POSITIVE_INFINITY);
  const bot = new Array<number>(nCols).fill(Number.NEGATIVE_INFINITY);
  for (const s of segs) {
    const [ax0, ay0] = tf(rot, s.x1, s.y1);
    const [bx0, by0] = tf(rot, s.x2, s.y2);
    const ax = ax0 - minX;
    const ay = ay0 - minY;
    const bx = bx0 - minX;
    const by = by0 - minY;
    const lo = Math.max(0, Math.floor(Math.min(ax, bx) / bw));
    const hi = Math.min(nCols - 1, Math.floor(Math.max(ax, bx) / bw));
    for (let i = lo; i <= hi; i++) {
      if (Math.abs(bx - ax) < 1e-9) {
        top[i] = Math.min(top[i]!, Math.min(ay, by));
        bot[i] = Math.max(bot[i]!, Math.max(ay, by));
        continue;
      }
      // sample the segment at this bucket's left, centre and right
      for (const frac of [0, 0.5, 1]) {
        const cx = (i + frac) * bw;
        const t = (cx - ax) / (bx - ax);
        if (t < -0.01 || t > 1.01) continue;
        const y = ay + t * (by - ay);
        top[i] = Math.min(top[i]!, y);
        bot[i] = Math.max(bot[i]!, y);
      }
    }
  }
  for (let i = 0; i < nCols; i++) {
    if (!Number.isFinite(top[i]!)) {
      // no geometry sampled — inherit from a neighbour, else full height
      const nb = i > 0 && Number.isFinite(top[i - 1]!) ? i - 1 : -1;
      top[i] = nb >= 0 ? top[nb]! : 0;
      bot[i] = nb >= 0 ? bot[nb]! : h;
    }
  }
  return { nCols, top, bot, w, h };
}

/**
 * True-shape nesting for a custom cutting plate. Jagged bottom-left-fill: each
 * blank drops down a per-column skyline until its actual cut profile meets the
 * profiles already placed — so tuck / dust flaps slide into the gaps between the
 * neighbour's flaps. A blank whose grain runs along the sheet's keeps 0°/180° (the head-to-head
 * flip still nests); one whose grain runs across turns 90°/270° so it lines up. Only a blank with
 * no grain axis that the caller unlocks tries all four rotations. Spacing is the die-rule
 * bridge width, not a stripping gap.
 */
export function imposeNest(items: NestItem[], sheet: Sheet, press: Press, o: NestOpts = {}): GangResult {
  if (!items.length) throw new Error('no items to nest');
  const gap = o.dieRuleGap ?? 1;
  const bw = o.bucket ?? 1;
  const printW = sheet.w - 2 * press.sideLay;
  const printH = sheet.h - press.gripper - press.sideLay;
  if (printW <= 0 || printH <= 0) throw new Error('press margins exceed the sheet');
  const nCols = Math.max(1, Math.floor(printW / bw));
  const skyline = new Array<number>(nCols).fill(0);

  interface Inst {
    index: number;
    label: string;
    area: number;
    orients: { rot: Rot; p: ColProfile }[];
  }
  const insts: Inst[] = [];
  const labels: string[] = [];
  items.forEach((it, index) => {
    const fp = blankFootprint(it.dieline, it.footprint);
    const hasGrain = fp.grainAxis !== 'none';
    // Folding-carton gang work is 0° or 180° (head-to-head flip) when the blank's grain already
    // runs along the sheet's; a blank whose grain runs the other way takes the same flip turned
    // 90° (90° / 270°) so the grain still lines up. Never a scatter of mixed turns: all four
    // rotations only when the caller drops grain AND the blank has no grain axis.
    const rots: Rot[] =
      o.allowRotate === false
        ? [0]
        : it.grainLock === false && !hasGrain
          ? [0, 90, 180, 270]
          : fp.grainAxis === sheet.grain || !hasGrain
            ? [0, 180]
            : [90, 270];
    const orients = rots.map((rot) => ({ rot, p: columnProfile(it.dieline.segments, rot, bw) }));
    const area = orients[0]!.p.w * orients[0]!.p.h;
    const label = it.label ?? `${it.dieline.style} #${index + 1}`;
    labels[index] = label;
    for (let k = 0; k < it.ups; k++) insts.push({ index, label, area, orients });
  });
  insts.sort((a, b) => b.area - a.area);

  const placements: Placement[] = [];
  const unplacedMap = new Map<number, number>();

  for (const inst of insts) {
    let best: { y: number; waste: number; c0: number; rot: Rot; p: ColProfile } | null = null;
    for (const { rot, p } of inst.orients) {
      if (p.nCols > nCols) continue;
      for (let c0 = 0; c0 + p.nCols <= nCols; c0++) {
        let y = 0;
        for (let k = 0; k < p.nCols; k++) y = Math.max(y, skyline[c0 + k]! + gap - p.top[k]!);
        if (y + p.h > printH + 1e-6) continue;
        // dead space trapped under this blank at this spot — the tighter the notch fit, the less
        let waste = 0;
        for (let k = 0; k < p.nCols; k++) waste += y + p.top[k]! - gap - skyline[c0 + k]!;
        if (
          !best ||
          y < best.y - 1e-6 ||
          (Math.abs(y - best.y) <= 1e-6 && (waste < best.waste - 1e-6 || (Math.abs(waste - best.waste) <= 1e-6 && c0 < best.c0)))
        ) {
          best = { y, waste, c0, rot, p };
        }
      }
    }
    if (!best) {
      unplacedMap.set(inst.index, (unplacedMap.get(inst.index) ?? 0) + 1);
      continue;
    }
    // raise the skyline only — a blank nested into a notch never removes the
    // material already recorded below it, or the next blank drops on top of it
    for (let k = 0; k < best.p.nCols; k++) {
      skyline[best.c0 + k] = Math.max(skyline[best.c0 + k]!, best.y + best.p.bot[k]! + gap);
    }
    placements.push({
      index: inst.index,
      label: inst.label,
      x: r2(press.sideLay + best.c0 * bw),
      y: r2(press.gripper + best.y),
      w: r2(best.p.w),
      h: r2(best.p.h),
      rot: best.rot,
    });
  }

  const upsPlaced = items.map((_, i) => placements.filter((p) => p.index === i).length);
  const unplaced = [...unplacedMap.entries()].map(([index, count]) => ({ index, label: labels[index]!, count }));
  const usedH = placements.length ? Math.max(...placements.map((p) => p.y + p.h)) : press.gripper;
  // true-shape blanks overlap by bbox where flaps mesh — clamp so fill can't exceed the used band
  const rawArea = placements.reduce((s, p) => s + p.w * p.h, 0);
  const placedArea = Math.min(rawArea, printW * Math.max(usedH - press.gripper, 1));
  const util = (placedArea / (sheet.w * sheet.h)) * 100;

  return {
    placements,
    unplaced,
    sheet,
    printable: { w: r2(printW), h: r2(printH) },
    usedH: r2(usedH),
    upsPlaced,
    utilisationPct: r1(util),
    wastePct: r1(100 - util),
  };
}
