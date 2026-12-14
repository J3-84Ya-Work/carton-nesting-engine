import { arc, bboxOf, chain, dedupe, hline, mirrorX, vline } from '../../geometry.ts';
import { defaultOpts, type BuildInput, type Dieline, type FoldHinge, type FoldPanel, type Label, type Mm, type Segment } from '../../types.ts';
import { round3 } from '../../units.ts';
import { foldRect } from '../fold.ts';

/**
 * FEFCO 0840 — display stand with loose shelf trays, drawn the way the shop's reference export draws it
 * (304 x 211 x 805 mm, four trays). One kit on one sheet: the stand (back, two side walls with shelf fingers and a top
 * box that closes with tabs) and `shelves` identical trays. Typed L x W x D are manufacture dimensions: L the back
 * width, W the stand's depth, D its height. Features sit at a fixed distance from the edge or fold they belong to; the
 * shelf slots and fingers repeat every D / (shelves + 1). The flute used for the file was not recorded.
 */
export const F0840 = {
  shelves: 4,
  /** side wall depth (and tray depth) = W - sideTrim; tray width = L - trayTrim */
  sideTrim: 3,
  trayTrim: 6,
  /** shelf fingers stick this far out of the side walls; between fingers the wall edge sits `indent` further in */
  finger: 152,
  fingerLen: 51,
  fingerChamfer: 3,
  fingerFirst: 3,
  indent: 67,
  /** bottom corner radius of the side walls */
  corner: 53.5,
  /** the lock slots on the back's folds: half width, height, and how far above the shelf line they start */
  slotHalf: 10,
  slotH: 10,
  slotAbove: 13,
  /** header (stand top and every tray's back wall), measured from the top of the tabs */
  tabH: 6.5,
  flapEnd: 56,
  stripEnd: 65,
  wallEnd: 119,
  slotDepth: 9,
  /** locking tabs: base width, tip width, centre distance from the middle, edge taper of the flap */
  tabBase: 61,
  tabTip: 55,
  tabAt: 61,
  taper: 2,
  /** the top box's side ears */
  earMax: 152,
  earShoulder: 60.5,
  earInset: 9,
  relief: 2,
  /** trays: side wings, front flap, 15 degree tapers, gap to the stand */
  wing: 34,
  front: 34,
  taperDeg: 15,
  gap: 50,
} as const;

/** header on top of a wall `wallW` wide centred on `cx`, its tabs at `y0`: tabbed flap, two folds, two lock slots */
function header(cx: Mm, wallW: Mm, y0: Mm): Segment[] {
  const R = F0840;
  const wh = wallW / 2;
  const fh = wh - R.taper;
  const yT = y0 + R.tabH;
  const yS = y0 + R.flapEnd;
  const yW = y0 + R.stripEnd;
  const yC = y0 + R.wallEnd;
  const a = R.tabBase / 2;
  const b = R.tabTip / 2;
  const c = R.tabAt;
  const top: [Mm, Mm][] = [
    [cx - fh, yT], [cx - c - a, yT], [cx - c - b, y0], [cx - c + b, y0], [cx - c + a, yT],
    [cx + c - a, yT], [cx + c - b, y0], [cx + c + b, y0], [cx + c + a, yT], [cx + fh, yT],
  ];
  return [
    ...chain(top, 'cut', 'flap'),
    ...chain([[cx - fh, yT], [cx - fh, yS], [cx - wh, yW], [cx - wh, yC]], 'cut', 'wall'),
    ...chain([[cx + fh, yT], [cx + fh, yS], [cx + wh, yW], [cx + wh, yC]], 'cut', 'wall'),
    hline(cx - fh, cx + fh, yS, 'crease', 'flap-fold'),
    hline(cx - wh, cx + wh, yW, 'crease', 'wall-fold'),
    ...[-c, c].flatMap((s) =>
      chain([[cx + s - a, yC], [cx + s + a, yC], [cx + s + a, yC + R.slotDepth], [cx + s - a, yC + R.slotDepth]], 'cut', 'tab-slot', true),
    ),
    hline(cx - wh, cx - c - a, yC, 'crease', 'wall-fold'),
    hline(cx - c + a, cx + c - a, yC, 'crease', 'wall-fold'),
    hline(cx + c + a, cx + wh, yC, 'crease', 'wall-fold'),
  ];
}

