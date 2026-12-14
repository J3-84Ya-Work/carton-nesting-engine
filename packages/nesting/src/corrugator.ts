import type { Mm } from 'carton-core';
import type { Sheet } from './types.ts';

/**
 * What the corrugator can make. Flutes run in the machine direction, so a sheet's width ACROSS the web
 * is its cross-flute dimension and its cut-off length runs ALONG the flutes. Plant-specific numbers.
 */
export interface CorrugatorRules {
  /** widest web the corrugator runs */
  maxWeb: Mm;
  /** edge trim lost on EACH side of the web */
  edgeTrim: Mm;
  /** widths (sheet and web) are set in steps of this */
  widthStep: Mm;
  /** narrowest sheet across the web */
  minWidth: Mm;
  /** shortest / longest cut-off along the flutes */
  minCut: Mm;
  maxCut: Mm;
}

/** typical figures, NOT measured from a plant — the UI marks them as assumptions until edited */
export const CORRUGATOR_DEFAULTS: CorrugatorRules = {
  maxWeb: 2500,
  edgeTrim: 15,
  widthStep: 10,
  minWidth: 250,
  minCut: 400,
  maxCut: 3000,
};

export interface CorrugatorCheck {
  /** sheet size across the web / along the flutes */
  across: Mm;
  cutoff: Mm;
  /** widest sheet the web can hold: maxWeb less both edge trims */
  maxAcross: Mm;
  /** sheets slit side by side across one web */
  lanes: number;
  /** web width needed for those lanes, rounded up to the width step */
  web: Mm;
  /** web left over after the lanes (edge trim + step rounding) */
  trimMm: Mm;
  trimPct: number;
  /** `error` = the corrugator can't make it; `warn` = it can, but not at this exact size */
  issues: { level: 'error' | 'warn'; text: string }[];
}

const up = (v: number, step: number) => (step > 0 ? Math.ceil(v / step - 1e-9) * step : v);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** which of the sheet's two sizes is across the web: flutes ('grain') run along the other one */
const split = (s: Pick<Sheet, 'w' | 'h' | 'grain'>) => (s.grain === 'h' ? { across: s.w, cutoff: s.h } : { across: s.h, cutoff: s.w });

export function checkCorrugatorSheet(sheet: Pick<Sheet, 'w' | 'h' | 'grain'>, r: CorrugatorRules = CORRUGATOR_DEFAULTS): CorrugatorCheck {
  const { across, cutoff } = split(sheet);
  const maxAcross = r.maxWeb - 2 * r.edgeTrim;
  const issues: CorrugatorCheck['issues'] = [];
  if (across > maxAcross + 1e-6)
    issues.push({ level: 'error', text: `Width ${across} is over ${maxAcross} mm — the ${r.maxWeb} mm web less ${r.edgeTrim} mm edge trim each side.` });
  if (across < r.minWidth - 1e-6) issues.push({ level: 'error', text: `Width ${across} is under the ${r.minWidth} mm minimum.` });
  if (cutoff < r.minCut - 1e-6) issues.push({ level: 'error', text: `Cut-off ${cutoff} is under the ${r.minCut} mm minimum.` });
  if (cutoff > r.maxCut + 1e-6) issues.push({ level: 'error', text: `Cut-off ${cutoff} is over the ${r.maxCut} mm maximum.` });
  if (r.widthStep > 0 && Math.abs(across - up(across, r.widthStep)) > 1e-6)
    issues.push({ level: 'warn', text: `Width ${across} is not a ${r.widthStep} mm step — order ${up(across, r.widthStep)}.` });

  const fits = across > 0 && across <= maxAcross + 1e-6;
  const lanes = fits ? Math.max(1, Math.floor((maxAcross + 1e-6) / across)) : 1;
  const web = Math.min(r.maxWeb, up(lanes * across + 2 * r.edgeTrim, r.widthStep));
  const trimMm = Math.max(0, web - lanes * across);
  return { across, cutoff, maxAcross, lanes, web, trimMm: r1(trimMm), trimPct: r1((trimMm / web) * 100), issues };
}

/** the nearest sheet the corrugator can actually order: width stepped up, both sizes within the limits */
export function fitCorrugatorSheet(sheet: Pick<Sheet, 'w' | 'h' | 'grain'>, r: CorrugatorRules = CORRUGATOR_DEFAULTS): { w: Mm; h: Mm } {
  const { across, cutoff } = split(sheet);
  const a = Math.min(Math.max(up(across, r.widthStep), up(r.minWidth, r.widthStep)), r.maxWeb - 2 * r.edgeTrim);
  const c = Math.min(Math.max(Math.ceil(cutoff - 1e-9), r.minCut), r.maxCut);
  return sheet.grain === 'h' ? { w: a, h: c } : { w: c, h: a };
}

/** board lost to web trim on top of the press sheet's own waste, % of the web */
export const totalWastePct = (sheetWastePct: number, trimPct: number) => r1(100 - ((100 - sheetWastePct) * (100 - trimPct)) / 100);
