import type { FoldHinge, FoldModel, FoldPanel, Mm } from '../types.ts';
import { tuckConfig } from './config/tuck.ts';

export const foldRect = (id: string, x0: Mm, x1: Mm, y0: Mm, y1: Mm): FoldPanel => ({
  id,
  poly: [
    [Math.min(x0, x1), Math.min(y0, y1)],
    [Math.max(x0, x1), Math.min(y0, y1)],
    [Math.max(x0, x1), Math.max(y0, y1)],
    [Math.min(x0, x1), Math.max(y0, y1)],
  ],
});

/** rectangle with its two far (tip) corners chamfered — dust / tuck flaps */
export function chamferedFlap(id: string, x0: Mm, x1: Mm, base: Mm, tip: Mm, ch: Mm): FoldPanel {
  const c = Math.min(ch, Math.abs(tip - base) / 2, (x1 - x0) / 2);
  return {
    id,
    poly: [
      [x0, base],
      [x1, base],
      [x1, tip < base ? tip + c : tip - c],
      [x1 - c, tip],
      [x0 + c, tip],
      [x0, tip < base ? tip + c : tip - c],
    ],
  };
}

interface PanelX {
  x0: Mm;
  x1: Mm;
}

export interface TubeEnd {
  eY: Mm;
  s: -1 | 1;
  lid: 'back' | 'front';
  recv: 'back' | 'front';
  lidDepth: Mm;
  tongue: Mm;
  dust: Mm;
  thumbNotch?: boolean;
  hangHole?: 'round' | 'euro' | null;
  /** an extra flap on the receiver panel too (seal-end, gable, auto-bottom) */
  recvFlap?: Mm;
}

/** Fold model for a 4-panel tube (RTE / STE / seal-end / sleeve / pillow …). */
export function tubeFoldModel(
  g: {
    xGlue: PanelX;
    xBack: PanelX;
    xSideR: PanelX;
    xFront: PanelX;
    xSideL: PanelX;
    yTop: Mm;
    yBot: Mm;
    L: Mm;
  },
  ends: TubeEnd[],
): FoldModel {
  const { xGlue, xBack, xSideR, xFront, xSideL, yTop, yBot, L } = g;
  const T = tuckConfig;
  const byId: Record<'back' | 'front', PanelX> = { back: xBack, front: xFront };

  // receiver panel polys — carry a thumb-notch dip cut into the rim edge.
  // walk the rectangle TL -> TR (top edge) -> BR -> BL (bottom edge) -> close,
  // injecting the notch inline on whichever rim edge it belongs to.
  const recvPoly = (id: 'back' | 'front'): FoldPanel => {
    const p = byId[id];
    const rc = (p.x0 + p.x1) / 2;
    const nw = Math.min(T.thumbNotch.widthFactorL * L, T.thumbNotch.widthMax);
    const nd = T.thumbNotch.depth;
    const tp = nd * T.thumbNotch.taperFactor;
    const top = ends.some((e) => e.recv === id && e.thumbNotch && e.s < 0);
    const bot = ends.some((e) => e.recv === id && e.thumbNotch && e.s > 0);
    const poly: [Mm, Mm][] = [[p.x0, yTop]];
    if (top)
      poly.push(
        [rc - nw / 2, yTop],
        [rc - nw / 2 + tp, yTop + nd],
        [rc + nw / 2 - tp, yTop + nd],
        [rc + nw / 2, yTop],
      );
    poly.push([p.x1, yTop], [p.x1, yBot]);
    if (bot)
      poly.push(
        [rc + nw / 2, yBot],
        [rc + nw / 2 - tp, yBot - nd],
        [rc - nw / 2 + tp, yBot - nd],
        [rc - nw / 2, yBot],
      );
    poly.push([p.x0, yBot]);
    return { id, poly };
  };

  const panels: FoldPanel[] = [
    ends.some((e) => e.recv === 'front') ? recvPoly('front') : foldRect('front', xFront.x0, xFront.x1, yTop, yBot),
    foldRect('side-r', xSideR.x0, xSideR.x1, yTop, yBot),
    ends.some((e) => e.recv === 'back') ? recvPoly('back') : foldRect('back', xBack.x0, xBack.x1, yTop, yBot),
    foldRect('side-l', xSideL.x0, xSideL.x1, yTop, yBot),
    { ...foldRect('glue', xGlue.x0, xGlue.x1, yTop, yBot), flipTexture: true },
  ];
  const hinges: FoldHinge[] = [
    { parent: 'front', child: 'side-r', a: [xSideR.x1, yTop], b: [xSideR.x1, yBot], angleDeg: 90 },
    { parent: 'side-r', child: 'back', a: [xBack.x1, yTop], b: [xBack.x1, yBot], angleDeg: 90 },
    { parent: 'back', child: 'glue', a: [xBack.x0, yTop], b: [xBack.x0, yBot], angleDeg: 90 },
    { parent: 'front', child: 'side-l', a: [xSideL.x0, yTop], b: [xSideL.x0, yBot], angleDeg: 90 },
  ];

  for (const e of ends) {
    const tag = e.s < 0 ? 't' : 'b';
    const lp = byId[e.lid];
    const lidId = `lid-${tag}`;
    const lid = foldRect(lidId, lp.x0, lp.x1, e.eY, e.eY + e.s * e.lidDepth);
    if (e.hangHole) {
      const dia = Math.min(28, Math.max(10, 0.5 * (lp.x1 - lp.x0)));
      const cx = (lp.x0 + lp.x1) / 2;
      const cy = e.eY + e.s * e.lidDepth * 0.5;
      lid.holes = [Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * 2 * Math.PI;
        return [cx + (dia / 2) * Math.cos(a), cy + (dia / 2) * Math.sin(a)] as [Mm, Mm];
      })];
    }
    panels.push(lid);
    hinges.push({ parent: e.lid, child: lidId, a: [lp.x0, e.eY], b: [lp.x1, e.eY], angleDeg: 90 });

    if (e.tongue > 0.5) {
      const tId = `tongue-${tag}`;
      const ty = e.eY + e.s * e.lidDepth;
      panels.push(chamferedFlap(tId, lp.x0, lp.x1, ty, ty + e.s * e.tongue, T.tuck.chamfer));
      hinges.push({ parent: lidId, child: tId, a: [lp.x0, ty], b: [lp.x1, ty], angleDeg: 90 });
    }

    for (const [sid, sp] of [
      ['side-r', xSideR],
      ['side-l', xSideL],
    ] as const) {
      const dId = `dust-${sid}-${tag}`;
      panels.push(chamferedFlap(dId, sp.x0, sp.x1, e.eY, e.eY + e.s * e.dust, T.dustFlap.chamfer));
      hinges.push({ parent: sid, child: dId, a: [sp.x0, e.eY], b: [sp.x1, e.eY], angleDeg: 90 });
    }

    if (e.recvFlap && e.recvFlap > 0.5) {
      const rp = byId[e.recv];
      const rId = `recvflap-${tag}`;
      panels.push(chamferedFlap(rId, rp.x0, rp.x1, e.eY, e.eY + e.s * e.recvFlap, T.dustFlap.chamfer));
      hinges.push({ parent: e.recv, child: rId, a: [rp.x0, e.eY], b: [rp.x1, e.eY], angleDeg: 90 });
    }
  }

  return { root: 'front', panels, hinges };
}
