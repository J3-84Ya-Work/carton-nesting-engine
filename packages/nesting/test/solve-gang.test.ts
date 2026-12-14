import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { PRESSES, SHEETS, solveGang } from '../src/index.ts';
import type { SolveItem } from '../src/index.ts';

const rte = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
const ste = buildDieline({ style: 'STE', product: { L: 95, W: 38, D: 125 }, board: { caliper: 0.4 } });

describe('solveGang', () => {
  it('balances ups to the order ratio: 3:1 qty -> ~3:1 ups, near-zero overrun', () => {
    const items: SolveItem[] = [
      { dieline: rte, qtyRequired: 3000, label: 'A' },
      { dieline: ste, qtyRequired: 1000, label: 'B' },
    ];
    const r = solveGang(items, SHEETS.B1, PRESSES.offsetB1);
    expect(r.layout.unplaced).toEqual([]);
    expect(r.ups[0]! / r.ups[1]!).toBeGreaterThanOrEqual(2); // more ups to the bigger order
    expect(r.totalOverrun).toBeLessThan(3000);
    // every SKU produced at least its requirement
    for (const s of r.perSku) expect(s.produced).toBeGreaterThanOrEqual(s.required);
    // run length is the max over SKUs of ceil(req/ups)
    const R = Math.max(...r.perSku.map((s) => Math.ceil(s.required / s.ups)));
    expect(r.runLength).toBe(R);
  });

  it('equal quantities -> equal-ish ups, overrun ~0', () => {
    const r = solveGang(
      [
        { dieline: rte, qtyRequired: 2000, label: 'A' },
        { dieline: rte, qtyRequired: 2000, label: 'B' },
      ],
      SHEETS.B1,
      PRESSES.offsetB1,
    );
    expect(Math.abs(r.ups[0]! - r.ups[1]!)).toBeLessThanOrEqual(1);
    expect(r.totalOverrun).toBeLessThan(500);
  });

  it('fills the sheet instead of stopping at the minimal ratio cell', () => {
    const small = buildDieline({ style: 'STE', product: { L: 80, W: 30, D: 100 }, board: { caliper: 0.4 } });
    const items: SolveItem[] = [
      { dieline: small, qtyRequired: 20000, label: 'A' },
      { dieline: small, qtyRequired: 10000, label: 'B' },
    ];
    const r = solveGang(items, SHEETS.B1, PRESSES.offsetB1, { scrapPct: 0.05 });
    // minimal ratio cell would be [2,1]; the solver should pack far more than that
    expect(r.ups[0]! + r.ups[1]!).toBeGreaterThan(6);
    expect(r.ups[0]! / r.ups[1]!).toBeGreaterThanOrEqual(1.5);
    // and therefore need far fewer sheets than the minimal cell's ~10,500
    expect(r.runLength).toBeLessThan(5000);
    expect(r.layout.unplaced).toEqual([]);
  });

  it('does not scale when any SKU is locked', () => {
    const r = solveGang(
      [
        { dieline: rte, qtyRequired: 3000, label: 'A', lockUps: 2 },
        { dieline: rte, qtyRequired: 1500, label: 'B' },
      ],
      SHEETS.B1,
      PRESSES.offsetB1,
    );
    expect(r.scaleFactor).toBe(1);
    expect(r.ups[0]).toBe(2);
  });

  it('respects lockUps', () => {
    const r = solveGang(
      [
        { dieline: rte, qtyRequired: 5000, label: 'A', lockUps: 2 },
        { dieline: ste, qtyRequired: 5000, label: 'B' },
      ],
      SHEETS.B1,
      PRESSES.offsetB1,
    );
    expect(r.ups[0]).toBe(2);
  });

  it('scrapPct raises the run length', () => {
    const base = solveGang([{ dieline: rte, qtyRequired: 4000, label: 'A' }], SHEETS.B1, PRESSES.offsetB1);
    const scrapped = solveGang([{ dieline: rte, qtyRequired: 4000, label: 'A' }], SHEETS.B1, PRESSES.offsetB1, {
      scrapPct: 0.1,
    });
    expect(scrapped.runLength).toBeGreaterThanOrEqual(base.runLength);
  });

  it('throws when a blank cannot fit the sheet at all', () => {
    const huge = buildDieline({ style: 'RTE', product: { L: 500, W: 150, D: 600 }, board: { caliper: 0.5 } });
    expect(() => solveGang([{ dieline: huge, qtyRequired: 100 }], SHEETS.digiB3, PRESSES.digital)).toThrow(/fit/);
  });

  it('produces a valid layout with every ordered up placed inside the sheet', () => {
    const r = solveGang(
      [
        { dieline: rte, qtyRequired: 1500, label: 'A' },
        { dieline: ste, qtyRequired: 2500, label: 'B' },
      ],
      SHEETS.B1,
      PRESSES.offsetB1,
    );
    const ps = r.layout.placements;
    // true-shape nesting overlaps bounding boxes where flaps mesh — just check bounds + count
    for (const p of ps) {
      expect(p.x).toBeGreaterThanOrEqual(PRESSES.offsetB1.sideLay - 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(PRESSES.offsetB1.gripper - 1e-6);
      expect(p.x + p.w).toBeLessThanOrEqual(SHEETS.B1.w - PRESSES.offsetB1.sideLay + 1e-6);
      expect(p.y + p.h).toBeLessThanOrEqual(SHEETS.B1.h - PRESSES.offsetB1.sideLay + 1e-6);
    }
    expect(r.ups.reduce((s, u) => s + u, 0)).toBe(ps.length);
    expect(r.layout.unplaced).toEqual([]);
  });
});
