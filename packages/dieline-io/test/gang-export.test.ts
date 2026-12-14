import { buildDieline } from 'carton-core';
import { PRESSES, imposeNest, SHEETS } from 'nesting';
import { describe, expect, it } from 'vitest';
import { gangToDxf, gangToSvg, type GangLayout } from '../src/index.ts';

const rte = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
const ste = buildDieline({ style: 'STE', product: { L: 80, W: 30, D: 100 }, board: { caliper: 0.4 } });

const g = imposeNest(
  [
    { dieline: rte, ups: 4, label: 'A' },
    { dieline: ste, ups: 4, label: 'B' },
  ],
  SHEETS.B1,
  PRESSES.offsetB1,
  { dieRuleGap: 1 },
);
const layout: GangLayout = {
  placements: g.placements.map((p) => ({ index: p.index, x: p.x, y: p.y, rot: p.rot })),
  dielines: [rte, ste],
  sheet: SHEETS.B1,
  press: PRESSES.offsetB1,
};

describe('gangToSvg', () => {
  it('emits one SVG sized to the sheet with cut + crease layers', () => {
    const svg = gangToSvg(layout);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="737mm"'); // 707 + 2*15 pad
    expect(svg).toContain('<g id="cut"');
    expect(svg).toContain('<g id="crease"');
    expect(svg).toContain('stroke="#ff0000"');
  });

  it('places every carton — path data count matches transformed segments', () => {
    const svg = gangToSvg(layout);
    const moves = svg.match(/M[-\d.]+,[-\d.]+ L/g) ?? [];
    const expected = g.placements.reduce(
      (n, p) => n + layout.dielines[p.index]!.segments.filter((s) => s.type !== 'text').length,
      0,
    );
    expect(moves.length).toBe(expected);
  });
});

describe('gangToDxf', () => {
  it('emits R12 DXF with the sheet border + every carton line', () => {
    const dxf = gangToDxf(layout);
    expect(dxf).toContain('$INSUNITS');
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
    const lines = dxf.match(/^LINE$/gm) ?? [];
    const cartonSegs = g.placements.reduce(
      (n, p) => n + layout.dielines[p.index]!.segments.filter((s) => s.type !== 'text').length,
      0,
    );
    expect(lines.length).toBe(cartonSegs + 4); // + 4 sheet-border lines
  });
});
