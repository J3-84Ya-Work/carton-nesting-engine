import { arc, bboxOf, chain, dedupe, ellipseArc, hline, mirrorX, mirrorY, seg, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0439 — tray with double walls on all four sides, corner gussets and locking ears, drawn the way the shop's
 * reference export draws it (341.6 x 241.6 x 61 mm). Typed L x W x D are manufacture dimensions. The flute used for
 * the file was not recorded, so none of these are tied to board thickness.
 *
 * The reference file draws two of its eight corner arcs (the bottom-right pair) as near-full circles, which is a
 * fault in the file, not a feature: all four corners here use the quarter arc the other three corners show.
 */
export const F0439 = {
  /** the floor's L edge sits this far inside the end-wall crease; the end wall is D + this wide */
  endWallExtra: 1.5,
  /** width of the lip on the end inner walls (y span of the long ones) */
  tongue: 12,
  /** gap between a wall and its inner wall (the roll) */
  roll: 10,
  /** inner walls on the L sides stop this far short of the end wall's ends */
  innerInsetY: 10.75,
  /** inner flanges on the W sides stop this far short of the floor's edge */
  innerInsetX: 7,
  /** the long inner flange is D - this deep */
  flangeTrim: 1.5,
  /** a 21 mm diagonal relief cut at each floor corner, then the gusset fold */
  relief: 21,
  gussetAngle: 15,
  /** locking ear: starts this far in from the lip, slot position / size */
  earGap: 11,
  earTrim: 0.75,
  slotAt: 18.2,
  slotW: 4,
  slotDepth: 28.5,
  /** the lip along the long inner flange is inset this much from the flange's ends */
  lipInset: 1.5,
} as const;

export function buildF0439(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0439;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (L < 120 || W < 80 || D < 30) throw new Error('L, W, D are too small for the corner gussets and ears');

  const xT = R.tongue; // lip crease
  const xI = xT + D; // inner wall crease
  const xR = xI + R.roll; // roll crease
  const xE = xR + D + R.endWallExtra; // end wall / floor crease
  const xF = xE + 1.5; // floor edge
  const xF1 = xF + L - 3;
  const blankW = 2 * xF + L - 3;
  const yT = R.tongue;
  const yFl = yT + D - R.flangeTrim; // flange / roll crease
  const yR = yFl + R.roll;
  const yW = yR + D; // wall / floor crease
  const yF1 = yW + W;
  const blankH = 2 * yW + W;
  const cx = blankW / 2;
  const cy = blankH / 2;
  const y0 = yW + R.innerInsetY; // inner wall span
  const t15 = Math.tan((R.gussetAngle * Math.PI) / 180);
  const a = D / (1 + t15); // apex of the gusset, along the 45° diagonal from the floor corner
  const rc = R.relief / Math.SQRT2;
  const xEar = xT + R.earGap;
  const xFl = xF + R.innerInsetX; // long flange starts here
  const slotX = xEar + R.slotAt;
  const yEarT = yT + R.earTrim;
  const yEarB = yFl - R.earTrim;
  const pi = Math.PI;

  // top-left quadrant; mirrored across both centre lines
  const q: Segment[] = [
    // lip + inner wall + roll, left side
    hline(0, xI, y0, 'cut', 'inner'),
    vline(xT, y0, yF1 - R.innerInsetY, 'crease', 'lip-fold'),
    vline(xI, y0, yF1 - R.innerInsetY, 'crease', 'roll-fold'),
    ...ellipseArc(xR, y0, xR - xI, R.innerInsetY, pi, 1.5 * pi, 'cut', 'roll'),
    hline(xR, xR + 1.5, yW, 'cut', 'corner'),
    vline(xR, yW, yF1, 'crease', 'end-fold'),
    hline(xR + 1.5, xF, yW, 'crease', 'end-fold'),
    vline(xE, yW, yF1, 'crease', 'floor-fold'),
    // gusset
    ...chain([[xR + 1.5, yW], [xF - a, yW - a], [xF, yR]], 'cut', 'gusset'),
    seg(xF, yW, xF - rc, yW - rc, 'cut', 'gusset'),
    seg(xF - rc, yW - rc, xF - a, yW - a, 'crease', 'gusset-fold'),
    vline(xF, yR, yW, 'crease', 'wall-fold'),
    // roll + long flange, top side
    ...ellipseArc(xFl, yR, R.innerInsetX, R.roll, pi, 1.5 * pi, 'cut', 'roll'),
    vline(xFl, yFl - R.earTrim, yFl, 'cut', 'inner'),
    hline(xFl, xF1 - R.innerInsetX, yFl, 'crease', 'roll-fold'),
    vline(xFl, yEarT, yEarB, 'crease', 'ear-fold'),
    seg(xFl, yEarT, xFl + R.lipInset, yT, 'cut', 'ear'),
    // lip on the long flange
    vline(xFl + R.lipInset, 0, yT, 'cut', 'lip'),
  ];
  /** locking ear between y0 and y1 on the left: its slot opens at y1 (on both the top and the bottom ear) */
  const ear = (e0: Mm, e1: Mm): Segment[] => {
    const top = e1 - R.slotDepth; // where the slot's round end starts
    return [
      hline(xEar, slotX, e1, 'cut', 'ear'),
      vline(slotX, e1, top, 'cut', 'ear'),
      ...arc(slotX + R.slotW / 2, top, R.slotW / 2, pi, 2 * pi, 'cut', 'ear', 8),
      vline(slotX + R.slotW, e1, top, 'cut', 'ear'),
      hline(slotX + R.slotW, xFl, e1, 'cut', 'ear'),
      vline(xEar, e0, e1, 'cut', 'ear'),
      hline(xEar, xFl, e0, 'cut', 'ear'),
      vline(xFl, e0, e1, 'crease', 'ear-fold'),
    ];
  };
  const left = [...q, ...mirrorY(q, cy), ...ear(yEarT, yEarB), ...ear(blankH - yEarB, blankH - yEarT)];
  const S: Segment[] = [
    ...left,
    ...mirrorX(left, cx),
    vline(0, y0, yF1 - R.innerInsetY, 'cut', 'inner'),
    vline(blankW, y0, yF1 - R.innerInsetY, 'cut', 'inner'),
    hline(xFl + R.lipInset, xF1 - R.innerInsetX - R.lipInset, 0, 'cut', 'lip'),
    hline(xFl + R.lipInset, xF1 - R.innerInsetX - R.lipInset, blankH, 'cut', 'lip'),
    hline(xFl + R.lipInset, xF1 - R.innerInsetX - R.lipInset, yT, 'crease', 'lip-fold'),
    hline(xFl + R.lipInset, xF1 - R.innerInsetX - R.lipInset, blankH - yT, 'crease', 'lip-fold'),
    hline(xF, xF1, yR, 'crease', 'roll-fold'),
    hline(xF, xF1, blankH - yR, 'crease', 'roll-fold'),
    hline(xF, xF1, yW, 'crease', 'wall-fold'),
    hline(xF, xF1, yF1, 'crease', 'wall-fold'),
  ];
  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // fold model: floor + four walls, gussets, inner walls / flanges rolled back inside
  const panels: FoldPanel[] = [
    foldRect('floor', xF, xF1, yW, yF1),
    foldRect('wall-t', xF, xF1, yR, yW),
    foldRect('wall-b', xF, xF1, yF1, blankH - yR),
    foldRect('end-l', xR, xE + 1.5, yW, yF1),
    foldRect('end-r', xF1 - 1.5, blankW - xR, yW, yF1),
    foldRect('flange-t', xFl, xF1 - R.innerInsetX, yT, yFl),
    foldRect('flange-b', xFl, xF1 - R.innerInsetX, blankH - yFl, blankH - yT),
    foldRect('inner-l', xT, xI, y0, yF1 - R.innerInsetY),
    foldRect('inner-r', blankW - xI, blankW - xT, y0, yF1 - R.innerInsetY),
  ];
  const H = (parent: string, child: string, ax: Mm, ay: Mm, bx: Mm, by: Mm, angleDeg = 90): FoldHinge => ({ parent, child, a: [ax, ay], b: [bx, by], angleDeg });
  const hinges: FoldHinge[] = [
    H('floor', 'wall-t', xF, yW, xF1, yW),
    H('floor', 'wall-b', xF, yF1, xF1, yF1),
    H('floor', 'end-l', xE, yW, xE, yF1),
    H('floor', 'end-r', xF1 + 1.5, yW, xF1 + 1.5, yF1),
    H('wall-t', 'flange-t', xFl, yR, xF1 - R.innerInsetX, yR, 180),
    H('wall-b', 'flange-b', xFl, blankH - yR, xF1 - R.innerInsetX, blankH - yR, 180),
    H('end-l', 'inner-l', xR, y0, xR, yF1 - R.innerInsetY, 180),
    H('end-r', 'inner-r', blankW - xR, y0, blankW - xR, yF1 - R.innerInsetY, 180),
  ];

  const labels: Label[] = [
    { x: cx, y: -4, text: `FEFCO 0439 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: cx, y: (yW + yF1) / 2, text: `L ${round3(L)} x W ${round3(W)}`, anchor: 'middle', size: 4 },
    { x: cx, y: (yR + yW) / 2, text: `D ${round3(D)}`, anchor: 'middle', size: 3 },
  ];
  return {
    style: 'F0439',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'floor', panels, hinges },
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'horizontal',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [
        { name: 'inner wall', x0: xT, x1: xI },
        { name: 'end wall', x0: xR, x1: xE + 1.5 },
        { name: 'floor', x0: xF, x1: xF1 },
        { name: 'end wall', x0: xF1 - 1.5, x1: blankW - xR },
        { name: 'inner wall', x0: blankW - xI, x1: blankW - xT },
      ],
    },
  };
}
