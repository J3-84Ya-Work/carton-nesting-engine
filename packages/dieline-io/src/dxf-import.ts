import type { ImportSeg } from 'carton-core';

export interface DxfParseResult {
  segments: ImportSeg[];
  warnings: string[];
}

interface Tag {
  code: number;
  value: string;
}

/** DXF ASCII is pairs of lines: group code, then value. */
function tokenize(text: string): Tag[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Tag[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    if (Number.isNaN(code)) continue;
    out.push({ code, value: lines[i + 1]!.trim() });
  }
  return out;
}

// packaging CAD is fairly consistent on this red/blue/green convention (it predates
// any of our tools) — check the layer name first, ACI colour as a fallback
const LAYER_KIND: [RegExp, ImportSeg['kind']][] = [
  [/CUT|KNIFE|DIE\b/, 'cut'],
  [/PERF/, 'perf'],
  [/CREASE|FOLD|SCORE|HALFCUT|HALF.CUT/, 'crease'],
];
const ACI_KIND: Record<number, ImportSeg['kind']> = {
  1: 'cut', // red
  3: 'perf', // green
  4: 'crease', // cyan (bleed in our own export, but crease is the far more common real-world use)
  5: 'crease', // blue
  6: 'crease', // magenta (score)
};

function classify(layer: string, aci: number | undefined): ImportSeg['kind'] {
  const up = layer.toUpperCase();
  for (const [re, kind] of LAYER_KIND) if (re.test(up)) return kind;
  if (aci != null && ACI_KIND[aci]) return ACI_KIND[aci];
  return 'cut';
}

// print-safety / non-physical layers — real exports (confirmed: Pacdora) draw these
// alongside the die geometry on their own layer; including them as "cut" corrupts the
// outline (bleed traces the cut offset outward, so it looks like a second, larger panel)
const EXCLUDE_LAYER = /BLEED|DEFPOINTS|ARTWORK|GRAPHIC|REGISTRATION|CROP.?MARK/i;

const INSUNITS_MM: Record<number, number> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 0.0254, 9: 0.0000254 };

