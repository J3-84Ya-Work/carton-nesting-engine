import type { ErpMachineRow, ErpMachineSlabRow } from './api.ts';
import { machineSlabFor } from './processCost.ts';

/** only real presses print: pasting / punching / lamination rows share Machine_Master but have
 * no colours, no slabs and no print-run rules */
export function isPrintingPress(m: Pick<ErpMachineRow, 'type' | 'colors'>): boolean {
  return /sheet ?fed offset|digital/i.test(m.type ?? '') || (m.colors ?? 0) > 0;
}

/** Company_Master's RoundOffImpressionValue — the ERP's own default when unset */
const ROUND_UP_FROM = 0.25;

/** 1.2 -> 1, 1.25 -> 2 : the VB's RoundUP_25 */
const roundBlocks = (x: number) => (x - Math.floor(x) >= ROUND_UP_FROM - 1e-9 ? Math.ceil(x) : Math.floor(x));

export interface PrintRun {
  /** good sheets for the order, before any allowance */
  actualSheets: number;
  makeReadySheets: number;
  wastageSheets: number;
  /** what gets bought and fed: actual + make-ready + wastage */
  totalSheets: number;
  /** impressions billed per pass, after round-off and the machine minimum */
  impressions: number;
  /** printing passes billed (sides × passes needed for the colours) */
  passes: number;
  slab: ErpMachineSlabRow | null;
  printing: number;
  plates: number;
  plateAmount: number;
  makeReadyAmount: number;
}

/**
 * One sheet-fed job priced the way `Api_shiring_service.vb` does it (single form, "Machine Default"
 * wastage): make-ready sheets per colour pass, slab wastage (percent or sheets, flat or per colour),
 * impressions rounded to the machine's block, and the minimum-charge form of the printing amount.
 * ponytail: two-sided jobs are billed as two passes; work-and-turn, perfecting, special colours and
 * coating charges aren't modelled — add them when the job card asks for those inputs.
 */
export function printRun(o: {
  actualSheets: number;
  frontColor: number;
  backColor: number;
  machine: ErpMachineRow;
  /** this machine's slabs */
  slabs: ErpMachineSlabRow[];
  /** typed per-impression rate; replaces the slab's rate when > 0 */
  rateOverride?: number;
}): PrintRun {
  const { actualSheets, machine } = o;
  const maxColor = Math.max(o.frontColor, o.backColor);
  const sides = (o.frontColor > 0 ? 1 : 0) + (o.backColor > 0 ? 1 : 0);
  const perSide = maxColor > 0 && (machine.colors ?? 0) > 0 ? Math.ceil(maxColor / machine.colors!) : sides > 0 ? 1 : 0;
  const makeReadies = sides > 0 ? perSide : 0;
  const makeReadySheets = Math.ceil(makeReadies * machine.makeReadySheets);

  const block = machine.roundOfImpressions;
  let impressions = actualSheets;
  if (block > 0) impressions = roundBlocks(Math.max(actualSheets, block) / block) * block;
  impressions = Math.max(impressions, machine.minimumSheets);

  const slab = machineSlabFor(o.slabs, impressions);
  const perColor = /per ?colou?r/i.test(machine.wastageCalculationOn ?? '');
  const allowance = (slab?.wastage ?? 0) * (perColor ? maxColor : 1);
  const wastageSheets = /sheet/i.test(machine.wastageType ?? '')
    ? Math.ceil(allowance)
    : Math.ceil((actualSheets * allowance) / 100);

  const passes = sides * perSide;
  const denom = /\/\s*\d/.test(machine.chargesType ?? '') ? block || 1000 : machine.chargesType ? 1 : 1000;
  const minimum = slab?.minCharges || machine.basicPrintingCharges;
  const override = o.rateOverride ?? 0;
  const perPass =
    override > 0
      ? override * impressions
      : !slab
        ? 0
        : minimum > 0
          ? (impressions - machine.minimumSheets) * (slab.rate / denom) + minimum
          : impressions * (slab.rate / denom);

  const plates = o.frontColor + o.backColor;
  return {
    actualSheets,
    makeReadySheets,
    wastageSheets,
    totalSheets: actualSheets + makeReadySheets + wastageSheets,
    impressions,
    passes,
    slab,
    printing: perPass * passes,
    plates,
    plateAmount: (slab?.plateRate ?? 0) * plates,
    makeReadyAmount: makeReadies * machine.makeReadyCharges,
  };
}
