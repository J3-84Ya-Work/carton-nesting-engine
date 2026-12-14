import type { ImportSeg } from 'carton-core';

/** the slice of pdf.js this needs — the caller passes the build that suits its runtime
 * (`pdfjs-dist` in the browser, `pdfjs-dist/legacy/build/pdf.mjs` in Node) */
export interface PdfJs {
  OPS: Record<string, number>;
  getDocument(src: Record<string, unknown>): { promise: Promise<any>; destroy?: () => Promise<void> };
}

export interface PdfParseResult {
  segments: ImportSeg[];
  warnings: string[];
  /** real box size when the file states it (mm) */
  product?: { L: number; W: number; D: number };
  /** board thickness when the file states it (mm) */
  caliper?: number;
}

type Pt = [number, number];
type Mat = [number, number, number, number, number, number];
interface Stroke {
  color: string;
  dashed: boolean;
  pts: Pt[];
}

const mul = (a: Mat, b: number[]): Mat => [
  a[0] * b[0]! + a[2] * b[1]!,
  a[1] * b[0]! + a[3] * b[1]!,
  a[0] * b[2]! + a[2] * b[3]!,
  a[1] * b[2]! + a[3] * b[3]!,
  a[0] * b[4]! + a[2] * b[5]! + a[4],
  a[1] * b[4]! + a[3] * b[5]! + a[5],
];

const MM = 25.4 / 72;
const CURVE_STEPS = 12;
const KIND_WORDS: [RegExp, ImportSeg['kind'] | 'ignore'][] = [
  [/^(trim|cut|die ?cut|die ?line|knife)( ?line)?$/i, 'cut'],
  [/^(crease|fold|score|creasing)( ?line)?$/i, 'crease'],
  [/^(perf|perforat\w*)( ?line)?$/i, 'perf'],
  [/^(bleed|safe\w*( ?area)?|dimension\w*)( ?line)?$/i, 'ignore'],
];

/** rough colour family of an "r,g,b" key */
function family(color: string): ImportSeg['kind'] | 'neutral' | 'other' {
  const [r = 0, g = 0, b = 0] = color.split(',').map(Number);
  if (Math.max(r, g, b) - Math.min(r, g, b) < 40) return 'neutral';
  if (r > 150 && g < 120 && b < 120) return 'cut';
  if (b > 120 && r < 150 && g < 190) return 'crease';
  if (g > 120 && r < 150 && b < 150) return 'perf';
  if (r > 120 && b > 120 && g < 120) return 'cut'; // magenta: the usual "CutContour" spot
  if (b > 150 && g > 150 && r < 120) return 'crease'; // cyan: the usual "Crease" spot
  return 'other';
}

/** "12.4016(L) × 7.9528(W) × 2.4409(H) in" -> mm */
function parseSize(text: string): { L: number; W: number; D: number } | undefined {
  const m = text.match(/([\d.]+)\s*\(L\)\s*[×x]\s*([\d.]+)\s*\(W\)\s*[×x]\s*([\d.]+)\s*\((?:H|D)\)\s*(in|mm)/i);
  if (!m) return undefined;
  const k = m[4]!.toLowerCase() === 'in' ? 25.4 : 1;
  const r = (v: string) => Math.round(Number(v) * k * 100) / 100;
  return { L: r(m[1]!), W: r(m[2]!), D: r(m[3]!) };
}

/**
 * Page 1 of a vector PDF -> classified dieline segments in mm (y down).
 * Colours are read from the file's own legend when it has one ("Trim", "Crease", "Bleed" next to a
 * short sample line) because exporters disagree — one tool's blue is the cut, another's the crease.
 * Without a legend: red/magenta = cut, blue/cyan = crease, green = perf.
 */
