import { bboxOf } from './geometry.ts';
import type { Dieline, FoldHinge, Mm } from './types.ts';
import { round3 } from './units.ts';

/** how far past its own hinge line a flap panel reaches, and which way "outward" is */
interface FlapCandidate {
  hinge: FoldHinge;
  depth: Mm;
  outward: [number, number];
}

/** signed extent of `poly` past its hinge line, and the outward unit normal
 * (pointing from the hinge towards the panel, not towards the box body) */
function depthFromHinge(poly: readonly [Mm, Mm][], hinge: FoldHinge): { depth: Mm; outward: [number, number] } {
  const [ax, ay] = hinge.a;
  const [bx, by] = hinge.b;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  let signedMax = 0;
  for (const [x, y] of poly) {
    const d = (x - ax) * nx + (y - ay) * ny;
    if (Math.abs(d) > Math.abs(signedMax)) signedMax = d;
  }
  const sign = signedMax >= 0 ? 1 : -1;
  return { depth: Math.abs(signedMax), outward: [nx * sign, ny * sign] };
}

/** true when `hinge`'s own orientation matches the orientation of its parent
 * panel's OWN incoming hinge — i.e. `hinge` continues the same fold
 * direction one more level (a sub-flap nested inside another flap, like a
 * tuck's locking tongue inside the tuck flap itself) rather than branching
 * off a wall in a new direction. Root's incoming hinge doesn't exist, so
 * anything hinged straight off the root never counts as "continuing." */
function continuesParentOrientation(fm: NonNullable<Dieline['foldModel']>, hinge: FoldHinge): boolean {
  const parentHinge = fm.hinges.find((h) => h.child === hinge.parent);
  if (!parentHinge) return false;
  const isVertical = (h: FoldHinge) => Math.abs(h.a[0] - h.b[0]) < Math.abs(h.a[1] - h.b[1]);
  return isVertical(hinge) === isVertical(parentHinge);
}

/** chain-groups items whose depths are within ~15% of their neighbour,
 * sorted ascending — clusters "the same physical flap, repeated
 * symmetrically" (e.g. both dust flaps at ~37mm, both lid flaps at ~59mm)
 * separately from a different-depth cluster, without knowing panel counts
 * up front. */
function clusterByDepth(items: FlapCandidate[]): FlapCandidate[][] {
  const sorted = [...items].sort((a, b) => a.depth - b.depth);
  const groups: FlapCandidate[][] = [];
  for (const it of sorted) {
    const last = groups[groups.length - 1];
    if (last && it.depth - last[0]!.depth <= Math.max(last[0]!.depth * 0.15, 1)) last.push(it);
    else groups.push([it]);
  }
  return groups;
}

/**
 * Heuristically finds the glue (paste) flap or the tuck (open) flap on a
 * TRACED import, using only generic fold-tree shape — there's no semantic
 * panel labeling for a verbatim import, unlike a coded/template style's
 * named `glueFlapWidth`/`lidDepth` opts (validated against those: on a coded
 * RTE box built with `glueFlapWidth: 18, lidDepth: 30`, this recovers exactly
 * 18 and 30 from the fold tree alone; also checked against a real raster-
 * traced import).
 *
 * The two kinds need different signals because of how a tube-style box's
 * fold tree is shaped:
 * - Glue flaps hinge on a near-VERTICAL crease — the SAME orientation used
 *   to chain the tube's own walls together (front→side→back→…), so there's
 *   no tree-shape difference between "one more wall" and "the closing glue
 *   tab", and a box's two SIDE walls are often themselves a same-depth pair
 *   (ruling out "prefer a pair" as a signal here); depth is what separates
 *   a wall from the tab — a wall's depth is a real box dimension, the glue
 *   allowance is deliberately much smaller — so this picks the single
 *   shallowest vertical-hinge panel, full stop.
 * - Tuck/lid flaps hinge on a near-HORIZONTAL crease branching OFF a wall (a
 *   fresh direction, not a wall-chain continuation — excluded first via
 *   `continuesParentOrientation`, which also drops a flap's own nested
 *   locking tongue). What's left is typically two clusters: the real tuck
 *   flap, symmetric front+back (a PAIR), and the corner dust flaps, one per
 *   side-panel end (usually a FOUR — and not necessarily deeper than the
 *   real flap, so "shallowest" alone isn't reliable here either). A pair is
 *   preferred over a same-shape depth cluster of any other size; only when
 *   nothing clusters into a pair does this fall back to the shallowest.
 */
function findFlapCandidates(d: Dieline, kind: 'glue' | 'lid'): FlapCandidate[] {
  const fm = d.foldModel;
  if (!fm) return [];
  const wantVertical = kind === 'glue';
  const panelById = new Map(fm.panels.map((p) => [p.id, p]));
  const scored: FlapCandidate[] = [];
  for (const hinge of fm.hinges) {
    if (hinge.child === fm.root) continue;
    const isVertical = Math.abs(hinge.a[0] - hinge.b[0]) < Math.abs(hinge.a[1] - hinge.b[1]);
    if (isVertical !== wantVertical) continue;
    if (kind === 'lid' && continuesParentOrientation(fm, hinge)) continue;
    const panel = panelById.get(hinge.child);
    if (!panel) continue;
    const { depth, outward } = depthFromHinge(panel.poly, hinge);
    if (depth <= 0) continue;
    scored.push({ hinge, depth, outward });
  }
  if (!scored.length) return [];
  if (kind === 'glue') {
    const minDepth = Math.min(...scored.map((s) => s.depth));
    const tol = Math.max(minDepth * 0.15, 1);
    return scored.filter((s) => s.depth - minDepth < tol);
  }
  const groups = clusterByDepth(scored);
  return groups.find((g) => g.length === 2) ?? groups[0]!;
}

