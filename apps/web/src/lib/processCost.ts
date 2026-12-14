/**
 * Real per-basis process costing, matching the ERP's actual formula engine —
 * `Calculate_Operations` in Api_shiring_service.vb (the ground-truth switch
 * over every `TypeOfCharges` string, ~line 13553) — instead of a flat rate ×
 * cartons-produced guess. That function is the authoritative source for
 * every formula below; this only implements the subset of its ~60 cases
 * that match the `Type_of_Charges` strings actually present in the live
 * Operation_Master table (12 distinct labels across 43 rows).
 *
 * The ERP's "New" schema keeps a generic formula table (`TypeOfCharges`,
 * with `CalculationFormula`/`FormulaVariables` columns) — this DB doesn't
 * have that table, only the older Operation_Master + a `Type_of_Charges`
 * label string, so the basis is parsed from that label instead of evaluated
 * from a stored formula.
 */

export type ChargeBasis =
  | 'sheet'
  | 'sheetArea'
  | 'upsSheet'
  | 'unit'
  | 'job'
  | 'kg'
  | 'plate'
  | 'set'
  | 'unknown';

export interface ParsedCharge {
  /** the "N" in "Rate/N Sq.Inch/Sheet" or "Rate/1000 Sheets" — 1 when absent */
  denom: number;
  basis: ChargeBasis;
}

/** Parses an Operation_Master `Type_of_Charges` label into a pricing basis,
 * matching `Calculate_Operations`'s Select Case as closely as this app's
 * available data allows:
 * - Rate/1000 Sheets, Rate/1000 Units → 'sheet'/'unit', ceiling-rounded to
 *   the next whole block of N (ground truth: `Pub_Sheets = RoundUp(Pub_Sheets
 *   / 1000, 0) * 1000` — a job under 1,000 sheets still bills the full block)
 * - Rate/100 Sq.Inch/Sheet → 'sheetArea': `Size_L*Size_W*Pub_Sheets*(Rate/100)`
 *   — NOT ceiling-rounded (ground truth divides the rate by 100, it does not
 *   round the area×sheets product to a block of 100)
 * - Rate/Kg, Rate/Total Kg → 'kg'; Rate/Plate → 'plate'; Rate/Job, Rate/Set →
 *   flat, once; Rate/Ups/Sheet → 'upsSheet'; Rate/Unit → produced qty
 * - bare "Rate/Sq.Inch" (Emboss Block) → ground truth is `Size_L*Size_W*Rate`,
 *   NOT scaled by sheets or quantity at all — the block/die's own area, which
 *   this app has no field for. Treated as flat ('job'-shaped) rather than
 *   guessing sheet area, which previously produced a wildly inflated number.
 * - "Rate/100 Sq.Cm/Order Quantity" (Window Patching) needs a window size
 *   this app doesn't track either — falls to `'unknown'` (flat rate ×
 *   produced), the least-bad available proxy for its real order-quantity
 *   basis. */
export function parseTypeOfCharges(typeOfCharges: string | null | undefined): ParsedCharge {
  const s = (typeOfCharges ?? '').toLowerCase();
  const m = s.match(/(\d+(?:\.\d+)?)/);
  const denom = m ? Number(m[1]) : 1;
  if (s.includes('job')) return { denom: 1, basis: 'job' };
  if (s.includes('kg')) return { denom, basis: 'kg' };
  if (s.includes('plate')) return { denom, basis: 'plate' };
  if (s.includes('set')) return { denom, basis: 'set' };
  if (s.includes('ups') && s.includes('sheet')) return { denom, basis: 'upsSheet' };
  if ((s.includes('sq.inch') || s.includes('sq.cm')) && s.includes('sheet')) return { denom, basis: 'sheetArea' };
  if (
    (s.includes('sq.inch') || s.includes('sq.cm')) &&
    !s.includes('sheet') &&
    !s.includes('unit') &&
    !s.includes('order quantity')
  ) {
    return { denom: 1, basis: 'job' };
  }
  if (s.includes('unit')) return { denom, basis: 'unit' };
  if (s.includes('sheet')) return { denom, basis: 'sheet' };
  return { denom: 1, basis: 'unknown' };
}

/** Whole-job physical quantities every basis above is computed from. One
 * shared gang sheet run — sheets/area/weight/plates are genuinely job-wide,
 * not something that splits cleanly per SKU. */
