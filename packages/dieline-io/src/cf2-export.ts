import type { Dieline, SegType } from 'carton-core';

/** CF2 rule type per segment type. ponytail: the common 1=cut / 2=crease / 3=perf
 * mapping — die shops differ (PLAN §9), so confirm against the target shop's CAD
 * and change only this table. Bleed/text are non-physical and never written. */
export const CF2_TYPE: Partial<Record<SegType, number>> = { cut: 1, crease: 2, perf: 3, 'score-half': 4 };
/** rule thickness in points — 2pt is the standard folding-carton rule */
const POINTAGE = 2;

export interface Cf2Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: SegType;
}

/** typed lines (mm, Y-down) inside a `w` x `h` area -> CF2 ASCII, millimetres, Y-up like CAD */
export function linesToCf2(lines: Cf2Line[], w: number, h: number, name = 'carton'): string {
  const n = (v: number) => (Math.round(v * 10000) / 10000).toFixed(4);
  const job = name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 32) || 'carton';
  const out = ['$BOF', 'V2', 'ORDER', 'END', `MAIN,${job}`, 'UM', `LL,${n(0)},${n(0)}`, `UR,${n(w)},${n(h)}`, 'SCALE,1,1'];
  for (const s of lines) {
    const t = CF2_TYPE[s.type];
    if (t == null) continue;
    out.push(`L,${POINTAGE},${t},0,${n(s.x1)},${n(h - s.y1)},${n(s.x2)},${n(h - s.y2)},0,0`);
  }
  out.push('END', '$EOF');
  return `${out.join('\r\n')}\r\n`;
}

/** Dieline -> CF2 (Common File Format v2) */
export function toCf2(d: Dieline, name = 'carton'): string {
  return linesToCf2(d.segments, d.bbox.w, d.bbox.h, name);
}