/** current glue-flap / tuck-flap depth of an exact import, when the shape has
 * a panel (or matched pair of panels) that looks like one (see
 * `findFlapCandidates`); `undefined` when this shape has no such panel
 * (e.g. a sleeve or tray with no flap) */
export function detectFlapDepths(d: Dieline): { glue?: Mm; lid?: Mm } {
  const glue = findFlapCandidates(d, 'glue')[0];
  const lid = findFlapCandidates(d, 'lid')[0];
  return { glue: glue ? round3(glue.depth) : undefined, lid: lid ? round3(lid.depth) : undefined };
}

/**
 * Stretches ONLY the identified glue/tuck flap panel of a traced import out
 * from its hinge line to `targetDepth`, leaving the rest of the shape (and
 * the hinge crease itself) untouched — unlike `scaleDieline`, which stretches
 * the whole blank. Same blind-stretch caveat applies to the flap's own
 * outline (a curved flap corner distorts under a big depth change). A no-op
 * (returns `d` unchanged) when this shape has no detectable flap of that
 * kind, or the target is not a real improvement over the current depth.
 */
export function setFlapDepth(d: Dieline, kind: 'glue' | 'lid', targetDepth: Mm): Dieline {
  const cands = findFlapCandidates(d, kind);
  if (!cands.length || !(targetDepth > 0)) return d;
  const factor = targetDepth / cands[0]!.depth;
  if (Math.abs(factor - 1) < 1e-6) return d;

  // one 1D stretch per matched hinge (composed — safe as long as the flaps
  // don't spatially overlap, true for the opposite-side pairs this matches)
  const stretch = (x: Mm, y: Mm): [Mm, Mm] => {
    let px = x;
    let py = y;
    for (const { hinge, outward } of cands) {
      const [ax, ay] = hinge.a;
      const [nx, ny] = outward;
      const dist = (px - ax) * nx + (py - ay) * ny;
      if (dist <= 1e-6) continue; // on the hinge line or the body side of it — unmoved
      const fx = px - dist * nx;
      const fy = py - dist * ny;
      px = fx + dist * factor * nx;
      py = fy + dist * factor * ny;
    }
    return [px, py];
  };

  const segments = d.segments.map((s) => {
    const [x1, y1] = stretch(s.x1, s.y1);
    const [x2, y2] = stretch(s.x2, s.y2);
    return { ...s, x1, y1, x2, y2 };
  });
  const labels = d.labels.map((l) => {
    const [x, y] = stretch(l.x, l.y);
    return { ...l, x, y };
  });
  const foldModel = d.foldModel
    ? {
        root: d.foldModel.root,
        panels: d.foldModel.panels.map((p) => ({
          ...p,
          poly: p.poly.map(([x, y]) => stretch(x, y)),
          holes: p.holes?.map((h) => h.map(([x, y]) => stretch(x, y))),
        })),
        hinges: d.foldModel.hinges.map((h) => ({ ...h, a: stretch(h.a[0], h.a[1]), b: stretch(h.b[0], h.b[1]) })),
      }
    : undefined;

  // stretching a flap on the blank's own left/top edge can push its own bbox
  // origin away from (0,0) again — re-normalize, same reason toFixedDieline
  // normalizes on import (see dieline-io): every nesting/render/export
  // consumer assumes local [0,w] x [0,h], no separate origin field.
  const bb = bboxOf(segments);
  const dx = bb.minX;
  const dy = bb.minY;
  const norm = (x: Mm, y: Mm): [Mm, Mm] => [round3(x - dx), round3(y - dy)];
  const normSegments = segments.map((s) => {
    const [x1, y1] = norm(s.x1, s.y1);
    const [x2, y2] = norm(s.x2, s.y2);
    return { ...s, x1, y1, x2, y2 };
  });
  const normLabels = labels.map((l) => {
    const [x, y] = norm(l.x, l.y);
    return { ...l, x, y };
  });
  const normFoldModel = foldModel
    ? {
        root: foldModel.root,
        panels: foldModel.panels.map((p) => ({
          ...p,
          poly: p.poly.map(([x, y]) => norm(x, y)),
          holes: p.holes?.map((h) => h.map(([x, y]) => norm(x, y))),
        })),
        hinges: foldModel.hinges.map((h) => ({ ...h, a: norm(h.a[0], h.a[1]), b: norm(h.b[0], h.b[1]) })),
      }
    : undefined;
  const w = round3(bb.maxX - dx);
  const h = round3(bb.maxY - dy);

  return {
    ...d,
    segments: normSegments,
    labels: normLabels,
    foldModel: normFoldModel,
    bbox: { w, h },
    meta: { ...d.meta, blankWidth: w, blankHeight: h, areaMm2: round3(w * h) },
  };
}
