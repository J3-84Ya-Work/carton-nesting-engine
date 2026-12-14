import { bboxOf, chain, dedupe, hline, mirrorX, mirrorY, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0300 — full telescope (FTSSC): a base tray and a lid tray cut side by side, drawn the way the shop's
 * reference export draws them (base 302 x 204 x 61 mm). Typed L x W x D are the BASE's manufacture dimensions;
 * the lid is the same tray made bigger by the clearance the file shows. The flute used for the file was not
 * recorded, so none of these are tied to board thickness.
 */
export const F0300 = {
  /** corner squares are this much narrower than the wall, and cut this far from the long wall (the slit) */
  squareTrim: 1.5,
  slit: 3,
  /** end-wall creases stop this far inside the long-wall fold line */
  endInset: 1,
  /** corner relief where the long wall meets the end wall: x run then the small bend, measured from the end-wall crease */
  relief: [[1.06, 1], [1.41, 0], [1.5, -0.24]] as const,
  /** lid = base + these, and the gap left between the two blanks */
  lidDL: 6,
  lidDW: 7.5,
  lidDD: 1.5,
  gap: 15,
} as const;

interface Tray {
  segs: Segment[];
  panels: FoldPanel[];
  hinges: FoldHinge[];
  w: Mm;
  h: Mm;
  floor: { x0: Mm; x1: Mm; y0: Mm; y1: Mm };
}

/** one tray with its top-left corner at (ox, oy); `p` prefixes the fold-panel ids */
function tray(L: Mm, W: Mm, D: Mm, ox: Mm, oy: Mm, p: string): Tray {
  const R = F0300;
  const w = L + 2 * D;
  const h = W + 2 * D;
  const xl = ox + D;
  const xr = xl + L;
  const yt = oy + D;
  const yb = yt + W;
  const sq = D - R.squareTrim;
  const ya = yt + R.endInset;
  const yc = yb - R.endInset;
  const cx = ox + w / 2;
  const cy = oy + h / 2;
  const [r0, r1, r2] = R.relief;

  const corner: Segment[] = [
    hline(ox, ox + sq, oy, 'cut', 'corner'),
    vline(ox + sq, oy, ya, 'cut', 'corner'),
    hline(ox + sq, xl + r0[0], ya, 'cut', 'corner'),
    ...chain([[xl + r0[0], yt + r0[1]], [xl + r1[0], yt + r1[1]], [xl + r2[0], yt + r2[1]]], 'cut', 'corner'),
    vline(xl + R.relief[2][0], oy, yt + r2[1], 'cut', 'wall'),
    hline(ox, xl, ya, 'crease', 'corner-fold'),
  ];
  const left = [...corner, ...mirrorY(corner, cy)];
  const S: Segment[] = [
    ...left,
    ...mirrorX(left, cx),
    vline(ox, oy, oy + h, 'cut', 'end'),
    vline(ox + w, oy, oy + h, 'cut', 'end'),
    hline(xl + r2[0], xr - r2[0], oy, 'cut', 'wall'),
    hline(xl + r2[0], xr - r2[0], oy + h, 'cut', 'wall'),
    vline(xl, ya, yc, 'crease', 'end-fold'),
    vline(xr, ya, yc, 'crease', 'end-fold'),
    hline(xl + r1[0], xr - r1[0], yt, 'crease', 'wall-fold'),
    hline(xl + r1[0], xr - r1[0], yb, 'crease', 'wall-fold'),
  ];

  const e = R.relief[2][0];
  const panels: FoldPanel[] = [
    foldRect(`${p}floor`, xl, xr, yt, yb),
    foldRect(`${p}wall-t`, xl + e, xr - e, oy, yt),
    foldRect(`${p}wall-b`, xl + e, xr - e, yb, oy + h),
    foldRect(`${p}end-l`, ox, xl, ya, yc),
    foldRect(`${p}end-r`, xr, ox + w, ya, yc),
    foldRect(`tab-${p}tl`, ox, ox + sq, oy, ya),
    foldRect(`tab-${p}bl`, ox, ox + sq, yc, oy + h),
    foldRect(`tab-${p}tr`, ox + w - sq, ox + w, oy, ya),
    foldRect(`tab-${p}br`, ox + w - sq, ox + w, yc, oy + h),
  ];
  const H = (parent: string, child: string, a: [Mm, Mm], b: [Mm, Mm]): FoldHinge => ({ parent, child, a, b, angleDeg: 90 });
  const hinges: FoldHinge[] = [
    H(`${p}floor`, `${p}wall-t`, [xl + e, yt], [xr - e, yt]),
    H(`${p}floor`, `${p}wall-b`, [xl + e, yb], [xr - e, yb]),
    H(`${p}floor`, `${p}end-l`, [xl, ya], [xl, yc]),
    H(`${p}floor`, `${p}end-r`, [xr, ya], [xr, yc]),
    H(`${p}end-l`, `tab-${p}tl`, [ox, ya], [ox + sq, ya]),
    H(`${p}end-l`, `tab-${p}bl`, [ox, yc], [ox + sq, yc]),
    H(`${p}end-r`, `tab-${p}tr`, [ox + w - sq, ya], [ox + w, ya]),
    H(`${p}end-r`, `tab-${p}br`, [ox + w - sq, yc], [ox + w, yc]),
  ];
  return { segs: S, panels, hinges, w, h, floor: { x0: xl, x1: xr, y0: yt, y1: yb } };
}

export function buildF0300(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0300;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (D < 20 || L < 40 || W < 40) throw new Error('L, W, D are too small for the corner cuts');

  const lidH = W + R.lidDW + 2 * (D + R.lidDD);
  const baseH = W + 2 * D;
  const base = tray(L, W, D, 0, (lidH - baseH) / 2, 'base-');
  const lid = tray(L + R.lidDL, W + R.lidDW, D + R.lidDD, base.w + R.gap, 0, 'cap-');
  const segments = dedupe([...base.segs, ...lid.segs]);
  const bb = bboxOf(segments);
  const blankW = bb.maxX - bb.minX;
  const blankH = bb.maxY - bb.minY;

  const f = lid.floor;
  const labels: Label[] = [
    { x: base.w / 2, y: -4, text: `FEFCO 0300 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (base.floor.x0 + base.floor.x1) / 2, y: (base.floor.y0 + base.floor.y1) / 2, text: `base ${round3(L)} x ${round3(W)} x ${round3(D)}`, anchor: 'middle', size: 4 },
    { x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2, text: `lid ${round3(L + R.lidDL)} x ${round3(W + R.lidDW)} x ${round3(D + R.lidDD)}`, anchor: 'middle', size: 4 },
  ];
  // the lid hangs off the base floor on a zero-angle hinge, so the 3D view shows both trays folded
  const link: FoldHinge = { parent: 'base-floor', child: 'cap-floor', a: [f.x0, f.y0], b: [f.x0, f.y1], angleDeg: 0 };
  const lidPanels = lid.panels;
  return {
    style: 'F0300',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'base-floor', panels: [...base.panels, ...lidPanels], hinges: [...base.hinges, link, ...lid.hinges] },
    bbox: { w: round3(blankW), h: round3(blankH) },
    scoresAxis: 'horizontal',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [
        { name: 'base end wall', x0: 0, x1: D },
        { name: 'base floor', x0: base.floor.x0, x1: base.floor.x1 },
        { name: 'base end wall', x0: base.floor.x1, x1: base.w },
        { name: 'lid end wall', x0: base.w + R.gap, x1: f.x0 },
        { name: 'lid floor', x0: f.x0, x1: f.x1 },
        { name: 'lid end wall', x0: f.x1, x1: blankW },
      ],
    },
  };
}
