import type { Dieline } from 'carton-core';
import { blankFootprint, r1, r2 } from './footprint.ts';
import type { ImposeOpts, ImposeResult, Press, Sheet } from './types.ts';

/** step-and-repeat one blank on a sheet; picks the grain-legal orientation with the most ups */
export function imposeSingle(d: Dieline, sheet: Sheet, press: Press, o: ImposeOpts = {}): ImposeResult {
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
  const grid = (bw: number, bh: number) => ({
    cols: Math.max(0, Math.floor((printW + gap) / (bw + gap))),
    rows: Math.max(0, Math.floor((printH + gap) / (bh + gap))),
  });

  const rots: (0 | 90)[] = o.allowRotate === false ? [0] : [0, 90];
  const cands = rots.map((rot) => {
    const bw = rot === 0 ? fp.w : fp.h;
    const bh = rot === 0 ? fp.h : fp.w;
    const { cols, rows } = grid(bw, bh);
    return { rot, bw, bh, cols, rows, ups: cols * rows, grainOk: grainOkAt(rot) };
  });
  cands.sort((a, b) => Number(b.grainOk) - Number(a.grainOk) || b.ups - a.ups);

  const best = cands[0];
  if (!best || best.ups === 0) throw new Error('blank does not fit the sheet');

  const usedW = best.cols * best.bw + (best.cols - 1) * gap;
  const usedH = best.rows * best.bh + (best.rows - 1) * gap;
  const util = ((best.ups * best.bw * best.bh) / (sheet.w * sheet.h)) * 100;

  return {
    rotation: best.rot,
    cols: best.cols,
    rows: best.rows,
    ups: best.ups,
    blank: { w: best.bw, h: best.bh },
    used: { w: r2(usedW), h: r2(usedH) },
    printable: { w: r2(printW), h: r2(printH) },
    utilisationPct: r1(util),
    wastePct: r1(100 - util),
    grainOk: best.grainOk,
    sheetsFor: (qty: number) => Math.ceil(qty / best.ups),
  };
}
