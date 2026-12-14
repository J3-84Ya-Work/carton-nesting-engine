import type { ImportSeg } from 'carton-core';
import { parseSync } from 'svgson';
import svgpath from 'svgpath';
import { apply, IDENT, type Mat, mul, parseTransform } from './matrix.ts';

export interface SvgParseResult {
  segments: ImportSeg[];
  /** millimetres per SVG user unit */
  mmPerUnit: number;
  warnings: string[];
}

interface Node {
  name: string;
  type: string;
  value: string;
  attributes: Record<string, string>;
  children: Node[];
}

const LEN_MM: Record<string, number> = { mm: 1, cm: 10, q: 0.25, in: 25.4, pc: 25.4 / 6, pt: 25.4 / 72, px: 25.4 / 96, '': 25.4 / 96 };

function lenToMm(v: string | undefined): { n: number; unit: string } | null {
  if (!v) return null;
  const m = /^\s*(-?[\d.]+)\s*([a-z%]*)\s*$/i.exec(v);
  if (!m) return null;
  return { n: Number(m[1]), unit: (m[2] ?? '').toLowerCase() };
}

/** parse an SVG string into classified mm segments for carton-core fitTemplate */
export function parseSvg(svgText: string): SvgParseResult {
  const root = parseSync(svgText) as Node;
  const warnings: string[] = [];

  // --- scale: physical width vs viewBox width ---
  const vb = (root.attributes.viewBox ?? root.attributes.viewbox)?.split(/[\s,]+/).map(Number);
  const w = lenToMm(root.attributes.width);
  let mmPerUnit = 1;
  if (w && vb && vb.length === 4 && vb[2]! > 0) {
    if (w.unit === 'mm' || w.unit === 'cm' || w.unit === 'in') {
      mmPerUnit = (w.n * (LEN_MM[w.unit] ?? 1)) / vb[2]!;
    } else {
      warnings.push('no physical width unit — assuming 1 SVG unit = 1 mm');
    }
  } else {
    warnings.push('no viewBox/width — assuming 1 SVG unit = 1 mm');
  }

  const raw: { x1: number; y1: number; x2: number; y2: number; stroke: string; dashed: boolean }[] = [];

  const walk = (node: Node, parent: Mat, inh: { stroke: string; dashed: boolean }) => {
    const m = mul(parent, parseTransform(node.attributes.transform));
    const style = parseStyle(node.attributes.style);
    const stroke = (style.stroke ?? node.attributes.stroke ?? inh.stroke).trim();
    const da = style['stroke-dasharray'] ?? node.attributes['stroke-dasharray'];
    const dashed = da ? da !== 'none' && da !== '0' : inh.dashed;
    const childInh = { stroke, dashed };
    const push = (pts: [number, number][]) => {
      for (let i = 1; i < pts.length; i++) {
        const [x1, y1] = apply(m, pts[i - 1]![0], pts[i - 1]![1]);
        const [x2, y2] = apply(m, pts[i]![0], pts[i]![1]);
        raw.push({ x1, y1, x2, y2, stroke, dashed });
      }
    };

    switch (node.name) {
      case 'line':
        push([
          [num(node.attributes.x1), num(node.attributes.y1)],
          [num(node.attributes.x2), num(node.attributes.y2)],
        ]);
        break;
      case 'polyline':
      case 'polygon': {
        const pts = pointList(node.attributes.points);
        if (node.name === 'polygon' && pts.length > 2) pts.push(pts[0]!);
        push(pts);
        break;
      }
      case 'rect': {
        const x = num(node.attributes.x);
        const y = num(node.attributes.y);
        const rw = num(node.attributes.width);
        const rh = num(node.attributes.height);
        push([
          [x, y],
          [x + rw, y],
          [x + rw, y + rh],
          [x, y + rh],
          [x, y],
        ]);
        break;
      }
      case 'path':
        if (node.attributes.d) pathToSegments(node.attributes.d, m, raw, stroke, dashed, warnings);
        break;
    }
    for (const c of node.children) walk(c, m, childInh);
  };
  walk(root, IDENT, { stroke: '', dashed: false });

  let curveWarned = false;
  const segments: ImportSeg[] = [];
  for (const r of raw) {
    if (!r.stroke || r.stroke === 'none') continue;
    if (Math.hypot(r.x2 - r.x1, r.y2 - r.y1) * mmPerUnit < 0.05) continue;
    segments.push({
      x1: r.x1 * mmPerUnit,
      y1: r.y1 * mmPerUnit,
      x2: r.x2 * mmPerUnit,
      y2: r.y2 * mmPerUnit,
      kind: classify(r.stroke, r.dashed),
    });
  }
  void curveWarned;
  if (!segments.length) warnings.push('no stroked segments found — is this a dieline with coloured cut/crease lines?');
  return { segments, mmPerUnit, warnings };
}

