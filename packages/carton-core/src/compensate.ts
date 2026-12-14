import type { Board, BuildInput, CartonStyle, DimBasis, Dieline, Mm, Product, StyleOpts } from './types.ts';
import { round3 } from './units.ts';

type Triple = readonly [number, number, number];

/**
 * Wall thicknesses to remove from an OUTSIDE dimension to get the inside one, per [L, W, D].
 * A closed box has two walls on every axis; open styles lose a wall on the open axis.
 */
const OUTSIDE_DEDUCT: Partial<Record<CartonStyle, Triple>> = {
  SLEEVE: [2, 2, 0],
  TRAY: [2, 2, 1],
  CRASHLOCK: [2, 2, 1],
  HSC: [2, 2, 1],
};
const DEFAULT_DEDUCT: Triple = [2, 2, 2];

/**
 * Score-to-score panel allowance per [L, W, D], in multiples of (mult * caliper):
 * a panel between two creases is inside dim + allowance, because the board wraps around the fold.
 * ponytail: one table for every style — per-style or per-flute overrides once calibrated against
 * real exports (Pacdora / die-maker files).
 */
const PANEL_ALLOW: Triple = [1, 1, 0];
/**
 * Slotted boxes fold at the middle of the board, so a closed end costs half a thickness on each side:
 * a closed RSC/FOL needs +1 caliper on D too (both ends), a half-slotted one +0.5 (one end).
 */
const STYLE_ALLOW: Partial<Record<CartonStyle, Triple>> = {
  RSC: [1, 1, 1],
  FOL: [1, 1, 1],
  OSC: [1, 1, 1],
  CSSC: [1, 1, 1],
  HSC: [1, 1, 0.5],
};

/** styles that exist only as the shop's reference drawing: typed sizes are panel sizes whatever the board */
export const REFERENCE_ONLY: ReadonlySet<CartonStyle> = new Set(['F0215', 'F0300', 'F0409', 'F0422', 'F0427', 'F0439', 'F0840']);

/** corrugated board drawn from a reference export: the typed L x W x D are the panel sizes (no thickness maths) */
export const isManufacture = (d: { style: CartonStyle; board: Board; opts?: Partial<StyleOpts> }): boolean =>
  d.board.material === 'corrugated' && (REFERENCE_ONLY.has(d.style) || d.opts?.proportions === 'reference');

export interface Compensated {
  /** what the style builder should draw with */
  input: BuildInput;
  thickness: NonNullable<Dieline['meta']['thickness']> | undefined;
}

/**
 * Resolve typed dims → inside dims → flat panel dims. Applied once at the entry points
 * (buildDieline / buildFromTemplate), so every style gets thickness without knowing about it.
 * Paperboard + inside dims + no explicit multiplier returns the input untouched.
 */
export function compensate(input: BuildInput): Compensated {
  const { board, style } = input;
  // reference corrugated styles take manufacture dimensions: the typed sizes ARE the panel sizes
  const manufacture = isManufacture(input);
  const basis: DimBasis = manufacture ? 'inside' : (input.dimBasis ?? 'inside');
  const mult = manufacture ? 0 : (input.opts?.foldAllowanceCaliperMult ?? (board.material === 'corrugated' ? 1 : 0));
  const t = board.caliper;
  const allowance = mult * t;
  if (basis === 'inside' && allowance === 0) return { input, thickness: undefined };

  const { L, W, D } = input.product;
  const [dl, dw, dd] = OUTSIDE_DEDUCT[style] ?? DEFAULT_DEDUCT;
  const inside: Product =
    basis === 'inside' ? { L, W, D } : { L: L - dl * t, W: W - dw * t, D: D - dd * t };
  // only dims the caller actually gave (templates may omit W) can be "too small"
  if ((L > 0 && inside.L <= 0) || (W > 0 && inside.W <= 0) || (D > 0 && inside.D <= 0)) {
    throw new Error('outside dims too small for this board thickness');
  }
  const [al, aw, ad] = STYLE_ALLOW[style] ?? PANEL_ALLOW;
  const panel: Product = {
    L: round3(inside.L + al * allowance),
    W: round3(inside.W + aw * allowance),
    D: round3(inside.D + ad * allowance),
  };
  const r = (n: Mm): Mm => round3(n);
  return {
    input: { ...input, product: panel },
    thickness: {
      basis,
      caliper: t,
      allowance: r(allowance),
      inside: { L: r(inside.L), W: r(inside.W), D: r(inside.D) },
      panel,
    },
  };
}

/** re-stamp a dieline drawn from compensated dims so it reports the inside product + the thickness record */
export function stampThickness(d: Dieline, c: Compensated, board: BuildInput['board']): Dieline {
  if (!c.thickness) return d;
  return { ...d, product: c.thickness.inside, board, meta: { ...d.meta, thickness: c.thickness } };
}

/** the carton's outside L x W x D: inside plus the walls on each axis (see OUTSIDE_DEDUCT) */
export function outsideDims(style: CartonStyle, inside: Product, caliper: Mm): Product {
  const [dl, dw, dd] = OUTSIDE_DEDUCT[style] ?? DEFAULT_DEDUCT;
  const r = (n: Mm): Mm => round3(n);
  return { L: r(inside.L + dl * caliper), W: r(inside.W + dw * caliper), D: r(inside.D + dd * caliper) };
}

/** both measures of a built carton, for display; null when the dieline has no real L x W x D (exact imports) */
export function boxDims(d: Dieline): { inside: Product; outside: Product; caliper: Mm } | null {
  // manufacture dimensions are panel sizes: the inside size would need the board's fold rules, which the file doesn't give
  if (isManufacture(d)) return null;
  const inside = d.meta.thickness?.inside ?? d.product;
  if (!(inside.L > 0 && inside.W > 0 && inside.D > 0)) return null;
  return { inside, outside: outsideDims(d.style, inside, d.board.caliper), caliper: d.board.caliper };
}
