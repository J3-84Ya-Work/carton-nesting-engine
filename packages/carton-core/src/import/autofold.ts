import type { FoldHinge, FoldModel, FoldPanel, Mm, Segment } from '../types.ts';

export interface AutoFoldResult {
  foldModel: FoldModel;
  warnings: string[];
}

/**
 * Reconstructs a 3D fold tree from raw cut/crease geometry alone — for imported
 * dielines with no known panel structure. Rasterizes the cut+crease lines into a
 * grid, flood-fills the open regions between them (each region = one candidate
 * panel), traces each region's real outline (curves and notches included, not a
 * bounding box), and links two panels with a hinge wherever a crease segment
 * runs between them. The largest panel becomes the root; anything not reachable
 * from it through a crease (a stray mark, an isolated hole, disconnected art) is
 * dropped rather than guessed at. Every hinge folds 90° — the true fold angle
 * isn't recoverable from geometry alone, and 90° is what every coded style
 * defaults to as well.
 *
 * This is a heuristic, not a parser: it can misread genuinely ambiguous or very
 * messy source geometry. Returns null rather than a wrong-looking fold if the
 * result doesn't look like a sane, connected multi-panel box.
 */
export function autoFoldModel(segments: Segment[]): AutoFoldResult | null {
  const boundary = segments.filter((s) => s.type === 'cut' || s.type === 'crease');
  if (boundary.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of boundary) {
    minX = Math.min(minX, s.x1, s.x2);
    maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(w > 0 && h > 0)) return null;

  // keep the raster bounded regardless of blank size, but never coarser than 0.6mm
  const targetCells = 1400;
  const cell = Math.min(0.6, Math.max(0.2, Math.max(w, h) / targetCells));
  const cols = Math.max(1, Math.round(w / cell)) + 6;
  const rows = Math.max(1, Math.round(h / cell)) + 6;
  const ox = minX - 3 * cell;
  const oy = minY - 3 * cell;
  const idx = (cx: number, cy: number) => cy * cols + cx;
  const toCol = (x: number) => Math.round((x - ox) / cell);
  const toRow = (y: number) => Math.round((y - oy) / cell);

  const wall = new Uint8Array(cols * rows);

  const stamp = (cx: number, cy: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        wall[idx(x, y)] = 1;
      }
  };
  const stampLine = (x1: number, y1: number, x2: number, y2: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (cell * 0.5)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      stamp(toCol(x1 + (x2 - x1) * t), toRow(y1 + (y2 - y1) * t));
    }
  };
  for (const s of boundary) stampLine(s.x1, s.y1, s.x2, s.y2);

  // flood fill the open cells into components (4-connected)
  const comp = new Int32Array(cols * rows).fill(-1);
  const areas: number[] = [];
  let nComp = 0;
  const stack: number[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = idx(x, y);
      if (wall[i] || comp[i] !== -1) continue;
      const id = nComp++;
      let count = 0;
      stack.push(i);
      comp[i] = id;
      while (stack.length) {
        const cur = stack.pop()!;
        count++;
        const cx = cur % cols;
        const cy = (cur / cols) | 0;
        const nbs: [number, number][] = [
          [cx - 1, cy],
          [cx + 1, cy],
          [cx, cy - 1],
          [cx, cy + 1],
        ];
        for (const [nx, ny] of nbs) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const ni = idx(nx, ny);
          if (wall[ni] || comp[ni] !== -1) continue;
          comp[ni] = id;
          stack.push(ni);
        }
      }
      areas.push(count * cell * cell);
    }

  // drop the outer "background" component (touches the padded border) and tiny raster noise
  const MIN_PANEL_AREA = 25; // mm² — smaller than any real functional panel
  const border = new Set<number>();
  for (let x = 0; x < cols; x++) {
    border.add(comp[idx(x, 0)]!);
    border.add(comp[idx(x, rows - 1)]!);
  }
  for (let y = 0; y < rows; y++) {
    border.add(comp[idx(0, y)]!);
    border.add(comp[idx(cols - 1, y)]!);
  }
  border.delete(-1);

  const valid = new Set<number>();
  for (let id = 0; id < nComp; id++) {
    if (border.has(id)) continue;
    if (areas[id]! < MIN_PANEL_AREA) continue;
    valid.add(id);
  }
  if (valid.size < 2) return null;

  // crease adjacency: sample either side of each crease segment at a few points along it
  const edgesOf = new Map<number, Map<number, Segment>>();
  const addEdge = (a: number, b: number, s: Segment) => {
    if (a === b) return;
    if (!edgesOf.has(a)) edgesOf.set(a, new Map());
    if (!edgesOf.has(b)) edgesOf.set(b, new Map());
    if (!edgesOf.get(a)!.has(b)) edgesOf.get(a)!.set(b, s);
    if (!edgesOf.get(b)!.has(a)) edgesOf.get(b)!.set(a, s);
  };
  const compAt = (x: number, y: number): number | null => {
    const cx = toCol(x);
    const cy = toRow(y);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return null;
    const id = comp[idx(cx, cy)] ?? -1;
    return id === -1 || !valid.has(id) ? null : id;
  };
  for (const s of boundary) {
    if (s.type !== 'crease') continue;
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const off = cell * 2.2;
    for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) {
      const mx = s.x1 + dx * f;
      const my = s.y1 + dy * f;
      const a = compAt(mx + nx * off, my + ny * off);
      const b = compAt(mx - nx * off, my - ny * off);
      if (a != null && b != null && a !== b) {
        addEdge(a, b, s);
        break;
      }
    }
  }

  // root = largest valid panel
  let root = -1;
  let rootArea = -1;
  for (const id of valid)
    if (areas[id]! > rootArea) {
      rootArea = areas[id]!;
      root = id;
    }
  if (root === -1) return null;

  // BFS spanning tree over crease adjacency
  const parentOf = new Map<number, number>();
  const hingeSegOf = new Map<number, Segment>();
  const order: number[] = [root];
  const seen = new Set([root]);
  for (let qi = 0; qi < order.length; qi++) {
    const cur = order[qi]!;
    for (const [nb, seg] of edgesOf.get(cur) ?? []) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      parentOf.set(nb, cur);
      hingeSegOf.set(nb, seg);
      order.push(nb);
    }
  }
  if (order.length < 2) return null;
  const dropped = valid.size - order.length;

  // trace each reachable component's real outline (curves/notches included)
  const idOf = new Map<number, string>();
  order.forEach((id, i) => idOf.set(id, `p${i}`));
  const panels: FoldPanel[] = [];
  for (const id of order) {
    const poly = traceOutline((x, y) => x >= 0 && y >= 0 && x < cols && y < rows && comp[idx(x, y)] === id, cols, rows, ox, oy, cell);
    if (!poly) return null;
    panels.push({ id: idOf.get(id)!, poly });
  }

  const hinges: FoldHinge[] = [];
  for (const id of order) {
    const p = parentOf.get(id);
    if (p == null) continue;
    const seg = hingeSegOf.get(id)!;
    hinges.push({ parent: idOf.get(p)!, child: idOf.get(id)!, a: [seg.x1, seg.y1], b: [seg.x2, seg.y2], angleDeg: 90 });
  }

  const warnings: string[] = [];
  if (dropped > 0) {
    warnings.push(`${dropped} unrecognized region(s) excluded from the 3D fold (not connected by a crease)`);
  }

  return { foldModel: { root: idOf.get(root)!, panels, hinges }, warnings };
}

