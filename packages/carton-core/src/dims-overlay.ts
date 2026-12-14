import { boxDims } from './compensate.ts';
import type { Dieline, Mm } from './types.ts';
import { clamp, FLUTE_PITCH, round3 } from './units.ts';

/** one colour per measure, used by the 2D overlay, the 3D wireframes and the UI chips */
export const DIM_COLOR = { inside: '#ea580c', outside: '#7c3aed' } as const;

export interface Overlay {
  /** SVG groups to append to the dieline */
  svg: string;
  /** mm of extra room needed below the artwork for the legend */
  extraBottom: Mm;
}

const f = (n: number): string => String(round3(n));
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BARK = '#8a5a24';
const KRAFT = '#d9b98a';

function panelBox(d: Dieline, id: string): { x0: Mm; x1: Mm; y0: Mm; y1: Mm } | null {
  const p = d.foldModel?.panels.find((q) => q.id === id);
  if (!p) return null;
  const xs = p.poly.map((q) => q[0]);
  const ys = p.poly.map((q) => q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** horizontal dimension line with end ticks; label above (`above`) or below the line */
function hDim(x1: Mm, x2: Mm, y: Mm, color: string, label: string, fs: Mm, above: boolean): string {
  const t = fs * 0.35;
  return (
    `<path d="M${f(x1)},${f(y)} H${f(x2)} M${f(x1)},${f(y - t)} V${f(y + t)} M${f(x2)},${f(y - t)} V${f(y + t)}" ` +
    `stroke="${color}" stroke-width="0.4" fill="none"/>` +
    `<text x="${f((x1 + x2) / 2)}" y="${f(above ? y - fs * 0.35 : y + fs * 1.05)}" font-size="${f(fs)}" fill="${color}" ` +
    `text-anchor="middle" font-family="sans-serif" font-weight="bold">${esc(label)}</text>`
  );
}

/** vertical dimension line; label rotated, to the left of the line */
function vDim(x: Mm, y1: Mm, y2: Mm, color: string, label: string, fs: Mm): string {
  const t = fs * 0.35;
  const cy = (y1 + y2) / 2;
  const lx = x - fs * 0.35;
  return (
    `<path d="M${f(x)},${f(y1)} V${f(y2)} M${f(x - t)},${f(y1)} H${f(x + t)} M${f(x - t)},${f(y2)} H${f(x + t)}" ` +
    `stroke="${color}" stroke-width="0.4" fill="none"/>` +
    `<text transform="translate(${f(lx)},${f(cy)}) rotate(-90)" font-size="${f(fs)}" fill="${color}" ` +
    `text-anchor="middle" font-family="sans-serif" font-weight="bold">${esc(label)}</text>`
  );
}

/**
 * Cross-section of the board at its true thickness: liners + flute wave(s), or a solid bar for paperboard.
 * The flute shape is illustrative (a sine at the flute's real wavelength); the thickness is exact.
 */
function profile(x: Mm, y: Mm, len: Mm, t: Mm, pitches: Mm[]): string {
  if (!pitches.length) {
    return `<rect x="${f(x)}" y="${f(y)}" width="${f(len)}" height="${f(t)}" fill="${KRAFT}" stroke="${BARK}" stroke-width="0.12"/>`;
  }
  const liners = pitches.length + 1;
  const lt = Math.min(clamp(0.1 * t, 0.2, 0.45), t / (liners * 3));
  const hb = (t - liners * lt) / pitches.length;
  const out: string[] = [];
  for (let i = 0; i < liners; i++) {
    out.push(
      `<rect x="${f(x)}" y="${f(y + i * (lt + hb))}" width="${f(len)}" height="${f(lt)}" fill="${KRAFT}" stroke="${BARK}" stroke-width="0.1"/>`,
    );
  }
  pitches.forEach((p, k) => {
    const top = y + lt + k * (lt + hb);
    const mid = top + hb / 2;
    const n = Math.max(8, Math.round((len / p) * 12));
    const pts: string[] = [];
    for (let i = 0; i <= n; i++) {
      const px = x + (len * i) / n;
      pts.push(`${i ? 'L' : 'M'}${f(px)},${f(mid - (hb / 2) * Math.cos(((px - x) / p) * 2 * Math.PI))}`);
    }
    out.push(`<path d="${pts.join(' ')}" stroke="${BARK}" stroke-width="${f(Math.max(0.15, lt * 0.8))}" fill="none"/>`);
  });
  return out.join('');
}

/**
 * "Both measures at once": inside (orange) and outside (violet) L / W / D drawn as dimension lines on the
 * panels, a colour legend with the numbers, and the board cross-section at true thickness.
 * Returns null for dielines with no real L x W x D (exact imports).
 */
export function boxDimsOverlay(
  d: Dieline,
  bb: { minX: Mm; maxX: Mm; minY: Mm; maxY: Mm },
  legendTop: Mm,
): Overlay | null {
  const dims = boxDims(d);
  if (!dims) return null;
  const { inside: i, outside: o, caliper: t } = dims;
  const parts: string[] = [];

  const back = panelBox(d, 'back');
  const side = panelBox(d, 'side-r');
  if (back) {
    const pw = back.x1 - back.x0;
    const ph = back.y1 - back.y0;
    const fs = clamp(Math.min(pw, ph) / 14, 2.2, 6);
    const cx = (back.x0 + back.x1) / 2;
    const cy = (back.y0 + back.y1) / 2;
    const gap = fs * 1.4;
    parts.push(hDim(cx - i.L / 2, cx + i.L / 2, cy - gap / 2, DIM_COLOR.inside, `L ${i.L}`, fs, true));
    parts.push(hDim(cx - o.L / 2, cx + o.L / 2, cy + gap / 2, DIM_COLOR.outside, `L ${o.L}`, fs, false));
    const xa = back.x0 + Math.max(fs * 2.2, pw * 0.08);
    const xb = xa + fs * 2.6;
    parts.push(vDim(xa, cy - i.D / 2, cy + i.D / 2, DIM_COLOR.inside, `D ${i.D}`, fs));
    parts.push(vDim(xb, cy - o.D / 2, cy + o.D / 2, DIM_COLOR.outside, `D ${o.D}`, fs));
  }
  if (side) {
    const pw = side.x1 - side.x0;
    const ph = side.y1 - side.y0;
    const fs = clamp(Math.min(pw, ph) / 14, 2.2, 6);
    const cx = (side.x0 + side.x1) / 2;
    const cy = (side.y0 + side.y1) / 2;
    const gap = fs * 1.4;
    parts.push(hDim(cx - i.W / 2, cx + i.W / 2, cy - gap / 2, DIM_COLOR.inside, `W ${i.W}`, fs, true));
    parts.push(hDim(cx - o.W / 2, cx + o.W / 2, cy + gap / 2, DIM_COLOR.outside, `W ${o.W}`, fs, false));
  }

  // legend + true-thickness board profile, below the artwork
  const w = bb.maxX - bb.minX;
  const lf = clamp(w / 70, 2.6, 4.5);
  const row = lf * 1.8;
  const x0 = bb.minX;
  const y1 = legendTop + lf;
  const sw = (y: Mm, color: string): string =>
    `<path d="M${f(x0)},${f(y - lf * 0.35)} H${f(x0 + 8)}" stroke="${color}" stroke-width="${f(lf * 0.3)}"/>`;
  const txt = (y: Mm, color: string, s: string): string =>
    `<text x="${f(x0 + 11)}" y="${f(y)}" font-size="${f(lf)}" fill="${color}" font-family="sans-serif" font-weight="bold">${esc(s)}</text>`;
  const trip = (p: { L: Mm; W: Mm; D: Mm }): string => `L ${p.L} × W ${p.W} × D ${p.D} mm`;
  parts.push(sw(y1, DIM_COLOR.inside), txt(y1, DIM_COLOR.inside, `Inside   ${trip(i)}`));
  parts.push(sw(y1 + row, DIM_COLOR.outside), txt(y1 + row, DIM_COLOR.outside, `Outside  ${trip(o)}`));

  const py = y1 + 2 * row;
  const len = Math.min(40, Math.max(12, w * 0.2));
  const pitches = d.board.material === 'corrugated' && d.board.flute ? FLUTE_PITCH[d.board.flute] : [];
  parts.push(profile(x0, py, len, t, pitches));
  const kind = pitches.length === 2 ? 'double wall' : pitches.length === 1 ? 'single wall' : 'paperboard';
  const flute = d.board.flute ? ` ${d.board.flute} flute` : '';
  parts.push(
    `<text x="${f(x0 + len + 3)}" y="${f(py + Math.max(t, lf) / 2 + lf * 0.3)}" font-size="${f(lf)}" fill="${BARK}" ` +
      `font-family="sans-serif">${esc(`Caliper ${round3(t)} mm · ${kind}${flute} · cross-section to scale`)}</text>`,
  );

  const extraBottom = lf + 2 * row + Math.max(t, lf) + 4;
  return { svg: `<g id="box-dimensions" inkscape:label="box-dimensions">${parts.join('')}</g>`, extraBottom };
}
