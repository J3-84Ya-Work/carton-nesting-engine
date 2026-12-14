import { bboxOf, chain, dedupe, hline, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldHinge, FoldModel, FoldPanel, Label, Mm, Segment, StyleOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { REFERENCE_SLOTTED as R } from './config/slotted.ts';
import { foldRect } from './fold.ts';

const STEPS = 12;
/** quarter circle as chord points, centre (cx, cy), from angle a0 to a1 (radians, y down) */
const arcPts = (cx: Mm, cy: Mm, r: Mm, a0: number, a1: number): [Mm, Mm][] =>
  Array.from({ length: STEPS + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / STEPS;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

/** FEFCO 0201 drawn the way the shop's reference export draws it — see REFERENCE_SLOTTED for the rules */
export function buildReferenceRsc(input: BuildInput, opts: StyleOpts): Dieline {
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  const G = opts.glueFlapWidth ?? R.glueTab;
  const r = opts.slotInset ?? R.slotInset;
  const o = opts.foldOffset ?? R.foldOffset;
  const trim = opts.panelTrim ?? R.panelTrim;
  if (L <= 2 * r || W - trim <= 2 * r) throw new Error('L and W must be wider than two slot insets');
  if (D <= 2 * o) throw new Error('D must be taller than two fold offsets');
  if (W / 2 + r - o <= 0) throw new Error('fold offset is deeper than the flap');

  const yTop = W / 2 + r;
  const yBot = yTop + D - 2 * o;
  const blankH = yBot + yTop;
  const panels = [
    { id: 'back', x0: G, x1: G + L, major: true },
    { id: 'side-r', x0: G + L, x1: G + L + W, major: false },
    { id: 'front', x0: G + L + W, x1: G + 2 * L + W, major: true },
    { id: 'side-l', x0: G + 2 * L + W, x1: G + 2 * L + 2 * W - trim, major: false },
  ] as const;
  const blankW = panels[3].x1;

  const S: Segment[] = [];
  for (const p of panels) S.push(vline(p.x0, yTop, yBot, 'crease', 'body-fold'));
  S.push(vline(blankW, yTop, yBot, 'cut', 'body'));
  // glue tab: far corners cut at the reference angle
  const c = Math.min(G * Math.tan((R.glueChamfer * Math.PI) / 180), (yBot - yTop) / 3);
  S.push(...chain([[G, yTop], [0, yTop + c], [0, yBot - c], [G, yBot]], 'cut', 'glue'));

  // s = -1 top end, +1 bottom end
  const ends = [
    { s: -1, edge: yTop, tip: 0, tag: 't' },
    { s: 1, edge: yBot, tip: blankH, tag: 'b' },
  ] as const;
  for (const e of ends) {
    const yc = e.edge + e.s * r; // centre of both slot arcs
    for (const p of panels) {
      // flap outline: out of the slot's round bottom, up the side, across the tip, back down the other side
      S.push(
        ...chain(
          [
            ...arcPts(p.x0, yc, r, (-e.s * Math.PI) / 2, 0),
            [p.x0 + r, e.tip],
            [p.x1 - r, e.tip],
            ...arcPts(p.x1, yc, r, Math.PI, Math.PI + (e.s * Math.PI) / 2),
          ],
          'cut',
          'flap',
        ),
      );
      if (p.major) {
        // the fold sits `o` outside the body end and meets the slot's arc where it crosses
        const dx = o >= r ? r : Math.sqrt(r * r - (r - o) * (r - o));
        S.push(hline(p.x0 + dx, p.x1 - dx, e.edge + e.s * o, 'crease', 'flap-fold'));
      } else S.push(hline(p.x0, p.x1, e.edge, 'crease', 'flap-fold'));
    }
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);

  const fp: FoldPanel[] = [
    ...panels.map((p) => (p.major ? foldRect(p.id, p.x0, p.x1, yTop - o, yBot + o) : foldRect(p.id, p.x0, p.x1, yTop, yBot))),
    { ...foldRect('glue', 0, G, yTop, yBot), flipTexture: true },
  ];
  const [back, sideR, front, sideL] = panels;
  const hinges: FoldHinge[] = [
    { parent: 'front', child: 'side-r', a: [sideR.x1, yTop], b: [sideR.x1, yBot], angleDeg: 90 },
    { parent: 'side-r', child: 'back', a: [back.x1, yTop], b: [back.x1, yBot], angleDeg: 90 },
    { parent: 'back', child: 'glue', a: [back.x0, yTop], b: [back.x0, yBot], angleDeg: 90 },
    { parent: 'front', child: 'side-l', a: [sideL.x0, yTop], b: [sideL.x0, yBot], angleDeg: 90 },
  ];
  for (const e of ends) {
    for (const p of panels) {
      const fold = e.edge + (p.major ? e.s * o : 0);
      const id = p.major ? `lid-${e.tag}-${p.id}` : `dust-${p.id}-${e.tag}`;
      fp.push(foldRect(id, p.x0 + r, p.x1 - r, e.tip, fold));
      hinges.push({ parent: p.id, child: id, a: [p.x0 + r, fold], b: [p.x1 - r, fold], angleDeg: 90 });
    }
  }
  const foldModel: FoldModel = { root: 'front', panels: fp, hinges };

  const labels: Label[] = [
    { x: blankW / 2, y: -4, text: `RSC ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (back.x0 + back.x1) / 2, y: (yTop + yBot) / 2, text: `L ${round3(L)}`, anchor: 'middle', size: 4 },
    { x: (sideR.x0 + sideR.x1) / 2, y: (yTop + yBot) / 2, text: `W ${round3(W)}`, anchor: 'middle', size: 3 },
    { x: blankW + 3, y: (yTop + yBot) / 2, text: `D ${round3(D)}`, anchor: 'start', size: 4 },
  ];

  return {
    style: 'RSC',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels,
    foldModel,
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: round3(G),
      tuckDepth: 0,
      panels: [{ name: 'glue', x0: 0, x1: G }, ...panels.map((p) => ({ name: p.id, x0: p.x0, x1: p.x1 }))],
    },
  };
}
