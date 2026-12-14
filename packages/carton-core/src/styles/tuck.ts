import { bboxOf, chain, circle, dedupe, hline, seg, vline } from '../geometry.ts';
import { tubeFoldModel } from './fold.ts';
import type { BuildInput, Dieline, Label, Mm, Segment, StyleOpts } from '../types.ts';
import { defaultOpts } from '../types.ts';
import { clamp, round3 } from '../units.ts';
import { REFERENCE_TUCK, tuckConfig as C } from './config/tuck.ts';

export interface PanelX {
  x0: Mm;
  x1: Mm;
}

export interface TuckGeom {
  G: Mm;
  Td: Mm;
  L: Mm;
  W: Mm;
  D: Mm;
  xGlue: PanelX;
  xBack: PanelX;
  xSideR: PanelX;
  xFront: PanelX;
  xSideL: PanelX;
  blankW: Mm;
  lidDepth: Mm;
  topExt: Mm;
  yTop: Mm;
  yBot: Mm;
  /** the typed D — `D` above is the drawn body height, which reference proportions add to */
  nominalD: Mm;
}

/** shared panel math for every tuck-family style */
export function tuckGeom(input: BuildInput, opts: StyleOpts): TuckGeom {
  const { L, W } = input.product;
  if (!(L > 0 && W > 0 && input.product.D > 0)) throw new Error('L, W, D must be > 0');
  const ref = opts.proportions === 'reference' ? REFERENCE_TUCK : null;
  /** body height between the end creases */
  const D = input.product.D + (ref?.bodyExtra ?? 0);

  const G = opts.glueFlapWidth ?? (ref ? ref.glue(W) : clamp(C.glueFlap.factorW * W, C.glueFlap.min, C.glueFlap.max));
  const Td = opts.tuckDepth ?? (ref ? ref.tongue(L) : Math.min(C.tuck.factorW * W, W - C.tuck.clearance));
  if (Td <= 0) throw new Error('tuck depth <= 0 (W too small)');
  const lidDepth = opts.lidDepth ?? W;
  if (lidDepth <= 0) throw new Error('lid depth <= 0');

  const xGlue: PanelX = { x0: 0, x1: G };
  const xBack: PanelX = { x0: G, x1: G + L };
  const xSideR: PanelX = { x0: G + L, x1: G + L + W };
  const xFront: PanelX = { x0: G + L + W, x1: G + 2 * L + W };
  const xSideL: PanelX = { x0: G + 2 * L + W, x1: G + 2 * L + 2 * W - (ref?.lastPanelTrim ?? 0) };
  const blankW = xSideL.x1;

  const topExt = lidDepth + Td;
  return {
    G, Td, L, W, D, xGlue, xBack, xSideR, xFront, xSideL, blankW,
    lidDepth, topExt, yTop: topExt, yBot: topExt + D,
    nominalD: input.product.D,
  };
}

/** body panel creases + right outer edge + left glue flap. Shared by all tuck-family styles. */
export function bodyAndGlue(g: TuckGeom): Segment[] {
  const S: Segment[] = [];
  for (const x of [g.xBack.x0, g.xSideR.x0, g.xFront.x0, g.xSideL.x0]) {
    S.push(vline(x, g.yTop, g.yBot, 'crease', 'body-fold'));
  }
  S.push(vline(g.blankW, g.yTop, g.yBot, 'cut', 'body'));
  const ch = C.glueFlap.chamfer;
  S.push(
    ...chain(
      [
        [g.G, g.yTop],
        [ch, g.yTop],
        [0, g.yTop + ch],
        [0, g.yBot - ch],
        [ch, g.yBot],
        [g.G, g.yBot],
      ],
      'cut',
      'glue',
    ),
  );
  return S;
}

export interface EndArgs {
  eY: Mm;
  s: -1 | 1;
  lid: PanelX;
  recv: PanelX;
  sides: [PanelX, PanelX];
  W: Mm;
  Td: Mm;
  L: Mm;
  opts: StyleOpts;
  /** the lid's own depth off the fold line — pass g.lidDepth, not W directly */
  lidDepth: Mm;
  /** per-end override; when undefined falls back to opts.hangHole. `null` = no hole this end. */
  hangHole?: 'round' | 'euro' | null;
}

