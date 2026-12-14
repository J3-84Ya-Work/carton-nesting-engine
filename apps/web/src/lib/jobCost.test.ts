import { describe, expect, it } from 'vitest';
import type { ErpMachineRow, ErpMachineSlabRow, ProcessRow } from './api.ts';
import { computeJobCost, type JobCostInput } from './jobCost.ts';
import { isPrintingPress, printRun } from './printCost.ts';

// the live master rows for machine 55 and its first three slabs
const press: ErpMachineRow = {
  id: '55', name: 'Komori', type: 'Sheetfed Offset', colors: 6, gripper: 0,
  minLength: null, maxLength: 1020, minWidth: null, maxWidth: 720,
  minimumSheets: 0, makeReadySheets: 200, makeReadyCharges: 0, basicPrintingCharges: 0,
  roundOfImpressions: 1000, chargesType: 'Impressions/1000', wastageType: 'Percentage', wastageCalculationOn: 'Flat',
};
const slab = (from: number, to: number, rate: number, wastage: number): ErpMachineSlabRow => ({
  machineId: '55', sheetRangeFrom: from, sheetRangeTo: to, rate, wastage, plateCharges: 600, plateRate: 600,
  minCharges: 0, coatingCharges: 0, specialColorFrontCharges: 0, specialColorBackCharges: 0,
});
const slabs = [slab(1, 999, 5000, 2), slab(1000, 1999, 4500, 1.5), slab(2000, 2999, 4000, 1)];

describe('printRun (ERP rules)', () => {
  it('rounds impressions to the block, picks the slab, adds make-ready and wastage sheets', () => {
    const r = printRun({ actualSheets: 200, frontColor: 4, backColor: 0, machine: press, slabs });
    expect(r.impressions).toBe(1000); // under one block bills a block
    expect(r.makeReadySheets).toBe(200);
    expect(r.wastageSheets).toBe(3); // ceil(200 × 1.5%)
    expect(r.totalSheets).toBe(403);
    expect(r.printing).toBe(4500);
    expect(r.plateAmount).toBe(2400);
  });
  it('rounds a part block down under .25 and up from .25', () => {
    const at = (n: number) => printRun({ actualSheets: n, frontColor: 4, backColor: 0, machine: press, slabs }).impressions;
    expect(at(2240)).toBe(2000);
    expect(at(2250)).toBe(3000);
  });
  it('two passes when colours exceed the press, and for a second side', () => {
    expect(printRun({ actualSheets: 1000, frontColor: 8, backColor: 0, machine: press, slabs }).passes).toBe(2);
    expect(printRun({ actualSheets: 1000, frontColor: 4, backColor: 1, machine: press, slabs }).passes).toBe(2);
  });
  it('uses the minimum-charge form when a minimum exists', () => {
    const r = printRun({ actualSheets: 1500, frontColor: 1, backColor: 0, machine: { ...press, minimumSheets: 1000, basicPrintingCharges: 3000 }, slabs });
    expect(r.impressions).toBe(2000);
    expect(r.printing).toBe((2000 - 1000) * 4 + 3000);
  });
  it('sheet-type wastage per colour', () => {
    const r = printRun({ actualSheets: 5000, frontColor: 4, backColor: 0, machine: { ...press, wastageType: 'Sheets', wastageCalculationOn: 'Per Color' }, slabs: [slab(1, 0, 1000, 10)] });
    expect(r.wastageSheets).toBe(40);
  });
});

describe('computeJobCost', () => {
  const op: ProcessRow = { id: 'l', name: 'Lam', typeOfCharges: 'Rate/1000 Sheets', rate: 100, minimumCharges: 0, setupCharges: 0, chargeApplyOnSheets: 'Actual Sheets', moduleType: null };
  const input: JobCostInput = {
    sheet: { w: 1000, h: 700, gsm: 300 }, paperRate: 10, machine: press, slabs, machineRate: 0, frontColor: 4, backColor: 0,
    runLength: 210, processes: [op], processRates: {}, jobProcesses: ['l'],
    skus: [
      { label: 'A', qtyRequired: 2000, ups: 10, blankAreaSqInch: 100, processIds: [] },
      { label: 'B', qtyRequired: 1000, ups: 5, blankAreaSqInch: 100, processIds: [] },
    ],
  };

  it('bills paper on order + make-ready + wastage, not on the scrap-padded run', () => {
    const c = computeJobCost(input);
    expect(c.print!.actualSheets).toBe(200);
    expect(c.paperCost).toBe(4030);
    expect(c.machineCost).toBe(6900);
    expect(c.jobProcessRows[0]!.amount).toBe(100); // 200 sheets bill one block of 1000
    expect(c.grandTotal).toBeCloseTo(11030, 2);
    expect(c.skuRows.reduce((s, r) => s + r.skuJobCost, 0)).toBeCloseTo(c.grandTotal, 2);
    expect(c.skuRows[0]!.produced).toBe(2000);
    expect(c.warnings).toEqual([]);
  });

  it('a pasting machine is not a press: says what is missing', () => {
    const pasting = { ...press, type: null, colors: 0 };
    expect(isPrintingPress(pasting)).toBe(false);
    const c = computeJobCost({ ...input, machine: pasting });
    expect(c.print).toBeNull();
    expect(c.paperCost).toBe(2100);
    expect(c.warnings[0]).toMatch(/No printing press/);
  });
});