export interface JobCostContext {
  sheets: number; // result.runLength
  sheetAreaSqInch: number;
  totalUps: number; // sum of result.ups across all SKUs
  /** sum over SKUs of ups × that SKU's own blank area (sq inch) — the real
   * sheet-area denominator for apportioning a per-SKU-only process, so a
   * bigger box carries proportionally more of the shared cost than a small
   * one even at equal ups count */
  totalUpsArea: number;
  /** front + back color count — one plate per color per side (matches
   * Calculate_Operations's `Rate/Plate`: `Total_Plates × Rate`) */
  numColors: number;
  /** printing passes needed — 1 unless the job needs more colors than the
   * press can lay down at once, matching Calculate_Printing_Charges's
   * machine-colors check (`Rate/Set` prices per pass, not always 1) */
  sets: number;
  totalProduced: number; // sum of every SKU's produced qty
  /** null when the sheet has no GSM on record (a locally-added sheet, not ERP) */
  paperWeightKg: number | null;
}

export function buildJobCostContext(opts: {
  sheetWmm: number;
  sheetHmm: number;
  gsm: number | null;
  sheets: number;
  upsPerSku: number[];
  /** each SKU's blank footprint area, sq inch — same units as `sheetAreaSqInch` */
  blankAreaSqInchPerSku: number[];
  frontColor: number;
  backColor: number;
  /** the selected press's color capacity (Machine_Master's `Colors`) — null
   * when no machine is selected or the ERP has no value on record, in which
   * case every job is assumed to fit in one pass */
  machineColors: number | null;
  producedPerSku: number[];
}): JobCostContext {
  const sheetAreaSqInch = (opts.sheetWmm / 25.4) * (opts.sheetHmm / 25.4);
  const totalUps = opts.upsPerSku.reduce((s, u) => s + u, 0);
  const totalUpsArea = opts.upsPerSku.reduce((s, u, i) => s + u * (opts.blankAreaSqInchPerSku[i] ?? 0), 0);
  const areaSqM = (opts.sheetWmm / 1000) * (opts.sheetHmm / 1000);
  const paperWeightKg = opts.gsm != null ? (areaSqM * opts.gsm * opts.sheets) / 1000 : null;
  const numColors = opts.frontColor + opts.backColor;
  const sets = opts.machineColors && opts.machineColors > 0 && opts.machineColors < numColors ? Math.ceil(numColors / opts.machineColors) : 1;
  return {
    sheets: opts.sheets,
    sheetAreaSqInch,
    totalUps,
    totalUpsArea,
    numColors,
    sets,
    totalProduced: opts.producedPerSku.reduce((s, q) => s + q, 0),
    paperWeightKg,
  };
}

/** Real per-sheet paper cost from Paper_Master's own rate, matching
 * Api_shiring_service.vb's paper-cost calc (~line 19553): `PaperAmount =
 * TotalPaperWeight × PaperRate` when `PaperRateType = "KG"` (411 of 417
 * papers), or a flat per-sheet rate for the few `Rate_Type = "Sheet"` papers.
 * Returns null when the sheet has no ERP rate on record (a locally-added
 * sheet) or a kg-rate sheet has no GSM to weigh — the caller falls back to a
 * manually-typed rate in that case, same as a process with no master rate. */
export function paperRatePerSheet(opts: {
  sheetWmm: number;
  sheetHmm: number;
  gsm: number | null;
  rateType: 'kg' | 'sheet' | null;
  rate: number | null;
}): number | null {
  if (opts.rateType == null || opts.rate == null) return null;
  if (opts.rateType === 'sheet') return opts.rate;
  if (opts.gsm == null) return null;
  const weightPerSheetKg = ((opts.sheetWmm / 1000) * (opts.sheetHmm / 1000) * opts.gsm) / 1000;
  return weightPerSheetKg * opts.rate;
}

/** The Machine_Slab_Master bracket that prices a run of `sheets` — the one
 * containing it; an open-ended top bracket (`sheetRangeTo` 0) covers everything
 * above its start; a run past every bracket, or in a gap/below the first, takes
 * the nearest one (the VB falls back to the last slab rather than pricing 0). */
export function machineSlabFor<T extends { sheetRangeFrom: number; sheetRangeTo: number }>(slabs: T[], sheets: number): T | null {
  if (!slabs.length) return null;
  const sorted = [...slabs].sort((a, b) => a.sheetRangeFrom - b.sheetRangeFrom);
  const hit = sorted.find((s) => sheets >= s.sheetRangeFrom && (s.sheetRangeTo <= 0 || sheets <= s.sheetRangeTo));
  if (hit) return hit;
  return [...sorted].reverse().find((s) => s.sheetRangeFrom <= sheets) ?? sorted[0]!;
}

