import { type SolveItem, type SolveOpts, type SolveResult, solveGang } from './solve-gang.ts';
import type { Press, Sheet } from './types.ts';

export interface SheetCandidateResult {
  sheet: Sheet;
  ok: boolean;
  error?: string;
  solve?: SolveResult;
  /** runLength * sheet area — the fair cross-size cost proxy: total board consumed */
  totalBoardArea?: number;
}

export interface BestSheetResult {
  ranked: SheetCandidateResult[];
  best: SheetCandidateResult | null;
}

/**
 * Run the gang solver against every candidate sheet size and rank them.
 * Primary: least total board area consumed (runLength * sheet area) — the fair
 * comparison across different sheet sizes, since a bigger sheet run fewer times
 * can still use more board than a smaller one run more. Ties: fewer sheets,
 * then higher fill.
 */
export function pickBestSheet(
  items: SolveItem[],
  sheets: Sheet[],
  press: Press,
  o: SolveOpts = {},
): BestSheetResult {
  if (!sheets.length) throw new Error('no candidate sheets');

  const ranked: SheetCandidateResult[] = sheets.map((sheet) => {
    try {
      const solve = solveGang(items, sheet, press, o);
      return { sheet, ok: true, solve, totalBoardArea: solve.runLength * sheet.w * sheet.h };
    } catch (e) {
      return { sheet, ok: false, error: (e as Error).message };
    }
  });

  ranked.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (!a.ok || !b.ok) return 0;
    if (a.totalBoardArea !== b.totalBoardArea) return a.totalBoardArea! - b.totalBoardArea!;
    if (a.solve!.runLength !== b.solve!.runLength) return a.solve!.runLength - b.solve!.runLength;
    return a.solve!.wastePct - b.solve!.wastePct;
  });

  return { ranked, best: ranked.find((r) => r.ok) ?? null };
}
