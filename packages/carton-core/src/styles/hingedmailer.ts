import { arc, bboxOf, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldModel, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { foldRect } from './fold.ts';

const C = packConfig.hingedMailer;

/**
 * Rollover hinged-lid mailer — a flat wrap-style mailer with a big rounded
 * "rollover" lid at one end and a plain flap at the other, reinforced side
 * flaps in the middle band. L = length, W = wall stand-up height, D = the
 * bottom band's depth (also the two end-flap depths).
 *
 * ponytail: matches the real Pacdora die's overall silhouette and L/W/D
 * proportions (verified against an actual export — 3D2 bottom band + 2W wall
 * bands landed exactly on the source blank height), not its exact engineering:
 * skips the dozens of small lock-notches and the compound two-radius lid
 * corners (single-radius here) — good for preview/nesting/production sizing,
 * not a drop-in replacement for the original die.
 */
export function buildHingedMailer(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };

  const wallW = D + C.wallClearance;
  const tabW = wallW;

  const xTab0 = 0;
  const xWallL0 = tabW;
  const xB0 = xWallL0 + wallW;
  const xB1 = xB0 + L;
  const xWallR1 = xB1 + wallW;
  const xTabR1 = xWallR1 + tabW;
  const blankW = xTabR1;

  const yTop = D;
  const yA = yTop + W; // wall-back -> bottom
  const yB = yA + D; // bottom -> wall-front
  const yC = yB + W; // wall-front -> pill flap
  const blankH = yC + D;

  const S: Segment[] = [];
  // body creases (across the base column only)
  for (const y of [yTop, yA, yB, yC]) S.push(hline(xB0, xB1, y, 'crease', 'body-fold'));
  // outer body sides, top flap to the lid's own hinge line — the lid draws its
  // own sides below yC so this doesn't run all the way to blankH
  S.push(vline(xB0, 0, yC, 'cut', 'body'));
  S.push(vline(xB1, 0, yC, 'cut', 'body'));

  // top flap (plain) — sides already drawn above
  S.push(hline(xB0, xB1, 0, 'cut', 'flap'));

  // rollover lid — flares out to the tab width as it leaves the hinge (true to
  // the reference: the lid "rolls over" past the base onto the side walls),
  // straight taper, then rounds off at the far end
  const lidFar0 = xWallL0;
  const lidFar1 = xWallR1;
  const r = Math.min(C.lidRadiusFactor * wallW, D * 0.95, (lidFar1 - lidFar0) / 2 - 1);
  S.push(seg(xB0, yC, lidFar0, blankH - r, 'cut', 'lid'));
  S.push(seg(xB1, yC, lidFar1, blankH - r, 'cut', 'lid'));
  S.push(hline(lidFar0 + r, lidFar1 - r, blankH, 'cut', 'lid'));
  // corner centres inset by r from the (unrounded) corner; sweep the short way
  // through the corner's own bisector angle — verified directly, not via the
  // shared roundCorner() helper (unused elsewhere, and its start-angle is wrong)
  S.push(...arc(lidFar0 + r, blankH - r, r, Math.PI, Math.PI / 2, 'cut', 'lid'));
  S.push(...arc(lidFar1 - r, blankH - r, r, 0, Math.PI / 2, 'cut', 'lid'));

  // side walls + tabs run the FULL middle-body height (top-flap crease to lid
  // taper) as one continuous outer edge, matching the real file — only the
  // bottom band's crease actually continues across them (the real die cuts,
  // rather than creases, the wall into thirds there; a plain uncreased flap
  // that folds slightly at that line is a fair stand-in for preview purposes)
  for (const [xHinge, xOuter] of [
    [xB0, xWallL0],
    [xB1, xWallR1],
  ] as const) {
    S.push(vline(xHinge, yTop, yC, 'crease', 'flap-fold'));
    S.push(hline(Math.min(xHinge, xOuter), Math.max(xHinge, xOuter), yTop, 'cut', 'side'));
    S.push(hline(Math.min(xHinge, xOuter), Math.max(xHinge, xOuter), yC, 'cut', 'side'));
    S.push(vline(xOuter, yTop, yC, 'crease', 'flap-fold'));
    S.push(hline(Math.min(xHinge, xOuter), Math.max(xHinge, xOuter), yA, 'crease', 'flap-fold'));
    S.push(hline(Math.min(xHinge, xOuter), Math.max(xHinge, xOuter), yB, 'crease', 'flap-fold'));
  }
  S.push(vline(xTab0, yTop, yC, 'cut', 'tab'));
  S.push(vline(xTabR1, yTop, yC, 'cut', 'tab'));

  const segments = dedupe(S);
  const bb = bboxOf(segments);

  const foldModel: FoldModel = {
    root: 'bottom',
    panels: [
      foldRect('bottom', xB0, xB1, yA, yB),
      foldRect('wall-back', xB0, xB1, yTop, yA),
      foldRect('wall-front', xB0, xB1, yB, yC),
      foldRect('top-flap', xB0, xB1, 0, yTop),
      {
        id: 'pill-flap',
        poly: [
          [xB0, yC],
          [xB1, yC],
          [lidFar1, blankH - r],
          ...roundedCornerPts(lidFar1 - r, blankH - r, r, 0, Math.PI / 2),
          [lidFar1 - r, blankH],
          [lidFar0 + r, blankH],
          ...roundedCornerPts(lidFar0 + r, blankH - r, r, Math.PI / 2, Math.PI),
          [lidFar0, blankH - r],
        ],
      },
      // side walls + tabs span the full middle-body height (top-flap crease to
      // lid taper), one rigid panel each — matches the real continuous outer
      // edge; the hinge below anchors to just the 'bottom' sub-band, which is
      // still a real point on this panel's edge, so the rotation axis is exact
      foldRect('side-l', xWallL0, xB0, yTop, yC),
      foldRect('side-r', xB1, xWallR1, yTop, yC),
      foldRect('tab-l', xTab0, xWallL0, yTop, yC),
      foldRect('tab-r', xWallR1, xTabR1, yTop, yC),
    ],
    hinges: [
      { parent: 'bottom', child: 'wall-back', a: [xB0, yA], b: [xB1, yA], angleDeg: 90 },
      { parent: 'bottom', child: 'wall-front', a: [xB0, yB], b: [xB1, yB], angleDeg: 90 },
      { parent: 'wall-back', child: 'top-flap', a: [xB0, yTop], b: [xB1, yTop], angleDeg: 90 },
      { parent: 'wall-front', child: 'pill-flap', a: [xB0, yC], b: [xB1, yC], angleDeg: 90 },
      { parent: 'bottom', child: 'side-l', a: [xB0, yA], b: [xB0, yB], angleDeg: 90 },
      { parent: 'bottom', child: 'side-r', a: [xB1, yA], b: [xB1, yB], angleDeg: 90 },
      { parent: 'side-l', child: 'tab-l', a: [xWallL0, yA], b: [xWallL0, yB], angleDeg: 90 },
      { parent: 'side-r', child: 'tab-r', a: [xWallR1, yA], b: [xWallR1, yB], angleDeg: 90 },
    ],
  };

  return {
    style: 'HINGEDMAILER',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: [
      { x: blankW / 2, y: -4, text: `hinged-lid mailer ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
      { x: (xB0 + xB1) / 2, y: (yA + yB) / 2, text: `L ${L}`, anchor: 'middle', size: 4 },
    ],
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: round3(D),
      panels: [
        { name: 'side-l', x0: xTab0, x1: xB0 },
        { name: 'base', x0: xB0, x1: xB1 },
        { name: 'side-r', x0: xB1, x1: xTabR1 },
      ],
    },
  };
}

/** points along a quarter-circle arc, for a fold-panel polygon (mirrors geometry.ts's arc()) */
function roundedCornerPts(cx: Mm, cy: Mm, r: Mm, a0: number, a1: number, n = 8): [Mm, Mm][] {
  const pts: [Mm, Mm][] = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}
