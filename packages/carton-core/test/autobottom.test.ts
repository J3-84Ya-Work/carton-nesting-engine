import { describe, expect, it } from 'vitest';
import { buildDieline } from '../src/index.ts';
import type { BuildInput } from '../src/types.ts';

const base: BuildInput = {
  style: 'AUTOBOTTOM',
  product: { L: 120, W: 50, D: 180 },
  board: { caliper: 0.5 },
};

describe('auto-bottom', () => {
  it('shares the tuck blank width formula', () => {
    const d = buildDieline(base);
    const { L, W } = base.product;
    expect(d.meta.blankWidth).toBeCloseTo(d.meta.glueFlapWidth + 2 * L + 2 * W, 6);
  });

  it('bottom flaps are deep enough to close across W', () => {
    const d = buildDieline(base);
    // bottom extent below the bottom body fold
    const yBot = d.meta.blankHeight - botExt(d);
    void yBot;
    const botDepth = botExt(d);
    // length-panel flaps fold across W -> 2 * depth must span W
    expect(2 * botDepth).toBeGreaterThan(base.product.W);
  });

  it('has a glued bottom lap layer on the side flaps', () => {
    const d = buildDieline(base);
    expect(d.segments.some((s) => s.layer === 'bottom-glue')).toBe(true);
  });

  it('top is a normal tuck (has a tuck layer)', () => {
    const d = buildDieline(base);
    expect(d.segments.some((s) => s.layer === 'tuck')).toBe(true);
  });

  it('geometry snapshot is stable', () => {
    expect(buildDieline(base).segments).toMatchSnapshot();
  });
});

function botExt(d: ReturnType<typeof buildDieline>): number {
  const topExt = d.product.W + d.meta.tuckDepth;
  return d.meta.blankHeight - topExt - d.product.D;
}
