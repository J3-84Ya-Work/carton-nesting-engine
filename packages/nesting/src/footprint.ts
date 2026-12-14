import type { Dieline } from 'carton-core';
import type { Footprint, FootprintOpts } from './types.ts';

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Cut-line footprint of a blank (bbox only) plus the grain constraint. Bleed is
 * NOT added to the footprint — adjacent blanks share bleed in the knife gap, so
 * spacing between blanks is the knife gap alone, not `2·bleed + gap`.
 *
 * Grain rule (folding carton): grain runs along the carton height (the blank's
 * `h` axis), i.e. parallel to the vertical body scores — gives the panel walls
 * stack strength and lets the wrap curve with the grain. Override per converter
 * / board with `grainAxis`. Corrugated: the board's own `fluteDir` (flutes run along that blank axis) wins
 * over the style's rule; a footprint-level `grainAxis` still wins over both.
 */
export function blankFootprint(d: Dieline, o: FootprintOpts = {}): Footprint {
  const bleed = o.bleed ?? d.opts.bleed;
  const ruled = d.scoresAxis === 'none' ? 'none' : d.scoresAxis === 'vertical' ? 'h' : 'w';
  const grainAxis = o.grainAxis ?? (d.board.material === 'corrugated' ? d.board.fluteDir : undefined) ?? ruled;
  return {
    w: r2(d.bbox.w),
    h: r2(d.bbox.h),
    grainAxis,
    bleed,
    source: d.style,
  };
}
