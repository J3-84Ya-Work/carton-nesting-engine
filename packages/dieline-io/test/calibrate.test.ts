import { buildDieline, FLUTE_CALIPER, type CartonStyle } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { compare, implied, measure, parseDxf, segsOf, toDxf } from '../src/index.ts';

const build = (style: CartonStyle) =>
  buildDieline({ style, product: { L: 300, W: 200, D: 150 }, board: { caliper: FLUTE_CALIPER.B, material: 'corrugated', flute: 'B' } });

describe('calibration measure', () => {
  for (const style of ['RSC', 'HSC', 'FOL'] as const) {
    it(`${style}: our DXF export measures identically to our segments`, () => {
      const d = build(style);
      const viaDxf = measure(parseDxf(toDxf(d)).segments);
      const rows = compare(viaDxf, measure(segsOf(d)));
      expect(rows.filter((r) => r.delta === null || Math.abs(r.delta) > 0.05)).toEqual([]);
    });
  }

  it('is blind to mirroring (glue tab on the other side)', () => {
    const d = build('RSC');
    const mirrored = segsOf(d).map((s) => ({ ...s, x1: -s.x1, x2: -s.x2 }));
    expect(measure(mirrored)).toEqual(measure(segsOf(d)));
  });

  it('back-solves the allowance we built with', () => {
    const m = measure(segsOf(build('RSC')));
    const imp = implied(m, { L: 300, W: 200, D: 150 }, FLUTE_CALIPER.B)!;
    expect(imp['allowL / caliper']).toBe(1);
    expect(imp['allowW / caliper']).toBe(1);
    expect(imp['allowD / caliper']).toBe(1); // closed slotted box: both ends
    expect(imp.slot).toBe(6);
    expect(imp.glueTab).toBe(35);
  });

  it('flags a real difference', () => {
    const a = measure(segsOf(build('RSC')));
    const wider = { ...a, panels: a.panels.map((p, i) => (i === 1 ? p + 2 : p)) };
    expect(compare(wider, a).some((r) => r.delta !== null && Math.abs(r.delta) > 0.05)).toBe(true);
  });
});
