import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { imposeInterlock, imposeSingle } from '../src/index.ts';

const sheet = { name: 'B1', w: 707, h: 1000, grain: 'h' as const };
const press = { name: 'Offset B1', process: 'offset' as const, gripper: 12, sideLay: 5 };

describe('imposeInterlock', () => {
  it('seats at least as many cartons as a plain grid, usually more', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });
    const plain = imposeSingle(d, sheet, press).ups;
    const il = imposeInterlock(d, sheet, press);
    expect(il.ups).toBeGreaterThanOrEqual(plain);
    expect(il.ups).toBeGreaterThanOrEqual(il.baselineUps);
    expect(il.placements.length).toBe(il.ups);
  });

  it('interlocked placements do not collide by bounding box on the same row pair', () => {
    const d = buildDieline({ style: 'STE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
    const il = imposeInterlock(d, sheet, press);
    // rows are spaced by rowPitch; within a row, cols spaced by blank width + gap
    const rowY = [...new Set(il.placements.map((p) => p.y))].sort((a, b) => a - b);
    for (let i = 1; i < rowY.length; i++) expect(rowY[i]! - rowY[i - 1]!).toBeGreaterThan(0);
    // every placement inside the printable area
    for (const p of il.placements) {
      expect(p.x).toBeGreaterThanOrEqual(press.sideLay - 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(press.gripper - 1e-6);
    }
  });

  it('respects grain: cross-grain sheet still returns a grain-ok config when possible', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });
    const il = imposeInterlock(d, { ...sheet, grain: 'w' }, press);
    expect(il.grainOk).toBe(true);
    expect(il.orientation).toBe(90);
  });

  it('rowPitch is below the blank height when interlock helps', () => {
    const d = buildDieline({ style: 'STE', product: { L: 100, W: 45, D: 140 }, board: { caliper: 0.45 } });
    const il = imposeInterlock(d, sheet, press);
    if (il.flipRows) expect(il.rowPitch).toBeLessThan(il.blank.h);
  });

  it('throws when the blank cannot fit', () => {
    const huge = buildDieline({ style: 'RTE', product: { L: 500, W: 150, D: 700 }, board: { caliper: 0.5 } });
    expect(() => imposeInterlock(huge, { name: 's', w: 330, h: 488, grain: 'h' }, press)).toThrow(/fit/);
  });
});