export async function parsePdf(data: Uint8Array, pdfjs: PdfJs): Promise<PdfParseResult> {
  const task = pdfjs.getDocument({ data: data.slice(), useSystemFonts: true, isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  try {
    const warnings: string[] = [];
    if (doc.numPages > 1) warnings.push(`${doc.numPages} pages — only page 1 was imported`);
    const page = await doc.getPage(1);
    const { fnArray, argsArray } = await page.getOperatorList();
    const name = new Map(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]));

    const strokes: Stroke[] = [];
    let state: { ctm: Mat; color: string; dashed: boolean } = { ctm: [1, 0, 0, 1, 0, 0], color: '0,0,0', dashed: false };
    const stack: (typeof state)[] = [];
    let pending: Pt[][] = [];

    for (let i = 0; i < fnArray.length; i++) {
      const op = name.get(fnArray[i]!)!;
      const a = argsArray[i];
      if (op === 'save') stack.push({ ...state });
      else if (op === 'restore') state = stack.pop() ?? state;
      else if (op === 'transform') state.ctm = mul(state.ctm, a);
      else if (op === 'paintFormXObjectBegin') {
        stack.push({ ...state });
        if (a?.[0]) state.ctm = mul(state.ctm, a[0]);
      } else if (op === 'paintFormXObjectEnd') state = stack.pop() ?? state;
      else if (op === 'setStrokeRGBColor') state.color = `${a[0]},${a[1]},${a[2]}`;
      else if (op === 'setDash') state.dashed = (a[0]?.length ?? 0) > 0;
      else if (op === 'constructPath') pending = pending.concat(flatten(a[0], a[1], pdfjs.OPS));
      else if (/^(stroke|closeStroke|fillStroke|eoFillStroke|closeFillStroke|closeEOFillStroke)$/.test(op)) {
        const close = op.startsWith('close');
        for (const sub of pending) {
          if (close && sub.length > 2) sub.push(sub[0]!);
          const pts = sub.map(([x, y]): Pt => {
            const c = state.ctm;
            return [c[0] * x + c[2] * y + c[4], c[1] * x + c[3] * y + c[5]];
          });
          strokes.push({ color: state.color, dashed: state.dashed, pts });
        }
        pending = [];
      } else if (/^(fill|eoFill|endPath)$/.test(op)) pending = [];
    }

    // legend: a short straight sample line level with (and near) a known label
    const text = await page.getTextContent();
    const items: { str: string; x: number; y: number; w: number }[] = text.items
      .filter((t: any) => t.str?.trim())
      .map((t: any) => ({ str: t.str.trim(), x: t.transform[4], y: t.transform[5], w: t.width ?? 0 }));
    const legend = new Map<string, ImportSeg['kind'] | 'ignore'>();
    const samples = new Set<Stroke>();
    for (const it of items) {
      const kind = KIND_WORDS.find(([re]) => re.test(it.str))?.[1];
      if (!kind) continue;
      const near = strokes.find((s) => {
        if (s.pts.length !== 2) return false;
        const [[x1, y1], [x2, y2]] = s.pts as [Pt, Pt];
        if (Math.abs(y1 - y2) > 0.5 || Math.abs(y1 - it.y) > 14 || Math.abs(x2 - x1) > 100) return false;
        const gapRight = Math.min(x1, x2) - (it.x + it.w);
        const gapLeft = it.x - Math.max(x1, x2);
        return (gapRight > -2 && gapRight < 80) || (gapLeft > -2 && gapLeft < 30);
      });
      if (near) {
        legend.set(near.color, kind);
        samples.add(near);
      }
    }

    const useLegend = [...legend.values()].includes('cut');
    const coloured = strokes.some((s) => family(s.color) !== 'neutral');
    const ignored = new Set<string>();
    const kindOf = (s: Stroke): ImportSeg['kind'] | null => {
      if (useLegend) {
        const k = legend.get(s.color);
        return k && k !== 'ignore' ? k : null;
      }
      const f = family(s.color);
      if (f === 'neutral') return coloured ? null : s.dashed ? 'crease' : 'cut';
      return f === 'other' ? null : f;
    };

    const height = page.view[3];
    const segments: ImportSeg[] = [];
    for (const s of strokes) {
      if (samples.has(s)) continue;
      const kind = kindOf(s);
      if (!kind) {
        ignored.add(s.color);
        continue;
      }
      for (let i = 1; i < s.pts.length; i++) {
        const [ax, ay] = s.pts[i - 1]!;
        const [bx, by] = s.pts[i]!;
        if (Math.hypot(bx - ax, by - ay) * MM < 0.05) continue;
        segments.push({ x1: ax * MM, y1: (height - ay) * MM, x2: bx * MM, y2: (height - by) * MM, kind });
      }
    }

    if (!segments.length) warnings.push('no dieline strokes found — the PDF needs vector lines (not a scanned image) in distinct colours');
    else if (!useLegend) warnings.push('no colour legend in the file — read red as cut and blue as crease; check before using');
    if (ignored.size) warnings.push(`ignored ${ignored.size} other line colour(s): dimensions, bleed or frame`);

    // "label ... value" pairs from an info block: the value is the text on the same baseline
    const valueFor = (label: RegExp) => {
      const l = items.find((t) => label.test(t.str));
      return l && items.filter((t) => t !== l && Math.abs(t.y - l.y) < 2 && t.x > l.x).sort((p, q) => p.x - q.x)[0]?.str;
    };
    const product = parseSize(valueFor(/^manufacture dimensions$/i) ?? '');
    const thick = valueFor(/^thickness$/i)?.match(/([\d.]+)\s*(in|mm)/i);
    const caliper = thick ? Math.round(Number(thick[1]) * (thick[2]!.toLowerCase() === 'in' ? 25.4 : 1) * 100) / 100 : undefined;

    return { segments, warnings, product, caliper };
  } finally {
    await doc.destroy();
  }
}

/** pdf.js packs a path as parallel op / coordinate arrays; returns one polyline per subpath */
function flatten(ops: number[], c: number[], OPS: Record<string, number>): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  let i = 0;
  const last = (): Pt => cur[cur.length - 1] ?? [0, 0];
  const start = (p: Pt) => {
    if (cur.length > 1) out.push(cur);
    cur = [p];
  };
  const bezier = (p1: Pt, p2: Pt, p3: Pt) => {
    const p0 = last();
    for (let s = 1; s <= CURVE_STEPS; s++) {
      const t = s / CURVE_STEPS;
      const u = 1 - t;
      cur.push([0, 1].map((k) => u ** 3 * p0[k]! + 3 * u * u * t * p1[k]! + 3 * u * t * t * p2[k]! + t ** 3 * p3[k]!) as Pt);
    }
  };
  const pt = (): Pt => [c[i++]!, c[i++]!];
  for (const op of ops) {
    if (op === OPS.moveTo) start(pt());
    else if (op === OPS.lineTo) cur.push(pt());
    else if (op === OPS.curveTo) bezier(pt(), pt(), pt());
    else if (op === OPS.curveTo2) {
      const p2 = pt();
      const p3 = pt();
      bezier(last(), p2, p3);
    } else if (op === OPS.curveTo3) {
      const p1 = pt();
      const p3 = pt();
      bezier(p1, p3, p3);
    } else if (op === OPS.closePath) {
      if (cur.length > 1) cur.push(cur[0]!);
    } else if (op === OPS.rectangle) {
      const [x, y] = pt();
      const [w, h] = pt();
      start([x, y]);
      cur.push([x + w, y], [x + w, y + h], [x, y + h], [x, y]);
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}
