import { describe, expect, it } from 'vitest';
import { buildDieline, scaleDieline } from '../src/index.ts';

describe('scaleDieline', () => {
  const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });

  it('stretches segments, bbox, and meta by independent x/y factors', () => {
    const scaled = scaleDieline(d, 2, 3);
    for (let i = 0; i < d.segments.length; i++) {
      expect(scaled.segments[i]!.x1).toBeCloseTo(d.segments[i]!.x1 * 2, 6);
      expect(scaled.segments[i]!.y1).toBeCloseTo(d.segments[i]!.y1 * 3, 6);
    }
    expect(scaled.bbox.w).toBeCloseTo(d.bbox.w * 2, 3);
    expect(scaled.bbox.h).toBeCloseTo(d.bbox.h * 3, 3);
    expect(scaled.meta.blankWidth).toBeCloseTo(d.bbox.w * 2, 3);
    expect(scaled.meta.blankHeight).toBeCloseTo(d.bbox.h * 3, 3);
  });

  it('scales the fold model (panel polygons + hinge lines) consistently with the flat segments', () => {
    const scaled = scaleDieline(d, 2, 3);
    const fm = d.foldModel!;
    const sfm = scaled.foldModel!;
    expect(sfm.root).toBe(fm.root);
    for (let i = 0; i < fm.panels.length; i++) {
      for (let j = 0; j < fm.panels[i]!.poly.length; j++) {
        expect(sfm.panels[i]!.poly[j]![0]).toBeCloseTo(fm.panels[i]!.poly[j]![0] * 2, 6);
        expect(sfm.panels[i]!.poly[j]![1]).toBeCloseTo(fm.panels[i]!.poly[j]![1] * 3, 6);
      }
    }
    for (let i = 0; i < fm.hinges.length; i++) {
      expect(sfm.hinges[i]!.a[0]).toBeCloseTo(fm.hinges[i]!.a[0] * 2, 6);
      expect(sfm.hinges[i]!.b[1]).toBeCloseTo(fm.hinges[i]!.b[1] * 3, 6);
    }
  });

  it('overrides product dims when given, keeps the rest otherwise', () => {
    const scaled = scaleDieline(d, 1.5, 1.5, { L: 150, W: 60 });
    expect(scaled.product.L).toBe(150);
    expect(scaled.product.W).toBe(60);
    expect(scaled.product.D).toBe(d.product.D); // untouched
  });

  it('a scale of 1,1 leaves geometry numerically identical', () => {
    const scaled = scaleDieline(d, 1, 1);
    expect(scaled.bbox).toEqual(d.bbox);
    expect(scaled.segments).toEqual(d.segments);
  });
});
