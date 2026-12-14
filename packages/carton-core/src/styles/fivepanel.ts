import { bboxOf, chain, circle, dedupe, hline, seg, vline } from '../geometry.ts';
import type { BuildInput, Dieline, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { packConfig } from './config/pack.ts';
import { tubeFoldModel } from './fold.ts';
import { baseLabels, bodyAndGlue, panelList, tuckEnd, tuckGeom } from './tuck.ts';

const C = packConfig.fivePanel;

/**
 * Five-panel hanger. Straight-tuck tube with a display header folded up from the
 * front panel (header + fold-back tab, euro hang hole through both). Bottom
 * closes with a straight tuck; the other three top edges get dust flaps.
 */
export function buildFivePanel(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g0 = tuckGeom(input, opts);
  const { W, D, L } = g0;
  const hh = Math.min(C.headerMax, Math.max(C.headerMin, C.headerFactor * D));
  const Td = Math.min(C.tuckFactorW * W, W - 3);
  const dust = Math.max(4, W - 3);

  const topExt = Math.max(2 * hh, dust);
  const botExt = W + Td; // straight-tuck lid + tongue
  const g = { ...g0, topExt, yTop: topExt, yBot: topExt + D };
  const blankH = topExt + D + botExt;

  const S: Segment[] = [...bodyAndGlue(g)];

  // bottom: standard straight tuck (lid on the back panel)
  S.push(
    ...tuckEnd({
      eY: g.yBot,
      s: 1,
      lid: g.xBack,
      recv: g.xFront,
      sides: [g.xSideR, g.xSideL],
      W,
      Td,
      L,
      opts,
      lidDepth: g.lidDepth,
    }),
  );

  // top: dust flaps on back + sides
  for (const sp of [g.xBack, g.xSideR, g.xSideL]) {
    S.push(hline(sp.x0, sp.x1, g.yTop, 'crease', 'flap-fold'));
    const dc = Math.min(6, dust / 2, (sp.x1 - sp.x0) / 2);
    const tip = g.yTop - dust;
    S.push(
      ...chain(
        [
          [sp.x0, g.yTop],
          [sp.x0, tip + dc],
          [sp.x0 + dc, tip],
          [sp.x1 - dc, tip],
          [sp.x1, tip + dc],
          [sp.x1, g.yTop],
        ],
        'cut',
        'dust',
      ),
    );
  }

  // top: display header on the front panel
  const f = g.xFront;
  const y1 = g.yTop - hh; // header -> fold-back-tab
  const y2 = g.yTop - 2 * hh; // tab tip
  S.push(hline(f.x0, f.x1, g.yTop, 'crease', 'flap-fold'));
  S.push(vline(f.x0, g.yTop, y1, 'cut', 'header'));
  S.push(vline(f.x1, g.yTop, y1, 'cut', 'header'));
  S.push(hline(f.x0, f.x1, y1, 'crease', 'flap-fold'));
  S.push(vline(f.x0, y1, y2, 'cut', 'header'));
  S.push(vline(f.x1, y1, y2, 'cut', 'header'));
  S.push(seg(f.x0, y2, f.x1, y2, 'cut', 'header'));

  const hx = (f.x0 + f.x1) / 2;
  const dia = Math.min(C.holeDia, (f.x1 - f.x0) * 0.5, hh * 0.5);
  const slotW = C.slot.width;
  const slotD = Math.min(C.slot.depth, hh * 0.4);
  for (const hy of [g.yTop - hh * 0.55, y1 - hh * 0.45]) {
    S.push(...circle(hx, hy, dia / 2, 'cut', 'hang-hole'));
    S.push(
      ...chain(
        [
          [hx - slotW / 2, hy + dia / 2],
          [hx - slotW / 2, hy + dia / 2 + slotD],
          [hx + slotW / 2, hy + dia / 2 + slotD],
          [hx + slotW / 2, hy + dia / 2],
        ],
        'cut',
        'hang-hole',
      ),
    );
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  return {
    style: 'FIVEPANEL',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel: tubeFoldModel(g, [
      { eY: g.yTop, s: -1, lid: 'front', recv: 'back', lidDepth: hh, tongue: hh, dust, hangHole: 'euro' },
      { eY: g.yBot, s: 1, lid: 'back', recv: 'front', lidDepth: g.lidDepth, tongue: Td, dust },
    ]),
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(g.blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(g.blankW * blankH),
      glueFlapWidth: round3(g.G),
      tuckDepth: round3(Td),
      panels: panelList(g),
    },
  };
}
