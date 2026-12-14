import { arc, bboxOf, chain, dedupe, ellipseArc, hline, mirrorY, seg, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0427 — roll-end tray with a locking cover, drawn the way the shop's reference export draws it
 * (315 x 202 x 62 mm). Typed L x W x D are manufacture dimensions. Panels run left wall, floor (W), end wall (D),
 * cover (W + 1.5), tuck wall (D). Features sit at a fixed distance from the edge or fold they belong to, so a bigger
 * box grows the panels and keeps the lock details as drawn. The flute used for the file was not recorded.
 *
 * The reference file draws the bottom-right tuck tab as a near-full circle, which is a fault in the file: both tuck
 * tabs here use the quarter-round the top one shows.
 */
export const F0427 = {
  /** floor's wall + roll + inner flap: the wall is D, the roll this deep, the inner flap D - innerTrim, its tip `tip` from the edge */
  roll: 5,
  innerTrim: 2.25,
  tip: 3.75,
  /** inner flap edges: 1.5 in from the wall, with the slanted shoulder over the roll */
  shoulder: 1.5,
  /** locking lugs on the inner flap and the matching round slots in the floor (centred about the floor, +/- lugAt) */
  lugAt: 40,
  lugTop: 36,
  lugBase: 39,
  lugBaseBottom: 40,
  slotLen: 35,
  slotR: 2.5,
  /** wall flaps: the left wall's 1/2/3-mm offsets below the floor fold, and the flap depth */
  leftFold: 2.5,
  endFold: 1.5,
  coverFold: 5,
  tuckFold: 1.5,
  flapDepth: 81,
  /** the left wall, cover and tuck wall relative to D / W */
  leftTrim: 1.5,
  coverGrow: 1.5,
  /** slots between flaps */
  slit: 3,
  /** cover flap: height D - this, corner radius, corner centres measured from the cover edges, slant angle */
  coverTrim: 1.5,
  coverR: 15,
  coverCL: 32.6,
  coverCR: 33.57,
  /** tuck tab: height, corner radius, inset from the cover edge */
  tuckH: 52,
  tuckR: 13,
  tuckInset: 1,
} as const;

export function buildF0427(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0427;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (W < 110 || D < 40 || L < 140) throw new Error('L, W, D are too small for the lock details');

  const xA0 = D - R.leftTrim;
  const xA1 = xA0 + W;
  const xB1 = xA1 + D;
  const xC1 = xB1 + W + R.coverGrow;
  const xD1 = xC1 + D;
  const yI = R.tip + D - R.innerTrim; // inner flap / roll fold
  const yR = yI + R.roll; // roll / wall fold
  const yF = yR + D; // wall / floor fold
  const yF1 = yF + L;
  const blankH = yF1 + yF;
  const mid = blankH / 2;
  const cA = (xA0 + xA1) / 2;
  const pi = Math.PI;
  const yLeft = yF + R.leftFold;
  const yB = yF + R.endFold;
  const yC = yF + R.coverFold;
  const yD = yF + R.tuckFold;
  const tipLeft = yLeft - R.flapDepth;
  const tipB = yB - R.flapDepth;
  const tipC = yC - (D - R.coverTrim);
  const lugX = [cA - R.lugAt, cA + R.lugAt] as const;

  const T: Segment[] = [];
  // left wall's end flap and the round-bottomed slit beside the floor
  T.push(hline(0, xA0 - R.slit, tipLeft, 'cut', 'left'), vline(xA0 - R.slit, tipLeft, yF + 1, 'cut', 'left'));
  T.push(...arc(xA0 - R.slit / 2, yF + 1, R.slit / 2, 0, pi, 'cut', 'slit', 16));
  T.push(hline(0, xA0 - 1.5, yLeft, 'crease', 'left-fold'));
  // floor: wall, roll and inner flap with its lugs
  T.push(vline(xA0, yR, yF + 1, 'cut', 'wall'), ...chain([[xA0, yR], [xA0 + R.shoulder, yI], [xA0 + R.shoulder, R.tip]], 'cut', 'inner'));
  T.push(...chain([[xA1 - R.shoulder, R.tip], [xA1 - R.shoulder, yI], [xA1, yR]], 'cut', 'inner'), vline(xA1, yR, yF, 'cut', 'wall'));
  T.push(hline(xA0 + R.shoulder, xA1 - R.shoulder, yI, 'crease', 'roll-fold'), hline(xA0, xA1, yR, 'crease', 'wall-fold'));
  // wall / floor fold, broken by the two round slots
  const slots = lugX.map((cx) => [cx - R.slotLen / 2, cx + R.slotLen / 2] as const);
  let xs = xA0;
  for (const [a, b] of slots) {
    T.push(hline(xs, a, yF, 'crease', 'wall-fold'));
    T.push(hline(a, b, yF, 'cut', 'slot'), hline(a, b, yF + 2 * R.slotR, 'cut', 'slot'));
    T.push(...arc(b, yF + R.slotR, R.slotR, -pi / 2, pi / 2, 'cut', 'slot', 8), ...arc(a, yF + R.slotR, R.slotR, pi / 2, 1.5 * pi, 'cut', 'slot', 8));
    xs = b;
  }
  T.push(hline(xs, xA1, yF, 'crease', 'wall-fold'));
  // end wall B: flap, slit
  T.push(...arc(xA1 + R.slit / 2, yF, R.slit / 2, 0, pi, 'cut', 'slit', 16));
  T.push(vline(xA1 + R.slit, yF, tipB, 'cut', 'end'), hline(xA1 + R.slit, xB1 - 1, tipB, 'cut', 'end'), vline(xB1 - 1, tipB, yC - 1, 'cut', 'end'));
  T.push(hline(xA1 + 1.5, xB1 - 1, yB, 'crease', 'end-fold'));
  // relief between B and the cover, cover flap with its slanted, rounded sides
  T.push(...arc(xB1, yC - 1, 1, pi, pi / 2, 'cut', 'slit', 8), ...ellipseArc(xB1, yC - 1, 1.42, 1, pi / 2, 0, 'cut', 'slit', 8));
  const cL = xB1 + R.coverCL;
  const cR = xC1 - R.coverCR;
  const cy = tipC + R.coverR;
  const a20 = (20 * pi) / 180;
  const a19 = (19 * pi) / 180;
  T.push(
    seg(xB1 + 1.42, yC - 1, cL - R.coverR * Math.cos(a19), cy - R.coverR * Math.sin(a19), 'cut', 'cover'),
    ...arc(cL, cy, R.coverR, pi + a19, 1.5 * pi, 'cut', 'cover', 12),
    hline(cL, cR, tipC, 'cut', 'cover'),
    ...arc(cR, cy, R.coverR, -pi / 2, -a20, 'cut', 'cover', 12),
    seg(cR + R.coverR * Math.cos(a20), cy - R.coverR * Math.sin(a20), xC1 - 1.41, yC - 1, 'cut', 'cover'),
  );
  T.push(...ellipseArc(xC1, yC - 1, 1.41, 1, pi, pi / 2, 'cut', 'slit', 8), ...arc(xC1, yC - 1, 1, 0, pi / 2, 'cut', 'slit', 8));
  T.push(hline(xB1, xC1, yC, 'crease', 'cover-fold'));
  // tuck wall: tab with a rounded corner and a quarter-ellipse edge
  const tx = xC1 + R.tuckInset;
  const tcx = tx + R.tuckR;
  const tTop = yD - R.tuckH;
  T.push(
    vline(tx, yC - 1, tTop + R.tuckR, 'cut', 'tuck'),
    ...arc(tcx, tTop + R.tuckR, R.tuckR, pi, 1.5 * pi, 'cut', 'tuck', 12),
    ...ellipseArc(tcx, yD, xD1 - 2.5 - tcx, R.tuckH, -pi / 2, 0, 'cut', 'tuck', 16),
    seg(xD1 - 2.5, yD, xD1, yD + 2.5, 'cut', 'tuck'),
    hline(xC1 + 1, xD1 - 2.5, yD, 'crease', 'tuck-fold'),
  );

  // inner flap tips with their lugs: the file's bottom lugs are a half mm wider at the base than the top ones
  const lugEdge = (base: Mm, tip: Mm, edge: Mm): Segment[] => {
    const pts: [Mm, Mm][] = [[xA0 + R.shoulder, edge]];
    for (const cx of lugX) pts.push([cx - base / 2, edge], [cx - R.lugTop / 2, tip], [cx + R.lugTop / 2, tip], [cx + base / 2, edge]);
    pts.push([xA1 - R.shoulder, edge]);
    return chain(pts, 'cut', 'inner');
  };
  const S: Segment[] = [
    ...T,
    ...mirrorY(T, mid),
    ...lugEdge(R.lugBase, 0, R.tip),
    ...lugEdge(R.lugBaseBottom, blankH, blankH - R.tip),
    vline(0, tipLeft, blankH - tipLeft, 'cut', 'left'),
    vline(xD1, yD + 2.5, blankH - yD - 2.5, 'cut', 'tuck'),
    vline(xA0, yF + 1, yF1 - 1, 'crease', 'body-fold'),
    vline(xA1, yF, yF1, 'crease', 'body-fold'),
    vline(xB1, yC, blankH - yC, 'crease', 'body-fold'),
    vline(xC1, yC, blankH - yC, 'crease', 'body-fold'),
  ];
  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // fold model: floor, walls with inner flaps rolled back, left wall + flaps, end wall, cover, tuck wall
  const ell = (cx: Mm, cyy: Mm, rx: Mm, ry: Mm, a0: number, a1: number): [Mm, Mm][] =>
    Array.from({ length: 9 }, (_, i) => {
      const t = a0 + ((a1 - a0) * i) / 8;
      return [cx + rx * Math.cos(t), cyy + ry * Math.sin(t)] as [Mm, Mm];
    });
  const fy = (y: Mm): Mm => blankH - y;
  const tab = (up: boolean): [Mm, Mm][] => {
    const pts: [Mm, Mm][] = [[tx, yD], [tx, tTop + R.tuckR], ...ell(tcx, tTop + R.tuckR, R.tuckR, R.tuckR, pi, 1.5 * pi), ...ell(tcx, yD, xD1 - 2.5 - tcx, R.tuckH, -pi / 2, 0), [xD1 - 2.5, yD]];
    return up ? pts : pts.map(([x, y]) => [x, fy(y)] as [Mm, Mm]).reverse();
  };
  const panels: FoldPanel[] = [
    foldRect('floor', xA0, xA1, yF, yF1),
    foldRect('wall-t', xA0, xA1, yR, yF),
    foldRect('wall-b', xA0, xA1, yF1, fy(yR)),
    foldRect('inner-t', xA0 + R.shoulder, xA1 - R.shoulder, R.tip, yI),
    foldRect('inner-b', xA0 + R.shoulder, xA1 - R.shoulder, fy(yI), fy(R.tip)),
    foldRect('left', 0, xA0, yLeft, fy(yLeft)),
    foldRect('dust-left-t', 0, xA0 - R.slit, tipLeft, yLeft),
    foldRect('dust-left-b', 0, xA0 - R.slit, fy(yLeft), fy(tipLeft)),
    foldRect('end', xA1, xB1, yB, fy(yB)),
    foldRect('dust-end-t', xA1 + R.slit, xB1 - 1, tipB, yB),
    foldRect('dust-end-b', xA1 + R.slit, xB1 - 1, fy(yB), fy(tipB)),
    foldRect('cover', xB1, xC1, yC, fy(yC)),
    { id: 'lid-t', poly: [[xB1 + 1.42, yC], [cL - R.coverR * Math.cos(a19), cy - R.coverR * Math.sin(a19)], [cL, tipC], [cR, tipC], [cR + R.coverR * Math.cos(a20), cy - R.coverR * Math.sin(a20)], [xC1 - 1.41, yC]] },
    { id: 'lid-b', poly: [[xB1 + 1.42, fy(yC)], [xC1 - 1.41, fy(yC)], [cR + R.coverR * Math.cos(a20), fy(cy - R.coverR * Math.sin(a20))], [cR, fy(tipC)], [cL, fy(tipC)], [cL - R.coverR * Math.cos(a19), fy(cy - R.coverR * Math.sin(a19))]] },
    foldRect('tuck', xC1, xD1, yD, fy(yD)),
    { id: 'tongue-t', poly: tab(true) },
    { id: 'tongue-b', poly: tab(false) },
  ];
  const H = (parent: string, child: string, ax: Mm, ay: Mm, bx: Mm, by: Mm, angleDeg = 90): FoldHinge => ({ parent, child, a: [ax, ay], b: [bx, by], angleDeg });
  const hinges: FoldHinge[] = [
    H('floor', 'wall-t', xA0, yF, xA1, yF),
    H('floor', 'wall-b', xA0, yF1, xA1, yF1),
    H('wall-t', 'inner-t', xA0 + R.shoulder, yR, xA1 - R.shoulder, yR, 180),
    H('wall-b', 'inner-b', xA0 + R.shoulder, fy(yR), xA1 - R.shoulder, fy(yR), 180),
    H('floor', 'left', xA0, yF + 1, xA0, yF1 - 1),
    H('left', 'dust-left-t', 0, yLeft, xA0 - R.slit, yLeft),
    H('left', 'dust-left-b', 0, fy(yLeft), xA0 - R.slit, fy(yLeft)),
    H('floor', 'end', xA1, yF, xA1, yF1),
    H('end', 'dust-end-t', xA1 + R.slit, yB, xB1 - 1, yB),
    H('end', 'dust-end-b', xA1 + R.slit, fy(yB), xB1 - 1, fy(yB)),
    H('end', 'cover', xB1, yC, xB1, fy(yC)),
    H('cover', 'lid-t', xB1 + 1.42, yC, xC1 - 1.41, yC),
    H('cover', 'lid-b', xB1 + 1.42, fy(yC), xC1 - 1.41, fy(yC)),
    H('cover', 'tuck', xC1, yC, xC1, fy(yC)),
    H('tuck', 'tongue-t', tx, yD, xD1 - 2.5, yD),
    H('tuck', 'tongue-b', tx, fy(yD), xD1 - 2.5, fy(yD)),
  ];

  const labels: Label[] = [
    { x: xD1 / 2, y: -4, text: `FEFCO 0427 ${round3(xD1)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: cA, y: mid, text: `W ${round3(W)} x L ${round3(L)}`, anchor: 'middle', size: 4 },
    { x: (xA1 + xB1) / 2, y: mid, text: `D ${round3(D)}`, anchor: 'middle', size: 3 },
  ];
  return {
    style: 'F0427',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'floor', panels, hinges },
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(xD1),
      blankHeight: round3(blankH),
      areaMm2: round3(xD1 * blankH),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [
        { name: 'left wall', x0: 0, x1: xA0 },
        { name: 'floor', x0: xA0, x1: xA1 },
        { name: 'end wall', x0: xA1, x1: xB1 },
        { name: 'cover', x0: xB1, x1: xC1 },
        { name: 'tuck wall', x0: xC1, x1: xD1 },
      ],
    },
  };
}
