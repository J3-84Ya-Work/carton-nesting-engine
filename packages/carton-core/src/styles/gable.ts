import { bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { tubeFoldModel } from './fold.ts';
import { type PanelX, baseLabels, bodyAndGlue, panelList, tuckGeom } from './tuck.ts';

const C = packConfig.gable;

/**
 * Gable-top carton (carry / pour pack). 4-panel tube; the front/back panels are
 * roof panels that fold to a peak, the side panels are reverse-fold gussets, one
 * roof carries a seal strip. Bottom closes with four glued seal-end flaps.
 */
export function buildGable(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g0 = tuckGeom(input, opts);
  const { W, D } = g0;
  const roofH = Math.max(C.roofMin, C.roofFactor * W);
  const seal = C.sealStrip;
  const botFlap = Math.max(4, W - C.clearance);

  const topExt = roofH + seal;
  const g = { ...g0, topExt, yTop: topExt, yBot: topExt + D };
  const blankH = topExt + D + botFlap;

  const S: Segment[] = [...bodyAndGlue(g)];
  const yr = g.yTop - roofH; // roof fold line

  // --- top: gable ---
  // back = plain roof panel
  roofPanel(S, g.xBack, g.yTop, yr, false);
  // front = roof + seal strip
  roofPanel(S, g.xFront, g.yTop, yr, true);
  // side panels = reverse-fold gussets
  for (const sp of [g.xSideR, g.xSideL]) {
    const xc = (sp.x0 + sp.x1) / 2;
    S.push(hline(sp.x0, sp.x1, g.yTop, 'crease', 'flap-fold'));
    S.push(vline(sp.x0, g.yTop, yr, 'cut', 'gusset'));
    S.push(vline(sp.x1, g.yTop, yr, 'cut', 'gusset'));
    S.push(hline(sp.x0, sp.x1, yr, 'cut', 'gusset'));
    S.push(vline(xc, g.yTop, yr, 'crease', 'gusset-fold'));
    S.push(seg(sp.x0, g.yTop, xc, yr, 'crease', 'gusset-fold'));
    S.push(seg(sp.x1, g.yTop, xc, yr, 'crease', 'gusset-fold'));
  }

  // --- bottom: four glued seal flaps ---
  for (const p of [g.xBack, g.xSideR, g.xFront, g.xSideL]) {
    const w = p.x1 - p.x0;
    const ch = Math.min(C.chamfer, botFlap / 2, w / 2);
    const tip = g.yBot + botFlap;
    S.push(hline(p.x0, p.x1, g.yBot, 'crease', 'flap-fold'));
    S.push(
      ...chain(
        [
          [p.x0, g.yBot],
          [p.x0, tip - ch],
          [p.x0 + ch, tip],
          [p.x1 - ch, tip],
          [p.x1, tip - ch],
          [p.x1, g.yBot],
        ],
        'cut',
        'seal',
      ),
    );
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  return {
    style: 'GABLE',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel: tubeFoldModel(g, [
      { eY: g.yTop, s: -1, lid: 'back', recv: 'front', lidDepth: roofH, tongue: seal, dust: roofH * 0.8, recvFlap: roofH },
      { eY: g.yBot, s: 1, lid: 'back', recv: 'front', lidDepth: botFlap, tongue: 0, dust: botFlap, recvFlap: botFlap },
    ]),
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(g.blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(g.blankW * blankH),
      glueFlapWidth: round3(g.G),
      tuckDepth: 0,
      panels: panelList(g),
    },
  };
}

function roofPanel(S: Segment[], p: PanelX, eY: Mm, yr: Mm, withSeal: boolean): void {
  S.push(hline(p.x0, p.x1, eY, 'crease', 'flap-fold'));
  S.push(vline(p.x0, eY, yr, 'cut', 'roof'));
  S.push(vline(p.x1, eY, yr, 'cut', 'roof'));
  if (!withSeal) {
    S.push(hline(p.x0, p.x1, yr, 'cut', 'roof'));
    return;
  }
  const seal = C.sealStrip;
  const ch = Math.min(C.chamfer, seal / 2, (p.x1 - p.x0) / 2);
  const yt = yr - seal;
  S.push(hline(p.x0, p.x1, yr, 'crease', 'flap-fold'));
  S.push(
    ...chain(
      [
        [p.x0, yr],
        [p.x0, yt + ch],
        [p.x0 + ch, yt],
        [p.x1 - ch, yt],
        [p.x1, yt + ch],
        [p.x1, yr],
      ],
      'cut',
      'seal',
    ),
  );
}