/** one tuck closure (lid + tuck tongue + 2 dust flaps + open rim). */
export function tuckEnd(a: EndArgs): Segment[] {
  const { eY, s, lid, recv, sides, W, Td, L, opts, lidDepth } = a;
  const hangHole = a.hangHole === undefined ? opts.hangHole : a.hangHole;
  const out: Segment[] = [];
  const foldY = eY + s * lidDepth;
  const tipY = eY + s * (lidDepth + Td);

  out.push(hline(lid.x0, lid.x1, eY, 'crease', 'flap-fold'));
  out.push(vline(lid.x0, eY, foldY, 'cut', 'lid'));
  out.push(vline(lid.x1, eY, foldY, 'cut', 'lid'));

  const relief = C.tuck.reliefSide;
  const tc = C.tuck.chamfer;
  const cx = (lid.x0 + lid.x1) / 2;
  const tw = Math.max(4, L - 2 * relief);
  const t0 = cx - tw / 2;
  const t1 = cx + tw / 2;
  out.push(seg(lid.x0, foldY, t0, foldY, 'cut', 'tuck'));
  out.push(hline(t0, t1, foldY, 'crease', 'flap-fold'));
  out.push(seg(t1, foldY, lid.x1, foldY, 'cut', 'tuck'));

  // retail peg / hang hole in the lid panel
  if (hangHole) {
    const h = C.hangHole;
    const dia = Math.min(h.diaMax, Math.max(h.diaMin, h.diaFactorW * (lid.x1 - lid.x0)));
    const hx = (lid.x0 + lid.x1) / 2;
    const hy = eY + s * lidDepth * h.offsetFactor;
    out.push(...circle(hx, hy, dia / 2, 'cut', 'hang-hole'));
    if (hangHole === 'euro') {
      const sw = h.slot.width;
      const sd = h.slot.depth;
      const sy = hy - s * (dia / 2); // slot points back toward the body edge
      out.push(
        ...chain(
          [
            [hx - sw / 2, sy],
            [hx - sw / 2, sy - s * sd],
            [hx + sw / 2, sy - s * sd],
            [hx + sw / 2, sy],
          ],
          'cut',
          'hang-hole',
        ),
      );
    }
  }
  out.push(
    ...chain(
      [
        [t0, foldY],
        [t0, tipY - s * tc],
        [t0 + tc, tipY],
        [t1 - tc, tipY],
        [t1, tipY - s * tc],
        [t1, foldY],
      ],
      'cut',
      'tuck',
    ),
  );

  const Dd = Math.min(W - C.dustFlap.clearance, L / 2 - C.dustFlap.gap);
  const dc = Math.min(C.dustFlap.chamfer, Dd / 2);
  const dTip = eY + s * Dd;
  for (const sp of sides) {
    out.push(hline(sp.x0, sp.x1, eY, 'crease', 'flap-fold'));
    out.push(
      ...chain(
        [
          [sp.x0, eY],
          [sp.x0, dTip - s * dc],
          [sp.x0 + dc, dTip],
          [sp.x1 - dc, dTip],
          [sp.x1, dTip - s * dc],
          [sp.x1, eY],
        ],
        'cut',
        'dust',
      ),
    );
  }

  const n = C.thumbNotch;
  if (opts.thumbNotch) {
    const nw = Math.min(n.widthFactorL * L, n.widthMax);
    const nd = n.depth;
    const tp = nd * n.taperFactor;
    const rc = (recv.x0 + recv.x1) / 2;
    out.push(hline(recv.x0, rc - nw / 2, eY, 'cut', 'rim'));
    out.push(
      ...chain(
        [
          [rc - nw / 2, eY],
          [rc - nw / 2 + tp, eY - s * nd],
          [rc + nw / 2 - tp, eY - s * nd],
          [rc + nw / 2, eY],
        ],
        'cut',
        'rim',
      ),
    );
    out.push(hline(rc + nw / 2, recv.x1, eY, 'cut', 'rim'));
  } else {
    out.push(hline(recv.x0, recv.x1, eY, 'cut', 'rim'));
  }
  return out;
}

export function baseLabels(g: TuckGeom, blankH: Mm): Label[] {
  return [
    { x: g.blankW / 2, y: -4, text: `blank ${round3(g.blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: (g.xBack.x0 + g.xBack.x1) / 2, y: (g.yTop + g.yBot) / 2, text: `L ${g.L}`, anchor: 'middle', size: 4 },
    { x: (g.xSideR.x0 + g.xSideR.x1) / 2, y: (g.yTop + g.yBot) / 2, text: `W ${g.W}`, anchor: 'middle', size: 3 },
    { x: g.xFront.x1 + 3, y: (g.yTop + g.yBot) / 2, text: `D ${g.nominalD}`, anchor: 'start', size: 4 },
  ];
}

export function panelList(g: TuckGeom) {
  return [
    { name: 'glue', ...g.xGlue },
    { name: 'back', ...g.xBack },
    { name: 'side-r', ...g.xSideR },
    { name: 'front', ...g.xFront },
    { name: 'side-l', ...g.xSideL },
  ];
}

/** Reverse (RTE) / straight (STE) tuck end. reversed => bottom lid hinges off Front. */
export function buildTuck(input: BuildInput, reversed: boolean): Dieline {
  const opts: StyleOpts = { ...defaultOpts, ...input.opts };
  const g = tuckGeom(input, opts);
  const botExt = g.lidDepth + g.Td;
  const blankH = g.topExt + g.D + botExt;

  const S: Segment[] = [...bodyAndGlue(g)];
  S.push(
    ...tuckEnd({
      eY: g.yTop, s: -1, lid: g.xBack, recv: g.xFront,
      sides: [g.xSideR, g.xSideL], W: g.W, Td: g.Td, L: g.L, opts, lidDepth: g.lidDepth,
    }),
  );
  S.push(
    ...tuckEnd({
      eY: g.yBot, s: 1,
      lid: reversed ? g.xFront : g.xBack,
      recv: reversed ? g.xBack : g.xFront,
      sides: [g.xSideR, g.xSideL], W: g.W, Td: g.Td, L: g.L, opts, lidDepth: g.lidDepth,
      hangHole: null, // hang hole is a top-of-pack feature only
    }),
  );

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  const dust = Math.min(g.W - C.dustFlap.clearance, g.L / 2 - C.dustFlap.gap);
  const hh = opts.hangHole ?? null;
  const foldModel = tubeFoldModel(g, [
    { eY: g.yTop, s: -1, lid: 'back', recv: 'front', lidDepth: g.lidDepth, tongue: g.Td, dust, thumbNotch: opts.thumbNotch, hangHole: hh },
    {
      eY: g.yBot,
      s: 1,
      lid: reversed ? 'front' : 'back',
      recv: reversed ? 'back' : 'front',
      lidDepth: g.lidDepth,
      tongue: g.Td,
      dust,
      thumbNotch: opts.thumbNotch,
      hangHole: null,
    },
  ]);
  return {
    style: reversed ? 'RTE' : 'STE',
    product: input.product,
    board: input.board,
    opts,
    segments,
    labels: baseLabels(g, blankH),
    foldModel,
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
