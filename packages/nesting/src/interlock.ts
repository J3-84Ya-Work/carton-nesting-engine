import type { Dieline, Segment } from 'carton-core';
import { blankFootprint, r1, r2 } from './footprint.ts';
import type { ImposeOpts, Press, Sheet } from './types.ts';

export interface InterlockPlacement {
  x: number;
  y: number;
  /** 0 / 90 / 180 / 270 — base orientation combined with the row flip */
  rot: 0 | 90 | 180 | 270;
}

export interface InterlockResult {
  ups: number;
  /** ups from a plain (non-interlocked, non-rotated) grid, for comparison */
  baselineUps: number;
  rows: number;
  rowPitch: number;
  orientation: 0 | 90;
  flipRows: boolean;
  staggerFrac: number;
  utilisationPct: number;
  wastePct: number;
  grainOk: boolean;
  placements: InterlockPlacement[];
  blank: { w: number; h: number };
  printable: { w: number; h: number };
  sheetsFor(qty: number): number;
}

interface Profile {
  n: number;
  dx: number;
  top: number[];
  bot: number[];
  w: number;
  h: number;
}

/** rotate segments 90° (for the two blank orientations tried below) */
function rotateSegs(segs: Segment[], rot90: boolean): Segment[] {
  if (!rot90) return segs;
  return segs.map((s) => ({ ...s, x1: s.y1, y1: -s.x1, x2: s.y2, y2: -s.x2 }));
}

/** swap X/Y — turns a "Y-extent per X-band" profile into an "X-extent per
 * Y-band" one on the same segments, so the column-packing (left/right) case
 * can reuse the exact same profile + stackPitch machinery built for
 * row-packing (top/bottom) instead of a parallel implementation */
function swapXY(segs: Segment[]): Segment[] {
  return segs.map((s) => ({ ...s, x1: s.y1, y1: s.x1, x2: s.y2, y2: s.x2 }));
}

/** per-column topmost / bottommost cut position of a blank (segs already rotated by the caller) */
function profileOf(segs: Segment[], n = 160): Profile {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const P = segs.flatMap((s) => [
    [s.x1, s.y1] as [number, number],
    [s.x2, s.y2] as [number, number],
  ]);
  for (const [x, y] of P) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const dx = w / n;
  const top = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const bot = new Array<number>(n).fill(Number.NEGATIVE_INFINITY);
  for (const s of segs) {
    const [ax0, ay0] = [s.x1, s.y1];
    const [bx0, by0] = [s.x2, s.y2];
    const ax = ax0 - minX;
    const ay = ay0 - minY;
    const bx = bx0 - minX;
    const by = by0 - minY;
    const lo = Math.max(0, Math.floor(Math.min(ax, bx) / dx));
    const hi = Math.min(n - 1, Math.ceil(Math.max(ax, bx) / dx));
    for (let i = lo; i <= hi; i++) {
      if (Math.abs(bx - ax) < 1e-9) {
        top[i] = Math.min(top[i]!, Math.min(ay, by));
        bot[i] = Math.max(bot[i]!, Math.max(ay, by));
        continue;
      }
      const cx = (i + 0.5) * dx;
      const t = (cx - ax) / (bx - ax);
      if (t < -0.01 || t > 1.01) continue;
      const y = ay + t * (by - ay);
      top[i] = Math.min(top[i]!, y);
      bot[i] = Math.max(bot[i]!, y);
    }
  }
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(top[i]!)) {
      top[i] = 0;
      bot[i] = h;
    }
  }
  return { n, dx, top, bot, w, h };
}

/**
 * Min vertical distance so a copy row (tiled, below the original row) clears every
 * cut column by `clr`. Rows are periodic across the sheet, so the column mapping
 * wraps mod n — a half-blank `shift` slides each flap next to the other row's
 * flap gap instead of on top of it (the real carton nest).
 */
function stackPitch(p: Profile, origFlip: boolean, copyFlip: boolean, shift: number, clr: number): number {
  let need = 0;
  for (let k = 0; k < p.n; k++) {
    const origBot = origFlip ? p.h - p.top[k]! : p.bot[k]!;
    const cj = (((k - shift) % p.n) + p.n) % p.n;
    const src = copyFlip ? p.n - 1 - cj : cj;
    const copyTop = copyFlip ? p.h - p.bot[src]! : p.top[src]!;
    need = Math.max(need, origBot + clr - copyTop);
  }
  return Math.max(need, 0);
}

/**
 * Interlocked step-and-repeat. Tries orientation 0°/90°, alternating 180° row
 * flips, a half-blank brick stagger, and a checkerboard (180°-flip on BOTH
 * axes at once) config; keeps the config that seats the most cartons.
 * Tuck-end blanks nest head-to-head — the tongue slides past the opposing
 * tongue — so the row and/or column pitch drops well below the blank's own
 * width/height.
 * ponytail: 1-D cut-profile nesting (row/column pitch each computed against
 * only their direct neighbour), not true NFP polygon nesting (full 2D no-fit
 * polygon, PLAN §6 Phase 6) — the checkerboard config doesn't separately
 * verify diagonal neighbours don't collide, only direct row/column ones; fine
 * for the box nets this has been checked against (flaps sit near the
 * row/column edges, not the corners), revisit if a real die ever regresses.
 */
