import { describe, expect, it } from 'vitest';
import { autoFoldModel, buildDieline } from '../src/index.ts';
import type { Segment } from '../src/index.ts';

function assertConnectedTree(fm: NonNullable<ReturnType<typeof autoFoldModel>>['foldModel']) {
  const ids = new Set(fm.panels.map((p) => p.id));
  const reach = new Set([fm.root]);
  for (let i = 0; i < fm.panels.length; i++)
    for (const h of fm.hinges) {
      expect(ids.has(h.parent) && ids.has(h.child)).toBe(true);
      if (reach.has(h.parent)) reach.add(h.child);
    }
  for (const p of fm.panels) expect(reach.has(p.id)).toBe(true);
}

describe('autoFoldModel', () => {
  it('reconstructs a sane fold tree from a real box\'s own cut/crease geometry', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });
    const result = autoFoldModel(d.segments);
    expect(result).not.toBeNull();
    const { foldModel, warnings } = result!;
    // 4 body panels + glue + 2 tuck lids + 2 tongues + 4 dust flaps = 13
    expect(foldModel.panels.length).toBeGreaterThanOrEqual(9);
    assertConnectedTree(foldModel);
    expect(warnings).toEqual(expect.any(Array));
  });

  it('picks the largest region as root', () => {
    const d = buildDieline({ style: 'TRAY', product: { L: 200, W: 150, D: 40 }, board: { caliper: 0.5 } });
    const result = autoFoldModel(d.segments);
    expect(result).not.toBeNull();
    const { foldModel } = result!;
    const rootPanel = foldModel.panels.find((p) => p.id === foldModel.root)!;
    const area = (poly: [number, number][]) => {
      let a = 0;
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i]!;
        const [x2, y2] = poly[(i + 1) % poly.length]!;
        a += x1 * y2 - x2 * y1;
      }
      return Math.abs(a) / 2;
    };
    const rootArea = area(rootPanel.poly);
    for (const p of foldModel.panels) expect(area(p.poly)).toBeLessThanOrEqual(rootArea + 1e-6);
  });

  it('returns null for geometry with no real crease-separated panels', () => {
    // a single closed rectangle, no internal creases at all
    const segs: Segment[] = [
      { x1: 0, y1: 0, x2: 100, y2: 0, type: 'cut' },
      { x1: 100, y1: 0, x2: 100, y2: 100, type: 'cut' },
      { x1: 100, y1: 100, x2: 0, y2: 100, type: 'cut' },
      { x1: 0, y1: 100, x2: 0, y2: 0, type: 'cut' },
    ];
    expect(autoFoldModel(segs)).toBeNull();
  });

  it('returns null on empty input', () => {
    expect(autoFoldModel([])).toBeNull();
  });

  it('tolerates and drops stray disconnected marks (dimension lines, artifacts)', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });
    // a stray line floating well outside the blank, not connected to anything
    const withNoise: Segment[] = [...d.segments, { x1: -500, y1: -500, x2: -480, y2: -500, type: 'cut' }];
    const result = autoFoldModel(withNoise);
    expect(result).not.toBeNull();
    assertConnectedTree(result!.foldModel);
  });
});
