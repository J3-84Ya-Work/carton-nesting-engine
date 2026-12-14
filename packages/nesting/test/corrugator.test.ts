import { describe, expect, it } from 'vitest';
import { CORRUGATOR_DEFAULTS as R, checkCorrugatorSheet, fitCorrugatorSheet, totalWastePct } from '../src/index.ts';

// flutes ('grain') 'h' = run up the sheet's height, so the WIDTH is across the web
const sheet = (w: number, h: number, grain: 'w' | 'h' = 'h') => ({ w, h, grain });

describe('corrugator sheet rules', () => {
  it('splits across-web vs cut-off by the flute direction', () => {
    const a = checkCorrugatorSheet(sheet(1000, 1500, 'h'));
    expect([a.across, a.cutoff]).toEqual([1000, 1500]);
    const b = checkCorrugatorSheet(sheet(1500, 1000, 'w'));
    expect([b.across, b.cutoff]).toEqual([1000, 1500]);
    expect(b.issues).toEqual([]);
  });

  it('flags width and cut-off limits as errors', () => {
    const errs = (w: number, h: number) => checkCorrugatorSheet(sheet(w, h)).issues.filter((i) => i.level === 'error');
    expect(errs(1000, 1500)).toEqual([]);
    expect(errs(R.maxWeb - 2 * R.edgeTrim, 1500)).toEqual([]);
    expect(errs(R.maxWeb - 2 * R.edgeTrim + 10, 1500)).toHaveLength(1); // wider than the web minus trim
    expect(errs(R.minWidth - 10, 1500)).toHaveLength(1);
    expect(errs(1000, R.minCut - 1)).toHaveLength(1);
    expect(errs(1000, R.maxCut + 1)).toHaveLength(1);
  });

  it('an off-step width is a warning with the width to order', () => {
    const c = checkCorrugatorSheet(sheet(1003, 1500));
    expect(c.issues).toEqual([{ level: 'warn', text: expect.stringContaining('order 1010') }]);
  });

  it('fits as many lanes as the web holds and counts the trim left', () => {
    const one = checkCorrugatorSheet(sheet(1000, 1500)); // 2470 usable -> 2 lanes of 1000
    expect(one.lanes).toBe(2);
    expect(one.web).toBe(2030); // 2×1000 + 2×15, already on the 10 mm step
    expect(one.trimMm).toBe(30);
    expect(one.trimPct).toBeCloseTo(1.5, 1);
    const wide = checkCorrugatorSheet(sheet(1300, 1500)); // only 1 lane
    expect(wide.lanes).toBe(1);
    expect(wide.web).toBe(1330);
  });

  it('snaps to a sheet the corrugator can order', () => {
    expect(fitCorrugatorSheet(sheet(1003, 1500))).toEqual({ w: 1010, h: 1500 });
    expect(fitCorrugatorSheet(sheet(100, 100))).toEqual({ w: R.minWidth, h: R.minCut }); // both under the minimums
    expect(fitCorrugatorSheet(sheet(5000, 9000))).toEqual({ w: R.maxWeb - 2 * R.edgeTrim, h: R.maxCut });
    // grain 'w': flutes run along the width, so width is the cut-off
    expect(fitCorrugatorSheet(sheet(1500, 1003, 'w'))).toEqual({ w: 1500, h: 1010 });
    expect(checkCorrugatorSheet({ ...fitCorrugatorSheet(sheet(1003, 100)), grain: 'h' }).issues).toEqual([]);
  });

  it('total waste stacks the web trim on the press-sheet waste', () => {
    expect(totalWastePct(20, 0)).toBe(20);
    expect(totalWastePct(20, 10)).toBe(28); // 1 − 0.8×0.9
  });
});