/** Moore-neighbor boundary trace of one 4-connected mask, from its topmost-leftmost cell. */
function traceOutline(
  inMask: (x: number, y: number) => boolean,
  cols: number,
  rows: number,
  ox: number,
  oy: number,
  cell: Mm,
): [Mm, Mm][] | null {
  let sx = -1;
  let sy = -1;
  outer: for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++)
      if (inMask(x, y)) {
        sx = x;
        sy = y;
        break outer;
      }
  if (sx === -1) return null;

  const dirs: [number, number][] = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const toPt = (x: number, y: number): [Mm, Mm] => [ox + x * cell, oy + y * cell];
  const path: [Mm, Mm][] = [];
  let cx = sx;
  let cy = sy;
  let dir = 6; // arrived at the start as if coming from "up" (no cell above is in-mask)
  let guard = 0;
  const maxSteps = cols * rows * 4 + 32;
  do {
    path.push(toPt(cx, cy));
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8; // resume scanning from just behind the arrival direction
      const [dx, dy] = dirs[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (inMask(nx, ny)) {
        cx = nx;
        cy = ny;
        dir = d;
        found = true;
        break;
      }
    }
    if (!found) break; // an isolated single cell
    guard++;
  } while ((cx !== sx || cy !== sy) && guard < maxSteps);

  if (path.length < 3) return null;
  // the raster trace has one point per grid cell along the whole boundary — for a
  // curved corner that's easily 100+ near-collinear points. Simplify with a
  // tolerance tied to the raster resolution: real geometry survives, stair-step
  // noise doesn't. This matters a lot in practice — an un-simplified library of
  // ~90 real imports serialized to ~6.5MB and took ~5s to load; simplified, the
  // same shapes are a small fraction of that with no visible loss of fidelity.
  return simplifyPolygon(path, cell * 1.5);
}

/** simplifies a CLOSED polygon loop by Douglas-Peucker, splitting at its two
 * farthest-apart points so both halves simplify as ordinary open paths */
function simplifyPolygon(pts: [Mm, Mm][], eps: Mm): [Mm, Mm][] {
  const n = pts.length;
  if (n <= 4) return pts;
  let ai = 0;
  let bi = 1;
  let best = -1;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const [x1, y1] = pts[i]!;
      const [x2, y2] = pts[j]!;
      const d = (x1 - x2) ** 2 + (y1 - y2) ** 2;
      if (d > best) {
        best = d;
        ai = i;
        bi = j;
      }
    }
  const arm1 = dpSimplify(pts.slice(ai, bi + 1), eps);
  const arm2 = dpSimplify([...pts.slice(bi), ...pts.slice(0, ai + 1)], eps);
  const out = [...arm1.slice(0, -1), ...arm2.slice(0, -1)];
  return out.length >= 3 ? out : pts;
}

/** classic Douglas-Peucker line simplification for one open polyline */
function dpSimplify(pts: [Mm, Mm][], eps: Mm): [Mm, Mm][] {
  if (pts.length < 3) return pts;
  const [x1, y1] = pts[0]!;
  const [x2, y2] = pts[pts.length - 1]!;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1e-9;
  let maxDist = -1;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i]!;
    const dist = Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
    if (dist > maxDist) {
      maxDist = dist;
      idx = i;
    }
  }
  if (maxDist > eps) {
    const left = dpSimplify(pts.slice(0, idx + 1), eps);
    const right = dpSimplify(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0]!, pts[pts.length - 1]!];
}
