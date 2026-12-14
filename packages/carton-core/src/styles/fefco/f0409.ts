import { arc, bboxOf, chain, dedupe, hline, mirrorY, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from './../fold.ts';

/**
 * FEFCO 0409 — five-panel folder, drawn the way the shop's reference export draws it (305 x 202 x 62 mm).
 * Typed L x W x D are manufacture dimensions: L is the length of the folder (the panels' height). The flute
 * used for the file was not recorded, so none of these are tied to board thickness.
 */
export const F0409 = {
  /** every flap stops this far from its panel edge; the slot between two flaps ends in a round bottom of this radius */
  inset: 1.5,
  /** flaps of the narrow panels taper this much more at the tip, on the side that faces a long panel */
  taper: 3.2,
  /** first panel is D - firstTrim wide, fourth is W + fourthGrow wide */
  firstTrim: 1,
  fourthGrow: 1.5,
  /** fold lines below the long panel's flap, from the top of the blank: D + these */
  foldP2: 2.25,
  foldP5: 1.5,
  foldP13: 3.75,
  /** the short flaps are D - flapTrim deep; the fifth panel's flap starts this far below the blank's top edge */
  flapTrim: 1,
  p5Tip: 1,
  /** finger notch cut into the free edge of the last panel */
  notchR: 8,
} as const;

export function buildF0409(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0409;
  const r = R.inset;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (W <= 2 * r + 2 * R.taper || D <= 2 * r + 2 * R.taper) throw new Error('W and D must be wider than the flap insets');
  if (L <= 2 * D) throw new Error('L must be longer than two flaps');

  const ext = { p1: L - 3, p2: L, p3: L - 3, p4: L + 4.5, p5: L + 1.5 };
  interface PanelT { id: string; w: Mm; fold: Mm; ext: Mm; major: boolean; tip: Mm; x0: Mm; x1: Mm }
  const raw: Omit<PanelT, 'x0' | 'x1'>[] = [
    { id: 'p1', w: D - R.firstTrim, fold: D + R.foldP13, ext: ext.p1, major: false, tip: D + R.foldP2 - (D - R.flapTrim) },
    { id: 'p2', w: W, fold: D + R.foldP2, ext: ext.p2, major: true, tip: D + R.foldP2 - (D - R.flapTrim) },
    { id: 'p3', w: D, fold: D + R.foldP13, ext: ext.p3, major: false, tip: D + R.foldP2 - (D - R.flapTrim) },
    { id: 'p4', w: W + R.fourthGrow, fold: D, ext: ext.p4, major: true, tip: 0 },
    { id: 'p5', w: D, fold: D + R.foldP5, ext: ext.p5, major: false, tip: R.p5Tip },
  ];
  const panels = raw.reduce<PanelT[]>((acc, p) => [...acc, { ...p, x0: acc.at(-1)?.x1 ?? 0, x1: (acc.at(-1)?.x1 ?? 0) + p.w }], []);
  const blankW = panels[4]!.x1;
  const blankH = 2 * D + ext.p4;
  const mid = blankH / 2;

  // everything above the horizontal mid-line; the bottom half is its mirror
  const top: Segment[] = [];
  panels.forEach((p, i) => {
    const prev = panels[i - 1];
    const next = panels[i + 1];
    const xl = p.x0 + r;
    const xr = p.x1 - r;
    // flap base meets the slot / chamfer r above the deeper of the two neighbouring folds
    const baseL = Math.max(p.fold, prev?.fold ?? p.fold) - r;
    const baseR = Math.max(p.fold, next?.fold ?? p.fold) - r;
    const tapL = !p.major && prev?.major ? R.taper : 0;
    const tapR = !p.major && next?.major ? R.taper : 0;
    top.push(...chain([[xl, baseL], [xl + tapL, p.tip], [xr - tapR, p.tip], [xr, baseR]], 'cut', 'flap'));
    top.push(p.major ? hline(xl, xr, p.fold, 'crease', 'flap-fold') : hline(p.x0, p.x1, p.fold, 'crease', 'flap-fold'));
    if (!prev) top.push(...chain([[xl, baseL], [p.x0, p.fold]], 'cut', 'edge'));
    if (!next) top.push(...chain([[xr, baseR], [p.x1, p.fold]], 'cut', 'edge'));
    if (next) {
      // slot between this flap and the next: a round-bottomed notch at the shared crease
      const yb = Math.max(p.fold, next.fold);
      top.push(...arc(p.x1, yb - r, r, 0, Math.PI, 'cut', 'slot', 16));
      const minor = p.major ? next : p;
      top.push(vline(p.x1, minor.fold, minor.fold + minor.ext, 'crease', 'body-fold'));
    }
  });
  const first = panels[0]!;
  const last = panels[4]!;
  const cyN = last.fold + last.ext / 2;
  const S: Segment[] = [
    ...top,
    ...mirrorY(top, mid),
    vline(first.x0, first.fold, first.fold + first.ext, 'cut', 'edge'),
    vline(last.x1, last.fold, cyN - R.notchR, 'cut', 'edge'),
    vline(last.x1, cyN + R.notchR, last.fold + last.ext, 'cut', 'edge'),
    ...arc(last.x1, cyN, R.notchR, -Math.PI / 2, (-3 * Math.PI) / 2, 'cut', 'notch', 8),
  ];
  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // fold model: a tube from p2 outward; p1 is the glue panel
  const fp: FoldPanel[] = [];
  const hinges: FoldHinge[] = [];
  const body = (p: PanelT): [Mm, Mm] => [p.fold, p.fold + p.ext];
  for (const p of panels) {
    const [y0, y1] = body(p);
    fp.push(p.id === 'p1' ? { ...foldRect(p.id, p.x0, p.x1, y0, y1), flipTexture: true } : foldRect(p.id, p.x0, p.x1, y0, y1));
  }
  const link = (parent: PanelT, child: PanelT, x: Mm): void => {
    const m = parent.major ? child : parent;
    hinges.push({ parent: parent.id, child: child.id, a: [x, body(m)[0]], b: [x, body(m)[1]], angleDeg: 90 });
  };
  link(panels[1]!, panels[0]!, panels[0]!.x1);
  link(panels[1]!, panels[2]!, panels[1]!.x1);
  link(panels[2]!, panels[3]!, panels[2]!.x1);
  link(panels[3]!, panels[4]!, panels[3]!.x1);
  for (const p of panels) {
    const xl = p.x0 + r;
    const xr = p.x1 - r;
    const [y0, y1] = body(p);
    const flap = (end: 't' | 'b'): void => {
      const base = end === 't' ? y0 : y1;
      const tip = end === 't' ? p.tip : blankH - p.tip;
      const id = p.major ? `lid-${end}-${p.id}` : `dust-${p.id}-${end}`;
      const tl = !p.major && p.id !== 'p1' ? R.taper : 0;
      const tr = !p.major && p.id !== 'p5' ? R.taper : 0;
      fp.push({ id, poly: [[xl, base], [xr, base], [xr - tr, tip], [xl + tl, tip]] });
      hinges.push({ parent: p.id, child: id, a: [xl, base], b: [xr, base], angleDeg: 90 });
    };
    flap('t');
    flap('b');
  }

  const labels: Label[] = [
    { x: blankW / 2, y: -4, text: `FEFCO 0409 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (panels[1]!.x0 + panels[1]!.x1) / 2, y: mid, text: `W ${round3(W)} x L ${round3(L)}`, anchor: 'middle', size: 4 },
    { x: (panels[2]!.x0 + panels[2]!.x1) / 2, y: mid, text: `D ${round3(D)}`, anchor: 'middle', size: 3 },
  ];
  return {
    style: 'F0409',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'p2', panels: fp, hinges },
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: round3(panels[0]!.w),
      tuckDepth: 0,
      panels: panels.map((p, i) => ({ name: ['glue', 'front', 'side', 'back', 'side'][i]!, x0: p.x0, x1: p.x1 })),
    },
  };
}