function arcChords(cx: number, cy: number, r: number, a0Deg: number, a1Deg: number, n = 16): [number, number][] {
  let a0 = (a0Deg * Math.PI) / 180;
  let a1 = (a1Deg * Math.PI) / 180;
  if (a1 <= a0) a1 += 2 * Math.PI;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/** parse a DXF (R12+ ASCII) string into classified mm segments for carton-core fitTemplate */
export function parseDxf(text: string): DxfParseResult {
  const tags = tokenize(text);
  const warnings: string[] = [];
  const segs: { x1: number; y1: number; x2: number; y2: number; kind: ImportSeg['kind'] }[] = [];
  let mmPerUnit = 1;
  let sawInsunits = false;
  let sawCurve = false;

  // one pass: track section/entity context by group code sequence, same shape our own exporter writes
  const layerColor = new Map<string, number>();
  let i = 0;
  let section = '';
  let curLayerForColor: string | null = null;

  const pushLine = (x1: number, y1: number, x2: number, y2: number, kind: ImportSeg['kind']) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.001) return;
    segs.push({ x1, y1, x2, y2, kind });
  };

  while (i < tags.length) {
    const t = tags[i]!;
    if (t.code === 0 && t.value === 'SECTION') {
      section = tags[i + 1]?.value ?? ''; // code 2 (section name) follows immediately
      i += 1;
      continue;
    }
    if (t.code === 0 && t.value === 'ENDSEC') {
      section = '';
      i += 1;
      continue;
    }
    if (section === 'HEADER' && t.code === 9 && t.value === '$INSUNITS') {
      const v = tags[i + 1];
      if (v && v.code === 70) {
        const u = Number(v.value);
        if (INSUNITS_MM[u]) {
          mmPerUnit = INSUNITS_MM[u]!;
          sawInsunits = true;
        }
      }
    }
    if (section === 'TABLES' && t.code === 0 && t.value === 'LAYER') {
      curLayerForColor = null;
    }
    if (section === 'TABLES' && t.code === 2 && curLayerForColor === null) {
      curLayerForColor = t.value;
    }
    if (section === 'TABLES' && t.code === 62 && curLayerForColor) {
      layerColor.set(curLayerForColor, Number(t.value));
      curLayerForColor = null;
    }

    if (section === 'ENTITIES' && t.code === 0 && t.value === 'LINE') {
      let layer = '';
      let x1 = 0;
      let y1 = 0;
      let x2 = 0;
      let y2 = 0;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 10) x1 = Number(g.value);
        else if (g.code === 20) y1 = Number(g.value);
        else if (g.code === 11) x2 = Number(g.value);
        else if (g.code === 21) y2 = Number(g.value);
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) pushLine(x1, y1, x2, y2, classify(layer, layerColor.get(layer)));
      i = j;
      continue;
    }

    if (section === 'ENTITIES' && t.code === 0 && t.value === 'LWPOLYLINE') {
      let layer = '';
      let closed = false;
      const pts: [number, number][] = [];
      let px: number | null = null;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 70) closed = (Number(g.value) & 1) === 1;
        else if (g.code === 10) px = Number(g.value);
        else if (g.code === 20 && px != null) {
          pts.push([px, Number(g.value)]);
          px = null;
        }
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) {
        const kind = classify(layer, layerColor.get(layer));
        for (let k = 1; k < pts.length; k++) pushLine(pts[k - 1]![0], pts[k - 1]![1], pts[k]![0], pts[k]![1], kind);
        if (closed && pts.length > 2)
          pushLine(pts[pts.length - 1]![0], pts[pts.length - 1]![1], pts[0]![0], pts[0]![1], kind);
      }
      i = j;
      continue;
    }

    if (section === 'ENTITIES' && t.code === 0 && t.value === 'POLYLINE') {
      let layer = '';
      let closed = false;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 70) closed = (Number(g.value) & 1) === 1;
        j++;
      }
      // classic R12 style: a run of VERTEX entities follows, terminated by SEQEND
      const pts: [number, number][] = [];
      while (j < tags.length && !(tags[j]!.code === 0 && tags[j]!.value === 'SEQEND')) {
        if (tags[j]!.code === 0 && tags[j]!.value === 'VERTEX') {
          let vx = 0;
          let vy = 0;
          let k = j + 1;
          while (k < tags.length && tags[k]!.code !== 0) {
            if (tags[k]!.code === 10) vx = Number(tags[k]!.value);
            else if (tags[k]!.code === 20) vy = Number(tags[k]!.value);
            k++;
          }
          pts.push([vx, vy]);
          j = k;
          continue;
        }
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) {
        const kind = classify(layer, layerColor.get(layer));
        for (let k = 1; k < pts.length; k++) pushLine(pts[k - 1]![0], pts[k - 1]![1], pts[k]![0], pts[k]![1], kind);
        if (closed && pts.length > 2)
          pushLine(pts[pts.length - 1]![0], pts[pts.length - 1]![1], pts[0]![0], pts[0]![1], kind);
      }
      i = j + 1; // consume SEQEND
      continue;
    }

    if (section === 'ENTITIES' && (t.code === 0 && (t.value === 'CIRCLE' || t.value === 'ARC'))) {
      const isArc = t.value === 'ARC';
      let layer = '';
      let cx = 0;
      let cy = 0;
      let r = 0;
      let a0 = 0;
      let a1 = 360;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 10) cx = Number(g.value);
        else if (g.code === 20) cy = Number(g.value);
        else if (g.code === 40) r = Number(g.value);
        else if (g.code === 50) a0 = Number(g.value);
        else if (g.code === 51) a1 = Number(g.value);
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) {
        sawCurve = true;
        const pts = arcChords(cx, cy, r, isArc ? a0 : 0, isArc ? a1 : 360);
        const kind = classify(layer, layerColor.get(layer));
        for (let k = 1; k < pts.length; k++) pushLine(pts[k - 1]![0], pts[k - 1]![1], pts[k]![0], pts[k]![1], kind);
      }
      i = j;
      continue;
    }

    if (section === 'ENTITIES' && t.code === 0 && t.value === 'ELLIPSE') {
      let layer = '';
      let cx = 0;
      let cy = 0;
      let dx = 0;
      let dy = 0;
      let ratio = 1;
      let t0 = 0;
      let t1 = 2 * Math.PI;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 10) cx = Number(g.value);
        else if (g.code === 20) cy = Number(g.value);
        else if (g.code === 11) dx = Number(g.value);
        else if (g.code === 21) dy = Number(g.value);
        else if (g.code === 40) ratio = Number(g.value);
        else if (g.code === 41) t0 = Number(g.value);
        else if (g.code === 42) t1 = Number(g.value);
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) {
        sawCurve = true;
        const a = Math.hypot(dx, dy);
        const b = a * ratio;
        const phi = Math.atan2(dy, dx);
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);
        const n = 16;
        const pts: [number, number][] = [];
        for (let k = 0; k <= n; k++) {
          const t = t0 + ((t1 - t0) * k) / n;
          const ex = a * Math.cos(t);
          const ey = b * Math.sin(t);
          pts.push([cx + ex * cosPhi - ey * sinPhi, cy + ex * sinPhi + ey * cosPhi]);
        }
        const kind = classify(layer, layerColor.get(layer));
        for (let k = 1; k < pts.length; k++) pushLine(pts[k - 1]![0], pts[k - 1]![1], pts[k]![0], pts[k]![1], kind);
      }
      i = j;
      continue;
    }

    if (section === 'ENTITIES' && t.code === 0 && t.value === 'SPLINE') {
      let layer = '';
      const fitPts: [number, number][] = [];
      const ctrlPts: [number, number][] = [];
      let fx: number | null = null;
      let cx0: number | null = null;
      let j = i + 1;
      while (j < tags.length && tags[j]!.code !== 0) {
        const g = tags[j]!;
        if (g.code === 8) layer = g.value;
        else if (g.code === 11) fx = Number(g.value);
        else if (g.code === 21 && fx != null) {
          fitPts.push([fx, Number(g.value)]);
          fx = null;
        } else if (g.code === 10) cx0 = Number(g.value);
        else if (g.code === 20 && cx0 != null) {
          ctrlPts.push([cx0, Number(g.value)]);
          cx0 = null;
        }
        j++;
      }
      if (!EXCLUDE_LAYER.test(layer)) {
        // fit points lie exactly on the curve; control points are a rougher stand-in
        const pts = fitPts.length >= 2 ? fitPts : ctrlPts;
        if (pts.length >= 2) {
          sawCurve = true;
          const kind = classify(layer, layerColor.get(layer));
          for (let k = 1; k < pts.length; k++) pushLine(pts[k - 1]![0], pts[k - 1]![1], pts[k]![0], pts[k]![1], kind);
        }
      }
      i = j;
      continue;
    }

    i++;
  }

  if (!sawInsunits) warnings.push('no $INSUNITS in header — assuming the file is already in millimetres');
  if (sawCurve) warnings.push('circles/arcs approximated by straight chords');
  if (!segs.length) warnings.push('no LINE/LWPOLYLINE/POLYLINE entities found — is this a dieline export?');

  // DXF is y-up, every consumer here is y-down: flip, or the whole die imports mirrored (and
  // re-exports mirrored to the die maker)
  const segments: ImportSeg[] = segs.map((s) => ({
    x1: s.x1 * mmPerUnit,
    y1: -(s.y1 * mmPerUnit),
    x2: s.x2 * mmPerUnit,
    y2: -(s.y2 * mmPerUnit),
    kind: s.kind,
  }));
  return { segments, warnings };
}
