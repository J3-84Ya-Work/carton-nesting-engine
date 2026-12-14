import { describe, expect, it } from 'vitest';
import { buildDieline, renderSvg } from '../src/index.ts';

describe('renderSvg', () => {
  const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });

  it('emits a valid-looking SVG sized in mm with a viewBox', () => {
    const svg = renderSvg(d, { showLabels: true });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('mm"');
    expect(svg).toMatch(/viewBox="[-\d. ]+"/);
  });

  it('groups segments into per-type layers', () => {
    const svg = renderSvg(d);
    expect(svg).toContain('<g id="cut"');
    expect(svg).toContain('<g id="crease"');
    expect(svg).toContain('stroke="#ff0000"'); // cut
    expect(svg).toContain('stroke="#0000ff"'); // crease
  });

  it('labels only render when asked', () => {
    expect(renderSvg(d, { showLabels: false })).not.toContain('<g id="labels"');
    expect(renderSvg(d, { showLabels: true })).toContain('<g id="labels"');
  });

  it('prints the real box size by default, even with labels off — so a downloaded cut file still says its own size', () => {
    const svg = renderSvg(d, { showLabels: false });
    expect(svg).toContain('<g id="dimensions"');
    expect(svg).toContain('Box size: L 100 × W 40 × H 150 mm');
    expect(svg).toContain('in)'); // inches shown alongside mm
  });

  it('falls back to the blank size for a dieline with no real product dims (e.g. an exact import)', () => {
    const noProduct = { ...d, product: { L: 0, W: 0, D: 0 } };
    const svg = renderSvg(noProduct, { showLabels: false });
    expect(svg).toContain('Blank size:');
    expect(svg).not.toContain('Box size:');
  });

  it('showDimensions: false omits the callout entirely', () => {
    expect(renderSvg(d, { showDimensions: false })).not.toContain('<g id="dimensions"');
  });
});

describe('renderSvg flutes overlay', () => {
  const d = buildDieline({ style: 'RSC', product: { L: 200, W: 150, D: 100 }, board: { caliper: 3, material: 'corrugated', flute: 'B' } });

  it('is off by default, so exported cut files stay clean', () => {
    expect(renderSvg(d)).not.toContain('flute');
  });

  it('draws a hatch plus a one-line note when asked', () => {
    const svg = renderSvg(d, { flutes: { axis: 'h', pitch: 6.5 } });
    expect(svg).toContain('<pattern id="flute-tile"');
    expect(svg).toContain('flutes run up–down');
    expect(renderSvg(d, { flutes: { axis: 'w', pitch: 6.5 } })).toContain('flutes run left–right');
  });
});
