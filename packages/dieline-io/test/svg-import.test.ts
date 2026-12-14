import { buildDieline, buildFromTemplate, renderSvg } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { classify, importSvgAsTemplate, parseSvg } from '../src/index.ts';

describe('classify by stroke colour', () => {
  it('maps standard dieline colours', () => {
    expect(classify('#ff0000', false)).toBe('cut');
    expect(classify('red', false)).toBe('cut');
    expect(classify('#0000ff', false)).toBe('crease');
    expect(classify('rgb(0,160,0)', false)).toBe('perf');
    expect(classify('black', true)).toBe('crease');
    expect(classify('black', false)).toBe('cut');
  });
});

describe('parseSvg geometry', () => {
  it('reads lines, applies transforms, scales mm from width vs viewBox', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm" viewBox="0 0 100 50">
      <g transform="translate(10,10)">
        <line x1="0" y1="0" x2="40" y2="0" stroke="#ff0000"/>
        <rect x="0" y="0" width="40" height="20" stroke="#0000ff" fill="none"/>
      </g>
    </svg>`;
    const { segments, mmPerUnit } = parseSvg(svg);
    expect(mmPerUnit).toBe(2); // 200mm / 100 units
    // the red line: from (10,10)->(50,10) in units -> x2 (20,20)->(100,20) mm
    const red = segments.find((s) => s.kind === 'cut')!;
    expect(red.x1).toBeCloseTo(20);
    expect(red.x2).toBeCloseTo(100);
    expect(segments.filter((s) => s.kind === 'crease').length).toBe(4); // rect edges
  });
});

describe('end-to-end: build -> SVG -> parse -> fit -> rebuild', () => {
  for (const style of ['RTE', 'STE'] as const) {
    it(`${style} survives the full round-trip`, () => {
      const product = { L: 110, W: 42, D: 150 };
      const src = buildDieline({ style, product, board: { caliper: 0.4 } });
      const svg = renderSvg(src, { showLabels: false });

      const fit = importSvgAsTemplate(svg);
      expect(fit.panelCount).toBe(4);
      expect(fit.spec.glueFlap).not.toBeNull();

      const rebuilt = buildFromTemplate(fit.spec, {
        product: { L: fit.sampleDims.L!, W: fit.sampleDims.W!, D: fit.sampleDims.D! },
        board: { caliper: 0.4 },
      });
      expect(rebuilt.meta.blankWidth).toBeCloseTo(src.meta.blankWidth, 0);
      expect(rebuilt.meta.blankHeight).toBeCloseTo(src.meta.blankHeight, 0);
    });
  }
});
