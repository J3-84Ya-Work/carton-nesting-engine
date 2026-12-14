/**
 * FEFCO 0201 as drawn in the shop's reference export (Pacdora, 434 × 214 × 278 mm → 1340 × 494 mm blank).
 * The typed L, W, D are MANUFACTURE dimensions: no board thickness is added to any panel.
 * What the reference does (every number is editable per job in the Dieline tab):
 *   - glue tab 45 mm, its far corners cut at 15°
 *   - panels L, W, L, W − 1 (the last short panel runs 1 mm short so the seam closes flush)
 *   - every flap stops 3 mm short of its panel edge, so slots are 6 mm wide with a round 3 mm bottom
 *   - long (L) panels fold their flaps 2 mm outside the body end, so those panels are 2 mm taller each
 *     end and the short panels end where the slots end (D − 4)
 *   - flaps are W/2 + slot inset − fold offset deep (108 on the long panels, 110 on the short ones)
 * ponytail: the board's flute and thickness were not recorded with the export, so none of these is tied to
 * caliper. If your die shop scales the 2 mm offset or the 3 mm slot with the flute, send exports on two flutes.
 */
export const REFERENCE_SLOTTED = {
  glueTab: 45,
  /** glue tab corner cut, degrees */
  glueChamfer: 15,
  slotInset: 3,
  foldOffset: 2,
  panelTrim: 1,
} as const;
