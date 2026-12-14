import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boxDims, buildDieline, type CartonStyle, type Dieline } from '../src/index.ts';

// The shop's own exports of each style (cut / crease only, moved to the blank's top-left corner), at the sizes they were drawn at.
type Row = ['c' | 'f', number, number, number, number];
const load = (code: string): { product: { L: number; W: number; D: number }; segs: Row[] } =>
  JSON.parse(readFileSync(new URL(`./fixtures/fefco/${code}.json`, import.meta.url), 'utf8'));

const build = (style: CartonStyle, L: number, W: number, D: number, flute: 'B' | 'E' = 'B'): Dieline =>
  buildDieline({ style, product: { L, W, D }, board: { caliper: flute === 'B' ? 3 : 1.5, material: 'corrugated', flute } });

const ours = (d: Dieline): Row[] => {
  const mx = Math.min(...d.segments.flatMap((s) => [s.x1, s.x2]));
  const my = Math.min(...d.segments.flatMap((s) => [s.y1, s.y2]));
  return d.segments
    .filter((s) => s.type === 'cut' || s.type === 'crease')
    .map((s) => [s.type === 'cut' ? 'c' : 'f', s.x1 - mx, s.y1 - my, s.x2 - mx, s.y2 - my]);
};

/** share of `a`'s length (per type) that lies within `tol` mm of a same-type segment of `b` */
function covered(a: Row[], b: Row[], tol = 0.06): Record<'c' | 'f', number> {
  const dist = (px: number, py: number, s: Row): number => {
    const [, x1, y1, x2, y2] = s;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };
  const tot = { c: 0, f: 0 };
  const hit = { c: 0, f: 0 };
  for (const s of a) {
    const len = Math.hypot(s[3] - s[1], s[4] - s[2]);
    const n = Math.max(1, Math.ceil(len / 0.5));
    tot[s[0]] += len;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const px = s[1] + t * (s[3] - s[1]);
      const py = s[2] + t * (s[4] - s[2]);
      if (b.some((o) => o[0] === s[0] && dist(px, py, o) <= tol)) hit[s[0]] += len / n;
    }
  }
  return { c: tot.c ? hit.c / tot.c : 1, f: tot.f ? hit.f / tot.f : 1 };
}

// `cut` is the lowest share of cut length the drawing may share with the file. 0439 and 0427 are lower because the
// file draws two of its corner arcs as near-full circles (a fault in the export); we draw the quarter arc.
const CASES: [string, CartonStyle, number][] = [
  ['0215', 'F0215', 0.995],
  ['0300', 'F0300', 0.995],
  ['0409', 'F0409', 0.995],
  ['0422', 'F0422', 0.995],
  ['0427', 'F0427', 0.93],
  ['0439', 'F0439', 0.97],
  ['0840', 'F0840', 0.999],
];

describe.each(CASES)('FEFCO %s reference export', (code, style, cut) => {
  const ref = load(code);
  const { L, W, D } = ref.product;
  const d = build(style, L, W, D);

  it('is drawn the way the file draws it', () => {
    const a = covered(ref.segs, ours(d));
    const b = covered(ours(d), ref.segs);
    expect(a.f).toBeGreaterThan(0.999);
    expect(b.f).toBeGreaterThan(0.999);
    expect(a.c).toBeGreaterThan(cut);
    expect(b.c).toBeGreaterThan(cut);
  });

  it('takes the typed size as manufacture dimensions: board thickness adds nothing', () => {
    const thin = build(style, L, W, D, 'E');
    expect([thin.meta.blankWidth, thin.meta.blankHeight]).toEqual([d.meta.blankWidth, d.meta.blankHeight]);
    expect(boxDims(d)).toBeNull();
  });

  it('resizes by the amount typed, and every folding panel hangs off the root', () => {
    const big = build(style, L + 20, W + 10, D + 6);
    const dw = big.meta.blankWidth - d.meta.blankWidth;
    const dh = big.meta.blankHeight - d.meta.blankHeight;
    expect(dw).toBeGreaterThan(19);
    expect(dh).toBeGreaterThan(9);
    expect(big.segments.every((s) => [s.x1, s.y1, s.x2, s.y2].every(Number.isFinite))).toBe(true);
    const fm = big.foldModel!;
    const ids = new Set(fm.panels.map((p) => p.id));
    expect(fm.hinges.every((h) => ids.has(h.parent) && ids.has(h.child))).toBe(true);
    const seen = new Set([fm.root]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const h of fm.hinges) if (seen.has(h.parent) && !seen.has(h.child)) (seen.add(h.child), (grew = true));
    }
    expect(seen.size).toBe(ids.size);
  });

  it('refuses sizes too small for its cuts', () => {
    expect(() => build(style, 10, 10, 10)).toThrow();
  });
});

describe('FEFCO 0300 telescope', () => {
  it('draws the lid bigger than the base by the file\'s clearance', () => {
    const d = build('F0300', 302, 204, 61);
    const ids = d.foldModel!.panels.map((p) => p.id);
    expect(ids.filter((i) => i.startsWith('base-')).length).toBeGreaterThan(4);
    expect(ids.filter((i) => i.startsWith('cap-')).length).toBeGreaterThan(4);
    expect([d.meta.blankWidth, d.meta.blankHeight]).toEqual([872, 336.5]);
  });
});

describe('FEFCO 0840 display stand', () => {
  const d = build('F0840', 304, 211, 805);

  it('is one kit: the stand plus four trays on one sheet', () => {
    const ids = d.foldModel!.panels.map((p) => p.id);
    expect(ids.filter((i) => i.endsWith('-floor') && i.startsWith('tray')).length).toBe(4);
    expect([d.meta.blankWidth, d.meta.blankHeight]).toEqual([1440, 1444]);
  });

  it('puts a shelf every D / 5: slots and fingers follow the height', () => {
    const slotsY = (dl: Dieline) => [...new Set(ours(dl).filter((r) => r[0] === 'c' && Math.abs(r[1] - r[3]) === 20 && r[2] === r[4] && r[1] > 340 && r[1] < 360).map((r) => r[2]))].sort((a, b) => a - b);
    const tall = build('F0840', 304, 211, 905);
    expect(slotsY(d).length).toBe(8);
    expect(slotsY(tall)[2]! - slotsY(tall)[0]!).toBeCloseTo(905 / 5, 3);
  });
});
