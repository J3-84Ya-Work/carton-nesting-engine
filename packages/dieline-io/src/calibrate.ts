import type { Dieline, ImportSeg } from 'carton-core';

/**
 * Orientation-free fingerprint of a tube-style dieline, so a reference file (Pacdora / die-maker
 * export) can be compared with ours without caring about origin, y-direction or glue-tab side.
 */
export interface Measure {
  blankW: number;
  blankH: number;
  /** widths between body creases, glue tab first (mirrored if needed so the small outer tab is on the left) */
  panels: number[];
  /** length of the body creases (the carton height between the end folds) */
  bodyH: number;
  /** depth beyond the body at the two ends, ascending; 0 = that end has no flaps */
  flapEnds: [number, number];
  /** gaps between neighbouring flap edges that are much narrower than a panel (the slots), ascending */
  slots: number[];
  counts: Record<ImportSeg['kind'], number>;
}

const TOL = 0.05;
const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const len = (s: ImportSeg): number => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

function cluster(vals: number[], tol: number): number[] {
  const out: number[][] = [];
  for (const v of [...vals].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1]! <= tol) last.push(v);
    else out.push([v]);
  }
  return out.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

export function measure(input: ImportSeg[]): Measure {
  const segs = input.filter((s) => len(s) > 1e-6);
  const counts = { cut: 0, crease: 0, perf: 0 };
  for (const s of segs) counts[s.kind]++;
  if (!segs.length) throw new Error('no segments to measure');

  const xs = segs.flatMap((s) => [s.x1, s.x2]);
  const ys = segs.flatMap((s) => [s.y1, s.y2]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const isV = (s: ImportSeg): boolean => Math.abs(s.x1 - s.x2) < TOL;
  const vCrease = segs.filter((s) => s.kind === 'crease' && isV(s));
  if (!vCrease.length) throw new Error('no vertical creases found: is crease/cut colour classification right? counts ' + JSON.stringify(counts));
  const longest = Math.max(...vCrease.map(len));
  const body = vCrease.filter((s) => len(s) >= 0.5 * longest);
  const creaseX = cluster(body.map((s) => (s.x1 + s.x2) / 2), 0.1);
  const yTop = Math.min(...body.flatMap((s) => [s.y1, s.y2]));
  const yBot = Math.max(...body.flatMap((s) => [s.y1, s.y2]));

  const edges = [minX, ...creaseX, maxX];
  let panels = edges.slice(1).map((e, i) => e - edges[i]!);
  if (panels[0]! > panels[panels.length - 1]!) panels = panels.reverse();

  const flapEnds = [yTop - minY, maxY - yBot].sort((a, b) => a - b) as [number, number];

  // slots: x of flap side-edges (vertical cuts rising off a body end), per end
  const interior = panels.slice(1, -1);
  const narrow = 0.25 * Math.min(...(interior.length ? interior : panels));
  const slots: number[] = [];
  for (const [y, dir] of [[yTop, -1], [yBot, 1]] as const) {
    const xsEnd = segs
      .filter((s) => s.kind === 'cut' && isV(s))
      .filter((s) => {
        const near = Math.abs(s.y1 - y) < 0.1 ? s.y2 : Math.abs(s.y2 - y) < 0.1 ? s.y1 : null;
        return near !== null && (near - y) * dir > 1;
      })
      .map((s) => s.x1);
    const sorted = cluster(xsEnd, 0.05);
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i]! - sorted[i - 1]!;
      if (gap > TOL && gap < narrow) slots.push(r3(gap));
    }
  }
  slots.sort((a, b) => a - b);

  return {
    blankW: r3(maxX - minX),
    blankH: r3(maxY - minY),
    panels: panels.map(r3),
    bodyH: r3(yBot - yTop),
    flapEnds: [r3(flapEnds[0]), r3(flapEnds[1])],
    slots,
    counts,
  };
}

/** our own Dieline as import-style segments (cut / crease / perf only) */
export function segsOf(d: Dieline): ImportSeg[] {
  const kinds = new Set(['cut', 'crease', 'perf']);
  return d.segments
    .filter((s) => kinds.has(s.type))
    .map((s) => ({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, kind: s.type as ImportSeg['kind'] }));
}

export interface Row {
  name: string;
  theirs: number | string;
  ours: number | string;
  delta: number | null;
}

export function compare(theirs: Measure, ours: Measure): Row[] {
  const num = (name: string, a: number, b: number): Row => ({ name, theirs: a, ours: b, delta: r3(a - b) });
  const rows: Row[] = [num('blank W', theirs.blankW, ours.blankW), num('blank H', theirs.blankH, ours.blankH), num('body height', theirs.bodyH, ours.bodyH)];
  if (theirs.panels.length !== ours.panels.length) {
    rows.push({ name: 'panel count', theirs: theirs.panels.length, ours: ours.panels.length, delta: null });
  } else {
    theirs.panels.forEach((p, i) => rows.push(num(`panel ${i} (${['glue', 'L', 'W', 'L', 'W'][i] ?? i})`, p, ours.panels[i]!)));
  }
  rows.push(num('flap end A', theirs.flapEnds[0], ours.flapEnds[0]), num('flap end B', theirs.flapEnds[1], ours.flapEnds[1]));
  const n = Math.max(theirs.slots.length, ours.slots.length);
  if (theirs.slots.length !== ours.slots.length) {
    rows.push({ name: 'slot count', theirs: theirs.slots.length, ours: ours.slots.length, delta: null });
  }
  for (let i = 0; i < Math.min(n, theirs.slots.length, ours.slots.length); i++) {
    rows.push(num(`slot ${i}`, theirs.slots[i]!, ours.slots[i]!));
  }
  return rows;
}

/** back-solve the constants from a reference measurement, for a tube style with glue + L W L W panels */
export function implied(m: Measure, dims: { L: number; W: number; D: number }, caliper: number): Record<string, number> | null {
  if (m.panels.length !== 5) return null;
  const [g, p1, p2, p3, p4] = m.panels as [number, number, number, number, number];
  const allowL = (p1 + p3) / 2 - dims.L;
  const allowW = (p2 + p4) / 2 - dims.W;
  const allowD = m.bodyH - dims.D;
  const out: Record<string, number> = {
    glueTab: g,
    allowL: r3(allowL),
    allowW: r3(allowW),
    allowD: r3(allowD),
    'allowL / caliper': r3(allowL / caliper),
    'allowW / caliper': r3(allowW / caliper),
    'allowD / caliper': r3(allowD / caliper),
    'L panels differ by': r3(Math.abs(p1 - p3)),
    'W panels differ by': r3(Math.abs(p2 - p4)),
    deepestFlap: m.flapEnds[1],
    'deepestFlap - (W+allowW)/2': r3(m.flapEnds[1] - (dims.W + allowW) / 2),
  };
  if (m.slots.length) out.slot = m.slots[0]!;
  return out;
}
