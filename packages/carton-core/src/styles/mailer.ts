import { bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldModel, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { foldRect } from './fold.ts';

const C = packConfig.mailer;

/**
 * Roll-end tuck-front mailer (FEFCO 0427 family) — the e-commerce box.
 * Vertical strip: base → back wall → lid → front wall → tuck flap. Side walls
 * on the base and lid fold in; end walls carry dust wings. L = length,
 * W = depth, D = wall height.
 */
export function buildMailer(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };

  const tuck = Math.min(C.tuckMax, C.tuckFactorW * W);
  // dust wings fold flat against the side walls — limited by the side-wall width
  const wing = Math.max(4, Math.min(W - C.clearance, D - 2));

  // x: [0,D] side wall | [D, D+L] body | [D+L, 2D+L] side wall
  const bx0 = D;
  const bx1 = D + L;
  const blankW = 2 * D + L;

  // y (bottom→top): base(W) · back(D) · lid(W) · front(D) · tuck(tuck)
  const yBase0 = 0;
  const yBase1 = W;
  const yBack1 = W + D;
  const yLid1 = 2 * W + D;
  const yFront1 = 2 * W + 2 * D;
  const yTuck1 = 2 * W + 2 * D + tuck;
  const blankH = yTuck1;

  const S: Segment[] = [];

  // ---- body creases (horizontal fold lines across the L-wide body) ----
  S.push(hline(bx0, bx1, yBase1, 'crease', 'body-fold')); // base -> back
  S.push(hline(bx0, bx1, yBack1, 'crease', 'body-fold')); // back -> lid
  S.push(hline(bx0, bx1, yLid1, 'crease', 'body-fold')); // lid -> front
  S.push(hline(bx0, bx1, yFront1, 'crease', 'body-fold')); // front -> tuck flap
  // body side folds (base + lid segments attach side walls)
  for (const x of [bx0, bx1]) {
    S.push(vline(x, yBase0, yBase1, 'crease', 'flap-fold')); // base side
    S.push(vline(x, yBack1, yLid1, 'crease', 'flap-fold')); // lid side
  }

  // ---- base front edge = blank bottom, with a slot the tuck drops into ----
  const sw = Math.min(C.slotWidthFactorL * L, L * 0.5);
  const scx = (bx0 + bx1) / 2;
  S.push(hline(bx0, scx - sw / 2, yBase0, 'cut', 'rim'));
  S.push(
    ...chain(
      [
        [scx - sw / 2, yBase0],
        [scx - sw / 2, yBase0 + C.slotDepth],
        [scx + sw / 2, yBase0 + C.slotDepth],
        [scx + sw / 2, yBase0],
      ],
      'perf',
      'slot',
    ),
  );
  S.push(hline(scx + sw / 2, bx1, yBase0, 'cut', 'rim'));

  // ---- side walls on base + lid, dust wings on the end walls ----
  for (const [bodyEdge, outer, dir] of [
    [bx0, 0, -1],
    [bx1, blankW, 1],
  ] as const) {
    for (const [wy0, wy1] of [
      [yBase0, yBase1],
      [yBack1, yLid1],
    ] as const) {
      // side wall = full-depth flap (D wide) hinged on the body edge
      S.push(vline(outer, wy0, wy1, 'cut', 'side-wall'));
      S.push(hline(Math.min(bodyEdge, outer), Math.max(bodyEdge, outer), wy0, 'cut', 'side-wall'));
      S.push(hline(Math.min(bodyEdge, outer), Math.max(bodyEdge, outer), wy1, 'cut', 'side-wall'));
    }
    for (const [wy0, wy1] of [
      [yBase1, yBack1],
      [yLid1, yFront1],
    ] as const) {
      dustWing(S, bodyEdge, wy0, wy1, dir);
    }
  }

  // ---- tuck flap on the front wall ----
  const relief = C.tuckRelief;
  const ch = C.tuckChamfer;
  const t0 = bx0 + relief;
  const t1 = bx1 - relief;
  S.push(seg(bx0, yFront1, t0, yFront1, 'cut', 'tuck'));
  S.push(seg(t1, yFront1, bx1, yFront1, 'cut', 'tuck'));
  S.push(
    ...chain(
      [
        [t0, yFront1],
        [t0, yTuck1 - ch],
        [t0 + ch, yTuck1],
        [t1 - ch, yTuck1],
        [t1, yTuck1 - ch],
        [t1, yFront1],
      ],
      'cut',
      'tuck',
    ),
  );

  const dl = dedupe(S);
  const bb = bboxOf(dl);

  const wc = Math.min(C.wingChamfer, D / 2, wing / 2);
  const wingPoly = (hx: Mm, wy0: Mm, wy1: Mm, dir: -1 | 1): [Mm, Mm][] => [
    [hx, wy0],
    [hx + dir * (wing - wc), wy0],
    [hx + dir * wing, wy0 + wc],
    [hx + dir * wing, wy1 - wc],
    [hx + dir * (wing - wc), wy1],
    [hx, wy1],
  ];
  const foldModel: FoldModel = {
    root: 'base',
    panels: [
      foldRect('base', bx0, bx1, yBase0, yBase1),
      foldRect('wall-back', bx0, bx1, yBase1, yBack1),
      foldRect('lid', bx0, bx1, yBack1, yLid1),
      foldRect('wall-front', bx0, bx1, yLid1, yFront1),
      { id: 'tuck', poly: [[t0, yFront1], [t1, yFront1], [t1, yTuck1 - ch], [t1 - ch, yTuck1], [t0 + ch, yTuck1], [t0, yTuck1 - ch]] },
      foldRect('sw-base-l', 0, bx0, yBase0, yBase1),
      foldRect('sw-base-r', bx1, blankW, yBase0, yBase1),
      foldRect('sw-lid-l', 0, bx0, yBack1, yLid1),
      foldRect('sw-lid-r', bx1, blankW, yBack1, yLid1),
      { id: 'dw-bl', poly: wingPoly(bx0, yBase1, yBack1, -1) },
      { id: 'dw-br', poly: wingPoly(bx1, yBase1, yBack1, 1) },
      { id: 'dw-fl', poly: wingPoly(bx0, yLid1, yFront1, -1) },
      { id: 'dw-fr', poly: wingPoly(bx1, yLid1, yFront1, 1) },
    ],
    hinges: [
      { parent: 'base', child: 'wall-back', a: [bx0, yBase1], b: [bx1, yBase1], angleDeg: 90 },
      { parent: 'wall-back', child: 'lid', a: [bx0, yBack1], b: [bx1, yBack1], angleDeg: 90 },
      { parent: 'lid', child: 'wall-front', a: [bx0, yLid1], b: [bx1, yLid1], angleDeg: 90 },
      { parent: 'wall-front', child: 'tuck', a: [bx0, yFront1], b: [bx1, yFront1], angleDeg: 90 },
      { parent: 'base', child: 'sw-base-l', a: [bx0, yBase0], b: [bx0, yBase1], angleDeg: 90 },
      { parent: 'base', child: 'sw-base-r', a: [bx1, yBase0], b: [bx1, yBase1], angleDeg: 90 },
      { parent: 'lid', child: 'sw-lid-l', a: [bx0, yBack1], b: [bx0, yLid1], angleDeg: 90 },
      { parent: 'lid', child: 'sw-lid-r', a: [bx1, yBack1], b: [bx1, yLid1], angleDeg: 90 },
      { parent: 'wall-back', child: 'dw-bl', a: [bx0, yBase1], b: [bx0, yBack1], angleDeg: 90 },
      { parent: 'wall-back', child: 'dw-br', a: [bx1, yBase1], b: [bx1, yBack1], angleDeg: 90 },
      { parent: 'wall-front', child: 'dw-fl', a: [bx0, yLid1], b: [bx0, yFront1], angleDeg: 90 },
      { parent: 'wall-front', child: 'dw-fr', a: [bx1, yLid1], b: [bx1, yFront1], angleDeg: 90 },
    ],
  };

  return {
    style: 'MAILER',
    product: input.product,
    board: input.board,
    opts,
    segments: dl,
    labels: [
      { x: blankW / 2, y: -4, text: `mailer ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
      { x: (bx0 + bx1) / 2, y: yBase1 / 2, text: `base ${L} x ${W}`, anchor: 'middle', size: 3 },
      { x: (bx0 + bx1) / 2, y: (yBack1 + yBase1) / 2, text: `wall ${D}`, anchor: 'middle', size: 3 },
    ],
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'horizontal',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: round3(tuck),
      panels: [
        { name: 'side-l', x0: 0, x1: bx0 },
        { name: 'body', x0: bx0, x1: bx1 },
        { name: 'side-r', x0: bx1, x1: blankW },
      ],
    },
  };

  function dustWing(seg2: Segment[], hingeX: Mm, wy0: Mm, wy1: Mm, dir: -1 | 1): void {
    const wc = Math.min(C.wingChamfer, (wy1 - wy0) / 2, wing / 2);
    seg2.push(vline(hingeX, wy0, wy1, 'crease', 'flap-fold'));
    seg2.push(
      ...chain(
        [
          [hingeX, wy0],
          [hingeX + dir * (wing - wc), wy0],
          [hingeX + dir * wing, wy0 + wc],
          [hingeX + dir * wing, wy1 - wc],
          [hingeX + dir * (wing - wc), wy1],
          [hingeX, wy1],
        ],
        'cut',
        'wing',
      ),
    );
  }
}