export function imposeInterlock(d: Dieline, sheet: Sheet, press: Press, o: ImposeOpts = {}): InterlockResult {
  const gap = o.knifeGap ?? 8;
  const fp = blankFootprint(d, o.footprint);
  const printW = sheet.w - 2 * press.sideLay;
  const printH = sheet.h - press.gripper - press.sideLay;
  if (printW <= 0 || printH <= 0) throw new Error('press margins exceed the sheet');

  const grainOkAt = (rot: 0 | 90) => {
    if (fp.grainAxis === 'none') return true;
    const axis = rot === 0 ? fp.grainAxis : fp.grainAxis === 'w' ? 'h' : 'w';
    return axis === sheet.grain;
  };

  type Cfg = {
    ups: number;
    rows: number;
    rowPitch: number;
    orientation: 0 | 90;
    flipRows: boolean;
    staggerFrac: number;
    grainOk: boolean;
    placements: InterlockPlacement[];
    bw: number;
    bh: number;
  };
  const cfgs: Cfg[] = [];
  const rots: (0 | 90)[] = o.allowRotate === false ? [0] : [0, 90];
  const STAGGERS = Array.from({ length: 20 }, (_, i) => i / 20); // 0, 0.05 … 0.95

  for (const orientation of rots) {
    const rotSegs = rotateSegs(d.segments, orientation === 90);
    const p = profileOf(rotSegs);
    const bw = p.w;
    const bh = p.h;
    const colPitch = bw + gap;
    for (const flipRows of [false, true]) {
      for (const staggerFrac of STAGGERS) {
        const shift = Math.round(staggerFrac * p.n);
        const dyA = stackPitch(p, false, flipRows, shift, gap);
        const dyB = flipRows ? stackPitch(p, true, false, shift, gap) : dyA;
        const rowPitch = Math.max(dyA, dyB, 1);
        const rows = bh <= printH + 1e-6 ? 1 + Math.floor((printH - bh) / rowPitch) : 0;
        if (rows <= 0) continue;
        const placements: InterlockPlacement[] = [];
        for (let j = 0; j < rows; j++) {
          const flipped = flipRows && j % 2 === 1;
          const xOff = j % 2 === 1 ? staggerFrac * bw : 0;
          const cols = Math.max(0, 1 + Math.floor((printW - bw - xOff) / colPitch));
          for (let i = 0; i < cols; i++) {
            placements.push({
              x: r2(press.sideLay + xOff + i * colPitch),
              y: r2(press.gripper + j * rowPitch),
              rot: (orientation + (flipped ? 180 : 0)) as 0 | 90 | 180 | 270,
            });
          }
        }
        cfgs.push({
          ups: placements.length,
          rows,
          rowPitch: r2(rowPitch),
          orientation,
          flipRows,
          staggerFrac,
          grainOk: grainOkAt(orientation),
          placements,
          bw: r2(bw),
          bh: r2(bh),
        });
      }
    }

    // Checkerboard interlock: a 180° flip is the only real (non-mirrored) way
    // to nest a blank's flaps into BOTH its row neighbour's and its column
    // neighbour's notches at once — a plain row-flip (above) only exploits the
    // top/bottom notch, leaving the naive `bw + gap` column pitch on the
    // table even when the die's left/right edges have their own notch to
    // close a near-miss column count. `colP` is the exact same profile/pitch
    // machinery as the row case, just computed on the X/Y-swapped points, so
    // this reuses `stackPitch` rather than a parallel left/right implementation.
    const colP = profileOf(swapXY(rotSegs));
    const rowPitchChk = Math.max(stackPitch(p, false, true, 0, gap), 1);
    const colPitchChk = Math.max(stackPitch(colP, false, true, 0, gap), 1);
    const rowsChk = bh <= printH + 1e-6 ? 1 + Math.floor((printH - bh) / rowPitchChk) : 0;
    const colsChk = bw <= printW + 1e-6 ? 1 + Math.floor((printW - bw) / colPitchChk) : 0;
    if (rowsChk > 0 && colsChk > 0) {
      const placements: InterlockPlacement[] = [];
      for (let j = 0; j < rowsChk; j++) {
        for (let i = 0; i < colsChk; i++) {
          const flipped = (i + j) % 2 === 1;
          placements.push({
            x: r2(press.sideLay + i * colPitchChk),
            y: r2(press.gripper + j * rowPitchChk),
            rot: (orientation + (flipped ? 180 : 0)) as 0 | 90 | 180 | 270,
          });
        }
      }
      cfgs.push({
        ups: placements.length,
        rows: rowsChk,
        rowPitch: r2(rowPitchChk),
        orientation,
        flipRows: true,
        staggerFrac: 0,
        grainOk: grainOkAt(orientation),
        placements,
        bw: r2(bw),
        bh: r2(bh),
      });
    }
  }

  cfgs.sort((a, b) => Number(b.grainOk) - Number(a.grainOk) || b.ups - a.ups);
  const best = cfgs[0];
  if (!best || best.ups === 0) throw new Error('blank does not fit the sheet');

  const baseline =
    cfgs.find((c) => c.orientation === 0 && !c.flipRows && c.staggerFrac === 0)?.ups ?? best.ups;
  const blankArea = best.bw * best.bh;
  const util = ((best.ups * blankArea) / (sheet.w * sheet.h)) * 100;

  return {
    ups: best.ups,
    baselineUps: baseline,
    rows: best.rows,
    rowPitch: best.rowPitch,
    orientation: best.orientation,
    flipRows: best.flipRows,
    staggerFrac: best.staggerFrac,
    utilisationPct: r1(util),
    wastePct: r1(100 - util),
    grainOk: best.grainOk,
    placements: best.placements,
    blank: { w: best.bw, h: best.bh },
    printable: { w: r2(printW), h: r2(printH) },
    sheetsFor: (qty: number) => Math.ceil(qty / best.ups),
  };
}
