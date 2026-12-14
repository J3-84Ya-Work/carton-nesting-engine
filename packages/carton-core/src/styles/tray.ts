import { bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldModel, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { foldRect } from './fold.ts';

const C = packConfig.tray;
const CL = packConfig.crashLock;

/**
 * Four-corner tray. Cross blank: L×W base, four walls of height D folded up on
 * the base edges. `crashLock: false` → each end-wall corner has a glue tab.
 * `crashLock: true` → an auto-locking diagonal-fold corner gusset (no glue).
 *   L = base length, W = base width, D = wall height.
 */
export function buildTray(input: BuildInput, crashLock = false): Dieline {
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const H = D;
  const cfg = crashLock ? CL : C;
  const td = Math.min(cfg.tabMax, cfg.tabFactor * H, H - 3);
  const tp = Math.min(cfg.tabTaper, td / 2);

  const x0 = H;
  const x1 = H + L; // base left / right
  const y0 = H;
  const y1 = H + W; // base top / bottom
  const blankW = 2 * H + L;
  const blankH = 2 * H + W;

  const S: Segment[] = [];

  // base perimeter = the four wall folds
  S.push(hline(x0, x1, y0, 'crease', 'base-fold'));
  S.push(hline(x0, x1, y1, 'crease', 'base-fold'));
  S.push(vline(x0, y0, y1, 'crease', 'base-fold'));
  S.push(vline(x1, y0, y1, 'crease', 'base-fold'));

  // end walls (back = above base, front = below) + corner tabs hinged on the vertical edges
  for (const [wy0, wy1, s] of [
    [0, y0, -1],
    [y1, blankH, 1],
  ] as const) {
    // outer edge of the end wall
    S.push(hline(x0, x1, s < 0 ? wy0 : wy1, 'cut', 'wall'));
    // wall-to-tab folds
    S.push(vline(x0, wy0, wy1, 'crease', 'flap-fold'));
    S.push(vline(x1, wy0, wy1, 'crease', 'flap-fold'));
    // corner glue tabs, one at each end of the wall
    cornerTab(S, x0, wy0, wy1, -1);
    cornerTab(S, x1, wy0, wy1, 1);
  }

  // side walls
  S.push(vline(0, y0, y1, 'cut', 'wall')); // left outer
  S.push(vline(blankW, y0, y1, 'cut', 'wall')); // right outer
  S.push(hline(0, x0, y0, 'cut', 'wall')); // left wall top edge
  S.push(hline(0, x0, y1, 'cut', 'wall')); // left wall bottom edge
  S.push(hline(x1, blankW, y0, 'cut', 'wall'));
  S.push(hline(x1, blankW, y1, 'cut', 'wall'));

  const dl = dedupe(S);
  const bb = bboxOf(dl);

  const wallAngle = 90;
  const tabAngle = crashLock ? 55 : 90;
  const foldModel: FoldModel = {
    root: 'base',
    panels: [
      foldRect('base', x0, x1, y0, y1),
      foldRect('wall-back', x0, x1, 0, y0),
      foldRect('wall-front', x0, x1, y1, blankH),
      foldRect('wall-left', 0, x0, y0, y1),
      foldRect('wall-right', x1, blankW, y0, y1),
      { id: 'tab-bl', poly: [[x0, 0], [x0 - td, tp], [x0 - td, y0 - tp], [x0, y0]] },
      { id: 'tab-br', poly: [[x1, 0], [x1 + td, tp], [x1 + td, y0 - tp], [x1, y0]] },
      { id: 'tab-fl', poly: [[x0, y1], [x0 - td, y1 + tp], [x0 - td, blankH - tp], [x0, blankH]] },
      { id: 'tab-fr', poly: [[x1, y1], [x1 + td, y1 + tp], [x1 + td, blankH - tp], [x1, blankH]] },
    ],
    hinges: [
      { parent: 'base', child: 'wall-back', a: [x0, y0], b: [x1, y0], angleDeg: wallAngle },
      { parent: 'base', child: 'wall-front', a: [x0, y1], b: [x1, y1], angleDeg: wallAngle },
      { parent: 'base', child: 'wall-left', a: [x0, y0], b: [x0, y1], angleDeg: wallAngle },
      { parent: 'base', child: 'wall-right', a: [x1, y0], b: [x1, y1], angleDeg: wallAngle },
      { parent: 'wall-back', child: 'tab-bl', a: [x0, 0], b: [x0, y0], angleDeg: tabAngle },
      { parent: 'wall-back', child: 'tab-br', a: [x1, 0], b: [x1, y0], angleDeg: tabAngle },
      { parent: 'wall-front', child: 'tab-fl', a: [x0, y1], b: [x0, blankH], angleDeg: tabAngle },
      { parent: 'wall-front', child: 'tab-fr', a: [x1, y1], b: [x1, blankH], angleDeg: tabAngle },
    ],
  };

  return {
    style: crashLock ? 'CRASHLOCK' : 'TRAY',
    product: input.product,
    board: input.board,
    opts,
    segments: dl,
    labels: [
      { x: (x0 + x1) / 2, y: -4, text: `tray ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
      { x: (x0 + x1) / 2, y: (y0 + y1) / 2, text: `base ${L} x ${W}`, anchor: 'middle', size: 4 },
      { x: (x0 + x1) / 2, y: y0 / 2, text: `wall ${D}`, anchor: 'middle', size: 3 },
    ],
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'horizontal',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [
        { name: 'left-wall', x0: 0, x1: x0 },
        { name: 'base', x0, x1 },
        { name: 'right-wall', x0: x1, x1: blankW },
      ],
    },
  };

  /** corner tab hinged on the vertical line `hx`, reaching `dir` outward by td. Crash-lock adds the auto-fold diagonal. */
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
    if (crashLock) {
      // diagonal from the hinge corner to the opposite outer corner — folds the gusset triangular
      s.push(seg(hx, wy0, ox, wy1 - tp, 'crease', 'lock-fold'));
    }
  }
}
