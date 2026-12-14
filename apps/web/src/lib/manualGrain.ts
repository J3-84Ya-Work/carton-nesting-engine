export type Rot = 0 | 90 | 180 | 270;
/** which way a blank's board grain / flutes run on the blank itself ('none' = the outline has no rule) */
export type GrainAxis = 'w' | 'h' | 'none';

/**
 * The turns a blank may take on the sheet. A grain-locked blank with a known axis keeps its grain along the
 * sheet's grain (0/180 when it already matches, else 90/270 — the same rule the auto solver uses); an unlocked
 * one, or one whose outline has no grain rule, may sit any way.
 */
export function allowedRots(axis: GrainAxis, locked: boolean, sheetGrain: 'w' | 'h'): Rot[] {
  if (!locked || axis === 'none') return [0, 90, 180, 270];
  return axis === sheetGrain ? [0, 180] : [90, 270];
}

/** does this blank, turned by `rot`, have its grain along the sheet's grain? (no rule counts as yes) */
export function grainAlongSheet(axis: GrainAxis, rot: Rot, sheetGrain: 'w' | 'h'): boolean {
  if (axis === 'none') return true;
  const placed = rot % 180 === 0 ? axis : axis === 'w' ? 'h' : 'w';
  return placed === sheetGrain;
}
