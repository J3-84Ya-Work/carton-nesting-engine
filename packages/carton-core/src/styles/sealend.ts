import { bboxOf, chain, dedupe, hline } from '../geometry.ts';
import type { BuildInput, Dieline, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { tubeFoldModel } from './fold.ts';
import { type PanelX, baseLabels, bodyAndGlue, panelList, tuckGeom } from './tuck.ts';

const C = packConfig.sealEnd;

/**
 * Seal-end carton (glued top + bottom, 1-2-3 style). 4-panel tube; each end has
 * four flaps folded flat and glued — the two side-panel flaps fold in first, the
 * front/back flaps fold over them and take the glue.
 */
export function buildSealEnd(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g0 = tuckGeom(input, opts);
  const sideFlap = Math.max(4, g0.W - C.clearance);
  const endFlap = Math.max(4, g0.W - C.clearance - C.overlap);
  const ext = Math.max(sideFlap, endFlap);
  const g = { ...g0, topExt: ext, yTop: ext, yBot: ext + g0.D };
  const blankH = ext + g0.D + ext;

  const S: Segment[] = [...bodyAndGlue(g)];
  for (const [eY, s] of [
    [g.yTop, -1],
    [g.yBot, 1],
  ] as const) {
    sealFlap(S, g.xBack, eY, s, endFlap);
    sealFlap(S, g.xSideR, eY, s, sideFlap);
    sealFlap(S, g.xFront, eY, s, endFlap);
    sealFlap(S, g.xSideL, eY, s, sideFlap);
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  return {
    style: 'SEALEND',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel: tubeFoldModel(g, [
      { eY: g.yTop, s: -1, lid: 'back', recv: 'front', lidDepth: endFlap, tongue: 0, dust: sideFlap, recvFlap: endFlap },
      { eY: g.yBot, s: 1, lid: 'back', recv: 'front', lidDepth: endFlap, tongue: 0, dust: sideFlap, recvFlap: endFlap },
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

function sealFlap(S: Segment[], p: PanelX, eY: Mm, s: -1 | 1, depth: Mm): void {
  const w = p.x1 - p.x0;
  const ch = Math.min(C.chamfer, depth / 2, w / 2);
  const tip = eY + s * depth;
  S.push(hline(p.x0, p.x1, eY, 'crease', 'flap-fold'));
  S.push(
    ...chain(
      [
        [p.x0, eY],
        [p.x0, tip - s * ch],
        [p.x0 + ch, tip],
        [p.x1 - ch, tip],
        [p.x1, tip - s * ch],
        [p.x1, eY],
      ],
      'cut',
      'seal',
    ),
  );
}
