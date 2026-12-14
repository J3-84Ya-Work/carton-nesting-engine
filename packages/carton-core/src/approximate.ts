import type { CartonStyle, Dieline } from './types.ts';

/** coded styles whose lock geometry is a stand-in (see each style's own note) — fine for preview and
 * nesting, not to be cut without a die-maker check */
const APPROXIMATE: ReadonlySet<CartonStyle> = new Set(['AUTOBOTTOM', 'CRASHLOCK', 'HINGEDMAILER']);

/** true when this dieline's lock flaps are approximations (coded style, or a template `lock` flap) */
export function isApproximate(d: Dieline): boolean {
  return APPROXIMATE.has(d.style) || d.segments.some((s) => s.layer === 'lock');
}
