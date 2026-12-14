import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { measure, segsOf } from '../src/index.ts';

// numbers read off the shop's own reference exports (see REFERENCE_TUCK)
const SAMPLES = [
  { p: { L: 120, W: 60, D: 160 }, panels: [16, 120, 60, 120, 59.5], bodyH: 160.5, flap: 74.25, blank: [375.5, 309] },
  { p: { L: 62, W: 21, D: 92 }, panels: [13, 62, 21, 62, 20.5], bodyH: 92.5, flap: 33.25, blank: [178.5, 159] },
  { p: { L: 55, W: 40, D: 175 }, panels: [13, 55, 40, 55, 39.5], bodyH: 175.5, flap: 50.25, blank: [202.5, 276] },
  { p: { L: 65, W: 65, D: 69 }, panels: [16, 65, 65, 65, 64.5], bodyH: 69.5, flap: 77.25, blank: null },
  { p: { L: 50, W: 50, D: 45 }, panels: [13, 50, 50, 50, 49.5], bodyH: 45.5, flap: 60.25, blank: [212.5, 166] },
];

describe('reference tuck proportions', () => {
  for (const s of SAMPLES) {
    it(`${s.p.L}×${s.p.W}×${s.p.D} matches the reference export`, () => {
      const d = buildDieline({ style: 'RTE', product: s.p, board: { caliper: 0.4 }, opts: { proportions: 'reference' } });
      const m = measure(segsOf(d));
      m.panels.forEach((v, i) => expect(v).toBeCloseTo(s.panels[i]!, 2));
      expect(m.bodyH).toBeCloseTo(s.bodyH, 2);
      expect(m.flapEnds[0]).toBeCloseTo(s.flap, 2);
      expect(m.flapEnds[1]).toBeCloseTo(s.flap, 2);
      if (s.blank) {
        expect(m.blankW).toBeCloseTo(s.blank[0]!, 2);
        expect(m.blankH).toBeCloseTo(s.blank[1]!, 2);
      }
      expect(d.product).toEqual(s.p);
    });
  }
});