// --- path handling ---
function pathToSegments(
  d: string,
  m: Mat,
  out: { x1: number; y1: number; x2: number; y2: number; stroke: string; dashed: boolean }[],
  stroke: string,
  dashed: boolean,
  warnings: string[],
) {
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let sawCurve = false;
  const line = (x: number, y: number) => {
    const [ax, ay] = apply(m, cx, cy);
    const [bx, by] = apply(m, x, y);
    out.push({ x1: ax, y1: ay, x2: bx, y2: by, stroke, dashed });
    cx = x;
    cy = y;
  };
  svgpath(d)
    .abs()
    .unshort()
    .iterate((seg) => {
      const c = seg[0] as string;
      const a = seg.slice(1).map(Number);
      if (c === 'M') {
        cx = a[0]!;
        cy = a[1]!;
        sx = cx;
        sy = cy;
      } else if (c === 'L') line(a[0]!, a[1]!);
      else if (c === 'H') line(a[0]!, cy);
      else if (c === 'V') line(cx, a[0]!);
      else if (c === 'Z' || c === 'z') line(sx, sy);
      else if (c === 'C') {
        sawCurve = true;
        line(a[4]!, a[5]!);
      } else if (c === 'Q') {
        sawCurve = true;
        line(a[2]!, a[3]!);
      } else if (c === 'A') {
        sawCurve = true;
        line(a[5]!, a[6]!);
      }
    });
  if (sawCurve) warnings.push('curves in path approximated by straight chords');
}

// --- helpers ---
const num = (v: string | undefined) => Number(v ?? 0) || 0;

function pointList(s: string | undefined): [number, number][] {
  const n = (s ?? '').trim().split(/[\s,]+/).map(Number).filter((x) => !Number.isNaN(x));
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
  return out;
}

function parseStyle(s: string | undefined): Record<string, string> {
  const o: Record<string, string> = {};
  for (const part of (s ?? '').split(';')) {
    const i = part.indexOf(':');
    if (i > 0) o[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return o;
}

const NAMED: Record<string, [number, number, number]> = {
  red: [255, 0, 0],
  blue: [0, 0, 255],
  green: [0, 128, 0],
  lime: [0, 255, 0],
  black: [0, 0, 0],
  magenta: [255, 0, 255],
  cyan: [0, 255, 255],
  orange: [255, 165, 0],
};

function toRgb(color: string): [number, number, number] {
  const c = color.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c]!;
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) return [0, 1, 2].map((i) => Number.parseInt(m![1]![i]! + m![1]![i]!, 16)) as [number, number, number];
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return [0, 2, 4].map((i) => Number.parseInt(m![1]!.slice(i, i + 2), 16)) as [number, number, number];
  m = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (m) {
    const n = m[1]!.split(',').map((x) => Number(x.trim()));
    return [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0];
  }
  return [0, 0, 0];
}

export function classify(stroke: string, dashed: boolean): ImportSeg['kind'] {
  const [r, g, b] = toRgb(stroke);
  if (r > 150 && g < 120 && b < 120) return 'cut'; // red
  if (b > 120 && r < 150 && g < 190) return 'crease'; // blue
  if (g > 120 && r < 150 && b < 150) return 'perf'; // green
  if (r > 120 && b > 120 && g < 120) return 'crease'; // magenta / score
  return dashed ? 'crease' : 'cut'; // black / unknown
}
