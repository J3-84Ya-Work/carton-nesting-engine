import type { Press, SolveItem, SolveOpts, SolveResult } from 'nesting';
import { solveGang } from 'nesting';
import type { ErpMachineRow, ErpSheetRow } from '@/lib/api.ts';

/** true when a paper's sheet size fits a machine's min/max sheet envelope in
 * EITHER orientation (the paper can be turned 90° on the press) — mirrors
 * `paperFitsMachine` in apps/api/src/erp.ts (kept as a small standalone
 * function rather than shared across the client/server boundary). */
export function paperFitsMachine(sheet: { w: number; h: number }, m: ErpMachineRow): boolean {
  const fits = (w: number, h: number) =>
    (m.minLength == null || h >= m.minLength) &&
    (m.maxLength == null || h <= m.maxLength) &&
    (m.minWidth == null || w >= m.minWidth) &&
    (m.maxWidth == null || w <= m.maxWidth);
  return fits(sheet.w, sheet.h) || fits(sheet.h, sheet.w);
}

/** names of every ERP machine this paper size can run on, for a quick "fits: X, Y" hint */
export function machinesForSheet(sheet: { w: number; h: number } | undefined, machines: ErpMachineRow[]): string[] {
  if (!sheet) return [];
  return machines.filter((m) => paperFitsMachine(sheet, m)).map((m) => m.name);
}

/**
 * Builds a nesting-compatible `Press` (gripper + no-print side margin) from
 * an ERP machine record. The ERP's Machine_Master tracks a work-envelope
 * (min/max sheet size) for all kinds of equipment — cutting, lamination,
 * pasting — not specifically a printing press's gripper/side-lay mechanics,
 * and for the two rows that ARE offset presses in this data, `Gripper` reads
 * 0 and there's no side-lay column at all. Rather than nest with a
 * physically-impossible 0mm gripper, this uses the ERP's own `gripper` value
 * only when it's a real positive number, and otherwise falls back to a
 * conservative offset-press default (10mm) — sideLay has no ERP source at
 * all, so it always uses the same 5mm this app already used for its two
 * known real presses. Override either in the Settings dialog per job.
 */
export function pressFromErpMachine(m: ErpMachineRow): Press {
  return {
    name: m.name,
    process: 'offset',
    gripper: m.gripper && m.gripper > 0 ? m.gripper : 10,
    sideLay: 5,
  };
}

/**
 * Cheap-first, real-second "best paper + machine" suggestion: for each
 * machine, only its largest ERP paper that actually fits its envelope is a
 * candidate (bigger sheet ~ more ups, for a fixed blank size — a real
 * combinatorial search across all fitting papers on all machines would be
 * hundreds of full solves, too slow for a live settings panel) — `pick` then
 * runs the real, expensive solve only on that shortlist (≤ one per machine)
 * and returns whichever genuinely produced the most ups.
 * ponytail: "largest fitting paper" is a proxy for "most ups", not exact —
 * a mid-size sheet occasionally packs a specific blank shape better. Good
 * enough for a suggestion; the searchable dropdowns are still there to
 * override it.
 */
export function shortlistMachinePaperCandidates(
  machines: ErpMachineRow[],
  sheets: ErpSheetRow[],
): { machine: ErpMachineRow; sheet: ErpSheetRow }[] {
  const out: { machine: ErpMachineRow; sheet: ErpSheetRow }[] = [];
  for (const machine of machines) {
    const fits = sheets.filter((s) => paperFitsMachine(s, machine));
    if (!fits.length) continue;
    const best = fits.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
    out.push({ machine, sheet: best });
  }
  return out;
}

/** true when `b` genuinely beats `a` — fewer sheets to run first, then less waste */
function solveBeats(a: SolveResult, b: SolveResult): boolean {
  return b.runLength < a.runLength || (b.runLength === a.runLength && b.wastePct < a.wastePct);
}

/**
 * Paper picked → best machine for it: every ERP machine this paper's size
 * actually fits, real-solved (bounded by the machine count, ~17 here — cheap
 * enough to just solve them all rather than shortlist).
 */
export function bestMachineForSheet(
  sheet: { name: string; w: number; h: number; grain: 'w' | 'h' },
  machines: ErpMachineRow[],
  items: SolveItem[],
  solveOpts: SolveOpts,
): { machine: ErpMachineRow; result: SolveResult } | null {
  let best: { machine: ErpMachineRow; result: SolveResult } | null = null;
  for (const machine of machines.filter((m) => paperFitsMachine(sheet, m))) {
    try {
      const res = solveGang(items, sheet, pressFromErpMachine(machine), solveOpts) as SolveResult;
      if (!best || solveBeats(best.result, res)) best = { machine, result: res };
    } catch {
      /* this machine can't actually seat the job on this paper — skip */
    }
  }
  return best;
}

/**
 * Machine picked → best paper for it: real-solving every fitting ERP paper
 * (there can be hundreds) is too slow, so this shortlists by area first —
 * same "bigger sheet ~ more ups" proxy as `shortlistMachinePaperCandidates`
 * — real-solves just the top few, and returns whichever actually wins.
 */
export function bestSheetForMachine(
  machine: ErpMachineRow,
  sheets: ErpSheetRow[],
  items: SolveItem[],
  solveOpts: SolveOpts,
  shortlistSize = 6,
): { sheet: ErpSheetRow; result: SolveResult } | null {
  const fits = sheets.filter((s) => paperFitsMachine(s, machine)).sort((a, b) => b.w * b.h - a.w * a.h);
  let best: { sheet: ErpSheetRow; result: SolveResult } | null = null;
  for (const sheet of fits.slice(0, shortlistSize)) {
    try {
      const res = solveGang(items, sheet, pressFromErpMachine(machine), solveOpts) as SolveResult;
      if (!best || solveBeats(best.result, res)) best = { sheet, result: res };
    } catch {
      /* doesn't actually seat the job — skip */
    }
  }
  return best;
}
