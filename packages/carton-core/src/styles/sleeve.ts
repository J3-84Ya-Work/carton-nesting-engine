import { bboxOf, dedupe, hline } from '../geometry.ts';
import type { BuildInput, Dieline, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { tubeFoldModel } from './fold.ts';
import { baseLabels, bodyAndGlue, panelList, tuckGeom } from './tuck.ts';

/** open-ended sleeve: 4-panel tube + glue seam, no end flaps. */
export function buildSleeve(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g0 = tuckGeom(input, opts);
  const g = { ...g0, topExt: 0, yTop: 0, yBot: g0.D };
  const blankH = g0.D;

  const S: Segment[] = [...bodyAndGlue(g)];
  // open rims across all four body panels, top and bottom
  S.push(hline(g.xBack.x0, g.blankW, 0, 'cut', 'rim'));
  S.push(hline(g.xBack.x0, g.blankW, g.D, 'cut', 'rim'));

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  return {
    style: 'SLEEVE',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel: tubeFoldModel(g, []),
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
