import { describe, expect, it } from 'vitest';
import { buildDieline, renderSvg } from '../src/index.ts';

const on = (board: { caliper: number; material?: 'corrugated'; flute?: 'B' }) =>
  buildDieline({
    style: 'RTE',
    product: { L: 100, W: 40, D: 150 },
    board,
    opts: { foldAllowanceCaliperMult: 1 },
  });

describe('renderSvg ghost (Compare tab)', () => {
  const normal = on({ caliper: 0.45 });
  const corr = on({ caliper: 3, material: 'corrugated', flute: 'B' });

  it('the same box needs a bigger blank on thicker board', () => {
    expect(corr.meta.blankWidth).toBeGreaterThan(normal.meta.blankWidth);
  });

  it('draws the second dieline as a dashed outline, and never without the option', () => {
    expect(renderSvg(corr)).not.toContain('id="compare"');
    const svg = renderSvg(corr, { ghost: { segments: normal.segments, color: '#64748b' } });
    expect(svg).toContain('id="compare"');
    expect(svg).toContain('stroke-dasharray');
  });

  it('grows the canvas when the ghost is the bigger one', () => {
    const size = (s: string) => /width="([\d.]+)mm"/.exec(s)![1];
    const plain = renderSvg(normal);
    const withBigger = renderSvg(normal, { ghost: { segments: corr.segments, color: '#000' } });
    expect(Number(size(withBigger))).toBeGreaterThan(Number(size(plain)));
  });
});
