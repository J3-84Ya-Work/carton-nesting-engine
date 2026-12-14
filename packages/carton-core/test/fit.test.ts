import { describe, expect, it } from 'vitest';
import {
  buildDieline,
  buildFromTemplate,
  cluster1d,
  fitTemplate,
  ratioFormula,
  segmentsFromDieline,
} from '../src/index.ts';

describe('cluster1d + ratioFormula', () => {
  it('clusters near values', () => {
    const c = cluster1d([100, 101, 40, 39, 41, 100], 3);
    expect(c.length).toBe(2);
    expect(c.map((x) => x.members.length).sort()).toEqual([3, 3]);
  });
  it('names ratios of a base', () => {
    expect(ratioFormula(28, [{ name: 'W', val: 40 }])).toBe('0.7*W');
    expect(ratioFormula(40, [{ name: 'W', val: 40 }])).toBe('W');
    expect(ratioFormula(37, [{ name: 'W', val: 40 }])).toBe('W-3');
    expect(ratioFormula(21.3, [{ name: 'W', val: 40 }])).toBe('21.3');
  });
});

describe('fitTemplate round-trip', () => {
  for (const style of ['RTE', 'STE'] as const) {
    it(`${style} dieline -> template rebuilds to the same blank size`, () => {
      const product = { L: 120, W: 45, D: 160 };
      const src = buildDieline({ style, product, board: { caliper: 0.4 } });
      const segs = segmentsFromDieline(src);

      const fit = fitTemplate(segs);
      expect(fit.panelCount).toBe(4);
      expect(fit.spec.glueFlap?.on).toBe('left');
      expect(fit.spec.vars).toContain('W');
      expect(fit.spec.vars).toContain('D');

      // rebuild at the measured dims -> should match the source envelope closely
      const rebuilt = buildFromTemplate(fit.spec, {
        product: { L: fit.sampleDims.L!, W: fit.sampleDims.W!, D: fit.sampleDims.D! },
        board: { caliper: 0.4 },
      });
      expect(rebuilt.meta.blankWidth).toBeCloseTo(src.meta.blankWidth, 0);
      expect(rebuilt.meta.blankHeight).toBeCloseTo(src.meta.blankHeight, 0);
      expect(fit.fitErrorMm).not.toBeNull();
      expect(fit.fitErrorMm!).toBeLessThan(6);
    });
  }

  it('detects tuck flaps (secondary fold) vs dust flaps', () => {
    const src = buildDieline({ style: 'STE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });
    const fit = fitTemplate(segmentsFromDieline(src));
    const kinds = fit.spec.panels.flatMap((p) => [p.top.kind, p.bottom.kind]);
    expect(kinds).toContain('tuck');
    expect(kinds).toContain('dust');
  });

  it('scales invariantly: same template whatever the source dimensions', () => {
    const a = fitTemplate(segmentsFromDieline(buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } })));
    const b = fitTemplate(segmentsFromDieline(buildDieline({ style: 'RTE', product: { L: 200, W: 80, D: 300 }, board: { caliper: 0.4 } })));
    expect(a.spec.panels.map((p) => p.width)).toEqual(b.spec.panels.map((p) => p.width));
    expect(a.spec.panels.map((p) => p.top.kind)).toEqual(b.spec.panels.map((p) => p.top.kind));
  });

  it('ignores dimension lines and stitches dashed creases', () => {
    const product = { L: 120, W: 45, D: 160 };
    const src = buildDieline({ style: 'RTE', product, board: { caliper: 0.4 } });
    const segs = segmentsFromDieline(src);

    // free-floating dimension lines well outside the blank
    const dims = [
      { x1: -40, y1: 0, x2: -40, y2: 313, kind: 'cut' as const },
      { x1: -44, y1: 0, x2: -36, y2: 0, kind: 'cut' as const },
      { x1: -44, y1: 313, x2: -36, y2: 313, kind: 'cut' as const },
      { x1: 0, y1: 360, x2: 348, y2: 360, kind: 'cut' as const },
    ];
    // a dashed score line across the front panel, as many short pieces
    const dashes = Array.from({ length: 20 }, (_, i) => ({
      x1: 190 + i * 5,
      y1: 150,
      x2: 190 + i * 5 + 3,
      y2: 150,
      kind: 'crease' as const,
    }));

    const fit = fitTemplate([...segs, ...dims, ...dashes]);
    expect(fit.panelCount).toBe(4);
    expect(fit.warnings.some((w) => /disconnected/.test(w))).toBe(true);
    const rebuilt = buildFromTemplate(fit.spec, {
      product: { L: fit.sampleDims.L!, W: fit.sampleDims.W!, D: fit.sampleDims.D! },
      board: { caliper: 0.4 },
    });
    expect(rebuilt.meta.blankWidth).toBeCloseTo(src.meta.blankWidth, 0);
  });

  it('throws a friendly error on junk input', () => {
    expect(() => fitTemplate([{ x1: 0, y1: 0, x2: 10, y2: 0, kind: 'cut' }])).toThrow(/not enough/);
    const scatter = Array.from({ length: 12 }, (_, i) => ({ x1: i, y1: i * 2, x2: i + 3, y2: i * 2 + 5, kind: 'cut' as const }));
    expect(() => fitTemplate(scatter)).toThrow();
  });
});
