import { bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldModel, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { foldRect } from './fold.ts';

const C = packConfig.rett;

/**
 * Reverse-end tuck tray (tuck-top tray). Four-corner glued tray base with a lid
 * hinged off the back wall that folds over and tucks behind the front wall.
 * L = base length, W = base width, D = wall height.
 */
export function buildRett(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };

  const H = D;
  const td = Math.min(C.tabMax, C.tabFactor * H, H - 3);
  const tp = Math.min(C.tabTaper, td / 2);
  const lt = Math.min(C.tuckMax, C.tuckFactorD * D); // lid tuck flap depth
  const rel = C.tuckRelief;

  const bx0 = H;
  const bx1 = H + L;
  const blankW = 2 * H + L;

  const yTuck0 = 0;
  const yLid0 = lt;
  const yBack0 = lt + W;
  const yBase0 = lt + W + H;
  const yBase1 = lt + 2 * W + H;
  const yFront1 = lt + 2 * W + 2 * H;
  const blankH = yFront1;

  const S: Segment[] = [];

  // base perimeter folds
  S.push(hline(bx0, bx1, yBase0, 'crease', 'base-fold'));
  S.push(hline(bx0, bx1, yBase1, 'crease', 'base-fold'));
  S.push(vline(bx0, yBase0, yBase1, 'crease', 'base-fold'));
  S.push(vline(bx1, yBase0, yBase1, 'crease', 'base-fold'));

  // back wall + lid + lid tuck folds
  S.push(hline(bx0, bx1, yBack0, 'crease', 'flap-fold')); // back -> lid
  S.push(hline(bx0, bx1, yLid0, 'crease', 'flap-fold')); // lid -> lid tuck

  // end-wall corner tabs (back + front), hinged on the vertical edges
  for (const [wy0, wy1] of [
    [yBack0, yBase0],
    [yBase1, yFront1],
  ] as const) {
    S.push(vline(bx0, wy0, wy1, 'crease', 'flap-fold'));
    S.push(vline(bx1, wy0, wy1, 'crease', 'flap-fold'));
    cornerTab(S, bx0, wy0, wy1, -1);
    cornerTab(S, bx1, wy0, wy1, 1);
  }
  // end-wall outer edges
  S.push(hline(bx0, bx1, yFront1, 'cut', 'wall'));

  // side walls
  S.push(vline(0, yBase0, yBase1, 'cut', 'wall'));
  S.push(vline(blankW, yBase0, yBase1, 'cut', 'wall'));
  S.push(hline(0, bx0, yBase0, 'cut', 'wall'));
  S.push(hline(0, bx0, yBase1, 'cut', 'wall'));
  S.push(hline(bx1, blankW, yBase0, 'cut', 'wall'));
  S.push(hline(bx1, blankW, yBase1, 'cut', 'wall'));

  // lid: free side edges + chamfered tuck flap
  S.push(vline(bx0, yLid0, yBack0, 'cut', 'lid'));
  S.push(vline(bx1, yLid0, yBack0, 'cut', 'lid'));
  const t0 = bx0 + rel;
  const t1 = bx1 - rel;
  const chf = Math.min(4, lt / 2);
  S.push(seg(bx0, yLid0, t0, yLid0, 'cut', 'tuck'));
  S.push(seg(t1, yLid0, bx1, yLid0, 'cut', 'tuck'));
  S.push(
    ...chain(
      [
        [t0, yLid0],
        [t0, yTuck0 + chf],
        [t0 + chf, yTuck0],
        [t1 - chf, yTuck0],
        [t1, yTuck0 + chf],
        [t1, yLid0],
      ],
      'cut',
      'tuck',
    ),
  );

  const dl = dedupe(S);
  const bb = bboxOf(dl);

  const foldModel: FoldModel = {
    root: 'base',
    panels: [
      foldRect('base', bx0, bx1, yBase0, yBase1),
      foldRect('wall-front', bx0, bx1, yBase1, yFront1),
      foldRect('wall-back', bx0, bx1, yBack0, yBase0),
      foldRect('lid', bx0, bx1, yLid0, yBack0),
      { id: 'lid-tuck', poly: [[t0, yLid0], [t1, yLid0], [t1, yTuck0 + chf], [t1 - chf, yTuck0], [t0 + chf, yTuck0], [t0, yTuck0 + chf]] },
      foldRect('wall-left', 0, bx0, yBase0, yBase1),
      foldRect('wall-right', bx1, blankW, yBase0, yBase1),
      { id: 'tab-bl', poly: [[bx0, yBack0], [bx0 - td, yBack0 + tp], [bx0 - td, yBase0 - tp], [bx0, yBase0]] },
      { id: 'tab-br', poly: [[bx1, yBack0], [bx1 + td, yBack0 + tp], [bx1 + td, yBase0 - tp], [bx1, yBase0]] },
      { id: 'tab-fl', poly: [[bx0, yBase1], [bx0 - td, yBase1 + tp], [bx0 - td, yFront1 - tp], [bx0, yFront1]] },
      { id: 'tab-fr', poly: [[bx1, yBase1], [bx1 + td, yBase1 + tp], [bx1 + td, yFront1 - tp], [bx1, yFront1]] },
    ],
    hinges: [
      { parent: 'base', child: 'wall-front', a: [bx0, yBase1], b: [bx1, yBase1], angleDeg: 90 },
      { parent: 'base', child: 'wall-back', a: [bx0, yBase0], b: [bx1, yBase0], angleDeg: 90 },
      { parent: 'wall-back', child: 'lid', a: [bx0, yBack0], b: [bx1, yBack0], angleDeg: 90 },
      { parent: 'lid', child: 'lid-tuck', a: [bx0, yLid0], b: [bx1, yLid0], angleDeg: 90 },
      { parent: 'base', child: 'wall-left', a: [bx0, yBase0], b: [bx0, yBase1], angleDeg: 90 },
      { parent: 'base', child: 'wall-right', a: [bx1, yBase0], b: [bx1, yBase1], angleDeg: 90 },
      { parent: 'wall-back', child: 'tab-bl', a: [bx0, yBack0], b: [bx0, yBase0], angleDeg: 90 },
      { parent: 'wall-back', child: 'tab-br', a: [bx1, yBack0], b: [bx1, yBase0], angleDeg: 90 },
      { parent: 'wall-front', child: 'tab-fl', a: [bx0, yBase1], b: [bx0, yFront1], angleDeg: 90 },
      { parent: 'wall-front', child: 'tab-fr', a: [bx1, yBase1], b: [bx1, yFront1], angleDeg: 90 },
    ],
  };

  return {
    style: 'RETT',
    product: input.product,
    board: input.board,
    opts,
    segments: dl,
    labels: [
      { x: (bx0 + bx1) / 2, y: -4, text: `tuck-top tray ${round3(blankW)} x ${round3(blankH)}`, anchor: 'middle', size: 4 },
      { x: (bx0 + bx1) / 2, y: (yBase0 + yBase1) / 2, text: `base ${L} x ${W}`, anchor: 'middle', size: 4 },
    ],
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'horizontal',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: round3(lt),
      panels: [
        { name: 'left-wall', x0: 0, x1: bx0 },
        { name: 'base', x0: bx0, x1: bx1 },
        { name: 'right-wall', x0: bx1, x1: blankW },
      ],
    },
  };

  function cornerTab(s: Segment[], hx: Mm, wy0: Mm, wy1: Mm, dir: -1 | 1): void {
    const ox = hx + dir * td;
    s.push(
      ...chain(
        [
          [hx, wy0],
          [ox, wy0 + tp],
          [ox, wy1 - tp],
          [hx, wy1],
        ],
        'cut',
        'corner-tab',
      ),
    );
  }
}
