import type { Dieline } from 'carton-core';
import { blankFootprint, r1 } from './footprint.ts';
import { imposeBest, type ImposeBestResult } from './impose-best.ts';
import { imposeSingle } from './impose-single.ts';
import type { FootprintOpts, GangItem, Press, Sheet } from './types.ts';

export interface SolveItem {
  dieline: Dieline;
  /** ordered quantity of finished cartons */
  qtyRequired: number;
  grainLock?: boolean;
  footprint?: FootprintOpts;
  label?: string;
  /** pin this SKU to a fixed ups count */
  lockUps?: number;
  minUps?: number;
}

export interface SolveOpts {
  /** stripping gap for a normal stripped tool (~8), or the die-rule bridge for a custom die (~1) */
  knifeGap?: number;
  /** spoilage fraction added to each requirement before dividing, e.g. 0.05 */
  scrapPct?: number;
  /** hard cap on exhaustive search; above this, hill-climb only. Default 20000. */
  maxCombos?: number;
  /** column resolution for the true-shape nester (mm) */
  bucket?: number;
  allowRotate?: boolean;
  /** how far one SKU may overproduce past scrap to fill the sheet, in percentage points. Default 15. */
  overrunTolPct?: number;
}

export interface SolvePerSku {
  index: number;
  label: string;
  ups: number;
  required: number;
  produced: number;
  overrun: number;
  overrunPct: number;
}

export interface SolveResult {
  ups: number[];
  /** sheet impressions to run */
  runLength: number;
  perSku: SolvePerSku[];
  totalOverrun: number;
  /** = runLength (one sheet design) */
  sheets: number;
  layout: ImposeBestResult;
  wastePct: number;
  method: 'exhaustive' | 'hill-climb';
  /** the ratio-preserving ups was replicated this many times to fill the sheet (1 = not scaled) */
  scaleFactor: number;
}

/**
 * Quantity balancing (PLAN Phase 4b). Given ordered quantities per SKU, choose
 * ups per SKU so the whole set fits one sheet and total overrun (cartons made
 * above the order) is minimised, then run length, then total ups.
 */
