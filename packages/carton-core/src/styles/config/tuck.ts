/**
 * Default proportions for straight/reverse tuck-end cartons. Shop starting values.
 * Every number here is a knob — override per press / per customer die standard.
 * ponytail: numbers are approximate industry defaults; validate against a real die drawing.
 */
export const tuckConfig = {
  glueFlap: { min: 10, max: 18, factorW: 0.5, chamfer: 6 },
  /** friction tuck; no locking shoulder cut in v1 */
  tuck: { factorW: 0.7, clearance: 3, reliefSide: 1.5, chamfer: 4 },
  dustFlap: { clearance: 3, gap: 3, chamfer: 6 },
  thumbNotch: { widthFactorL: 0.3, widthMax: 40, depth: 12, taperFactor: 0.4 },
  /** retail peg / hang hole punched in the lid panel */
  hangHole: {
    diaFactorW: 0.5,
    diaMax: 28,
    diaMin: 10,
    /** hole centre = this fraction of the lid depth from the body edge */
    offsetFactor: 0.5,
    /** euro slot below the round hole */
    slot: { width: 6, depth: 12 },
  },
} as const;

export type TuckConfig = typeof tuckConfig;

/**
 * Tuck-end proportions measured from 10 reference exports in the shop's own library
 * (L 50–121, W 21–65 mm); every one agrees: panels L, W, L, W − 0.5; body D + 0.5; lid = W; the
 * tongue steps with L. Flap corner shapes and lock notches are still ours.
 * ponytail: step thresholds sit between the nearest samples (L 55/60 and 65/120) and sizes outside
 * the sampled range are extrapolated — add samples to calibration/ to tighten them.
 */
export const REFERENCE_TUCK = {
  glue: (W: number) => (W >= 60 ? 16 : 13),
  tongue: (L: number) => (L >= 100 ? 14.25 : L >= 60 ? 12.25 : 10.25),
  /** the last body panel runs this much short of W so the glue seam closes flush */
  lastPanelTrim: 0.5,
  /** body creases sit this much further apart than D */
  bodyExtra: 0.5,
} as const;
