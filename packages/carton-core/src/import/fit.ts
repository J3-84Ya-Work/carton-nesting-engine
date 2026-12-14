import { buildFromTemplate } from '../template/build.ts';
import type { FlapSpec, PanelSpec, TemplateSpec } from '../template/types.ts';
import type { Dieline } from '../types.ts';
import { cluster1d, ratioFormula } from './cluster.ts';
import type { FitOptions, FitResult, ImportSeg } from './types.ts';

/** map a built Dieline to import segments (round-trip testing, overlay) */
export function segmentsFromDieline(d: Dieline): ImportSeg[] {
  const out: ImportSeg[] = [];
  for (const s of d.segments) {
    if (s.type === 'text' || s.type === 'bleed') continue;
    out.push({
      x1: s.x1,
      y1: s.y1,
      x2: s.x2,
      y2: s.y2,
      kind: s.type === 'perf' ? 'perf' : s.type === 'crease' || s.type === 'score-half' ? 'crease' : 'cut',
    });
  }
  return out;
}

interface Iv {
  a: number;
  b: number;
}
const unionLen = (ivs: Iv[]): number => {
  if (!ivs.length) return 0;
  const s = [...ivs].sort((p, q) => p.a - q.a);
  let total = 0;
  let cur = { ...s[0]! };
  for (let i = 1; i < s.length; i++) {
    const nx = s[i]!;
    if (nx.a <= cur.b) cur.b = Math.max(cur.b, nx.b);
    else {
      total += cur.b - cur.a;
      cur = { ...nx };
    }
  }
  return total + (cur.b - cur.a);
};

/**
 * Fit a parametric TemplateSpec to a set of classified mm segments.
 * Assumes a folding carton drawn in strip layout (panels left-to-right, flaps
 * above/below the body band). Heuristic — produces a draft for the builder.
 */
