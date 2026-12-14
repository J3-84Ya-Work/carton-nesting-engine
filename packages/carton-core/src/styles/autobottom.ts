import { bboxOf, chain, dedupe, hline } from '../geometry.ts';
import type { BuildInput, Dieline, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { round3 } from '../units.ts';
import { autoBottomConfig as C } from './config/autobottom.ts';
import { tubeFoldModel } from './fold.ts';
import type { PanelX } from './tuck.ts';
import { baseLabels, bodyAndGlue, panelList, tuckEnd, tuckGeom } from './tuck.ts';

/**
 * Auto-bottom (crash-lock). Top = standard tuck. Bottom = 4 flaps.
 * ponytail: bottom is an APPROXIMATION — trapezoid flaps + 45 deg diagonals, plus a
 * centred rectangular glue lap on the two side-panel flaps. No true hook/interlock.
 * Correct enough for bbox + preview + nesting; NOT a production die. See PLAN.md §9.
 */
export function buildAutoBottom(input: BuildInput): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g = tuckGeom(input, opts);
  const { L, W, D } = g;

  // length-panel flaps fold across W -> need depth > W/2 to close
  const depthLen = Math.max(C.bottom.factorL * L, W / 2 + C.bottom.hookDepth);
  // side-panel flaps fold across L -> need depth > L/2 to close; they carry the glue lap
  const depthSide = L / 2 + C.bottom.hookDepth;
  const glueLap = C.bottom.glueLapDepth;
  const botExt = Math.max(depthLen, depthSide + glueLap);
  const blankH = g.topExt + D + botExt;

  const S: Segment[] = [...bodyAndGlue(g)];

  // top: standard tuck lid off the Back panel
  S.push(
    ...tuckEnd({
      eY: g.yTop, s: -1, lid: g.xBack, recv: g.xFront,
      sides: [g.xSideR, g.xSideL], W, Td: g.Td, L, opts, lidDepth: g.lidDepth,
    }),
  );

  // bottom flaps
  const eY = g.yBot;
  bottomFlap(S, g.xBack, eY, depthLen, false);
  bottomFlap(S, g.xFront, eY, depthLen, false);
  bottomFlap(S, g.xSideR, eY, depthSide, true);
  bottomFlap(S, g.xSideL, eY, depthSide, true);

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  return {
    style: 'AUTOBOTTOM',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel: tubeFoldModel(g, [
      { eY: g.yTop, s: -1, lid: 'back', recv: 'front', lidDepth: g.lidDepth, tongue: g.Td, dust: Math.min(g.W - 3, g.L / 2 - 3), thumbNotch: opts.thumbNotch },
      { eY: g.yBot, s: 1, lid: 'back', recv: 'front', lidDepth: depthLen, tongue: 0, dust: depthSide, recvFlap: depthLen },
    ]),
    bbox: { w: round3(bb.maxX - bb.minX), h: round3(bb.maxY - bb.minY) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(g.blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(g.blankW * blankH),
      glueFlapWidth: round3(g.G),
      tuckDepth: round3(g.Td),
      panels: panelList(g),
    },
  };
}

/** trapezoid flap with 45 deg diagonal shoulders; side flaps also get a centred glue lap */
function bottomFlap(S: Segment[], p: PanelX, eY: Mm, depth: Mm, glued: boolean): void {
  const w = p.x1 - p.x0;
  const d = Math.min(depth, w / 2); // 45 deg shoulder run
  S.push(hline(p.x0, p.x1, eY, 'crease', 'flap-fold'));
  const pts: [Mm, Mm][] = [
    [p.x0, eY],
    [p.x0 + d, eY + d],
    [p.x0 + d, eY + depth],
    [p.x1 - d, eY + depth],
    [p.x1 - d, eY + d],
    [p.x1, eY],
  ];
  S.push(...chain(pts, 'cut', glued ? 'bottom-glue' : 'bottom'));
  if (glued) {
    const lw = w * C.bottom.glueLapWidthFactor;
    const cx = (p.x0 + p.x1) / 2;
    const lap = C.bottom.glueLapDepth;
    // replace the flat tip with a bump: tip edge already drawn above; add the lap outline
    S.push(
      ...chain(
        [
          [cx - lw / 2, eY + depth],
          [cx - lw / 2, eY + depth + lap],
          [cx + lw / 2, eY + depth + lap],
          [cx + lw / 2, eY + depth],
        ],
        'cut',
        'bottom-glue',
      ),
    );
    S.push(hline(cx - lw / 2, cx + lw / 2, eY + depth, 'crease', 'flap-fold'));
  }
}
