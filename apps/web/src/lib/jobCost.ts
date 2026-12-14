import type { ErpMachineRow, ErpMachineSlabRow, ProcessRow } from './api.ts';
import { isPrintingPress, printRun, type PrintRun } from './printCost.ts';
import { buildJobCostContext, computeProcessAmount, jobBasisQty, parseTypeOfCharges, skuBasisQty } from './processCost.ts';

export interface CostSku {
  label: string;
  qtyRequired: number;
  ups: number;
  /** footprint area of one blank, sq inch */
  blankAreaSqInch: number;
  /** processes on this SKU only (job-wide ones are passed separately) */
  processIds: string[];
}

export interface JobCostInput {
  sheet: { w: number; h: number; gsm: number | null };
  /** per sheet */
  paperRate: number;
  machine: ErpMachineRow | null;
  /** slabs of `machine` */
  slabs: ErpMachineSlabRow[];
  /** typed per-impression press rate; 0 = use the slab */
  machineRate: number;
  frontColor: number;
  backColor: number;
  /** the solver's run length — used as the sheet count only when there is no press */
  runLength: number;
  skus: CostSku[];
  jobProcesses: string[];
  processes: ProcessRow[];
  /** per-process rate overrides */
  processRates: Record<string, number>;
}

export interface CostBreakdown {
  paperCost: number;
  machineCost: number;
  /** null when the selected machine is not a printing press */
  print: PrintRun | null;
  sheets: number;
  jobProcessRows: { label: string; typeOfCharges: string | null; amount: number }[];
  skuRows: {
    label: string;
    qtyRequired: number;
    produced: number;
    processNames: string[];
    hasOwnProcesses: boolean;
    ownProcessCost: number;
    perCartonCost: number;
    /** this SKU's share of everything */
    skuJobCost: number;
  }[];
  grandTotal: number;
  /** anything that makes this total incomplete */
  warnings: string[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Whole gang run cost. With a printing press the sheet counts follow the ERP: order sheets
 * (largest qty ÷ ups) plus make-ready plus slab wastage — the solver's scrap % is NOT added on top.
 * Without a press it prices the solver's run length and says so.
 */
export function computeJobCost(i: JobCostInput): CostBreakdown {
  const press = i.machine && isPrintingPress(i.machine) ? i.machine : null;
  const orderSheets = Math.max(0, ...i.skus.map((s) => (s.ups > 0 ? Math.ceil(s.qtyRequired / s.ups) : 0)));
  const print = press
    ? printRun({
        actualSheets: orderSheets,
        frontColor: i.frontColor,
        backColor: i.backColor,
        machine: press,
        slabs: i.slabs,
        rateOverride: i.machineRate,
      })
    : null;
  const actual = print ? print.actualSheets : i.runLength;
  const total = print ? print.totalSheets : i.runLength;

  const warnings: string[] = [];
  if (!print) warnings.push('No printing press selected: no printing, plate, make-ready or wastage cost is included.');
  else if (!print.slab && !i.machineRate) warnings.push(`No rate slabs for ${press!.name}: printing cost is 0. Type a machine rate.`);
  if (!i.paperRate) warnings.push('No paper rate: paper cost is 0.');

  const paperCost = round2(i.paperRate * total);
  const machineCost = round2(
    print ? print.printing + print.plateAmount + print.makeReadyAmount : i.machineRate * i.runLength,
  );

  const produced = i.skus.map((s) => s.ups * actual);
  const base = {
    sheetWmm: i.sheet.w,
    sheetHmm: i.sheet.h,
    gsm: i.sheet.gsm,
    upsPerSku: i.skus.map((s) => s.ups),
    blankAreaSqInchPerSku: i.skus.map((s) => s.blankAreaSqInch),
    frontColor: i.frontColor,
    backColor: i.backColor,
    machineColors: i.machine?.colors ?? null,
    producedPerSku: produced,
  };

  const opFor = (id: string) => {
    const p = i.processes.find((x) => x.id === id);
    if (!p) return null;
    // which sheet count this operation is charged on (Operation_Master.Charge_Apply_On_Sheets)
    const on = (p.chargeApplyOnSheets ?? '').toLowerCase();
    const sheets = !print
      ? i.runLength
      : actual + (on.includes('make ready') ? print.makeReadySheets : 0) + (on.includes('wastage') ? print.wastageSheets : 0);
    return {
      name: p.name,
      typeOfCharges: p.typeOfCharges,
      ...parseTypeOfCharges(p.typeOfCharges),
      ctx: buildJobCostContext({ ...base, sheets }),
      op: {
        typeOfCharges: p.typeOfCharges,
        rate: i.processRates[id] ?? p.rate,
        minimumCharges: p.minimumCharges,
        setupCharges: p.setupCharges,
      },
    };
  };

  const jobProcessRows = i.jobProcesses.flatMap((id) => {
    const info = opFor(id);
    if (!info) return [];
    const qty = jobBasisQty(info.basis, info.ctx, info.denom);
    return [{ label: info.name, typeOfCharges: info.typeOfCharges, amount: round4(computeProcessAmount(info.op, qty, info.denom)) }];
  });

  const shared = paperCost + machineCost + jobProcessRows.reduce((s, r) => s + r.amount, 0);
  const totalUpsArea = i.skus.reduce((s, k) => s + k.ups * k.blankAreaSqInch, 0);

  const skuRows = i.skus.map((s, n) => {
    const own = s.processIds.filter((id) => !i.jobProcesses.includes(id));
    const ownProcessCost = round4(
      own.reduce((sum, id) => {
        const info = opFor(id);
        if (!info) return sum;
        const qty = skuBasisQty(info.basis, info.ctx, { ups: s.ups, produced: produced[n]!, blankAreaSqInch: s.blankAreaSqInch }, info.denom);
        return sum + computeProcessAmount(info.op, qty, info.denom);
      }, 0),
    );
    // shared cost splits by real sheet area used, so a bigger box carries more of it
    const share = totalUpsArea > 0 ? (s.ups * s.blankAreaSqInch) / totalUpsArea : 0;
    const skuJobCost = round4(shared * share + ownProcessCost);
    return {
      label: s.label,
      qtyRequired: s.qtyRequired,
      produced: produced[n]!,
      processNames: [...new Set([...i.jobProcesses, ...s.processIds])].map((id) => i.processes.find((p) => p.id === id)?.name ?? id),
      hasOwnProcesses: own.length > 0,
      ownProcessCost,
      perCartonCost: produced[n]! > 0 ? round4(skuJobCost / produced[n]!) : 0,
      skuJobCost,
    };
  });

  return {
    paperCost,
    machineCost,
    print,
    sheets: total,
    jobProcessRows,
    skuRows,
    grandTotal: round4(shared + skuRows.reduce((s, r) => s + r.ownProcessCost, 0)),
    warnings,
  };
}
