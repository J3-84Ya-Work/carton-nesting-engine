import { boxDimsOverlay } from './dims-overlay.ts';
import { bboxOf } from './geometry.ts';
import type { Dieline, Segment, SegType } from './types.ts';

/** standard folding-carton dieline colours */
const COLOR: Record<SegType, string> = {
  cut: '#ff0000',
  crease: '#0000ff',
  perf: '#00a000',
  bleed: '#00a0a0',
  'score-half': '#a000a0',
  text: '#333333',
};

export interface SvgOpts {
  /** mm of whitespace around the blank */
  padding?: number;
  showLabels?: boolean;
  /** print the real box size (or, failing that, the flat blank size) below the
   * artwork — independent of showLabels, on by default, so a downloaded cut
   * file (which turns showLabels off) still tells whoever opens it the actual
   * size without needing this app open. */
  showDimensions?: boolean;
  /** stroke width in mm */
  stroke?: number;
  /** draw inside (orange) and outside (violet) L/W/D dimension lines, a legend and the true-thickness board
   * cross-section. Screen view only — off by default so exported cut files stay clean. */
  showBoxDims?: boolean;
  /** trusted SVG markup drawn between the paper and the die lines (e.g. placed artwork), in blank mm */
  underlay?: string;
  /** a second dieline (e.g. the same box on another board) drawn as a dashed outline on top, aligned at the
   * top-left corner of this one, so the thickness difference shows as the gap between the two outlines */
  ghost?: { segments: Segment[]; color: string };
  /** faint flute lines across the blank (lines run along `axis`: 'h' = up/down) plus a one-line note above it.
   * Screen view only — off by default so exported cut files stay clean. `pitch` = flute wavelength, mm. */
  flutes?: { axis: 'w' | 'h'; pitch: number };
}

/** "Box size: L × W × H mm (in in)" when the dieline knows its real assembled
 * size, else the flat blank's own width × height (all an exact/verbatim
 * import — one with no parametric product dims — can honestly claim). */
function dimensionLabel(d: Dieline): string {
  const { L, W, D } = d.product;
  const mm = (n: number) => Math.round(n * 100) / 100;
  const inch = (n: number) => Math.round((n / 25.4) * 1000) / 1000;
  if (L > 0 && W > 0 && D > 0) {
    return `Box size: L ${mm(L)} × W ${mm(W)} × H ${mm(D)} mm  (${inch(L)} × ${inch(W)} × ${inch(D)} in)`;
  }
  return `Blank size: ${mm(d.bbox.w)} × ${mm(d.bbox.h)} mm  (${inch(d.bbox.w)} × ${inch(d.bbox.h)} in)`;
}

/** where the flute lines go: over the folding panels when the style knows them (a kit leaves gaps), else the whole blank */
function fluteArea(d: Dieline, own: { minX: number; minY: number; maxX: number; maxY: number }): string {
  const panels = d.foldModel?.panels ?? [];
  if (!panels.length) {
    return `<rect x="${f(own.minX)}" y="${f(own.minY)}" width="${f(own.maxX - own.minX)}" height="${f(own.maxY - own.minY)}" fill="url(#flute-tile)"/>`;
  }
  const path = panels.map((p) => `M${p.poly.map(([x, y]) => `${f(x)},${f(y)}`).join(' L')}Z`).join('');
  return `<path d="${path}" fill="url(#flute-tile)"/>`;
}

