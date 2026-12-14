import type { CartonStyle, Dieline, Mm } from 'carton-core';

/** press machine limits / no-print margins */
export interface Press {
  name: string;
  process: 'offset' | 'digital';
  /** leading-edge margin, no print */
  gripper: Mm;
  /** side + tail margin */
  sideLay: Mm;
}

/** a press sheet. `grain` = board machine direction runs along the sheet's width or height. */
export interface Sheet {
  name?: string;
  w: Mm;
  h: Mm;
  grain: 'w' | 'h';
}

export interface FootprintOpts {
  /** override the dieline's bleed */
  bleed?: Mm;
  /** override grain constraint; 'none' = blank may sit any way */
  grainAxis?: 'w' | 'h' | 'none';
}

export interface Footprint {
  w: Mm;
  h: Mm;
  /** which footprint axis the board grain should run along */
  grainAxis: 'w' | 'h' | 'none';
  bleed: Mm;
  source: CartonStyle;
}

export interface ImposeOpts {
  /** stripping gap between blanks (knife-to-knife). Default 8 mm. */
  knifeGap?: Mm;
  /** consider a 90° rotation (still subject to grain). Default true. */
  allowRotate?: boolean;
  footprint?: FootprintOpts;
}

export interface ImposeResult {
  rotation: 0 | 90;
  cols: number;
  rows: number;
  ups: number;
  blank: { w: Mm; h: Mm };
  used: { w: Mm; h: Mm };
  printable: { w: Mm; h: Mm };
  /** ups·blankArea / sheetArea, % */
  utilisationPct: number;
  wastePct: number;
  grainOk: boolean;
  sheetsFor(qty: number): number;
}

export interface GangItem {
  dieline: Dieline;
  /** how many ups of this SKU to place on the sheet */
  ups: number;
  /** keep grain aligned to the sheet (no free 90° rotate). Default true. */
  grainLock?: boolean;
  footprint?: FootprintOpts;
  label?: string;
}

export interface Placement {
  index: number;
  label: string;
  /** top-left in sheet coordinates (mm) */
  x: Mm;
  y: Mm;
  w: Mm;
  h: Mm;
  rot: 0 | 90 | 180 | 270;
}

export interface GangResult {
  placements: Placement[];
  unplaced: { index: number; label: string; count: number }[];
  sheet: Sheet;
  printable: { w: Mm; h: Mm };
  /** bottom-most placed edge in sheet coords */
  usedH: Mm;
  upsPlaced: number[];
  utilisationPct: number;
  wastePct: number;
}
