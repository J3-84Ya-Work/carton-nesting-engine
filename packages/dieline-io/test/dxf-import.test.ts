import { buildDieline, buildFromTemplate } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { importDxfAsTemplate, importDxfExact, parseDxf, toDxf } from '../src/index.ts';

describe('importDxfExact: real box size from the filename', () => {
  const dxf = toDxf(buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } }));

  it('parses a Pacdora-style "L×W×D_in" name into real product dims (converted to mm)', () => {
    const { dieline } = importDxfExact(dxf, 'rollover_mailer_box_12.4016×7.9528×2.4409_in');
    expect(dieline.product.L).toBeCloseTo(12.4016 * 25.4, 1);
    expect(dieline.product.W).toBeCloseTo(7.9528 * 25.4, 1);
    expect(dieline.product.D).toBeCloseTo(2.4409 * 25.4, 1);
  });

  it('falls back to the blank size (D=0) when the name has no parseable dimensions', () => {
    const { dieline } = importDxfExact(dxf, 'my custom box');
    expect(dieline.product.D).toBe(0);
    expect(dieline.product.L).toBeCloseTo(dieline.bbox.w, 6);
  });

  it('ignores a two-number name (e.g. an envelope, L×W only) rather than guessing a height', () => {
    const { dieline } = importDxfExact(dxf, 'a6_business_envelope_5.8268×4.1339_in');
    expect(dieline.product.D).toBe(0);
  });
});

