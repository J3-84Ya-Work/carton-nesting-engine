import { describe, expect, it } from 'vitest';
import { buildDieline } from '../src/index.ts';
import type { BuildInput } from '../src/types.ts';

const base: BuildInput = {
  style: 'RTE',
  product: { L: 100, W: 40, D: 150 },
  board: { caliper: 0.45, gsm: 350, grade: 'FBB' },
};

const finite = (n: number) => Number.isFinite(n);

describe('tuck blank sizing', () => {
  it('blank width = glueFlap + 2L + 2W = sum of panel widths + glue flap', () => {
    const d = buildDieline(base);
    const { L, W } = base.product;
    const G = d.meta.glueFlapWidth;
    expect(d.meta.blankWidth).toBeCloseTo(G + 2 * L + 2 * W, 6);

    const panelSpan = d.meta.panels.reduce((s, p) => s + (p.x1 - p.x0), 0);
    expect(d.meta.blankWidth).toBeCloseTo(panelSpan, 6);
  });

  it('blank height = 2*(W + tuckDepth) + D', () => {
    const d = buildDieline(base);
    expect(d.meta.blankHeight).toBeCloseTo(2 * (base.product.W + d.meta.tuckDepth) + base.product.D, 6);
  });

  it('tuck depth = min(0.7W, W-3) by default', () => {
    const d = buildDieline(base); // W=40 -> min(28, 37) = 28
    expect(d.meta.tuckDepth).toBeCloseTo(28, 6);
  });

  it('glue flap width is clamped to [10,18]', () => {
    const wide = buildDieline({ ...base, product: { L: 100, W: 200, D: 150 } });
    expect(wide.meta.glueFlapWidth).toBe(18);
    const narrow = buildDieline({ ...base, product: { L: 100, W: 8, D: 150 } });
    expect(narrow.meta.glueFlapWidth).toBe(10);
  });

  it('every segment coordinate is finite', () => {
    const d = buildDieline(base);
    for (const s of d.segments) {
      expect(finite(s.x1) && finite(s.y1) && finite(s.x2) && finite(s.y2)).toBe(true);
    }
    expect(d.segments.length).toBeGreaterThan(20);
  });
});

describe('RTE vs STE', () => {
  it('same blank envelope, different geometry', () => {
    const rte = buildDieline({ ...base, style: 'RTE' });
    const ste = buildDieline({ ...base, style: 'STE' });
    expect(rte.meta.blankWidth).toBe(ste.meta.blankWidth);
    expect(rte.meta.blankHeight).toBe(ste.meta.blankHeight);
    expect(JSON.stringify(rte.segments)).not.toBe(JSON.stringify(ste.segments));
  });

  it('STE bottom lid hinges off Back panel; RTE off Front panel', () => {
    const rte = buildDieline({ ...base, style: 'RTE' });
    const ste = buildDieline({ ...base, style: 'STE' });
    const back = rte.meta.panels.find((p) => p.name === 'back')!;
    const front = rte.meta.panels.find((p) => p.name === 'front')!;
    const yBot = rte.meta.blankHeight - (rte.product.W + rte.meta.tuckDepth);

    // lid hinge crease at yBot spanning the full lid panel
    const hasHinge = (d: typeof rte, p: { x0: number; x1: number }) =>
      d.segments.some(
        (s) =>
          s.type === 'crease' &&
          Math.abs(s.y1 - yBot) < 1e-6 &&
          Math.abs(s.y2 - yBot) < 1e-6 &&
          Math.min(s.x1, s.x2) <= p.x0 + 1e-6 &&
          Math.max(s.x1, s.x2) >= p.x1 - 1e-6,
      );
    expect(hasHinge(ste, back)).toBe(true);
    expect(hasHinge(rte, front)).toBe(true);
  });
});

