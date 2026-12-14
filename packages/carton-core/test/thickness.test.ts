import { describe, expect, it } from 'vitest';
import { boxDims, buildDieline, buildFromTemplate, FLUTE_CALIPER, presetTemplates, renderSvg } from '../src/index.ts';
import type { BuildInput } from '../src/index.ts';

const base = (over: Partial<BuildInput> = {}): BuildInput => ({
  style: 'RSC',
  product: { L: 300, W: 200, D: 150 },
  board: { caliper: FLUTE_CALIPER.B, material: 'corrugated', flute: 'B' },
  ...over,
});

describe('thickness compensation', () => {
  it('paperboard + inside dims is untouched (no thickness record)', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
    expect(d.meta.thickness).toBeUndefined();
    expect(d.meta.panels.find((p) => p.name === 'back')).toMatchObject({ x1: d.meta.panels[0]!.x1 + 90 });
  });

  it('corrugated adds one caliper to each L and W panel; a closed slotted box also to D', () => {
    const t = FLUTE_CALIPER.B;
    const d = buildDieline(base());
    const w = (n: string) => {
      const p = d.meta.panels.find((q) => q.name === n)!;
      return p.x1 - p.x0;
    };
    expect(w('back')).toBeCloseTo(300 + t, 3);
    expect(w('side-r')).toBeCloseTo(200 + t, 3);
    expect(d.meta.thickness?.panel.D).toBeCloseTo(150 + t, 3);
    expect(d.product).toEqual({ L: 300, W: 200, D: 150 }); // reports the inside dims the user typed
    expect(d.meta.thickness?.allowance).toBe(t);
  });

  it('blank grows monotonically with caliper', () => {
    const blank = (cal: number) =>
      buildDieline(base({ board: { caliper: cal, material: 'corrugated' } })).meta.blankWidth;
    expect(blank(1.5)).toBeLessThan(blank(3));
    expect(blank(3)).toBeLessThan(blank(7));
  });

  it('outside dims == inside dims + 2 walls: same blank either way', () => {
    const t = FLUTE_CALIPER.B;
    const inside = buildDieline(base());
    const outside = buildDieline(base({ dimBasis: 'outside', product: { L: 300 + 2 * t, W: 200 + 2 * t, D: 150 + 2 * t } }));
    expect(outside.meta.blankWidth).toBeCloseTo(inside.meta.blankWidth, 3);
    expect(outside.product).toEqual({ L: 300, W: 200, D: 150 });
  });

  it('outside dims too small for the board throw', () => {
    expect(() => buildDieline(base({ dimBasis: 'outside', product: { L: 5, W: 5, D: 5 } }))).toThrow(/too small/);
  });

  it('explicit multiplier turns compensation on for paperboard', () => {
    const plain = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.5 } });
    const comp = buildDieline({
      style: 'RTE',
      product: { L: 90, W: 35, D: 120 },
      board: { caliper: 0.5 },
      opts: { foldAllowanceCaliperMult: 2 },
    });
    // 2 L + 2 W panels, +1.0 each; the glue tab (a fraction of W) rides along a little
    const grew = comp.meta.blankWidth - plain.meta.blankWidth;
    expect(grew).toBeGreaterThanOrEqual(4);
    expect(grew).toBeLessThan(5);
  });

  it('applies to custom templates too', () => {
    const spec = presetTemplates[0]!;
    const input = { product: { L: 90, W: 35, D: 120 }, board: { caliper: 3, material: 'corrugated' as const } };
    const flat = buildFromTemplate(spec, { ...input, board: { caliper: 3 } });
    const comp = buildFromTemplate(spec, input);
    expect(comp.meta.blankWidth).toBeGreaterThan(flat.meta.blankWidth);
    expect(comp.meta.thickness?.panel.L).toBe(93);
  });
});