export function fitTemplate(segsIn: ImportSeg[], opts: FitOptions = {}): FitResult {
  if (segsIn.length < 4) throw new Error('not enough segments to fit a carton');
  const warnings: string[] = [];

  const raw0 = bbox(segsIn);
  const tol = opts.tol ?? Math.max(0.5, Math.hypot(raw0.w, raw0.h) * 0.002);

  // normalize to origin, stitch broken / dashed runs, keep only the connected dieline
  let work = segsIn.map((s) => ({ x1: s.x1 - raw0.minX, y1: s.y1 - raw0.minY, x2: s.x2 - raw0.minX, y2: s.y2 - raw0.minY, kind: s.kind }));
  work = stitchCollinear(work, tol);
  const comp = mainComponent(work, tol);
  if (comp.dropped) warnings.push(`ignored ${comp.dropped} disconnected segment(s) (dimension lines / marks?)`);
  const segs = comp.kept;

  // re-origin after filtering
  const b1 = bbox(segs);
  for (const s of segs) {
    s.x1 -= b1.minX;
    s.x2 -= b1.minX;
    s.y1 -= b1.minY;
    s.y2 -= b1.minY;
  }
  const b = bbox(segs);
  const bboxW = b.w;
  const bboxH = b.h;

  const isH = (s: ImportSeg) => Math.abs(s.y1 - s.y2) <= tol;
  const isV = (s: ImportSeg) => Math.abs(s.x1 - s.x2) <= tol;
  const horiz = segs.filter(isH);
  const vert = segs.filter(isV);
  const diag = segs.filter((s) => !isH(s) && !isV(s));

  // ---- body band: two horizontal lines with the widest coverage ----
  const hByY = bucket(
    horiz.map((s) => ({ pos: (s.y1 + s.y2) / 2, iv: { a: Math.min(s.x1, s.x2), b: Math.max(s.x1, s.x2) }, kind: s.kind })),
    tol,
  );
  const hRanked = [...hByY.entries()]
    .map(([y, items]) => ({ y, cov: unionLen(items.map((i) => i.iv)) / bboxW, creaseCov: unionLen(items.filter((i) => i.kind === 'crease').map((i) => i.iv)) / bboxW }))
    .sort((a, b) => b.cov - a.cov);
  const band = hRanked.filter((h) => h.cov >= 0.5).slice(0, 4).sort((a, b) => a.y - b.y);
  if (band.length < 2) throw new Error('could not detect a carton body band (need a strip-layout folding-carton dieline)');
  const yTop = band[0]!.y;
  const yBot = band[band.length - 1]!.y;
  const D = yBot - yTop;
  if (!(D > 1)) throw new Error('detected body band has zero height');

  // ---- panel boundaries: vertical lines spanning the body band ----
  const vByX = bucket(
    vert.map((s) => ({ pos: (s.x1 + s.x2) / 2, iv: { a: Math.min(s.y1, s.y2), b: Math.max(s.y1, s.y2) }, kind: s.kind })),
    tol,
  );
  let bounds = [...vByX.entries()]
    .filter(([, items]) => {
      const cov = unionLen(items.map((i) => ({ a: Math.max(i.iv.a, yTop), b: Math.min(i.iv.b, yBot) })).filter((iv) => iv.b > iv.a));
      return cov / D >= 0.7;
    })
    .map(([x]) => x)
    .sort((a, b) => a - b);
  // ensure the outer edges are present
  if (bounds[0]! > tol * 2) bounds.unshift(0);
  if (bboxW - bounds[bounds.length - 1]! > tol * 2) bounds.push(bboxW);
  bounds = dedupeSorted(bounds, tol);
  if (bounds.length < 3) throw new Error(`only ${bounds.length - 1} panel(s) detected`);

  let cells = bounds.slice(0, -1).map((x0, i) => ({ x0, x1: bounds[i + 1]!, width: bounds[i + 1]! - x0 }));

  // ---- side glue seam: a narrow outer cell, ideally with a trapezoidal (chamfered) outer edge ----
  const median = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)] ?? 0;
  const midWidths = cells.slice(1, -1).map((c) => c.width);
  const medW = median(midWidths.length ? midWidths : cells.map((c) => c.width));
  const outerDiag = (c: { x0: number; x1: number }, on: 'left' | 'right') => {
    const edgeX = on === 'left' ? c.x0 : c.x1;
    return diag.some(
      (s) =>
        [s.x1, s.x2].some((x) => Math.abs(x - edgeX) <= tol * 2) &&
        [s.y1, s.y2].every((y) => y >= yTop - tol && y <= yBot + tol),
    );
  };
  let glueFlap: TemplateSpec['glueFlap'] = null;
  const seamCandidate = (c: { x0: number; x1: number; width: number }, on: 'left' | 'right') =>
    cells.length > 2 &&
    c.width < 0.6 * medW &&
    c.width < 32 &&
    (outerDiag(c, on) || c.width < 0.4 * medW);
  if (seamCandidate(cells[0]!, 'left')) {
    glueFlap = { on: 'left', width: `${round1(cells[0]!.width)}` };
    if (!outerDiag(cells[0]!, 'left')) warnings.push('assumed the narrow left panel is a glue seam');
    cells = cells.slice(1);
  } else if (seamCandidate(cells[cells.length - 1]!, 'right')) {
    glueFlap = { on: 'right', width: `${round1(cells[cells.length - 1]!.width)}` };
    if (!outerDiag(cells[cells.length - 1]!, 'right')) warnings.push('assumed the narrow right panel is a glue seam');
    cells = cells.slice(0, -1);
  } else {
    warnings.push('no side glue seam detected');
  }

  // ---- parameterize panel widths ----
  const names = opts.varNames ?? ['L', 'W', 'P3', 'P4', 'P5'];
  const clusters = cluster1d(cells.map((c) => c.width), Math.max(2, medW * 0.05)).sort((a, b) => b.centroid - a.centroid);
  const varOf = new Map<number, string>();
  clusters.forEach((cl, i) => {
    const nm = names[i] ?? `P${i + 1}`;
    for (const m of cl.members) varOf.set(round1(m), nm);
  });
  const sampleDims: Record<string, number> = { D: round1(D) };
  clusters.forEach((cl, i) => {
    sampleDims[names[i] ?? `P${i + 1}`] = round1(cl.centroid);
  });
  const Wval = sampleDims.W ?? sampleDims.L ?? medW;
  const bases = [
    { name: 'W', val: Wval },
    { name: 'D', val: D },
    ...(sampleDims.L ? [{ name: 'L', val: sampleDims.L }] : []),
  ];

  // ---- panels + flaps ----
  const mkFlap = (x0: number, x1: number, end: 'top' | 'bottom'): FlapSpec => {
    const a = analyzeFlap(segs, diag, x0, x1, end === 'top' ? yTop : yBot, end === 'top' ? -1 : 1, tol);
    if (a.extent < 3) return { kind: 'none' };
    if (a.secondaryDepth != null) {
      return {
        kind: 'tuck',
        depth: ratioFormula(a.secondaryDepth, bases),
        tongue: ratioFormula(a.extent - a.secondaryDepth, bases),
      };
    }
    return { kind: 'dust', depth: ratioFormula(a.extent, bases) };
  };
  const panels: PanelSpec[] = cells.map((c, i) => ({
    name: guessName(i, cells.length),
    width: varOf.get(round1(c.width)) ?? `${round1(c.width)}`,
    top: mkFlap(c.x0, c.x1, 'top'),
    bottom: mkFlap(c.x0, c.x1, 'bottom'),
  }));

  const usedVars = new Set<string>(['D']);
  for (const p of panels) for (const t of [p.width, p.top.depth, p.top.tongue, p.bottom.depth, p.bottom.tongue]) {
    if (t) for (const v of ['L', 'W', 'P3', 'P4', 'P5']) if (t.includes(v)) usedVars.add(v);
  }
  if (glueFlap) for (const v of ['L', 'W']) if (glueFlap.width.includes(v)) usedVars.add(v);

  if (diag.length) warnings.push(`${diag.length} diagonal segment(s) treated as chamfers`);
  if (clusters.length > 2) warnings.push(`${clusters.length} distinct panel widths — check ${names.slice(2).join('/')} mapping`);

  const spec: TemplateSpec = {
    name: 'Imported layout',
    version: 1,
    units: 'mm',
    vars: ['L', 'W', 'D'].filter((v) => usedVars.has(v)).concat([...usedVars].filter((v) => !['L', 'W', 'D'].includes(v))),
    glueFlap,
    panels,
    notes: 'Auto-fitted from a vector dieline. Review flap kinds and formulas.',
  };

  let fitErrorMm: number | null = null;
  try {
    const rebuilt = buildFromTemplate(spec, {
      product: { L: sampleDims.L ?? Wval, W: Wval, D, ...sampleDims },
      board: { caliper: 0.4 },
    });
    fitErrorMm = round1(Math.abs(rebuilt.bbox.w - bboxW) + Math.abs(rebuilt.bbox.h - bboxH));
  } catch (e) {
    warnings.push(`rebuild check failed: ${(e as Error).message}`);
  }

  return { spec, sampleDims, warnings, panelCount: panels.length, fitErrorMm, sourceSegments: segs };
}

