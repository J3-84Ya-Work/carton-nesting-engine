import { buildDieline } from 'carton-core';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { dielineToPdf, gangToPdf, importPdfExact, jpegInfo, parsePdf } from '../src/index.ts';

const lib = pdfjs as unknown as Parameters<typeof parsePdf>[1];
const d = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
// smallest JPEG header jpegInfo needs: SOI, SOF0 (8 bit, 20 x 10, 3 channels), EOI
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0, 10, 0, 20, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

describe('PDF import', () => {
  const sample = new Uint8Array(readFileSync(new URL('./fixtures/mailer-legend.pdf', import.meta.url)));

  it('reads colours from the legend, and the size and board the file states', async () => {
    const { dieline } = await importPdfExact(sample, 'mailer', lib);
    // stated: manufacture 12.4016 × 7.9528 × 2.4409 in, E-flute 0.0591 in; blank known from the DXF of the same box
    expect(dieline.product).toEqual({ L: 315, W: 202, D: 62 });
    expect(dieline.board.caliper).toBeCloseTo(1.5, 2);
    expect(dieline.bbox.w).toBeCloseTo(576, 0);
    expect(dieline.bbox.h).toBeCloseTo(590, 0);
    const count = (t: string) => dieline.segments.filter((s) => s.type === t).length;
    expect(count('cut')).toBeGreaterThan(100); // blue "Trim" outline
    expect(count('crease')).toBeGreaterThan(15); // red "Crease"
  });
});

describe('PDF export', () => {
  it('is 1:1 with trim and bleed boxes, spot colours and layers', async () => {
    const out = dielineToPdf(d, { jobText: 'RTE (test)' });
    const s = text(out);
    for (const name of ['/CutContour', '/Crease', '/All', '(Dieline)', '(Bleed guide)', '/OP true']) expect(s).toContain(name);
    const doc = await pdfjs.getDocument({ data: out.slice() }).promise;
    const page = await doc.getPage(1);
    const mm = (pt: number) => (pt * 25.4) / 72;
    expect(mm(page.view[2]!)).toBeCloseTo(d.bbox.w + 24, 2);
    expect(mm(page.view[3]!)).toBeCloseTo(d.bbox.h + 24, 2);
    const trim = /TrimBox \[([\d. ]+)\]/.exec(s)![1]!.split(' ').map(Number);
    expect(mm(trim[2]! - trim[0]!)).toBeCloseTo(d.bbox.w, 2);
    const words = (await page.getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('');
    expect(words).toBe('RTE (test)');
    await doc.destroy();
  });

  it('xref offsets point at their objects', () => {
    const s = text(dielineToPdf(d));
    const start = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(start, start + 4)).toBe('xref');
    const rows = s.slice(start).split('\n').slice(3).filter((l) => l.endsWith(' n '));
    rows.forEach((r, i) => expect(s.slice(Number(r.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it('embeds artwork bytes and reads JPEG size', () => {
    expect(jpegInfo(jpeg)).toMatchObject({ width: 20, height: 10, components: 3 });
    const s = text(dielineToPdf(d, { images: [{ jpeg, cx: 10, cy: 10, w: 20, h: 10, rot: 90 }] }));
    expect(s).toContain('/Width 20 /Height 10 /ColorSpace /DeviceRGB');
    expect(s).toContain('/Im0 Do');
    expect(s).not.toContain('/OC /ocBleed BDC'); // the guide must never sit over artwork
    const plain = text(dielineToPdf(d));
    expect(plain).toContain('/OC /ocBleed BDC');
    expect(plain).toMatch(/\/OFF \[\d+ 0 R\]/);
    expect(() => jpegInfo(Uint8Array.from([1, 2, 3]))).toThrow();
  });

  it('text sits where the screen draws it, below the picture it is over, and a panel clips', async () => {
    const clip: [number, number][] = [[0, 0], [30, 0], [30, 30], [0, 30]];
    const out = dielineToPdf(d, {
      images: [{ jpeg, cx: 10, cy: 10, w: 20, h: 10, clip, z: 5 }],
      texts: [{ text: 'Hello (1)', cx: 50, cy: 60, w: 20, size: 5, color: [1, 0, 0], bold: true, z: 1 }],
    });
    const s = text(out);
    expect(s).toContain('/BaseFont /Helvetica-Bold');
    expect(s).toContain('0 0 m 30 0 l 30 30 l 0 30 l h W n');
    expect(s.indexOf('(Hello \\(1\\)) Tj')).toBeLessThan(s.indexOf('/Im0 Do')); // z: text first
    expect(s).not.toContain('/OC /ocBleed BDC');
    const doc = await pdfjs.getDocument({ data: out.slice() }).promise;
    const page = await doc.getPage(1);
    const item = (await page.getTextContent()).items.find((i) => 'str' in i && i.str === 'Hello (1)') as { transform: number[] };
    const pt = (mm: number) => (mm * 72) / 25.4;
    expect(item.transform[4]).toBeCloseTo(pt(12 + 50 - 10), 1); // left edge: margin + cx - w/2
    expect(item.transform[5]).toBeCloseTo(pt(d.bbox.h + 24 - (12 + 60 + 0.35 * 5)), 1); // baseline: 0.35 em below cy
    await doc.destroy();
  });

  it('gang sheet: the sheet is the trim', () => {
    const s = text(gangToPdf({ dielines: [d], placements: [{ index: 0, x: 10, y: 10, rot: 90 }], sheet: { w: 500, h: 400 }, press: { gripper: 10, sideLay: 5 } }));
    const trim = /TrimBox \[([\d. ]+)\]/.exec(s)![1]!.split(' ').map(Number);
    expect(((trim[2]! - trim[0]!) * 25.4) / 72).toBeCloseTo(500, 2);
  });
});
