import type { BoardGrade, Flute, Mm } from './types.ts';

/**
 * Rough grade bulk (cm3/g). caliper_mm ~= gsm * bulk / 1000.
 * These are shop starting points — override with a measured caliper and
 * calibrate per stock. Do not treat as exact.
 */
const BULK: Record<BoardGrade, number> = {
  FBB: 1.3,
  SBS: 1.15,
  CCNB: 1.45,
  kraft: 1.5,
};

export function caliperFromGsm(gsm: number, grade: BoardGrade = 'FBB'): Mm {
  return round3((gsm * BULK[grade]) / 1000);
}

export function gsmFromCaliper(caliper: Mm, grade: BoardGrade = 'FBB'): number {
  return Math.round((caliper * 1000) / BULK[grade]);
}

/**
 * Typical corrugated caliper (mm) per flute — shop starting points, not exact.
 * Real board varies by mill and liner weight: type a measured caliper to override.
 */
export const FLUTE_CALIPER: Record<Flute, Mm> = { F: 0.8, E: 1.5, B: 3.0, C: 4.0, A: 4.8, EB: 4.5, BC: 7.0 };

/** flute wavelength (mm) per fluting layer: one entry = single wall, two = double wall (top layer first) */
export const FLUTE_PITCH: Record<Flute, Mm[]> = {
  F: [2.4], E: [3.5], B: [6.5], C: [8], A: [8.5], EB: [3.5, 6.5], BC: [6.5, 8],
};

export const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, n));

export const IN_TO_MM = 25.4;
export const PT_TO_MM = 25.4 / 72;
