import { arc, bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { tubeFoldModel } from './fold.ts';
import { type PanelX, baseLabels, bodyAndGlue, panelList, tuckGeom } from './tuck.ts';

const C = packConfig.pillow;

/**
 * Pillow pack. 4-panel tube; each end closes with a curved bulge flap on the
 * front/back panels and a curved pinch crease on the side panels — the ends
 * collapse into the classic pillow shape. One end flap has a friction slit.
 */
export function buildPillow(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g0 = tuckGeom(input, opts);
  const { W, D, L } = g0;
  const bulge = C.bulgeFactor * W;
  const ext = bulge;
  const g = { ...g0, topExt: ext, yTop: ext, yBot: ext + D };
  const blankH = ext + D + ext;

  const S: Segment[] = [...bodyAndGlue(g)];

  for (const [eY, s, slit] of [
    [g.yTop, -1, true],
    [g.yBot, 1, false],
  ] as const) {
    // front / back panels: curved bulge flap
    bulgeFlap(S, g.xBack, eY, s, bulge, false);
    bulgeFlap(S, g.xFront, eY, s, bulge, slit);
    // side panels: curved pinch crease + short flat flap
    for (const sp of [g.xSideR, g.xSideL]) {
      pinchSide(S, sp, eY, s, bulge);
    }
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // tubeFoldModel's lid/recvFlap panels are straight rectangles — swap in the
  // real curved bulge outline (same maths as bulgeFlap above) so the end caps
  // fold shut round instead of square.
  const foldModel = tubeFoldModel(g, [
    { eY: g.yTop, s: -1, lid: 'back', recv: 'front', lidDepth: bulge, tongue: 0, dust: bulge * 0.45, recvFlap: bulge },
    { eY: g.yBot, s: 1, lid: 'back', recv: 'front', lidDepth: bulge, tongue: 0, dust: bulge * 0.45, recvFlap: bulge },
  ]);
  for (const [lidId, recvId, eY, s] of [
    ['lid-t', 'recvflap-t', g.yTop, -1],
    ['lid-b', 'recvflap-b', g.yBot, 1],
  ] as const) {
    const lid = foldModel.panels.find((p) => p.id === lidId);
    if (lid) lid.poly = bulgePoly(g.xBack.x0, g.xBack.x1, eY, s, bulge);
    const recv = foldModel.panels.find((p) => p.id === recvId);
    if (recv) recv.poly = bulgePoly(g.xFront.x0, g.xFront.x1, eY, s, bulge);
  }

  return {
    style: 'PILLOW',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(g.blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(g.blankW * blankH),
      glueFlapWidth: round3(g.G),
      tuckDepth: round3(bulge),
      panels: panelList(g),
    },
  };

  /** the curved bulge cap as a fold-panel polygon — same circle as bulgeFlap's 2D arc. */
  function bulgePoly(x0: Mm, x1: Mm, eY: Mm, s: -1 | 1, depth: Mm): [Mm, Mm][] {
    const w = x1 - x0;
    const cx = (x0 + x1) / 2;
    const y0 = eY + s * depth * 0.35;
    const tipY = eY + s * depth;
    const half = w / 2;
    const sag = Math.abs(tipY - y0);
    const r = (half * half + sag * sag) / (2 * sag);
    const acy = tipY - s * r;
    const a0 = Math.atan2(y0 - acy, x0 - cx);
    const a1 = Math.atan2(y0 - acy, x1 - cx);
    const n = Math.max(8, Math.ceil(w / 12));
    const arcPts: [Mm, Mm][] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      arcPts.push([cx + r * Math.cos(a), acy + r * Math.sin(a)]);
    }
    return [[x0, eY], ...arcPts, [x1, eY]];
  }

  function bulgeFlap(o: Segment[], p: PanelX, eY: Mm, s: -1 | 1, depth: Mm, slit: boolean): void {
    const w = p.x1 - p.x0;
    const cx = (p.x0 + p.x1) / 2;
    o.push(hline(p.x0, p.x1, eY, 'crease', 'flap-fold'));
    // side edges up to where the arc starts
    o.push(vline(p.x0, eY, eY + s * depth * 0.35, 'cut', 'pillow'));
    o.push(vline(p.x1, eY, eY + s * depth * 0.35, 'cut', 'pillow'));
    // convex arc across the top (bulge). radius chosen so it passes through the flap corners + the centre tip.
    const y0 = eY + s * depth * 0.35;
    const tipY = eY + s * depth;
    const half = w / 2;
    const sag = Math.abs(tipY - y0);
    const r = (half * half + sag * sag) / (2 * sag);
    const acy = tipY - s * r;
    const a0 = Math.atan2(y0 - acy, p.x0 - cx);
    const a1 = Math.atan2(y0 - acy, p.x1 - cx);
    o.push(...arc(cx, acy, r, a0, a1, 'cut', 'pillow'));
    if (slit) {
      const sw = Math.min(C.slitWidthFactorL * w, w * 0.6);
      o.push(seg(cx - sw / 2, eY + s * C.slitDepth, cx + sw / 2, eY + s * C.slitDepth, 'cut', 'lock'));
    }
  }

  function pinchSide(o: Segment[], p: PanelX, eY: Mm, s: -1 | 1, depth: Mm): void {
    const w = p.x1 - p.x0;
    const cx = (p.x0 + p.x1) / 2;
    o.push(hline(p.x0, p.x1, eY, 'crease', 'flap-fold'));
    // short flat flap
    const fd = depth * 0.45;
    o.push(vline(p.x0, eY, eY + s * fd, 'cut', 'pillow'));
    o.push(vline(p.x1, eY, eY + s * fd, 'cut', 'pillow'));
    o.push(hline(p.x0, p.x1, eY + s * fd, 'cut', 'pillow'));
    // curved pinch crease bowing toward the body
    const pr = C.pinchFactor * w;
    const pcy = eY - s * Math.sqrt(Math.max(1, pr * pr - (w / 2) * (w / 2)));
    const b0 = Math.atan2(eY - pcy, p.x0 - cx);
    const b1 = Math.atan2(eY - pcy, p.x1 - cx);
    o.push(...arc(cx, pcy, pr, b0, b1, 'crease', 'pinch-fold'));
  }
}
