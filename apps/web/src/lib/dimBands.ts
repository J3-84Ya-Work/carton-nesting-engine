import type { Dieline, FoldPanel } from 'carton-core';

export const round1 = (n: number) => Math.round(n * 10) / 10;

interface Bbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function polyBbox(poly: [number, number][]): Bbox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

function findPanel(panels: FoldPanel[], ids: string[]): FoldPanel | undefined {
  for (const id of ids) {
    const p = panels.find((x) => x.id === id);
    if (p) return p;
  }
  return undefined;
}

export interface DimBands {
  /** the L-wide body panel ('front'/'back') — bbox width == product.L, height == product.D */
  l: Bbox;
  /** the W-wide body panel ('side-l'/'side-r') — bbox width == product.W, height == product.D */
  w: Bbox;
  /** the open/close flap ('lid-t'/'lid-b'), when this style has one */
  flap: Bbox | null;
}

/**
 * Which physical edge of the flat blank is L, W, H(D) and the open flap —
 * read off the shared tube fold model's standard panel ids (see
 * packages/carton-core/src/styles/fold.ts `tubeFoldModel`: every tuck-family
 * style — RTE/STE/AUTOBOTTOM/SEALEND/SLEEVE/FIVEPANEL/GABLE/PILLOW — builds
 * its body from 'front'/'back' (L-wide) + 'side-l'/'side-r' (W-wide) panels,
 * plus 'lid-t'/'lid-b' flap panels when the style has a real open flap.
 * Not a per-style formula, so it doesn't need updating as styles change.
 * Returns null for styles with their own custom fold model (mailer/rett/tray/
 * hingedmailer) or exact/traced imports — callers should fall back to plain
 * text rather than guess.
 */
export function dimBands(dieline: Dieline): DimBands | null {
  const panels = dieline.foldModel?.panels;
  if (!panels) return null;
  const lp = findPanel(panels, ['front', 'back']);
  const wp = findPanel(panels, ['side-r', 'side-l']);
  if (!lp || !wp) return null;
  const flapPanel = findPanel(panels, ['lid-t', 'lid-b']);
  return { l: polyBbox(lp.poly), w: polyBbox(wp.poly), flap: flapPanel ? polyBbox(flapPanel.poly) : null };
}
