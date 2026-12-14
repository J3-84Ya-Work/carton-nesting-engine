import { bboxOf, chain, dedupe, hline, mirrorX, mirrorY, seg, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0422 — tray with self-locking end walls, drawn the way the shop's reference export draws it
 * (310 x 202 x 61 mm). Typed L x W x D are manufacture dimensions: panel sizes, no board allowance.
 * Fixed rules read off that file (the flute used for it was not recorded):
 */
export const F0422 = {
  /** long walls are this much shorter than D, end walls reach this far past the floor, corner relief */
  corner: 1.5,
  /** the inner wall is this much shorter than D */
  innerTrim: 2.25,
  /** roll gap between end wall and inner wall (two creases) */
  roll: 5,
  /** locking lug depth = slot depth */
  lug: 5,
  /** lug / slot length and the gap between the two */
  lugLen: 40,
  lugGap: 40,
  /** wing on the long walls reaches this far past the end wall; it stops short of the wall top by `wingShort` */
  wingExtra: 20,
  wingShort: 4.5,
} as const;

export function buildF0422(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0422;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (D <= R.innerTrim + R.corner) throw new Error('D is too small for the locking wall');
  if (W < 2 * R.lugLen + R.lugGap || L <= 2 * R.lug + 2 * R.corner) throw new Error('W must fit two lugs and the gap between them');

  const wall = D - R.corner; // long wall height
  const inner = D - R.innerTrim;
  const xe = R.lug + inner + R.roll + D; // end-wall crease (floor edge)
  const xo = xe - D; // end wall / roll crease
  const xr = xo - R.roll; // roll / inner wall crease
  const xf0 = xe + R.corner;
  const xf1 = xe + L - R.corner;
  const xw = xf0 - D - R.wingExtra; // wing outer edge
  const blankW = 2 * xe + L;
  const blankH = W + 2 * wall;
  const y0 = wall;
  const y1 = wall + W;
  const cx = blankW / 2;
  const cy = blankH / 2;
  const m = (W - 2 * R.lugLen - R.lugGap) / 2;
  const slots: [Mm, Mm][] = [
    [y0 + m, y0 + m + R.lugLen],
    [y0 + m + R.lugLen + R.lugGap, y0 + m + 2 * R.lugLen + R.lugGap],
  ];

  // left half, top and bottom drawn together; the right half is its mirror
  const half: Segment[] = [];
  // wing + end-wall cut at the top left (mirrored to the bottom below)
  const top: Segment[] = [
    ...chain([[xe, y0 - R.corner], [xo, y0 - R.corner], [xw, wall - R.wingShort], [xw, 0]], 'cut', 'wing'),
    seg(xe, y0 - R.corner, xf0, y0, 'cut', 'wing'),
    vline(xf0, 0, y0, 'crease', 'wall-fold'),
    ...chain([[xr, y0], [xo, y0 - R.corner]], 'cut', 'inner'),
  ];
  half.push(...top, ...mirrorY(top, cy));
  // end wall + roll + inner wall, full height
  half.push(vline(xo, y0 - R.corner, y1 + R.corner, 'crease', 'end-fold'), vline(xr, y0, y1, 'crease', 'roll-fold'));
  half.push(hline(R.lug, xr, y0, 'cut', 'inner'), hline(R.lug, xr, y1, 'cut', 'inner'));
  // locking crease between end wall and floor, broken at the slots; slots in the floor; lugs on the inner wall
  const stops = [y0 - R.corner, ...slots.flatMap(([a, b]) => [a, b]), y1 + R.corner];
  for (let i = 0; i < stops.length; i += 2) half.push(vline(xe, stops[i]!, stops[i + 1]!, 'crease', 'end-fold'));
  let yPrev = y0;
  for (const [a, b] of slots) {
    half.push(...chain([[xe, a], [xe, b], [xe + R.lug, b], [xe + R.lug, a]], 'cut', 'slot', true));
    half.push(vline(R.lug, yPrev, a, 'cut', 'inner'));
    half.push(...chain([[R.lug, a], [0, a + R.corner], [0, b - R.corner], [R.lug, b]], 'cut', 'lug'));
    yPrev = b;
  }
  half.push(vline(R.lug, yPrev, y1, 'cut', 'inner'));

  const S: Segment[] = [
    ...half,
    ...mirrorX(half, cx),
    hline(xw, blankW - xw, 0, 'cut', 'wing'),
    hline(xw, blankW - xw, blankH, 'cut', 'wing'),
    hline(xf0, xf1, y0, 'crease', 'wall-fold'),
    hline(xf0, xf1, y1, 'crease', 'wall-fold'),
    vline(xf0, y1, blankH, 'crease', 'wall-fold'),
    vline(xf1, 0, y0, 'crease', 'wall-fold'),
    vline(xf1, y1, blankH, 'crease', 'wall-fold'),
  ];
  const segments = dedupe(S);
  const bb = bboxOf(segments);

  const R2 = xe + L; // right end-wall crease
  const panels: FoldPanel[] = [
    foldRect('floor', xe, R2, y0, y1),
    foldRect('wall-t', xf0, xf1, 0, y0),
    foldRect('wall-b', xf0, xf1, y1, blankH),
    foldRect('end-l', xo, xe, y0, y1),
    foldRect('end-r', R2, R2 + D, y0, y1),
    foldRect('inner-l', R.lug, xr, y0, y1),
    foldRect('inner-r', blankW - xr, blankW - R.lug, y0, y1),
    foldRect('wing-tl', xw, xf0, 0, y0),
    foldRect('wing-bl', xw, xf0, y1, blankH),
    foldRect('wing-tr', xf1, blankW - xw, 0, y0),
    foldRect('wing-br', xf1, blankW - xw, y1, blankH),
  ];
  const H = (parent: string, child: string, a: [Mm, Mm], b: [Mm, Mm], angleDeg: number): FoldHinge => ({ parent, child, a, b, angleDeg });
  const hinges: FoldHinge[] = [
    H('floor', 'wall-t', [xf0, y0], [xf1, y0], 90),
    H('floor', 'wall-b', [xf0, y1], [xf1, y1], 90),
    H('floor', 'end-l', [xe, y0], [xe, y1], 90),
    H('floor', 'end-r', [R2, y0], [R2, y1], 90),
    H('end-l', 'inner-l', [xo, y0], [xo, y1], 180),
    H('end-r', 'inner-r', [blankW - xo, y0], [blankW - xo, y1], 180),
    H('wall-t', 'wing-tl', [xf0, 0], [xf0, y0], -90),
    H('wall-b', 'wing-bl', [xf0, y1], [xf0, blankH], -90),
    H('wall-t', 'wing-tr', [xf1, 0], [xf1, y0], -90),
    H('wall-b', 'wing-br', [xf1, y1], [xf1, blankH], -90),
  ];

  const labels: Label[] = [
    { x: cx, y: -4, text: `FEFCO 0422 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: cx, y: (y0 + y1) / 2, text: `L ${round3(L)} x W ${round3(W)}`, anchor: 'middle', size: 4 },
    { x: (xo + xe) / 2, y: (y0 + y1) / 2, text: `D ${round3(D)}`, anchor: 'middle', size: 3 },
  ];

  return {
    style: 'F0422',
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
        { name: 'inner wall', x0: R.lug, x1: xr },
        { name: 'end wall', x0: xo, x1: xe },
        { name: 'floor', x0: xe, x1: R2 },
        { name: 'end wall', x0: R2, x1: R2 + D },
        { name: 'inner wall', x0: blankW - xr, x1: blankW - R.lug },
      ],
    },
  };
}
