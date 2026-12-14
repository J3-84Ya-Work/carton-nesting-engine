import { bboxOf, chain, dedupe, hline, seg, vline } from '../geometry.ts';
import { chamferedFlap, foldRect } from '../styles/fold.ts';
import { tuckConfig as C } from '../styles/config/tuck.ts';
import type { Dieline, FoldHinge, FoldModel, FoldPanel, Label, Mm, Segment } from '../types.ts';
import { compensate } from '../compensate.ts';
import { round3 } from '../units.ts';
import { evalFormula } from './formula.ts';
import type { FlapSpec, PanelSpec, TemplateBuildInput, TemplateSpec } from './types.ts';

interface PanelBox {
  spec: PanelSpec;
  x0: Mm;
  x1: Mm;
}

/** Render a user TemplateSpec to a Dieline, same output shape as the built-in styles. */
export function buildFromTemplate(spec: TemplateSpec, input: TemplateBuildInput): Dieline {
  if (!spec.panels.length) throw new Error('template has no panels');
  // thickness: typed dims -> inside dims -> flat panel dims, for the axes this template actually takes
  const comp = compensate({
    style: 'CUSTOM',
    product: { L: input.product.L ?? 0, W: input.product.W ?? 0, D: input.product.D ?? 0 },
    board: input.board,
    dimBasis: input.dimBasis,
    opts: input.opts,
  });
  const panelDims: Record<string, number> = { ...input.product };
  if (comp.thickness) {
    for (const k of ['L', 'W', 'D'] as const) if (k in input.product) panelDims[k] = comp.thickness.panel[k];
  }
  const scope: Record<string, number> = {
    ...spec.consts,
    ...panelDims,
    caliper: input.board.caliper,
  };
  const bodyH: number = scope.D ?? Number.NaN;
  if (!(bodyH > 0)) throw new Error('template needs a positive D (body height)');

  const G = spec.glueFlap ? mustPos(evalFormula(spec.glueFlap.width, scope), 'glue flap width') : 0;
  const glueLeft = spec.glueFlap?.on === 'left';

  // x layout
  const widths = spec.panels.map((p) => mustPos(evalFormula(p.width, scope), `panel "${p.name}" width`));
  const panelsTotal = widths.reduce((a, b) => a + b, 0);
  let cursor = glueLeft ? G : 0;
  const boxes: PanelBox[] = spec.panels.map((p, idx) => {
    const x0 = cursor;
    cursor += widths[idx]!;
    return { spec: p, x0, x1: cursor };
  });
  const blankW = panelsTotal + G;

  // vertical extents of the two ends
  const ext = (f: FlapSpec): Mm => {
    if (f.kind === 'none') return 0;
    const d = mustPos(evalFormula(f.depth ?? '0', scope), 'flap depth');
    if (f.kind !== 'tuck') return d;
    const tongue = f.tongue ? evalFormula(f.tongue, scope) : 0.7 * d;
    return d + Math.max(0, tongue);
  };
  const topExt = Math.max(0, ...boxes.map((b) => ext(b.spec.top)));
  const botExt = Math.max(0, ...boxes.map((b) => ext(b.spec.bottom)));
  const yTop = topExt;
  const yBot = topExt + bodyH;
  const blankH = topExt + bodyH + botExt;

  const S: Segment[] = [];

  // body: internal panel folds + glue seam
  for (let k = 1; k < boxes.length; k++) S.push(vline(boxes[k]!.x0, yTop, yBot, 'crease', 'body-fold'));
  if (spec.glueFlap) {
    const seam = glueLeft ? boxes[0]!.x0 : boxes[boxes.length - 1]!.x1;
    S.push(vline(seam, yTop, yBot, 'crease', 'body-fold'));
  }
  // outer body edges (the glue side is drawn by the glue-flap outline)
  if (!glueLeft || !spec.glueFlap) S.push(vline(0, yTop, yBot, 'cut', 'body'));
  if (glueLeft || !spec.glueFlap) S.push(vline(blankW, yTop, yBot, 'cut', 'body'));

  // side glue flap (trapezoid, chamfered corners)
  if (spec.glueFlap) {
    const ch = Math.min(C.glueFlap.chamfer, bodyH / 3);
    const [ox, ix] = glueLeft ? [0, G] : [blankW, blankW - G];
    S.push(
      ...chain(
        [
          [ix, yTop],
          [ox + Math.sign(ix - ox) * ch, yTop],
          [ox, yTop + ch],
          [ox, yBot - ch],
          [ox + Math.sign(ix - ox) * ch, yBot],
          [ix, yBot],
        ],
        'cut',
        'glue',
      ),
    );
  }

  // per-panel end flaps
  for (const b of boxes) {
    drawFlap(S, b.spec.top, b.x0, b.x1, yTop, -1, scope);
    drawFlap(S, b.spec.bottom, b.x0, b.x1, yBot, 1, scope);
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  const foldModel = buildTemplateFoldModel(boxes, yTop, yBot, spec, G, glueLeft, scope);
  const tuckDepths = boxes.flatMap((b) =>
    [b.spec.top, b.spec.bottom].filter((f) => f.kind === 'tuck').map((f) => ext(f)),
  );
  const labels: Label[] = [
    { x: blankW / 2, y: -4, text: `${spec.name}  ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    ...boxes.map((b) => ({
      x: (b.x0 + b.x1) / 2,
      y: (yTop + yBot) / 2,
      text: b.spec.name,
      anchor: 'middle' as const,
      size: 3,
    })),
  ];

  const inside = comp.thickness?.inside;
  return {
    style: 'CUSTOM',
    product: inside ? { L: inside.L, W: inside.W, D: inside.D } : { L: scope.L ?? 0, W: scope.W ?? 0, D: bodyH },
    board: input.board,
    opts: {
      glueFlapSide: spec.glueFlap?.on ?? 'left',
      thumbNotch: false,
      hangHole: null,
      bleed: 3,
      foldAllowanceCaliperMult: spec.foldAllowanceCaliperMult ?? 1,
    },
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
      tuckDepth: round3(tuckDepths.length ? Math.max(...tuckDepths) : 0),
      templateName: spec.name,
      panels: boxes.map((b) => ({ name: b.spec.name, x0: round3(b.x0), x1: round3(b.x1) })),
      ...(comp.thickness ? { thickness: comp.thickness } : {}),
    },
  };
}

function drawFlap(
  S: Segment[],
  f: FlapSpec,
  x0: Mm,
  x1: Mm,
  eY: Mm,
  s: -1 | 1,
  scope: Record<string, number>,
): void {
  if (f.kind === 'none') {
    S.push(hline(x0, x1, eY, 'cut', 'rim'));
    return;
  }
  const d = mustPos(evalFormula(f.depth ?? '0', scope), `${f.kind} flap depth`);
  S.push(hline(x0, x1, eY, 'crease', 'flap-fold'));
  const w = x1 - x0;

  if (f.kind === 'dust') {
    const dc = Math.min(C.dustFlap.chamfer, d / 2, w / 2);
    const tip = eY + s * d;
    S.push(
      ...chain(
        [
          [x0, eY],
          [x0, tip - s * dc],
          [x0 + dc, tip],
          [x1 - dc, tip],
          [x1, tip - s * dc],
          [x1, eY],
        ],
        'cut',
        'dust',
      ),
    );
    return;
  }

  if (f.kind === 'glue') {
    const tp = Math.min(6, w / 3);
    const tip = eY + s * d;
    S.push(
      ...chain(
        [
          [x0, eY],
          [x0 + tp, tip],
          [x1 - tp, tip],
          [x1, eY],
        ],
        'cut',
        'glue',
      ),
    );
    return;
  }

  if (f.kind === 'lock') {
    const tip = eY + s * d;
    S.push(
      ...chain(
        [
          [x0, eY],
          [x0, tip],
          [x1, tip],
          [x1, eY],
        ],
        'cut',
        'lock',
      ),
    );
    // ponytail: crash-lock hook approximated by a centre relief slit; validate vs real die
    const cx = (x0 + x1) / 2;
    S.push(vline(cx, eY, eY + s * Math.min(d * 0.5, w * 0.2), 'cut', 'lock'));
    return;
  }

  // tuck: lid (depth d) + centred tongue
  const tongue = f.tongue ? evalFormula(f.tongue, scope) : 0.7 * d;
  const foldY = eY + s * d;
  const tipY = eY + s * (d + Math.max(0, tongue));
  const relief = C.tuck.reliefSide;
  const tc = Math.min(C.tuck.chamfer, Math.max(0, tongue) / 2);
  const cx = (x0 + x1) / 2;
  const tw = Math.max(4, w - 2 * relief);
  const t0 = cx - tw / 2;
  const t1 = cx + tw / 2;
  S.push(vline(x0, eY, foldY, 'cut', 'lid'));
  S.push(vline(x1, eY, foldY, 'cut', 'lid'));
  S.push(seg(x0, foldY, t0, foldY, 'cut', 'tuck'));
  S.push(hline(t0, t1, foldY, 'crease', 'flap-fold'));
  S.push(seg(t1, foldY, x1, foldY, 'cut', 'tuck'));
  S.push(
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
}

/**
 * Generic 3D fold model for any TemplateSpec — chains the body panels left to
 * right (each hinges off the previous one, same as unrolling the strip), hangs
 * the glue flap off whichever end it's on, then folds each panel's own top/bottom
 * flap the same way the built-in tuck styles do (dust/glue/lock/tuck+tongue).
 * Panel shapes here are a reasonable 3D silhouette, not a pixel-exact replica of
 * the 2D dieline (e.g. the lock flap's centre relief slit is skipped) — the
 * rasterised dieline texture in the 3D viewer carries the exact line work.
 */
function buildTemplateFoldModel(
  boxes: PanelBox[],
  yTop: Mm,
  yBot: Mm,
  spec: TemplateSpec,
  glueWidth: Mm,
  glueLeft: boolean,
  scope: Record<string, number>,
): FoldModel {
  const panels: FoldPanel[] = boxes.map((b, i) => foldRect(`p${i}`, b.x0, b.x1, yTop, yBot));
  const hinges: FoldHinge[] = [];
  for (let i = 1; i < boxes.length; i++) {
    hinges.push({ parent: `p${i - 1}`, child: `p${i}`, a: [boxes[i]!.x0, yTop], b: [boxes[i]!.x0, yBot], angleDeg: 90 });
  }
  if (spec.glueFlap && glueWidth > 0) {
    const end = glueLeft ? boxes[0]! : boxes[boxes.length - 1]!;
    const seamX = glueLeft ? end.x0 : end.x1;
    const outerX = glueLeft ? end.x0 - glueWidth : end.x1 + glueWidth;
    const endId = glueLeft ? 'p0' : `p${boxes.length - 1}`;
    panels.push({ ...foldRect('glue', seamX, outerX, yTop, yBot), flipTexture: true });
    hinges.push({ parent: endId, child: 'glue', a: [seamX, yTop], b: [seamX, yBot], angleDeg: 90 });
  }
  boxes.forEach((b, i) => {
    addFlapFold(panels, hinges, b.spec.top, `p${i}`, b.x0, b.x1, yTop, -1, scope, `p${i}-top`);
    addFlapFold(panels, hinges, b.spec.bottom, `p${i}`, b.x0, b.x1, yBot, 1, scope, `p${i}-bot`);
  });
  return { root: 'p0', panels, hinges };
}

/** one flap's fold panel(s) + hinge(s), mirroring drawFlap's 2D shapes closely enough for a 3D silhouette */
function addFlapFold(
  panels: FoldPanel[],
  hinges: FoldHinge[],
  f: FlapSpec,
  parentId: string,
  x0: Mm,
  x1: Mm,
  eY: Mm,
  s: -1 | 1,
  scope: Record<string, number>,
  id: string,
): void {
  if (f.kind === 'none') return;
  const d = evalFormula(f.depth ?? '0', scope);
  if (!(d > 0)) return;

  if (f.kind === 'dust') {
    const dc = Math.min(C.dustFlap.chamfer, d / 2, (x1 - x0) / 2);
    panels.push(chamferedFlap(id, x0, x1, eY, eY + s * d, dc));
    hinges.push({ parent: parentId, child: id, a: [x0, eY], b: [x1, eY], angleDeg: 90 });
    return;
  }
  if (f.kind === 'glue') {
    const tp = Math.min(6, (x1 - x0) / 3);
    panels.push(chamferedFlap(id, x0, x1, eY, eY + s * d, tp));
    hinges.push({ parent: parentId, child: id, a: [x0, eY], b: [x1, eY], angleDeg: 90 });
    return;
  }
  if (f.kind === 'lock') {
    panels.push(foldRect(id, x0, x1, eY, eY + s * d));
    hinges.push({ parent: parentId, child: id, a: [x0, eY], b: [x1, eY], angleDeg: 90 });
    return;
  }
  // tuck: lid, then a chamfered tongue off its far edge
  const tongue = f.tongue ? evalFormula(f.tongue, scope) : 0.7 * d;
  const foldY = eY + s * d;
  panels.push(foldRect(id, x0, x1, eY, foldY));
  hinges.push({ parent: parentId, child: id, a: [x0, eY], b: [x1, eY], angleDeg: 90 });
  if (tongue > 0.5) {
    const relief = C.tuck.reliefSide;
    const tw = Math.max(4, x1 - x0 - 2 * relief);
    const cx = (x0 + x1) / 2;
    const t0 = cx - tw / 2;
    const t1 = cx + tw / 2;
    const tId = `${id}-tongue`;
    panels.push(chamferedFlap(tId, t0, t1, foldY, foldY + s * tongue, C.tuck.chamfer));
    hinges.push({ parent: id, child: tId, a: [t0, foldY], b: [t1, foldY], angleDeg: 90 });
  }
}

function mustPos(n: number, what: string): number {
  if (!(n > 0)) throw new Error(`${what} must be > 0 (got ${n})`);
  return n;
}
