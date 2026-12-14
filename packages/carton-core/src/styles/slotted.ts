import { bboxOf, chain, dedupe, hline, vline } from '../geometry.ts';
import type { BuildInput, Dieline, FoldHinge, FoldModel, FoldPanel, Label, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { clamp, round3 } from '../units.ts';
import { foldRect } from './fold.ts';
import { buildReferenceRsc } from './rsc-ref.ts';

/**
 * FEFCO slotted family, drawn for corrugated:
 *   RSC  0201  flaps on all four panels, both ends, outer flaps meet at the middle
 *   HSC  0200  same, top end only (open bottom)
 *   FOL  0203  flaps only on the L panels, W deep, so they overlap fully
 *   OSC  0202  like RSC, flaps deeper so the outer pair overlaps by `flapOverlap`
 *   CSSC 0204  every flap meets at the centre: L-panel flaps W/2 deep, W-panel flaps L/2 deep
 * ponytail: dims below are generic shop defaults; tune against a real die-maker / Pacdora export.
 */
export type SlottedKind = 'RSC' | 'HSC' | 'FOL' | 'OSC' | 'CSSC';

const C = {
  /** manufacturer's joint tab */
  glueTab: { width: 35, chamfer: 6 },
  /** slot between neighbouring flaps = max(min, perCaliper * caliper) */
  slot: { min: 3, perCaliper: 2 },
  /** minor/major meeting flaps stop this short of the centre line */
  flapGap: 0,
  /** default outer-flap overlap for 0202 */
  overlap: 30,
};

interface PanelDef {
  id: 'back' | 'side-r' | 'front' | 'side-l';
  x0: Mm;
  x1: Mm;
  /** an L panel (long side) */
  major: boolean;
}

export function buildSlotted(input: BuildInput, kind: SlottedKind): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  if (kind === 'RSC' && opts.proportions === 'reference') return buildReferenceRsc(input, opts);
  const { L, W, D } = input.product;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');

  const slot = Math.max(C.slot.min, C.slot.perCaliper * input.board.caliper);
  if (W <= 2 * slot || L <= 2 * slot) throw new Error('L and W must be wider than two slot widths');
  const G = clamp(opts.glueFlapWidth ?? C.glueTab.width, 5, L);
  const overlap = Math.min(W, Math.max(0, opts.flapOverlap ?? C.overlap));
  const flapDepth = (major: boolean): Mm =>
    kind === 'FOL' ? W : kind === 'OSC' ? (W + overlap) / 2 : kind === 'CSSC' && !major ? L / 2 - C.flapGap : W / 2 - C.flapGap;
  if (flapDepth(true) <= 0 || flapDepth(false) <= 0) throw new Error('flap depth <= 0');

  const panels: PanelDef[] = [
    { id: 'back', x0: G, x1: G + L, major: true },
    { id: 'side-r', x0: G + L, x1: G + L + W, major: false },
    { id: 'front', x0: G + L + W, x1: G + 2 * L + W, major: true },
    { id: 'side-l', x0: G + 2 * L + W, x1: G + 2 * L + 2 * W, major: false },
  ];
  const blankW = G + 2 * L + 2 * W;
  const hasFlap = (p: PanelDef): boolean => (kind === 'FOL' ? p.major : true);
  const topExt = Math.max(...panels.filter(hasFlap).map((p) => flapDepth(p.major)));
  const botExt = kind === 'HSC' ? 0 : topExt;
  const yTop = topExt;
  const yBot = topExt + D;
  const blankH = yBot + botExt;

  /** flap span on a panel: slot half-widths come off every side that borders another flap (or the glue tab) */
  const span = (i: number): [Mm, Mm] => {
    const p = panels[i]!;
    const left = i === 0 || hasFlap(panels[i - 1]!) ? slot / 2 : 0;
    const right = i < panels.length - 1 && hasFlap(panels[i + 1]!) ? slot / 2 : 0;
    return [p.x0 + left, p.x1 - right];
  };

  const S: Segment[] = [];
  for (const p of panels) S.push(vline(p.x0, yTop, yBot, 'crease', 'body-fold'));
  S.push(vline(blankW, yTop, yBot, 'cut', 'body'));
  const ch = Math.min(C.glueTab.chamfer, D / 3, G / 2);
  S.push(
    ...chain(
      [[G, yTop], [ch, yTop], [0, yTop + ch], [0, yBot - ch], [ch, yBot], [G, yBot]],
      'cut',
      'glue',
    ),
  );

  const ends: { y: Mm; s: -1 | 1; tag: 't' | 'b'; on: boolean }[] = [
    { y: yTop, s: -1, tag: 't', on: true },
    { y: yBot, s: 1, tag: 'b', on: botExt > 0 },
  ];
  for (const e of ends) {
    panels.forEach((p, i) => {
      if (!e.on || !hasFlap(p)) {
        S.push(hline(p.x0, p.x1, e.y, 'cut', 'rim'));
        return;
      }
      const [fx0, fx1] = span(i);
      const tip = e.y + e.s * flapDepth(p.major);
      if (fx0 > p.x0) S.push(hline(p.x0, fx0, e.y, 'cut', 'rim'));
      S.push(hline(fx0, fx1, e.y, 'crease', 'flap-fold'));
      if (fx1 < p.x1) S.push(hline(fx1, p.x1, e.y, 'cut', 'rim'));
      S.push(...chain([[fx0, e.y], [fx0, tip], [fx1, tip], [fx1, e.y]], 'cut', 'flap'));
    });
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);

  // fold model: tube body, then every flap 90 deg off its panel
  const fp: FoldPanel[] = [
    ...panels.map((p) => foldRect(p.id, p.x0, p.x1, yTop, yBot)),
    { ...foldRect('glue', 0, G, yTop, yBot), flipTexture: true },
  ];
  const [back, sideR, front, sideL] = panels as [PanelDef, PanelDef, PanelDef, PanelDef];
  const hinges: FoldHinge[] = [
    { parent: 'front', child: 'side-r', a: [sideR.x1, yTop], b: [sideR.x1, yBot], angleDeg: 90 },
    { parent: 'side-r', child: 'back', a: [back.x1, yTop], b: [back.x1, yBot], angleDeg: 90 },
    { parent: 'back', child: 'glue', a: [back.x0, yTop], b: [back.x0, yBot], angleDeg: 90 },
    { parent: 'front', child: 'side-l', a: [sideL.x0, yTop], b: [sideL.x0, yBot], angleDeg: 90 },
  ];
  for (const e of ends) {
    if (!e.on) continue;
    panels.forEach((p, i) => {
      if (!hasFlap(p)) return;
      const [fx0, fx1] = span(i);
      // viewer closes `dust-*` before `lid-*`: minor (W) flaps tuck in first, major (L) flaps cover them
      const id = p.major ? `lid-${e.tag}-${p.id}` : `dust-${p.id}-${e.tag}`;
      fp.push(foldRect(id, fx0, fx1, e.y, e.y + e.s * flapDepth(p.major)));
      hinges.push({ parent: p.id, child: id, a: [fx0, e.y], b: [fx1, e.y], angleDeg: 90 });
    });
  }
  const foldModel: FoldModel = { root: 'front', panels: fp, hinges };

  const labels: Label[] = [
    { x: blankW / 2, y: -4, text: `${kind} ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (back.x0 + back.x1) / 2, y: (yTop + yBot) / 2, text: `L ${round3(L)}`, anchor: 'middle', size: 4 },
    { x: (sideR.x0 + sideR.x1) / 2, y: (yTop + yBot) / 2, text: `W ${round3(W)}`, anchor: 'middle', size: 3 },
    { x: blankW + 3, y: (yTop + yBot) / 2, text: `D ${round3(D)}`, anchor: 'start', size: 4 },
  ];

  return {
    style: kind,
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
