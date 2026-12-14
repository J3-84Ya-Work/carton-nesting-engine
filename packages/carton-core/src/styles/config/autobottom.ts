/**
 * Default proportions for auto-bottom (crash-lock) cartons.
 * ponytail: v1 bottom is an APPROXIMATE crash-lock — trapezoid flaps with 45 deg
 * diagonals + a centred glue lap on the side flaps. No true hook/interlock geometry.
 * Correct enough for bounding box + preview + nesting (Phase 1-4); the die-maker
 * file in Phase 5 must be validated against a real auto-bottom die. See PLAN.md §9.
 */
export const autoBottomConfig = {
  glueFlap: { min: 10, max: 18, factorW: 0.5, chamfer: 6 },
  bottom: {
    /** length-panel flap depth = factorL * L (must clear W/2 to close) */
    factorL: 0.55,
    /** extra reach so opposing flaps overlap */
    hookDepth: 12,
    diagAngleDeg: 45,
    /** rectangular glue lap on the side-panel flaps */
    glueLapDepth: 14,
    glueLapWidthFactor: 0.4,
  },
} as const;

export type AutoBottomConfig = typeof autoBottomConfig;
