import { describe, expect, it } from 'vitest';
import { bboxOf, buildDieline, detectFlapDepths, setFlapDepth } from '../src/index.ts';

describe('detectFlapDepths', () => {
  it('recovers the exact glueFlapWidth/lidDepth a coded box was built with, from the fold tree alone', () => {
    const d = buildDieline({
      style: 'RTE',
      product: { L: 100, W: 40, D: 150 },
      board: { caliper: 0.4 },
      opts: { glueFlapWidth: 18, lidDepth: 30, thumbNotch: true },
    });
    expect(detectFlapDepths(d)).toEqual({ glue: 18, lid: 30 });
  });

  it('works the same for a straight-tuck box and a different size', () => {
    const ste = buildDieline({
      style: 'STE',
      product: { L: 200, W: 80, D: 250 },
      board: { caliper: 0.5 },
      opts: { glueFlapWidth: 22, lidDepth: 45 },
    });
    expect(detectFlapDepths(ste)).toEqual({ glue: 22, lid: 45 });
  });

  it('is undefined for a style with no fold model', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });
    expect(detectFlapDepths({ ...d, foldModel: undefined })).toEqual({ glue: undefined, lid: undefined });
  });
});

describe('setFlapDepth', () => {
  const d = buildDieline({
    style: 'RTE',
    product: { L: 100, W: 40, D: 150 },
    board: { caliper: 0.4 },
    opts: { glueFlapWidth: 18, lidDepth: 30, thumbNotch: true },
  });

  it('stretches the lid flap (both top and bottom together) to the target depth', () => {
    const grown = setFlapDepth(d, 'lid', 60);
    expect(detectFlapDepths(grown)).toEqual({ glue: 18, lid: 60 });
    expect(grown.bbox.h).toBeGreaterThan(d.bbox.h);
    expect(grown.bbox.w).toBe(d.bbox.w); // lid stretch is vertical-only, width untouched
  });

  it('shrinks the lid flap too', () => {
    const shrunk = setFlapDepth(d, 'lid', 10);
    expect(detectFlapDepths(shrunk)).toEqual({ glue: 18, lid: 10 });
    expect(shrunk.bbox.h).toBeLessThan(d.bbox.h);
  });

  it('stretches the glue flap independently of the lid flap', () => {
    const grown = setFlapDepth(d, 'glue', 25);
    expect(detectFlapDepths(grown)).toEqual({ glue: 25, lid: 30 });
    expect(grown.bbox.w).toBeGreaterThan(d.bbox.w);
    expect(grown.bbox.h).toBe(d.bbox.h);
  });

  it('re-normalizes the origin back to (0,0) after stretching', () => {
    const grown = setFlapDepth(d, 'lid', 60);
    const bb = bboxOf(grown.segments);
    expect(bb.minX).toBeCloseTo(0, 6);
    expect(bb.minY).toBeCloseTo(0, 6);
  });

  it('is a no-op when the target already matches the current depth', () => {
    const same = setFlapDepth(d, 'glue', 18);
    expect(same).toBe(d);
  });

  it('is a no-op when there is no fold model to find a flap in', () => {
    const noFold = { ...d, foldModel: undefined };
    expect(setFlapDepth(noFold, 'lid', 60)).toBe(noFold);
  });

  it('is a no-op for a non-positive target', () => {
    expect(setFlapDepth(d, 'lid', 0)).toBe(d);
    expect(setFlapDepth(d, 'lid', -5)).toBe(d);
  });
});
