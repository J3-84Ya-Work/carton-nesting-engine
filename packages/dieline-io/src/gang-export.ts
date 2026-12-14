import type { Dieline, SegType } from 'carton-core';
import { SEG_COLOR } from 'carton-core';
import { linesToCf2 } from './cf2-export.ts';
import { type DxfLine, linesToDxf } from './dxf-export.ts';

export interface GangPlacement {
  /** index into `dielines` */
  index: number;
  x: number;
  y: number;
  rot: 0 | 90 | 180 | 270;
}

export interface GangLayout {
  placements: GangPlacement[];
  dielines: Dieline[];
  sheet: { w: number; h: number; name?: string };
  press: { gripper: number; sideLay: number };
}

/** map a blank-local point to sheet coordinates for a placement */
function place(px: number, py: number, x: number, y: number, rot: number, bb: { w: number; h: number }): [number, number] {
  if (rot === 90) return [x + bb.h - py, y + px];
  if (rot === 180) return [x + bb.w - px, y + bb.h - py];
  if (rot === 270) return [x + py, y + bb.w - px];
  return [x + px, y + py];
}

/** every placed carton's cut/crease lines, transformed into one sheet-space line list */
export function gangLines(g: GangLayout): DxfLine[] {
  const out: DxfLine[] = [];
  for (const p of g.placements) {
    const d = g.dielines[p.index];
    if (!d) continue;
    for (const s of d.segments) {
      if (s.type === 'text') continue;
      const [x1, y1] = place(s.x1, s.y1, p.x, p.y, p.rot, d.bbox);
      const [x2, y2] = place(s.x2, s.y2, p.x, p.y, p.rot, d.bbox);
      out.push({ x1, y1, x2, y2, type: s.type });
    }
  }
  return out;
}

/** whole gang sheet -> DXF R12 for the die-maker (sheet outline on a SHEET layer + every carton) */
export function gangToDxf(g: GangLayout): string {
  const lines = gangLines(g);
  const { w, h } = g.sheet;
  const border: DxfLine[] = ([
    [0, 0, w, 0],
    [w, 0, w, h],
    [w, h, 0, h],
    [0, h, 0, 0],
  ] as const).map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, type: 'bleed' as SegType }));
  return linesToDxf([...border, ...lines]);
}

/** whole gang sheet -> CF2 for the die-maker (cut/crease rules only, no sheet outline — it isn't a rule) */
export function gangToCf2(g: GangLayout, name = 'gang'): string {
  return linesToCf2(gangLines(g), g.sheet.w, g.sheet.h, name);
}

/** whole gang sheet -> standalone SVG (1 user unit = 1 mm), coloured cut/crease.
 * `jobBlock` (print/proof output) adds corner registration marks and a text line
 * under the sheet; both sit in the padding, never over a carton. */
export function gangToSvg(g: GangLayout, o: { padding?: number; stroke?: number; jobBlock?: string } = {}): string {
  const pad = o.padding ?? 15;
  const sw = o.stroke ?? 0.3;
  const { w, h } = g.sheet;
  const byType = new Map<SegType, string[]>();
  for (const l of gangLines(g)) {
    const arr = byType.get(l.type) ?? [];
    arr.push(`M${f(l.x1)},${f(l.y1)} L${f(l.x2)},${f(l.y2)}`);
    byType.set(l.type, arr);
  }
  const groups = [...byType.entries()].map(
    ([t, ds]) =>
      `<g id="${t}" inkscape:label="${t}" stroke="${SEG_COLOR[t]}" stroke-width="${sw}" fill="none">` +
      `<path d="${ds.join(' ')}"/></g>`,
  );
  const chrome =
    `<rect x="0" y="0" width="${f(w)}" height="${f(h)}" fill="none" stroke="#111" stroke-width="0.5"/>` +
    `<rect x="0" y="0" width="${f(w)}" height="${f(g.press.gripper)}" fill="#999" opacity="0.25"/>` +
    `<rect x="${f(g.press.sideLay)}" y="${f(g.press.gripper)}" width="${f(w - 2 * g.press.sideLay)}" ` +
    `height="${f(h - g.press.gripper - g.press.sideLay)}" fill="none" stroke="#999" stroke-width="0.4" stroke-dasharray="4 3"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
    `width="${f(w + 2 * pad)}mm" height="${f(h + 2 * pad)}mm" viewBox="${-pad} ${-pad} ${f(w + 2 * pad)} ${f(h + 2 * pad)}">` +
    `<rect x="${-pad}" y="${-pad}" width="${f(w + 2 * pad)}" height="${f(h + 2 * pad)}" fill="#fff"/>` +
    chrome +
    groups.join('') +
    (o.jobBlock != null ? proofMarks(w, h, pad, o.jobBlock) : '') +
    `</svg>`
  );
}

const f = (v: number) => (Math.round(v * 1000) / 1000).toString();

// job names come from user input and this SVG gets written into a print window
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function proofMarks(w: number, h: number, pad: number, text: string): string {
  const r = pad * 0.22;
  const mid = pad / 2;
  const crosses = (
    [
      [-mid, -mid],
      [w + mid, -mid],
      [-mid, h + mid],
      [w + mid, h + mid],
    ] as const
  )
    .map(
      ([x, y]) =>
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/><path d="M${f(x - 2 * r)},${f(y)} H${f(x + 2 * r)} M${f(x)},${f(y - 2 * r)} V${f(y + 2 * r)}"/>`,
    )
    .join('');
  return (
    `<g id="registration" stroke="#000" stroke-width="0.2" fill="none">${crosses}</g>` +
    `<text id="job-block" x="${f(w / 2)}" y="${f(h + mid + 1.5)}" font-size="4.5" text-anchor="middle" font-family="sans-serif" fill="#000">${esc(text)}</text>`
  );
}