describe('slotted (FEFCO) styles', () => {
  it('RSC: flaps meet at the middle, blank height = (D + 1 caliper) + W panel', () => {
    const d = buildDieline(base());
    const t = FLUTE_CALIPER.B;
    expect(d.meta.blankHeight).toBeCloseTo(150 + t + 200 + t, 3);
    expect(d.foldModel?.panels.filter((p) => p.id.startsWith('lid-') || p.id.startsWith('dust-'))).toHaveLength(8);
  });

  it('HSC has flaps on one end only', () => {
    const d = buildDieline(base({ style: 'HSC' }));
    expect(d.foldModel?.panels.filter((p) => /^(lid|dust)-/.test(p.id))).toHaveLength(4);
    const t = FLUTE_CALIPER.B;
    expect(d.meta.blankHeight).toBeCloseTo(150 + t / 2 + (200 + t) / 2, 3); // one closed end: half a caliper
  });

  it('FOL: only L panels carry flaps, each W deep', () => {
    const d = buildDieline(base({ style: 'FOL' }));
    expect(d.foldModel?.panels.filter((p) => /^(lid|dust)-/.test(p.id))).toHaveLength(4);
    const t = FLUTE_CALIPER.B;
    expect(d.meta.blankHeight).toBeCloseTo(150 + t + 2 * (200 + t), 3);
  });

  it('every flap hinge sits on a panel edge inside that panel', () => {
    const d = buildDieline(base());
    const fm = d.foldModel!;
    for (const h of fm.hinges.filter((q) => /^(lid|dust)-/.test(q.child))) {
      const parent = fm.panels.find((p) => p.id === h.parent)!;
      const xs = parent.poly.map((p) => p[0]);
      expect(h.a[0]).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-6);
      expect(h.b[0]).toBeLessThanOrEqual(Math.max(...xs) + 1e-6);
    }
  });
});

describe('inside / outside display', () => {
  it('boxDims: outside = inside + two walls on every axis of a closed box', () => {
    const b = boxDims(buildDieline(base()))!;
    const t = FLUTE_CALIPER.B;
    expect(b.inside).toEqual({ L: 300, W: 200, D: 150 });
    expect(b.outside).toEqual({ L: 300 + 2 * t, W: 200 + 2 * t, D: 150 + 2 * t });
  });

  it('boxDims is the same whichever basis the user typed', () => {
    const t = FLUTE_CALIPER.B;
    const typedOutside = buildDieline(base({ dimBasis: 'outside', product: { L: 300 + 2 * t, W: 200 + 2 * t, D: 150 + 2 * t } }));
    expect(boxDims(typedOutside)).toEqual(boxDims(buildDieline(base())));
  });

  it('SVG overlay is off by default and draws both colours when asked', () => {
    const d = buildDieline(base());
    expect(renderSvg(d)).not.toContain('box-dimensions');
    const svg = renderSvg(d, { showBoxDims: true });
    expect(svg).toContain('#ea580c'); // inside
    expect(svg).toContain('#7c3aed'); // outside
    expect(svg).toContain('L 306');
    expect(svg).toContain('Caliper 3 mm');
  });

  it('A flute is a single-wall option', () => {
    expect(FLUTE_CALIPER.A).toBeGreaterThan(FLUTE_CALIPER.C);
  });
});

describe('flute selection drives the layout', () => {
  const blank = (flute: 'F' | 'E' | 'B' | 'C' | 'A' | 'EB' | 'BC', opts?: { foldAllowanceCaliperMult: number }) =>
    buildDieline(base({ board: { caliper: FLUTE_CALIPER[flute], material: 'corrugated', flute }, opts })).meta.blankWidth;

  it('every flute builds, and a thicker flute makes a wider blank', () => {
    const order = ['F', 'E', 'B', 'C', 'A', 'BC'] as const; // ascending caliper
    const widths = order.map((f) => blank(f));
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    expect(blank('EB')).toBeGreaterThan(blank('C'));
  });

  it('fold allowance multiplier scales the per-panel allowance; 0 means none', () => {
    const t = FLUTE_CALIPER.B;
    expect(blank('B', { foldAllowanceCaliperMult: 0 })).toBeCloseTo(35 + 2 * 300 + 2 * 200, 3); // glue + 2L + 2W, untouched
    const d = buildDieline(base({ opts: { foldAllowanceCaliperMult: 1.5 } }));
    expect(d.meta.thickness?.allowance).toBeCloseTo(1.5 * t, 3);
  });

  it('templates honour the fold allowance too', () => {
    const spec = presetTemplates[0]!;
    const input = { product: { L: 90, W: 35, D: 120 }, board: { caliper: 3, material: 'corrugated' as const } };
    const one = buildFromTemplate(spec, { ...input, opts: { foldAllowanceCaliperMult: 1 } });
    const two = buildFromTemplate(spec, { ...input, opts: { foldAllowanceCaliperMult: 2 } });
    expect(two.meta.thickness?.panel.L).toBe(96);
    expect(one.meta.thickness?.panel.L).toBe(93);
  });
});