/** Dieline -> standalone SVG string. 1 SVG user unit = 1 mm. Groups per segment type = export layers. */
export function renderSvg(d: Dieline, o: SvgOpts = {}): string {
  const pad = o.padding ?? 10;
  const sw = o.stroke ?? 0.25;
  const showDims = o.showDimensions ?? true;
  // the dimension callout sits below the artwork — make sure there's room for it
  // even when a caller asks for tight padding elsewhere
  const padBottom = showDims ? Math.max(pad, 8) : pad;
  const own = bboxOf(d.segments);
  let bb = own;
  let ghostSvg = '';
  if (o.ghost) {
    const g = bboxOf(o.ghost.segments);
    const [dx, dy] = [own.minX - g.minX, own.minY - g.minY];
    const paths = o.ghost.segments
      .filter((s) => s.type !== 'text' && s.type !== 'bleed')
      .map((s) => `M${f(s.x1 + dx)},${f(s.y1 + dy)} L${f(s.x2 + dx)},${f(s.y2 + dy)}`);
    ghostSvg =
      `<g id="compare" stroke="${o.ghost.color}" stroke-width="${sw * 2}" stroke-dasharray="${sw * 6} ${sw * 4}" fill="none">` +
      `<path d="${paths.join(' ')}"/></g>`;
    bb = { ...own, maxX: Math.max(own.maxX, g.maxX + dx), maxY: Math.max(own.maxY, g.maxY + dy) };
  }
  const minX = bb.minX - pad;
  const minY = bb.minY - pad;
  const w = bb.maxX - bb.minX + 2 * pad;
  const overlay = o.showBoxDims ? boxDimsOverlay(d, bb, bb.maxY + padBottom + 1) : null;
  const h = bb.maxY - bb.minY + pad + padBottom + (overlay?.extraBottom ?? 0);

  const byType = new Map<SegType, string[]>();
  for (const s of d.segments) {
    const arr = byType.get(s.type) ?? [];
    arr.push(`M${f(s.x1)},${f(s.y1)} L${f(s.x2)},${f(s.y2)}`);
    byType.set(s.type, arr);
  }

  const groups: string[] = [];
  if (o.flutes) {
    const { axis, pitch } = o.flutes;
    const tick = axis === 'h' ? `M${f(pitch / 2)},0 L${f(pitch / 2)},${f(pitch)}` : `M0,${f(pitch / 2)} L${f(pitch)},${f(pitch / 2)}`;
    groups.push(
      `<defs><pattern id="flute-tile" width="${f(pitch)}" height="${f(pitch)}" patternUnits="userSpaceOnUse">` +
        `<path d="${tick}" stroke="#a07a3c" stroke-width="${f(Math.max(0.15, pitch * 0.2))}"/></pattern></defs>` +
        `<g id="flutes" opacity="0.2">${fluteArea(d, own)}</g>` +
        `<text x="${f(own.minX)}" y="${f(own.minY - 3)}" font-size="4.5" fill="#7a5a24" font-family="sans-serif">` +
        `${axis === 'h' ? '↕ flutes run up–down' : '↔ flutes run left–right'}</text>`,
    );
  }
  for (const [type, paths] of byType) {
    groups.push(
      `<g id="${type}" inkscape:label="${type}" stroke="${COLOR[type]}" stroke-width="${sw}" fill="none">` +
        `<path d="${paths.join(' ')}"/></g>`,
    );
  }

  if (o.showLabels && d.labels.length) {
    const t = d.labels
      .map(
        (l) =>
          `<text x="${f(l.x)}" y="${f(l.y)}" font-size="${l.size ?? 4}" fill="${COLOR.text}" ` +
          `text-anchor="${l.anchor ?? 'start'}" font-family="sans-serif">${esc(l.text)}</text>`,
      )
      .join('');
    groups.push(`<g id="labels" inkscape:label="labels">${t}</g>`);
  }

  if (showDims) {
    const cx = (bb.minX + bb.maxX) / 2;
    const y = bb.maxY + padBottom - 3;
    groups.push(
      `<g id="dimensions" inkscape:label="dimensions">` +
        `<text x="${f(cx)}" y="${f(y)}" font-size="5" fill="${COLOR.text}" text-anchor="middle" ` +
        `font-family="sans-serif" font-weight="bold">${esc(dimensionLabel(d))}</text></g>`,
    );
  }

  groups.push(ghostSvg);
  if (overlay) groups.push(overlay.svg);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ` +
    `width="${f(w)}mm" height="${f(h)}mm" viewBox="${f(minX)} ${f(minY)} ${f(w)} ${f(h)}">` +
    `<rect x="${f(minX)}" y="${f(minY)}" width="${f(w)}" height="${f(h)}" fill="#ffffff"/>` +
    (o.underlay ?? '') +
    groups.join('') +
    `</svg>`
  );
}

/** render a bare list of classified segments (e.g. an imported source dieline) */
export function renderSegments(
  segs: { x1: number; y1: number; x2: number; y2: number; kind: 'cut' | 'crease' | 'perf' }[],
  o: { padding?: number; stroke?: number; opacity?: number } = {},
): string {
  const pad = o.padding ?? 10;
  const sw = o.stroke ?? 0.3;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of segs) {
    minX = Math.min(minX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  const w = maxX - minX + 2 * pad;
  const h = maxY - minY + 2 * pad;
  const byType = new Map<string, string[]>();
  for (const s of segs) {
    const arr = byType.get(s.kind) ?? [];
    arr.push(`M${f(s.x1)},${f(s.y1)} L${f(s.x2)},${f(s.y2)}`);
    byType.set(s.kind, arr);
  }
  const paths = [...byType.entries()]
    .map(
      ([k, d]) =>
        `<path d="${d.join(' ')}" stroke="${COLOR[k as SegType]}" stroke-width="${sw}" stroke-dasharray="${sw * 6} ${sw * 4}" fill="none"/>`,
    )
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" ` +
    `viewBox="${f(minX - pad)} ${f(minY - pad)} ${f(w)} ${f(h)}" opacity="${o.opacity ?? 0.4}">${paths}</svg>`
  );
}

/** standard dieline colour per segment type — for callers composing their own SVG */
export const SEG_COLOR: Record<SegType, string> = { ...COLOR };

/** group segments into one SVG path `d` string per type (for placing in a <g transform>) */
export function segmentPaths(segments: Segment[]): { type: SegType; color: string; d: string }[] {
  const byType = new Map<SegType, string[]>();
  for (const s of segments) {
    if (s.type === 'text') continue;
    const arr = byType.get(s.type) ?? [];
    arr.push(`M${f(s.x1)},${f(s.y1)} L${f(s.x2)},${f(s.y2)}`);
    byType.set(s.type, arr);
  }
  return [...byType.entries()].map(([type, d]) => ({ type, color: COLOR[type], d: d.join(' ') }));
}

const f = (n: number): string => (Math.round(n * 1000) / 1000).toString();
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