export function buildF0840(input: BuildInput): Dieline {
  const { L, W, D } = input.product;
  const R = F0840;
  if (!(L > 0 && W > 0 && D > 0)) throw new Error('L, W, D must be > 0');
  if (L < 210 || W < 110 || D < 350) throw new Error('L, W, D are too small for the shelf slots and tabs');

  const ws = W - R.sideTrim; // side wall depth
  const xo = R.finger; // where the shelf fingers hinge
  const xl = xo + ws; // back's left fold
  const xr = xl + L;
  const xc = (xl + xr) / 2;
  const xEnd = xr + ws + R.finger;
  const yC = R.wallEnd; // top box's front fold
  const yB = yC + W; // back's top fold
  const yE = yB + D;
  const yEar = yB + R.sideTrim; // where the side walls start and the ears fold
  const p = D / (R.shelves + 1); // shelf pitch
  const earH = Math.max(70, Math.min(R.earMax, W - 59));
  const shoulder = Math.min(R.earShoulder, earH - 10);
  const xi = xo + R.indent; // the side wall's edge between fingers
  const cornerY = yE - R.corner;

  // ---- the stand's left half, mirrored about the back's centre line ----
  const left: Segment[] = [];
  left.push(vline(xl, yC, yB + R.relief / 2, 'cut', 'wall'));
  left.push(...arc(xl - R.relief, yB + R.relief / 2, R.relief, 0, Math.PI, 'cut', 'relief', 16));
  left.push(
    ...chain(
      [[xl - 2 * R.relief, yB + R.relief / 2], [xl - 2 * R.relief, yEar - earH], [xo + R.earInset, yEar - earH], [xo + R.earInset, yEar - shoulder], [xo, yEar - shoulder], [xo, yEar]],
      'cut',
      'ear',
    ),
  );
  left.push(hline(xo, xl - R.relief, yEar, 'crease', 'ear-fold'));

  const fingerTop = (k: number) => yB + k * p + (k === 0 ? R.fingerFirst : 0);
  const fingerBot = (k: number) => yB + k * p + R.fingerLen;
  for (let k = 0; k <= R.shelves; k++) {
    const top = fingerTop(k);
    const bot = fingerBot(k);
    const next = k < R.shelves ? yB + (k + 1) * p : cornerY;
    if (k > 0) left.push(hline(xi, xo, top, 'cut', 'finger'));
    left.push(hline(xo, 0, top, 'cut', 'finger'));
    left.push(
      ...chain([[0, top], [0, bot], [xo - R.fingerChamfer, bot], [xo, bot + R.fingerChamfer], [xi, bot + R.fingerChamfer], [xi, next]], 'cut', 'finger'),
    );
    left.push(vline(xo, top, bot + R.fingerChamfer, 'crease', 'finger-fold'));
  }
  left.push(...arc(xi + R.corner, cornerY, R.corner, Math.PI, Math.PI / 2, 'cut', 'corner', 16));
  left.push(hline(xi + R.corner, xc, yE, 'cut', 'bottom'));

  // the lock slots straddling the back's fold, one per shelf; the fold runs straight through them
  left.push(vline(xl, yB + R.relief / 2, yE, 'crease', 'back-fold'));
  for (let k = 1; k <= R.shelves; k++) {
    const sTop = yB + k * p - R.slotAbove;
    const sBot = sTop + R.slotH;
    left.push(hline(xl - R.slotHalf, xl + R.slotHalf, sTop, 'cut', 'slot'), hline(xl - R.slotHalf, xl + R.slotHalf, sBot, 'cut', 'slot'));
    left.push(vline(xl - R.slotHalf, sTop, sBot, 'crease', 'slot'), vline(xl + R.slotHalf, sTop, sBot, 'crease', 'slot'));
  }

  const S: Segment[] = [...left, ...mirrorX(left, xc), hline(xl, xr, yB, 'crease', 'top-fold'), ...header(xc, L, 0)];

  // ---- the trays ----
  const tx0 = xEnd + R.gap;
  const wt = L - R.trayTrim;
  const dt = W - R.sideTrim;
  const pitch = R.wallEnd + dt + R.front;
  const tilt = R.wing * Math.tan((R.taperDeg * Math.PI) / 180);
  const trays: { floorX0: Mm; floorX1: Mm; yC: Mm; yF: Mm; ty: Mm; cx: Mm }[] = [];
  for (let i = 0; i < R.shelves; i++) {
    const ty = i * pitch;
    const cx = tx0 + R.wing + wt / 2;
    const x0 = cx - wt / 2;
    const x1 = cx + wt / 2;
    const y0 = ty + R.wallEnd;
    const yF = y0 + dt;
    trays.push({ floorX0: x0, floorX1: x1, yC: y0, yF, ty, cx });
    S.push(...header(cx, wt, ty));
    S.push(...chain([[x0, y0], [tx0, y0 + tilt], [tx0, yF - tilt], [x0, yF]], 'cut', 'wing'));
    S.push(...chain([[x1, y0], [x1 + R.wing, y0 + tilt], [x1 + R.wing, yF - tilt], [x1, yF]], 'cut', 'wing'));
    S.push(...chain([[x0, yF], [x0 + tilt, yF + R.front], [x1 - tilt, yF + R.front], [x1, yF]], 'cut', 'front'));
    S.push(vline(x0, y0, yF, 'crease', 'wing-fold'), vline(x1, y0, yF, 'crease', 'wing-fold'), hline(x0, x1, yF, 'crease', 'front-fold'));
  }

  const segments = dedupe(S);
  const bb = bboxOf(segments);
  const blankW = bb.maxX - bb.minX;
  const blankH = bb.maxY - bb.minY;

  // ---- fold model: the stand folds up from the back; the trays are linked on zero-angle hinges and stand beside it ----
  const H = (parent: string, child: string, a: [Mm, Mm], b: [Mm, Mm], angleDeg = 90): FoldHinge => ({ parent, child, a, b, angleDeg });
  const panels: FoldPanel[] = [
    foldRect('back', xl, xr, yB, yE),
    foldRect('top', xl, xr, yC, yB),
    foldRect('front-wall', xl, xr, R.stripEnd, yC),
    foldRect('front-flap', xc - L / 2 + R.taper, xc + L / 2 - R.taper, R.tabH, R.stripEnd),
  ];
  const hinges: FoldHinge[] = [
    H('back', 'top', [xl, yB], [xr, yB]),
    H('top', 'front-wall', [xl, yC], [xr, yC]),
    H('front-wall', 'front-flap', [xl, R.stripEnd], [xr, R.stripEnd]),
  ];
  const sideWall = (sx: 1 | -1): [Mm, Mm][] => {
    const X = (x: number) => xc + sx * (x - xc);
    const pts: [Mm, Mm][] = [[X(xl), yEar], [X(xo), yEar]];
    for (let k = 0; k <= R.shelves; k++) {
      const end = fingerBot(k) + R.fingerChamfer;
      pts.push([X(xo), end], [X(xi), end], [X(xi), k < R.shelves ? yB + (k + 1) * p : cornerY]);
      if (k < R.shelves) pts.push([X(xo), yB + (k + 1) * p]);
    }
    for (let i = 1; i <= 6; i++) {
      const t = Math.PI - (i * Math.PI) / 2 / 6;
      pts.push([X(xi + R.corner + R.corner * Math.cos(t)), cornerY + R.corner * Math.sin(t)]);
    }
    pts.push([X(xl), yE]);
    return pts;
  };
  for (const [sx, id] of [[1, 'l'], [-1, 'r']] as const) {
    const X = (x: number) => xc + sx * (x - xc);
    panels.push({ id: `side-${id}`, poly: sideWall(sx) });
    hinges.push(H('back', `side-${id}`, [X(xl), yEar], [X(xl), yE]));
    panels.push({
      id: `ear-${id}`,
      poly: [[X(xl - 2 * R.relief), yEar - earH], [X(xo + R.earInset), yEar - earH], [X(xo + R.earInset), yEar - shoulder], [X(xo), yEar - shoulder], [X(xo), yEar], [X(xl - 2 * R.relief), yEar]],
    });
    hinges.push(H(`side-${id}`, `ear-${id}`, [X(xo), yEar], [X(xl - 2 * R.relief), yEar]));
    for (let k = 0; k <= R.shelves; k++) {
      const top = fingerTop(k);
      const bot = fingerBot(k);
      panels.push({ id: `finger-${id}${k}`, poly: [[X(0), top], [X(xo), top], [X(xo), bot + R.fingerChamfer], [X(xo - R.fingerChamfer), bot], [X(0), bot]] });
      hinges.push(H(`side-${id}`, `finger-${id}${k}`, [X(xo), top], [X(xo), bot + R.fingerChamfer]));
    }
  }
  trays.forEach((t, i) => {
    const id = `tray${i + 1}-`;
    const { floorX0: x0, floorX1: x1, yC: y0, yF } = t;
    const fh = wt / 2 - R.taper;
    panels.push(
      foldRect(`${id}floor`, x0, x1, y0, yF),
      foldRect(`${id}wall`, x0, x1, t.ty + R.stripEnd, y0),
      foldRect(`${id}flap`, t.cx - fh, t.cx + fh, t.ty + R.tabH, t.ty + R.stripEnd),
      { id: `${id}wing-l`, poly: [[x0, y0], [tx0, y0 + tilt], [tx0, yF - tilt], [x0, yF]] },
      { id: `${id}wing-r`, poly: [[x1, y0], [x1 + R.wing, y0 + tilt], [x1 + R.wing, yF - tilt], [x1, yF]] },
      { id: `${id}front`, poly: [[x0, yF], [x0 + tilt, yF + R.front], [x1 - tilt, yF + R.front], [x1, yF]] },
    );
    hinges.push(
      H('back', `${id}floor`, [x0, y0], [x0, yF], 0),
      H(`${id}floor`, `${id}wall`, [x0, y0], [x1, y0]),
      H(`${id}wall`, `${id}flap`, [x0, t.ty + R.stripEnd], [x1, t.ty + R.stripEnd]),
      H(`${id}floor`, `${id}wing-l`, [x0, y0], [x0, yF]),
      H(`${id}floor`, `${id}wing-r`, [x1, y0], [x1, yF]),
      H(`${id}floor`, `${id}front`, [x0, yF], [x1, yF]),
    );
  });

  const t0 = trays[0]!;
  const labels: Label[] = [
    { x: xc, y: -4, text: `FEFCO 0840 ${round3(blankW)} x ${round3(blankH)} mm`, anchor: 'middle', size: 4 },
    { x: xc, y: (yB + yE) / 2, text: `stand ${round3(L)} x ${round3(W)} x ${round3(D)}`, anchor: 'middle', size: 4 },
    { x: t0.cx, y: (t0.yC + t0.yF) / 2, text: `${R.shelves} trays ${round3(wt)} x ${round3(dt)}`, anchor: 'middle', size: 4 },
  ];

  return {
    style: 'F0840',
    product: input.product,
    board: input.board,
    opts: { ...defaultOpts, ...input.opts },
    segments,
    labels,
    foldModel: { root: 'back', panels, hinges },
    bbox: { w: round3(blankW), h: round3(blankH) },
    scoresAxis: 'vertical',
    meta: {
      blankWidth: round3(blankW),
      blankHeight: round3(blankH),
      areaMm2: round3(blankW * blankH),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [
        { name: 'left wall', x0: xo, x1: xl },
        { name: 'back', x0: xl, x1: xr },
        { name: 'right wall', x0: xr, x1: xr + ws },
      ],
    },
  };
}