// ---- helpers ----

function bbox(segs: ImportSeg[]) {
  const xs = segs.flatMap((s) => [s.x1, s.x2]);
  const ys = segs.flatMap((s) => [s.y1, s.y2]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { minX, minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

const segLen = (s: ImportSeg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

/** merge collinear axis-aligned runs (fixes dashed creases and lines split into pieces) */
function stitchCollinear(segs: ImportSeg[], tol: number): ImportSeg[] {
  const gap = Math.max(4, tol * 8);
  const groups = new Map<string, ImportSeg[]>();
  const diag: ImportSeg[] = [];
  for (const s of segs) {
    const h = Math.abs(s.y1 - s.y2) <= tol;
    const v = Math.abs(s.x1 - s.x2) <= tol;
    if (!h && !v) {
      diag.push(s);
      continue;
    }
    const axis = h ? 'h' : 'v';
    const perp = h ? (s.y1 + s.y2) / 2 : (s.x1 + s.x2) / 2;
    const key = `${s.kind}|${axis}|${Math.round(perp / (tol * 2))}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(s);
  }
  const out: ImportSeg[] = [...diag];
  for (const g of groups.values()) {
    const h = Math.abs(g[0]!.y1 - g[0]!.y2) <= tol;
    const ivs = g
      .map((s) => ({
        a: h ? Math.min(s.x1, s.x2) : Math.min(s.y1, s.y2),
        z: h ? Math.max(s.x1, s.x2) : Math.max(s.y1, s.y2),
        perp: h ? (s.y1 + s.y2) / 2 : (s.x1 + s.x2) / 2,
      }))
      .sort((p, q) => p.a - q.a);
    let cur = { ...ivs[0]! };
    const merged: typeof ivs = [];
    for (let i = 1; i < ivs.length; i++) {
      const nx = ivs[i]!;
      if (nx.a - cur.z <= gap) {
        cur.z = Math.max(cur.z, nx.z);
        cur.perp = (cur.perp + nx.perp) / 2;
      } else {
        merged.push(cur);
        cur = { ...nx };
      }
    }
    merged.push(cur);
    for (const m of merged) {
      out.push(
        h
          ? { x1: m.a, y1: m.perp, x2: m.z, y2: m.perp, kind: g[0]!.kind }
          : { x1: m.perp, y1: m.a, x2: m.perp, y2: m.z, kind: g[0]!.kind },
      );
    }
  }
  return out;
}

/** keep the largest connected component of segments (drops free-floating dimension lines) */
function mainComponent(segs: ImportSeg[], tol: number): { kept: ImportSeg[]; dropped: number } {
  const n = segs.length;
  const par = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (par[i] !== i) {
      par[i] = par[par[i]!]!;
      i = par[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    par[find(a)] = find(b);
  };
  const near = (px: number, py: number, s: ImportSeg) => {
    // point within tol*2 of segment s (endpoint join OR T-junction)
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const L2 = dx * dx + dy * dy || 1;
    let t = ((px - s.x1) * dx + (py - s.y1) * dy) / L2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(s.x1 + t * dx - px, s.y1 + t * dy - py) <= tol * 2;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = segs[i]!;
      const c = segs[j]!;
      if (near(a.x1, a.y1, c) || near(a.x2, a.y2, c) || near(c.x1, c.y1, a) || near(c.x2, c.y2, a)) union(i, j);
    }
  }
  const byRoot = new Map<number, ImportSeg[]>();
  for (let i = 0; i < n; i++) (byRoot.get(find(i)) ?? byRoot.set(find(i), []).get(find(i))!).push(segs[i]!);
  const comps = [...byRoot.values()].sort((a, b) => sum(b, segLen) - sum(a, segLen));
  const main = comps[0] ?? segs;
  if (main.length / n < 0.6) return { kept: segs, dropped: 0 }; // ambiguous — keep everything
  return { kept: main, dropped: n - main.length };
}

const sum = (a: ImportSeg[], f: (s: ImportSeg) => number) => a.reduce((t, s) => t + f(s), 0);

function bucket<T extends { pos: number }>(items: T[], tol: number): Map<number, T[]> {
  const keys: number[] = [];
  const map = new Map<number, T[]>();
  for (const it of items) {
    let k = keys.find((key) => Math.abs(key - it.pos) <= tol);
    if (k == null) {
      k = it.pos;
      keys.push(k);
      map.set(k, []);
    }
    map.get(k)!.push(it);
  }
  return map;
}

function dedupeSorted(arr: number[], tol: number): number[] {
  const out: number[] = [];
  for (const v of arr) if (!out.length || v - out[out.length - 1]! > tol) out.push(v);
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function guessName(i: number, n: number): string {
  if (n === 4) return ['back', 'side-r', 'front', 'side-l'][i]!;
  if (n === 3) return ['panel-1', 'panel-2', 'panel-3'][i]!;
  return `panel-${i + 1}`;
}

interface FlapInfo {
  extent: number;
  secondaryDepth: number | null;
}

/** measure how far flap geometry extends past a band edge, and any secondary fold line */
function analyzeFlap(
  segs: ImportSeg[],
  diag: ImportSeg[],
  x0: number,
  x1: number,
  edgeY: number,
  dirOut: -1 | 1,
  tol: number,
): FlapInfo {
  const inX = (x: number) => x >= x0 - tol && x <= x1 - tol + (x1 - x0);
  const within = (s: ImportSeg) =>
    Math.min(s.x1, s.x2) >= x0 - tol &&
    Math.max(s.x1, s.x2) <= x1 + tol &&
    (dirOut < 0 ? Math.max(s.y1, s.y2) <= edgeY + tol : Math.min(s.y1, s.y2) >= edgeY - tol);
  void inX;
  const region = segs.filter(within);
  const regionDiag = diag.filter(within);
  if (!region.length && !regionDiag.length) return { extent: 0, secondaryDepth: null };

  const panelW = x1 - x0;
  const interiorV = (s: ImportSeg) =>
    Math.abs(s.x1 - s.x2) > tol || (Math.min(s.x1, s.x2) > x0 + tol && Math.max(s.x1, s.x2) < x1 - tol);

  // extent from horizontals + diagonals + strictly-interior verticals
  // (verticals sitting on a panel boundary belong to the neighbour's flap)
  let extent = 0;
  for (const s of [...region, ...regionDiag]) {
    if (!interiorV(s)) continue;
    extent = Math.max(extent, dirOut * (s.y1 - edgeY), dirOut * (s.y2 - edgeY));
  }
  if (extent < tol) return { extent: 0, secondaryDepth: null };

  // a real flap has a full-width edge (tip cut or fold crease) near its far end
  const wideHorizAt = (depth: number) =>
    region.some(
      (s) =>
        Math.abs(s.y1 - s.y2) <= tol &&
        Math.abs(dirOut * ((s.y1 + s.y2) / 2 - edgeY) - depth) <= tol * 3 &&
        Math.abs(s.x1 - s.x2) / panelW >= 0.5,
    );
  // shallow notch (thumb hole in a rim) with no full-width far edge -> not a flap
  if (extent < 18 && !wideHorizAt(extent)) return { extent: 0, secondaryDepth: null };

  // secondary horizontal crease (lid -> tuck fold) partway out, covering most of the panel width
  let secondaryDepth: number | null = null;
  for (const s of region) {
    if (s.kind !== 'crease' || Math.abs(s.y1 - s.y2) > tol) continue;
    const depth = dirOut * ((s.y1 + s.y2) / 2 - edgeY);
    if (depth <= tol || depth >= extent - tol) continue;
    if (Math.abs(s.x1 - s.x2) / panelW < 0.4) continue;
    if (secondaryDepth == null || depth < secondaryDepth) secondaryDepth = depth;
  }
  return { extent: round1(extent), secondaryDepth: secondaryDepth == null ? null : round1(secondaryDepth) };
}
