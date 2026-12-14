import { describe, expect, it } from 'vitest';
import { buildDieline } from '../src/index.ts';
import { pointInDieline, trueAreaMm2 } from '../src/hit-test.ts';

describe('pointInDieline', () => {
  const d = buildDieline({ style: 'RTE', product: { L: 90, W: 40, D: 130 }, board: { caliper: 0.4 } });
  const { w, h } = d.bbox;

  it('is inside at the blank centre', () => {
    expect(pointInDieline(d, w / 2, h / 2)).toBe(true);
  });

  it('is outside just past the outer edge', () => {
    expect(pointInDieline(d, -2, h / 2)).toBe(false);
    expect(pointInDieline(d, w + 2, h / 2)).toBe(false);
  });

  it('is outside in the notch cut away between the top flaps', () => {
    // top-left corner of the bbox: above the shoulder cut of the corner flap
    expect(pointInDieline(d, 1, 1)).toBe(false);
  });
});

describe('trueAreaMm2', () => {
  it('is smaller than the bbox area — the blank is not a full rectangle', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 90, W: 40, D: 130 }, board: { caliper: 0.4 } });
    const bboxArea = d.bbox.w * d.bbox.h;
    const trueArea = trueAreaMm2(d, 1.5);
    expect(trueArea).toBeLessThan(bboxArea * 0.95);
    expect(trueArea).toBeGreaterThan(bboxArea * 0.5);
  });
});
