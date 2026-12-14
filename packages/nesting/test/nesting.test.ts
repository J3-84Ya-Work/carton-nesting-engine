import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { PRESSES, SHEETS, blankFootprint, imposeGang, imposeSingle, shelfPack } from '../src/index.ts';
import type { GangItem } from '../src/index.ts';

const rte = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });
const ste = buildDieline({ style: 'STE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });

describe('blankFootprint', () => {
  it('is the cut bbox (bleed shared in the gap, not added) with grain along the height', () => {
    const fp = blankFootprint(rte);
    expect(fp.w).toBeCloseTo(rte.bbox.w, 5);
    expect(fp.h).toBeCloseTo(rte.bbox.h, 5);
    expect(fp.bleed).toBe(rte.opts.bleed);
    expect(fp.grainAxis).toBe('h');
    expect(fp.source).toBe('RTE');
  });
});

describe('imposeSingle', () => {
  it('lays RTI up on a B1 sheet, grain aligned, no 90° needed', () => {
    const r = imposeSingle(rte, SHEETS.B1, PRESSES.offsetB1);
    expect(r.rotation).toBe(0);
    expect(r.grainOk).toBe(true);
    expect(r.ups).toBe(r.cols * r.rows);
    expect(r.ups).toBeGreaterThanOrEqual(6);
    expect(r.utilisationPct).toBeGreaterThan(50);
    expect(r.utilisationPct + r.wastePct).toBeCloseTo(100, 1);
    expect(r.used.w).toBeLessThanOrEqual(r.printable.w + 1e-6);
    expect(r.used.h).toBeLessThanOrEqual(r.printable.h + 1e-6);
    expect(r.sheetsFor(10000)).toBe(Math.ceil(10000 / r.ups));
  });

  it('rotates to keep grain when the sheet grain runs the other way', () => {
    const r = imposeSingle(rte, { ...SHEETS.B1, grain: 'w' }, PRESSES.offsetB1);
    expect(r.rotation).toBe(90);
    expect(r.grainOk).toBe(true);
  });

  it('throws when the blank cannot fit', () => {
    expect(() => imposeSingle(rte, SHEETS.digiB3, PRESSES.digital)).not.toThrow(); // 304x292 fits 330x488
    const huge = buildDieline({ style: 'RTE', product: { L: 400, W: 120, D: 500 }, board: { caliper: 0.5 } });
    expect(() => imposeSingle(huge, SHEETS.digiB3, PRESSES.digital)).toThrow(/fit/);
  });
});

describe('shelfPack', () => {
  it('packs rectangles without overlap and reports overflow', () => {
    const { packed, unpacked } = shelfPack(
      [
        { key: 'a', w: 100, h: 50 },
        { key: 'b', w: 100, h: 50 },
        { key: 'c', w: 300, h: 300 }, // too tall for a 100-high area
      ],
      { w: 210, h: 100 },
      5,
    );
    expect(packed.map((p) => p.key).sort()).toEqual(['a', 'b']);
    expect(unpacked).toEqual(['c']);
    expect(noOverlap(packed)).toBe(true);
  });
});

describe('imposeGang', () => {
  const items: GangItem[] = [
    { dieline: rte, ups: 2, label: 'RTI' },
    { dieline: ste, ups: 2, label: 'STE' },
  ];

  it('places every up inside the printable area without overlap', () => {
    const g = imposeGang(items, SHEETS.B1, PRESSES.offsetB1);
    expect(g.unplaced).toEqual([]);
    expect(g.upsPlaced).toEqual([2, 2]);
    expect(g.placements.length).toBe(4);
    expect(noOverlap(g.placements)).toBe(true);
    for (const p of g.placements) {
      expect(p.x).toBeGreaterThanOrEqual(PRESSES.offsetB1.sideLay - 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(PRESSES.offsetB1.gripper - 1e-6);
      expect(p.x + p.w).toBeLessThanOrEqual(SHEETS.B1.w - PRESSES.offsetB1.sideLay + 1e-6);
      expect(p.y + p.h).toBeLessThanOrEqual(SHEETS.B1.h - PRESSES.offsetB1.sideLay + 1e-6);
    }
    expect(g.utilisationPct).toBeGreaterThan(0);
    expect(g.utilisationPct + g.wastePct).toBeCloseTo(100, 1);
  });

  it('reports what did not fit on a small sheet', () => {
    const many: GangItem[] = [
      { dieline: rte, ups: 4, label: 'RTI' },
      { dieline: ste, ups: 4, label: 'STE' },
    ];
    const g = imposeGang(many, SHEETS.digiB3, PRESSES.digital);
    const total = g.placements.length + g.unplaced.reduce((s, u) => s + u.count, 0);
    expect(total).toBe(8);
    expect(g.unplaced.length).toBeGreaterThan(0);
  });

  it('grain-locks: cross-grain sheet rotates the blanks 90°', () => {
    const g = imposeGang([{ dieline: rte, ups: 2 }], { ...SHEETS.B1, grain: 'w' }, PRESSES.offsetB1);
    expect(g.placements.every((p) => p.rot === 90)).toBe(true);
    const fp = blankFootprint(rte);
    expect(g.placements[0]!.w).toBeCloseTo(fp.h, 3);
    expect(g.placements[0]!.h).toBeCloseTo(fp.w, 3);
  });

  it('grainLock: false lets the packer rotate a blank that would not fit un-rotated', () => {
    const press = PRESSES.offsetB1; // gripper 12, sideLay 5
    // printable 250 x 300: narrower than the blank (267.5) but taller than its rotated width (239)
    const sheet = { name: 'tight', w: 260, h: 317, grain: 'h' as const };
    const locked = imposeGang([{ dieline: ste, ups: 1, grainLock: true }], sheet, press);
    expect(locked.unplaced.length).toBe(1); // forced to grain orientation, too wide to fit

    const free = imposeGang([{ dieline: ste, ups: 1, grainLock: false }], sheet, press);
    expect(free.unplaced).toEqual([]);
    expect(free.placements[0]!.rot).toBe(90);
  });
});

function noOverlap(ps: { x: number; y: number; w: number; h: number }[]): boolean {
  const eps = 1e-6;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i]!;
      const b = ps[j]!;
      if (a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps) {
        return false;
      }
    }
  }
  return true;
}