/** Real per-sheet machine (press run) cost from Machine_Slab_Master, linked
 * by Machine_ID — volume-tiered, rate per 1,000 sheets. Null only when the
 * machine has no slabs at all. Not rounded: a 0.0001 slab rate stays 0.0000001
 * per sheet, never 0. */
export function machineRatePerSheet(
  slabs: { sheetRangeFrom: number; sheetRangeTo: number; rate: number }[],
  sheets: number,
): number | null {
  const slab = machineSlabFor(slabs, sheets);
  return slab ? slab.rate / 1000 : null;
}

/** Rounds a discrete count (sheets, units) up to the next whole block of
 * `denom` — only 'sheet'/'unit' bill in blocks (see `Calculate_Operations`'s
 * `RoundUp(Pub_Sheets / 1000, 0) * 1000`); area/weight/other bases divide the
 * rate by `denom` but never round the physical quantity itself. */
const billedBlock = (basis: ChargeBasis, qty: number, denom: number): number =>
  (basis === 'sheet' || basis === 'unit') && denom > 1 ? Math.ceil(qty / denom) * denom : qty;

/** The physical quantity a job-wide selected process is priced against —
 * the whole shared sheet run, once (not multiplied per SKU it also happens
 * to apply to). */
export function jobBasisQty(basis: ChargeBasis, ctx: JobCostContext, denom: number): number {
  switch (basis) {
    case 'sheet':
      return billedBlock(basis, ctx.sheets, denom);
    case 'sheetArea':
      return ctx.sheetAreaSqInch * ctx.sheets;
    case 'upsSheet':
      return ctx.totalUps * ctx.sheets;
    case 'unit':
      return billedBlock(basis, ctx.totalProduced, denom);
    case 'job':
      return 1;
    case 'set':
      return ctx.sets;
    case 'kg':
      return ctx.paperWeightKg ?? 0;
    case 'plate':
      return ctx.numColors;
    default:
      return ctx.totalProduced;
  }
}

/** The physical quantity for a process selected on ONE SKU only (not
 * job-wide) — sheet/area/weight/plate bases are apportioned by that SKU's
 * real share of sheet area used (its ups × its own blank area, ÷ the whole
 * sheet's ups×area total) — a bigger box carries more of the shared cost
 * than a small one even at equal ups count, not just an ups-count ratio.
 * `unit` is already SKU-scoped (that SKU's own produced qty). `upsSheet`
 * needs no apportioning — that SKU's own ups count already is its share. */
export function skuBasisQty(
  basis: ChargeBasis,
  ctx: JobCostContext,
  sku: { ups: number; produced: number; blankAreaSqInch: number },
  denom: number,
): number {
  const share = ctx.totalUpsArea > 0 ? (sku.ups * sku.blankAreaSqInch) / ctx.totalUpsArea : 0;
  switch (basis) {
    case 'sheet':
      return billedBlock(basis, ctx.sheets * share, denom);
    case 'sheetArea':
      return ctx.sheetAreaSqInch * ctx.sheets * share;
    case 'upsSheet':
      return sku.ups * ctx.sheets;
    case 'unit':
      return billedBlock(basis, sku.produced, denom);
    case 'job':
      return 1;
    case 'set':
      return ctx.sets;
    case 'kg':
      return (ctx.paperWeightKg ?? 0) * share;
    case 'plate':
      return ctx.numColors;
    default:
      return sku.produced;
  }
}

export interface OperationRateInfo {
  typeOfCharges: string | null;
  rate: number;
  minimumCharges: number;
  setupCharges: number;
}

/** `amount = (rate/denom × billedQty) + setupCharges`, then floored at the
 * operation's minimum charge — matching `Calculate_Operations`'s tail
 * exactly (`Amount = <case> + Setup_Charges`, then `If Amount <
 * Minimum_Charges Then Amount = Minimum_Charges`). Setup is added BEFORE the
 * minimum-charge floor, not after — a cheap process with a big setup fee
 * should have that setup count toward clearing its minimum, not get the
 * minimum floor applied first and the setup piled on top of it. */
export function computeProcessAmount(op: OperationRateInfo, basisQty: number, denom: number): number {
  const raw = (op.rate / denom) * basisQty + op.setupCharges;
  return Math.max(raw, op.minimumCharges);
}