export function solveGang(items: SolveItem[], sheet: Sheet, press: Press, o: SolveOpts = {}): SolveResult {
  if (!items.length) throw new Error('no items to solve');
  const scrap = o.scrapPct ?? 0;
  const gap = o.knifeGap;
  const n = items.length;

  const fpArea = items.map((it) => {
    const fp = blankFootprint(it.dieline, it.footprint);
    return fp.w * fp.h;
  });
  // per-SKU max ups = how many of it alone fit the sheet (true-shape capacity)
  const cap = items.map((it, i) => {
    if (it.lockUps != null) return it.lockUps;
    try {
      const grid = imposeSingle(it.dieline, sheet, press, { knifeGap: gap, footprint: it.footprint }).ups;
      const tight = imposeBest([{ dieline: it.dieline, ups: grid * 3 + 12, footprint: it.footprint, grainLock: it.grainLock }], sheet, press, {
        gap: gap ?? 8,
        bucket: o.bucket,
        allowRotate: o.allowRotate,
      }).placements.length;
      return Math.min(48, Math.max(grid, tight));
    } catch {
      throw new Error(`"${it.label ?? `item ${i + 1}`}" does not fit the sheet at all`);
    }
  });
  const lo = items.map((it) => it.lockUps ?? Math.max(1, it.minUps ?? 1));
  const hi = items.map((it, i) => it.lockUps ?? Math.max(lo[i]!, cap[i]!));

  const printW = sheet.w - 2 * press.sideLay;
  const printH = sheet.h - press.gripper - press.sideLay;
  const printArea = printW * printH;

  const gangItems = (ups: number[]): GangItem[] =>
    items.map((it, i) => ({
      dieline: it.dieline,
      ups: ups[i]!,
      grainLock: it.grainLock,
      footprint: it.footprint,
      label: it.label,
    }));

  const finalBucket = o.bucket ?? 1;
  const bestOpts = { gap: gap ?? 8, bucket: finalBucket, allowRotate: o.allowRotate };
  const fits = (ups: number[]): ImposeBestResult | null => {
    let area = 0;
    for (let i = 0; i < n; i++) area += ups[i]! * fpArea[i]!;
    if (area > printArea) return null;
    try {
      const layout = imposeBest(gangItems(ups), sheet, press, bestOpts);
      return layout.unplaced.length ? null : layout;
    } catch {
      return null;
    }
  };

  // reject overproduction of one SKU past this, chasing fill
  const overrunCapPct = scrap * 100 + (o.overrunTolPct ?? 15);
  const totalReq = items.reduce((s, it) => s + it.qtyRequired, 0);

  interface Scored {
    ups: number[];
    runLength: number;
    perSku: SolvePerSku[];
    totalOverrun: number;
    score: [number, number, number];
  }

  /** pure economics of an ups combination — no packer. null = fails the overrun cap or area gate. */
  const scoreOf = (ups: number[]): Scored | null => {
    let area = 0;
    for (let i = 0; i < n; i++) area += ups[i]! * fpArea[i]!;
    if (area > printArea * 1.02) return null;
    let R = 0;
    for (let i = 0; i < n; i++) R = Math.max(R, Math.ceil((items[i]!.qtyRequired * (1 + scrap)) / ups[i]!));
    let totalOverrun = 0;
    let worstPct = 0;
    const perSku: SolvePerSku[] = items.map((it, i) => {
      const produced = R * ups[i]!;
      const overrun = produced - it.qtyRequired;
      totalOverrun += Math.max(0, overrun);
      const pct = (overrun / it.qtyRequired) * 100;
      worstPct = Math.max(worstPct, pct);
      return {
        index: i,
        label: it.label ?? `${it.dieline.style} #${i + 1}`,
        ups: ups[i]!,
        required: it.qtyRequired,
        produced,
        overrun,
        overrunPct: r1(pct),
      };
    });
    if (worstPct > overrunCapPct && ups.some((u, i) => u > (items[i]!.lockUps ?? 1))) return null;
    // primary: fewest sheets to run (the cost driver); then overrun %; then fewest plates
    const score: [number, number, number] = [R, Math.round((totalOverrun / totalReq) * 200), sum(ups)];
    return { ups: [...ups], runLength: R, perSku, totalOverrun, score };
  };

  const better = (a: [number, number, number], b: [number, number, number]) =>
    a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];

  // 1. score every ups combination (cheap — no packing)
  const pool: Scored[] = [];
  let combos = 1;
  for (let i = 0; i < n; i++) combos *= hi[i]! - lo[i]! + 1;
  const method: SolveResult['method'] = combos <= (o.maxCombos ?? 200000) ? 'exhaustive' : 'hill-climb';

  if (method === 'exhaustive') {
    const cur = [...lo];
    const rec = (i: number) => {
      if (i === n) {
        const s = scoreOf(cur);
        if (s) pool.push(s);
        return;
      }
      for (let v = lo[i]!; v <= hi[i]!; v++) {
        cur[i] = v;
        rec(i + 1);
      }
    };
    rec(0);
  } else {
    const cur = [...lo];
    const seen = new Set<string>();
    const add = (u: number[]) => {
      const k = u.join(',');
      if (seen.has(k)) return;
      seen.add(k);
      const s = scoreOf(u);
      if (s) pool.push(s);
    };
    add(cur);
    for (let step = 0; step < n * 40; step++) {
      let bumped = -1;
      let bumpBest: [number, number, number] | null = null;
      for (let i = 0; i < n; i++) {
        if (cur[i]! >= hi[i]!) continue;
        const trial = [...cur];
        trial[i]!++;
        const s = scoreOf(trial);
        add(trial);
        if (s && (!bumpBest || better(s.score, bumpBest))) {
          bumpBest = s.score;
          bumped = i;
        }
      }
      if (bumped < 0) break;
      cur[bumped]!++;
    }
  }

  if (!pool.length) throw new Error('no ups combination fits the sheet — try a bigger sheet or split the job');
  pool.sort((a, b) => better(a.score, b.score) ? -1 : better(b.score, a.score) ? 1 : 0);

  // 2. verify the best-scoring candidates at full resolution; take the first that actually packs
  let b: (Scored & { layout: ImposeBestResult }) | null = null;
  for (const cand of pool.slice(0, 28)) {
    const layout = fits(cand.ups);
    if (layout) {
      b = { ...cand, layout };
      break;
    }
  }
  // 3. fallback — walk from the smallest combos up until something packs
  if (!b) {
    for (const cand of [...pool].sort((x, y) => sum(x.ups) - sum(y.ups))) {
      const layout = fits(cand.ups);
      if (layout) {
        b = { ...cand, layout };
        break;
      }
    }
  }
  if (!b) throw new Error('no ups combination fits the sheet — try a bigger sheet or split the job');

  return {
    ups: b.ups,
    runLength: b.runLength,
    perSku: b.perSku,
    totalOverrun: b.totalOverrun,
    sheets: b.runLength,
    layout: b.layout,
    wastePct: b.layout.wastePct,
    method,
    scaleFactor: 1,
  };
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