describe('hang hole', () => {
  const sq: BuildInput = { ...base, style: 'STE', product: { L: 35, W: 35, D: 120 } };

  it('adds a round hole to the lid panels when opts.hangHole = "round"', () => {
    const plain = buildDieline(sq);
    const holed = buildDieline({ ...sq, opts: { hangHole: 'round' } });
    const holeSegs = holed.segments.filter((s) => s.layer === 'hang-hole');
    expect(holeSegs.length).toBeGreaterThan(20); // circle approximated by chords
    expect(plain.segments.some((s) => s.layer === 'hang-hole')).toBe(false);
    // STE -> lid on the back panel both ends -> a hole at each end
    const ys = [...new Set(holeSegs.map((s) => Math.round((s.y1 + s.y2) / 2 / 10)))];
    expect(ys.length).toBeGreaterThanOrEqual(2);
    // blank envelope unchanged
    expect(holed.meta.blankWidth).toBeCloseTo(plain.meta.blankWidth, 6);
    expect(holed.meta.blankHeight).toBeCloseTo(plain.meta.blankHeight, 6);
  });

  it('euro slot adds the round hole plus a slot', () => {
    const round = buildDieline({ ...sq, opts: { hangHole: 'round' } });
    const euro = buildDieline({ ...sq, opts: { hangHole: 'euro' } });
    expect(euro.segments.filter((s) => s.layer === 'hang-hole').length).toBeGreaterThan(
      round.segments.filter((s) => s.layer === 'hang-hole').length,
    );
  });
});

describe('options', () => {
  it('thumbNotch toggle changes the rim geometry', () => {
    const on = buildDieline({ ...base, opts: { thumbNotch: true } });
    const off = buildDieline({ ...base, opts: { thumbNotch: false } });
    expect(on.segments.length).toBeGreaterThan(off.segments.length);
  });

  it('rejects non-positive dimensions', () => {
    expect(() => buildDieline({ ...base, product: { L: 0, W: 40, D: 150 } })).toThrow();
  });
});

describe('fold model', () => {
  it('emits panels + hinges forming a connected tree rooted at the front', () => {
    const d = buildDieline(base);
    const fm = d.foldModel!;
    expect(fm.root).toBe('front');
    const ids = new Set(fm.panels.map((p) => p.id));
    expect(ids.has('front') && ids.has('back') && ids.has('side-r') && ids.has('side-l')).toBe(true);
    // every hinge references real panels; every non-root panel is reachable
    const reachable = new Set([fm.root]);
    for (let i = 0; i < fm.panels.length; i++)
      for (const h of fm.hinges) {
        expect(ids.has(h.parent) && ids.has(h.child)).toBe(true);
        if (reachable.has(h.parent)) reachable.add(h.child);
      }
    for (const p of fm.panels) expect(reachable.has(p.id)).toBe(true);
    // hinge edges are axis-aligned and non-degenerate
    for (const h of fm.hinges) {
      const horiz = Math.abs(h.a[1] - h.b[1]) < 1e-6;
      const vert = Math.abs(h.a[0] - h.b[0]) < 1e-6;
      expect(horiz || vert).toBe(true);
      expect(Math.hypot(h.a[0] - h.b[0], h.a[1] - h.b[1])).toBeGreaterThan(1);
    }
  });
});

describe('snapshot', () => {
  it('RTE 100x40x150 geometry is stable', () => {
    expect(buildDieline(base).segments).toMatchSnapshot();
  });
});

describe('lidDepth override', () => {
  it('defaults to W and shrinks blank height when overridden shallower', () => {
    const auto = buildDieline(base);
    const shallow = buildDieline({ ...base, opts: { lidDepth: 12, tuckDepth: 8 } });
    // default lid depth = W (40 here) -> topExt = W + Td; overriding to 12+8=20 total
    // saves (W + defaultTd) - 20 off *each* end, so blank height drops noticeably
    expect(shallow.meta.blankHeight).toBeLessThan(auto.meta.blankHeight - 20);
    // the fold model's lid panel follows the same override, not the old hardcoded W
    const lidTop = shallow.foldModel!.panels.find((p) => p.id === 'lid-t')!;
    const ys = lidTop.poly.map((p) => p[1]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(12, 6);
  });

  it('rejects a non-positive lid depth', () => {
    expect(() => buildDieline({ ...base, opts: { lidDepth: 0 } })).toThrow();
  });
});
