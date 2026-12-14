import { arc, bboxOf, chain, dedupe, hline, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0215 — tuck-top, snap-lock bottom box, drawn the way the shop's reference export draws it
 * (250 x 200 x 210 mm). Typed L x W x D are manufacture dimensions. Panels run glue, L, W, L, W-1.
 * The flute used for the file was not recorded, so none of these are tied to board thickness.
 *
 * Features sit at a fixed distance from the panel edge, fold line or flap tip they belong to, so a bigger box
 * grows the panels and keeps the lock details as drawn. The lid depth is not tied to any of L, W, D in the
 * file: `opts.lidDepth` sets it (default below).
 */
export const F0215 = {
  glue: 45,
  glueChamfer: 15,
  lidDepth: 122,
  /** panels 2..4 fold 1.5 above panel 1's bottom fold; the fourth is a mm narrower than W */
  foldStep: 1.5,
  fourthTrim: 1,
  /** the bottom lock flap is W - this deep, and its tongue is `tongue` deep with `tongueR` rounded corners */
  bottomTrim: 2.25,
  tongue: 25,
  tongueR: 13,
  tongueInset: 1.5,
  /** dust flaps at the bottom are this deep */
  dustBottom: 113,
  /** round slot bottoms where two top flaps meet: radius, and how far above the fold line the centre sits */
  slotR: 1,
  slotUp: 0.7,
  /** thumb notch in the first top flap: width, depth, corner radius */
  notchW: 84,
  notchD: 22,
  notchR: 6,
  /** locking tab on the third top flap: width, the height where its shoulders end, corner radius */
  tabW: 83,
  tabShoulder: 22,
  tabR: 6,
  /** dust flaps at the top stop this far below the lid tips */
  dustTip: 4.5,
} as const;

const deg = (d: number): number => (d * Math.PI) / 180;

export function buildF0215(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0215;
  const G = input.opts?.glueFlapWidth ?? R.glue;
  const yT = input.opts?.lidDepth ?? R.lidDepth;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (L < 160 || W < 120 || D < 60) throw new Error('L, W, D are too small for the lock details');
  if (yT < R.dustTip + 40) throw new Error('lid depth is too small');

  const x = [G, G + L, G + L + W, G + 2 * L + W, G + 2 * L + 2 * W - R.fourthTrim];
  const yB1 = yT + D; // panel 1 bottom fold
  const yB = yB1 - R.foldStep; // panels 2..4
  const yTipB = yB1 + (W - R.bottomTrim) + R.tongue;
  const blankW = x[4]!;
  const blankH = yTipB;
  const cy = yT - R.slotUp; // slot arcs are centred a little above the top fold line
  const r = R.slotR;
  const S: Segment[] = [];

  // creases: top fold per panel (cropped by the slot arcs), body folds, bottom folds
  const cropX = Math.sqrt(r * r - R.slotUp * R.slotUp);
  S.push(hline(x[0]! + cropX, x[1]! - cropX, yT, 'crease', 'flap-fold'));
  S.push(hline(x[1]! + cropX, x[2]! - cropX, yT, 'crease', 'flap-fold'));
  S.push(hline(x[2]! + cropX, x[3]! - cropX, yT, 'crease', 'flap-fold'));
  S.push(hline(x[3]! + cropX, x[4]!, yT, 'crease', 'flap-fold'));
  S.push(vline(x[0]!, yT + 0.3, yB, 'crease', 'body-fold'));
  S.push(vline(x[1]!, yT + 0.3, yB1, 'crease', 'body-fold'));
  S.push(vline(x[2]!, yT + 0.3, yB, 'crease', 'body-fold'));
  S.push(vline(x[3]!, yT + 0.3, yB, 'crease', 'body-fold'));
  S.push(hline(x[0]!, x[1]!, yB1, 'crease', 'flap-fold'));
  S.push(hline(x[0]!, x[1]!, yB1 + W - R.bottomTrim, 'crease', 'tongue-fold'));

  // glue tab
  const gc = G * Math.tan(deg(R.glueChamfer));
  S.push(...arc(x[0]!, cy, r, 0, Math.PI / 2, 'cut', 'slot', 12));
  S.push(...chain([[x[0]!, yT + 0.3], [0, yT + 0.3 + gc], [0, yB - gc], [x[0]!, yB]], 'cut', 'glue'));
  S.push(vline(x[0]!, yB, yB1 + W - R.bottomTrim, 'cut', 'flap'));

  // ---- top flaps ----
  // P1: lid with a thumb notch
  const c1 = (x[0]! + x[1]!) / 2;
  const nL = c1 - R.notchW / 2;
  const nR = c1 + R.notchW / 2;
  S.push(
    ...chain([[x[0]! + 1, cy], [x[0]! + 1, 0], [nL - R.notchR, 0]], 'cut', 'lid'),
    ...arc(nL - R.notchR, R.notchR, R.notchR, -Math.PI / 2, 0, 'cut', 'lid', 12),
    ...chain([[nL, R.notchR], [nL, R.notchD], [nR, R.notchD], [nR, R.notchR]], 'cut', 'lid'),
    ...arc(nR + R.notchR, R.notchR, R.notchR, Math.PI, 1.5 * Math.PI, 'cut', 'lid', 12),
    ...chain([[nR + R.notchR, 0], [x[1]! - 1, 0], [x[1]! - 1, cy]], 'cut', 'lid'),
  );
  // slot arc between P1 and P2 (from P1's right edge, round the bottom, up to P2's slanted edge)
  S.push(...arc(x[1]!, cy, r, Math.PI, deg(44.43), 'cut', 'slot', 12));
  // P2: dust flap with a bevelled corner
  const p2r = x[2]! - 1;
  const bevelX = p2r - 99.29;
  const bevelC = R.dustTip + R.notchR;
  S.push(
    ...chain([[x[1]! + 0.72, yT], [p2r - 98, 38.5]], 'cut', 'dust'),
    ...chain([[p2r - 98, 38.5], [p2r - 105.09, 12.05]], 'cut', 'dust'),
    ...arc(bevelX, bevelC, R.tabR, deg(165), deg(270), 'cut', 'dust', 12),
    ...chain([[bevelX, R.dustTip], [p2r, R.dustTip], [p2r, cy]], 'cut', 'dust'),
  );
  S.push(...arc(x[2]!, cy, r, Math.PI, deg(39.8), 'cut', 'slot', 12));
  // P3: locking tab with shoulders
  const c3 = (x[2]! + x[3]!) / 2;
  const tL = c3 - R.tabW / 2;
  const tR = c3 + R.tabW / 2;
  S.push(
    ...chain([[x[2]! + 0.77, yT - 0.06], [tL, R.tabShoulder], [tL, R.tabR]], 'cut', 'tab'),
    ...arc(tL + R.tabR, R.tabR, R.tabR, Math.PI, 1.5 * Math.PI, 'cut', 'tab', 12),
    hline(tL + R.tabR, tR - R.tabR, 0, 'cut', 'tab'),
    ...arc(tR - R.tabR, R.tabR, R.tabR, -Math.PI / 2, 0, 'cut', 'tab', 12),
    ...chain([[tR, R.tabR], [tR, R.tabShoulder], [x[3]! - 0.77, yT - 0.06]], 'cut', 'tab'),
  );
  S.push(...arc(x[3]!, cy, r, 0, deg(140.2), 'cut', 'slot', 12));
  // P4: dust flap, mirror of P2's against the blank's outer edge
  const p4l = x[3]! + 1;
  const bevel4 = p4l + 99.29;
  S.push(
    ...chain([[p4l, cy], [p4l, R.dustTip], [bevel4, R.dustTip]], 'cut', 'dust'),
    ...arc(bevel4, bevelC, R.tabR, deg(-90), deg(15), 'cut', 'dust', 12),
    ...chain([[p4l + 105.09, 12.05], [p4l + 98, 38.5], [x[4]!, yT]], 'cut', 'dust'),
    vline(x[4]!, yT, yB, 'cut', 'edge'),
  );

  // ---- bottom ----
  // P1: lock flap and its rounded tongue; P1's right edge down the flap
  const yTg = yB1 + W - R.bottomTrim;
  S.push(
    vline(x[1]!, yB1, yTg, 'cut', 'flap'),
    hline(x[0]!, x[0]! + R.tongueInset, yTg, 'cut', 'tongue'),
    hline(x[1]! - R.tongueInset, x[1]!, yTg, 'cut', 'tongue'),
    ...chain([[x[0]! + R.tongueInset, yTg], [x[0]! + R.tongueInset, yTipB - R.tongueR]], 'cut', 'tongue'),
    ...arc(x[0]! + R.tongueInset + R.tongueR, yTipB - R.tongueR, R.tongueR, Math.PI, Math.PI / 2, 'cut', 'tongue', 12),
    hline(x[0]! + R.tongueInset + R.tongueR, x[1]! - R.tongueInset - R.tongueR, yTipB, 'cut', 'tongue'),
    ...arc(x[1]! - R.tongueInset - R.tongueR, yTipB - R.tongueR, R.tongueR, Math.PI / 2, 0, 'cut', 'tongue', 12),
    vline(x[1]! - R.tongueInset, yTipB - R.tongueR, yTg, 'cut', 'tongue'),
  );
  // P2: dust flap — a 1.8 mm relief next to P1, then the flap
  const yDb = yB + R.dustBottom;
  S.push(
    ...arc(x[1]! + 1.8, yB1, 1.8, Math.PI, deg(-15.4), 'cut', 'slot', 12),
    ...chain([[x[1]! + 3.54, yB1 - 0.48], [x[1]! + 4.5, yB + 4.5], [x[1]! + 5.5, yDb], [x[2]! - 27.59, yDb], [x[2]! - 1.5, yB]], 'cut', 'dust'),
  );
  // P3 has no bottom flap: a plain cut
  S.push(hline(x[2]! - 1.5, x[3]! + 1.5, yB, 'cut', 'edge'));
  // P4: mirror dust flap
  S.push(
    ...chain([[x[3]! + 1.5, yB], [x[3]! + 27.59, yDb], [x[4]! - 5.5, yDb], [x[4]! - 4.5, yB + 4.5], [x[4]!, yB]], 'cut', 'dust'),
    hline(x[1]! + 2.8, x[2]! - 1.5, yB, 'crease', 'flap-fold'),
    hline(x[3]! + 1.5, x[4]!, yB, 'crease', 'flap-fold'),
  );

  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // fold model: P1..P4 as a tube, lid / dust flaps and the lock flap folded in
  const fp: FoldPanel[] = [
    { ...foldRect('glue', 0, x[0]!, yT, yB), flipTexture: true },
    foldRect('p1', x[0]!, x[1]!, yT, yB1),
    foldRect('p2', x[1]!, x[2]!, yT, yB),
    foldRect('p3', x[2]!, x[3]!, yT, yB),
    foldRect('p4', x[3]!, x[4]!, yT, yB),
    { id: 'lid-t-p1', poly: [[x[0]! + 1, yT], [x[0]! + 1, 0], [nL - R.notchR, 0], [nL, R.notchR], [nL, R.notchD], [nR, R.notchD], [nR, R.notchR], [nR + R.notchR, 0], [x[1]! - 1, 0], [x[1]! - 1, yT]] },
    { id: 'lid-t-p3', poly: [[x[2]! + 0.77, yT], [tL, R.tabShoulder], [tL, R.tabR], [tL + R.tabR, 0], [tR - R.tabR, 0], [tR, R.tabR], [tR, R.tabShoulder], [x[3]! - 0.77, yT]] },
    { id: 'dust-p2-t', poly: [[x[1]! + 0.72, yT], [p2r - 98, 38.5], [p2r - 105.09, 12.05], [bevelX, R.dustTip], [p2r, R.dustTip], [p2r, yT]] },
    { id: 'dust-p4-t', poly: [[p4l, yT], [p4l, R.dustTip], [bevel4, R.dustTip], [p4l + 105.09, 12.05], [p4l + 98, 38.5], [x[4]!, yT]] },
    foldRect('lid-b-p1', x[0]!, x[1]!, yB1, yTg),
    foldRect('tongue-b-p1', x[0]! + R.tongueInset, x[1]! - R.tongueInset, yTg, yTipB),
    { id: 'dust-p2-b', poly: [[x[1]! + 2.8, yB], [x[1]! + 4.5, yB + 4.5], [x[1]! + 5.5, yDb], [x[2]! - 27.59, yDb], [x[2]! - 1.5, yB]] },
    { id: 'dust-p4-b', poly: [[x[3]! + 1.5, yB], [x[3]! + 27.59, yDb], [x[4]! - 5.5, yDb], [x[4]! - 4.5, yB + 4.5], [x[4]!, yB]] },
  ];
  const H = (parent: string, child: string, a: [Mm, Mm], b: [Mm, Mm]): FoldHinge => ({ parent, child, a, b, angleDeg: 90 });
  const hinges: FoldHinge[] = [
    H('p1', 'glue', [x[0]!, yT], [x[0]!, yB]),
    H('p1', 'p2', [x[1]!, yT], [x[1]!, yB]),
    H('p2', 'p3', [x[2]!, yT], [x[2]!, yB]),
    H('p3', 'p4', [x[3]!, yT], [x[3]!, yB]),
    H('p1', 'lid-t-p1', [x[0]! + 1, yT], [x[1]! - 1, yT]),
    H('p3', 'lid-t-p3', [x[2]! + 0.77, yT], [x[3]! - 0.77, yT]),
    H('p2', 'dust-p2-t', [x[1]! + 0.72, yT], [p2r, yT]),
    H('p4', 'dust-p4-t', [p4l, yT], [x[4]!, yT]),
    H('p1', 'lid-b-p1', [x[0]!, yB1], [x[1]!, yB1]),
    H('lid-b-p1', 'tongue-b-p1', [x[0]! + R.tongueInset, yTg], [x[1]! - R.tongueInset, yTg]),
    H('p2', 'dust-p2-b', [x[1]! + 2.8, yB], [x[2]! - 1.5, yB]),
    H('p4', 'dust-p4-b', [x[3]! + 1.5, yB], [x[4]!, yB]),
  ];

  const labels: Label[] = [
    { x: blankW / 2, y: -4, text: `FEFCO 0215 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (x[0]! + x[1]!) / 2, y: (yT + yB1) / 2, text: `L ${round3(L)}`, anchor: 'middle', size: 4 },
    { x: (x[1]! + x[2]!) / 2, y: (yT + yB) / 2, text: `W ${round3(W)}`, anchor: 'middle', size: 4 },
    { x: blankW + 3, y: (yT + yB) / 2, text: `D ${round3(D)}`, anchor: 'start', size: 4 },
  ];
  return {
    style: 'F0215',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'p1', panels: fp, hinges },
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: round3(G),
      tuckDepth: 0,
      panels: [
        { name: 'glue', x0: 0, x1: x[0]! },
        { name: 'back', x0: x[0]!, x1: x[1]! },
        { name: 'side', x0: x[1]!, x1: x[2]! },
        { name: 'front', x0: x[2]!, x1: x[3]! },
        { name: 'side', x0: x[3]!, x1: x[4]! },
      ],
    },
  };
}