describe('parseDxf: end-to-end round trip through our own DXF export', () => {
  for (const style of ['RTE', 'STE'] as const) {
    it(`${style} survives export -> import -> rebuild`, () => {
      const product = { L: 110, W: 42, D: 150 };
      const src = buildDieline({ style, product, board: { caliper: 0.4 } });
      const dxf = toDxf(src);

      const fit = importDxfAsTemplate(dxf);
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

const HEADER = (insunits?: number) => `0
SECTION
2
HEADER
${insunits != null ? `9\n$INSUNITS\n70\n${insunits}\n` : ''}0
ENDSEC
`;
const LAYER_TABLE = `0
SECTION
2
TABLES
0
TABLE
2
LAYER
70
2
0
LAYER
2
CUT
70
0
62
1
6
CONTINUOUS
0
LAYER
2
CREASE
70
0
62
5
6
CONTINUOUS
0
ENDTAB
0
ENDSEC
`;
const wrap = (entities: string, insunits?: number) =>
  `${HEADER(insunits)}${LAYER_TABLE}0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;

describe('parseDxf: entity + convention coverage', () => {
  it('classifies by layer name, not just colour', () => {
    const dxf = wrap(
      `0\nLINE\n8\nCUT\n10\n0\n20\n0\n11\n10\n21\n0\n0\nLINE\n8\nCREASE\n10\n0\n20\n0\n11\n0\n21\n10\n`,
    );
    const { segments } = parseDxf(dxf);
    expect(segments.find((s) => s.x2 === 10)?.kind).toBe('cut');
    expect(segments.find((s) => s.y2 === -10)?.kind).toBe('crease'); // y flipped
  });

  it('falls back to ACI colour on the layer table when the layer name is uninformative', () => {
    const table = `0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n1\n0\nLAYER\n2\nLAYER0\n70\n0\n62\n3\n6\nCONTINUOUS\n0\nENDTAB\n0\nENDSEC\n`;
    const dxf = `${HEADER()}${table}0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nLAYER0\n10\n0\n20\n0\n11\n10\n21\n0\n0\nENDSEC\n0\nEOF\n`;
    const { segments } = parseDxf(dxf);
    expect(segments[0]?.kind).toBe('perf'); // ACI 3 = green
  });

  it('defaults to cut with no layer-name match and no colour entry at all', () => {
    const dxf = wrap(`0\nLINE\n8\nUNKNOWNLAYER\n10\n0\n20\n0\n11\n10\n21\n0\n`);
    expect(parseDxf(dxf).segments[0]?.kind).toBe('cut');
  });

  it('reads $INSUNITS and converts inches to mm', () => {
    const dxf = wrap(`0\nLINE\n8\nCUT\n10\n0\n20\n0\n11\n1\n21\n0\n`, 1); // 1 = inches
    const { segments, warnings } = parseDxf(dxf);
    expect(segments[0]!.x2).toBeCloseTo(25.4, 3);
    expect(warnings.some((w) => w.includes('INSUNITS'))).toBe(false);
  });

  it('warns when $INSUNITS is missing and assumes mm', () => {
    const dxf = wrap(`0\nLINE\n8\nCUT\n10\n0\n20\n0\n11\n5\n21\n0\n`);
    const { segments, warnings } = parseDxf(dxf);
    expect(segments[0]!.x2).toBeCloseTo(5, 3);
    expect(warnings.some((w) => w.includes('INSUNITS'))).toBe(true);
  });

  it('parses a closed LWPOLYLINE into its edge segments', () => {
    const poly = `0\nLWPOLYLINE\n8\nCUT\n90\n4\n70\n1\n10\n0\n20\n0\n10\n10\n20\n0\n10\n10\n20\n10\n10\n0\n20\n10\n`;
    const { segments } = parseDxf(wrap(poly));
    expect(segments.length).toBe(4); // 4 edges, closed
    expect(segments.every((s) => s.kind === 'cut')).toBe(true);
  });

  it('parses a classic POLYLINE/VERTEX/SEQEND run', () => {
    const poly = `0\nPOLYLINE\n8\nCREASE\n70\n0\n0\nVERTEX\n10\n0\n20\n0\n0\nVERTEX\n10\n5\n20\n5\n0\nSEQEND\n`;
    const { segments } = parseDxf(wrap(poly));
    expect(segments.length).toBe(1);
    expect(segments[0]!.kind).toBe('crease');
  });

  it('approximates a CIRCLE with chords and warns', () => {
    const dxf = wrap(`0\nCIRCLE\n8\nCUT\n10\n5\n20\n5\n40\n2\n`);
    const { segments, warnings } = parseDxf(dxf);
    expect(segments.length).toBeGreaterThan(8);
    expect(warnings.some((w) => w.includes('chords'))).toBe(true);
  });

  it('warns and returns no segments for a non-dieline DXF', () => {
    const { segments, warnings } = parseDxf(wrap(''));
    expect(segments).toEqual([]);
    expect(warnings.some((w) => w.includes('no LINE'))).toBe(true);
  });

  // found importing a real Pacdora export: bleed-guide geometry sits on its own layer,
  // right alongside the real cut/crease lines — including it corrupts the outline
  it('drops geometry on a bleed/non-physical layer instead of treating it as cut', () => {
    const dxf = wrap(
      `0\nLINE\n8\ncuts\n10\n0\n20\n0\n11\n10\n21\n0\n0\nLINE\n8\nbleeds\n10\n-2\n20\n-2\n11\n12\n21\n-2\n0\nLINE\n8\nDefpoints\n10\n0\n20\n50\n11\n10\n21\n50\n`,
    );
    const { segments } = parseDxf(dxf);
    expect(segments.length).toBe(1);
    expect(segments[0]!.kind).toBe('cut');
  });

  it('approximates an ELLIPSE arc (rounded corner) with chords', () => {
    // quarter ellipse: centre (0,0), major axis (10,0), ratio 0.5, 0 -> pi/2
    const dxf = wrap(`0\nELLIPSE\n8\ncuts\n10\n0\n20\n0\n11\n10\n21\n0\n40\n0.5\n41\n0\n42\n1.5707963267948966\n`);
    const { segments, warnings } = parseDxf(dxf);
    expect(segments.length).toBeGreaterThan(4);
    // starts at (10,0), ends at (0,5) for this quarter
    expect(segments[0]!.x1).toBeCloseTo(10, 3);
    expect(segments[0]!.y1).toBeCloseTo(0, 3);
    expect(segments[segments.length - 1]!.x2).toBeCloseTo(0, 3);
    expect(segments[segments.length - 1]!.y2).toBeCloseTo(-5, 3); // y flipped: DXF up is our negative
    expect(warnings.some((w) => w.includes('chords'))).toBe(true);
  });

  it('approximates a SPLINE via its fit points when present', () => {
    const dxf = wrap(`0\nSPLINE\n8\nfolds\n11\n0\n21\n0\n11\n5\n21\n5\n11\n10\n21\n0\n`);
    const { segments } = parseDxf(dxf);
    expect(segments.length).toBe(2);
    expect(segments.every((s) => s.kind === 'crease')).toBe(true);
  });

  it('falls back to SPLINE control points when there are no fit points', () => {
    const dxf = wrap(`0\nSPLINE\n8\ncuts\n10\n0\n20\n0\n10\n5\n20\n5\n10\n10\n20\n0\n`);
    const { segments } = parseDxf(dxf);
    expect(segments.length).toBe(2);
  });
});

describe('orientation', () => {
  it('our own DXF export imports back the same way up (not mirrored)', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.4 } });
    const { dieline } = importDxfExact(toDxf(d), 'x');
    const key = (s: { x1: number; y1: number; x2: number; y2: number }) =>
      [[s.x1, s.y1], [s.x2, s.y2]].map(([x, y]) => `${x!.toFixed(2)},${y!.toFixed(2)}`).sort().join(' ');
    expect(new Set(dieline.segments.map(key))).toEqual(new Set(d.segments.map(key)));
  });
});
