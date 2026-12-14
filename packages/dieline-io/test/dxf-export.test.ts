import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { parseSvg, toDxf } from '../src/index.ts';
import { renderSvg } from 'carton-core';

const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });

describe('toDxf', () => {
  it('emits a well-formed R12 DXF in mm with typed layers', () => {
    const dxf = toDxf(d);
    expect(dxf).toContain('$INSUNITS');
    expect(dxf).toMatch(/\n4\n/); // INSUNITS = 4 (mm)
    expect(dxf).toContain('\nCUT\n');
    expect(dxf).toContain('\nCREASE\n');
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true);
  });

  it('one LINE per non-text segment', () => {
    const lines = toDxf(d).match(/^LINE$/gm) ?? [];
    expect(lines.length).toBe(d.segments.filter((s) => s.type !== 'text').length);
  });

  it('flips Y so the blank is not inverted, and stays within the blank height', () => {
    const dxf = toDxf(d);
    // gather group-20 (y1) values
    const rows = dxf.split('\n');
    const ys: number[] = [];
    for (let i = 0; i < rows.length - 1; i++) if (rows[i] === '20') ys.push(Number(rows[i + 1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-0.01);
    expect(Math.max(...ys)).toBeLessThanOrEqual(d.bbox.h + 0.01);
  });

  it('round-trips through SVG: DXF line count matches re-parsed segment count roughly', () => {
    const reparsed = parseSvg(renderSvg(d, { showLabels: false })).segments;
    const dxfLines = (toDxf(d).match(/^LINE$/gm) ?? []).length;
    expect(Math.abs(dxfLines - reparsed.length)).toBeLessThanOrEqual(2);
  });
});
