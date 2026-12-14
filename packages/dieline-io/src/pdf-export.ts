import type { Dieline, SegType } from 'carton-core';
import { type DxfLine } from './dxf-export.ts';
import { type GangLayout, gangLines } from './gang-export.ts';

/** artwork placed on the blank / sheet. Centre, size and clockwise rotation, all in mm / degrees, y-down. */
export interface PdfImage {
  /** JPEG file bytes — embedded as they are, so a CMYK JPEG stays CMYK */
  jpeg: Uint8Array;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot?: number;
  /** draw only inside this polygon (a panel), blank coordinates. Default: the blank plus bleed. */
  clip?: [number, number][];
  /** draw order, lowest first; images and texts share one scale */
  z?: number;
}

/** one line of text, centred on (cx, cy). Helvetica, WinAnsi characters only. */
export interface PdfText {
  text: string;
  cx: number;
  cy: number;
  /** the line's width at this size, mm — measured by the caller, which knows the font metrics */
  w: number;
  /** font size, mm */
  size: number;
  rot?: number;
  /** 0–1 */
  color: [number, number, number];
  bold?: boolean;
  clip?: [number, number][];
  z?: number;
}

export interface PdfInput {
  /** trim size in mm */
  w: number;
  h: number;
  lines: DxfLine[];
  images?: PdfImage[];
  texts?: PdfText[];
  /** ink past the trim, mm. Default 3. */
  bleed?: number;
  /** blank paper around the trim for marks and the job line, mm. Default 12. */
  margin?: number;
  jobText?: string;
}

/** spot colour per line type: name + its CMYK stand-in. Die shops key off the NAME. */
const SPOT: Partial<Record<SegType, { name: string; cmyk: [number, number, number, number] }>> = {
  cut: { name: 'CutContour', cmyk: [0, 1, 0, 0] },
  crease: { name: 'Crease', cmyk: [1, 0, 0, 0] },
  perf: { name: 'Perforation', cmyk: [1, 0, 1, 0] },
  'score-half': { name: 'HalfCut', cmyk: [0, 0.5, 1, 0] },
};

const PT = 72 / 25.4;
const n = (v: number) => (Math.round(v * 10000) / 10000).toString();

/** width, height, channel count and the Adobe-inverted-CMYK flag of a JPEG */
export function jpegInfo(b: Uint8Array): { width: number; height: number; components: number; adobe: boolean } {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('artwork is not a JPEG');
  let adobe = false;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1]!;
    if (m === 0xff || m === 0x01 || (m >= 0xd0 && m <= 0xd8)) {
      i += m === 0xff ? 1 : 2;
      continue;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (m === 0xee) adobe = true;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]!, components: b[i + 9]!, adobe };
    }
    i += 2 + len;
  }
  throw new Error('could not read the JPEG size');
}

/** WinAnsi bytes for a PDF string literal; anything outside it becomes "?" */
const pdfString = (s: string) =>
  [...s]
    .map((c) => {
      const code = c.charCodeAt(0);
      if (c === '(' || c === ')' || c === '\\') return `\\${c}`;
      if (code >= 32 && code < 127) return c;
      if (code >= 160 && code < 256) return `\\${code.toString(8).padStart(3, '0')}`;
      if (c === '—' || c === '–') return '-';
      return '?';
    })
    .join('');

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/**
 * A minimal one-page vector PDF: artwork underneath, die lines on top as overprinting spot colours
 * on their own "Dieline" layer, TrimBox/BleedBox, registration marks and a job line. Without artwork
 * it also carries a "Bleed guide" layer, switched off so no RIP can print it by accident.
 * Hand-written so spot colours and layers are exactly under our control.
 */
export function sheetToPdf(o: PdfInput): Uint8Array<ArrayBuffer> {
  const bleed = o.bleed ?? 3;
  const margin = Math.max(o.margin ?? 12, bleed + 5);
  const pageW = o.w + 2 * margin;
  const pageH = o.h + 2 * margin;

  const objects: Uint8Array[][] = [];
  const add = (...parts: (string | Uint8Array)[]) => {
    objects.push(parts.map((p) => (typeof p === 'string' ? ascii(p) : p)));
    return objects.length; // 1-based object number
  };
  const reserve = () => add('');
  const fill = (num: number, ...parts: (string | Uint8Array)[]) => {
    objects[num - 1] = parts.map((p) => (typeof p === 'string' ? ascii(p) : p));
  };

  const catalog = reserve();
  const pages = reserve();
  const page = reserve();

  const separation = (name: string, cmyk: readonly number[]) =>
    add(
      `[/Separation /${name} /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [${cmyk.join(' ')}] /N 1 >>]`,
    );
  const types = [...new Set(o.lines.map((l) => l.type))].filter((t) => SPOT[t]);
  const spaces = types.map((t, i) => ({ type: t, key: `CS${i}`, num: separation(SPOT[t]!.name, SPOT[t]!.cmyk) }));
  const regSpace = separation('All', [1, 1, 1, 1]);
  const bleedSpace = separation('BleedGuide', [0, 0.15, 0.35, 0]);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const overprint = add('<< /Type /ExtGState /OP true /op true /OPM 1 >>');
  const ocDie = add('<< /Type /OCG /Name (Dieline) >>');
  const ocBleed = add('<< /Type /OCG /Name (Bleed guide) /Usage << /Print << /PrintState /OFF >> >> >>');

  const images = (o.images ?? []).map((img, i) => {
    const info = jpegInfo(img.jpeg);
    const space = info.components === 4 ? '/DeviceCMYK' : info.components === 1 ? '/DeviceGray' : '/DeviceRGB';
    // Photoshop writes CMYK JPEGs inverted and marks them with an Adobe segment
    const decode = info.components === 4 && info.adobe ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
    const num = add(
      `<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${space} /BitsPerComponent 8${decode} /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`,
      img.jpeg,
      '\nendstream',
    );
    return { ...img, key: `Im${i}`, num };
  });

  // content is written in mm with y down, like the rest of the engine
  const c: string[] = [`${n(PT)} 0 0 ${n(-PT)} ${n(margin * PT)} ${n((pageH - margin) * PT)} cm`];
  const path = (lines: DxfLine[]) => lines.map((l) => `${n(l.x1)} ${n(l.y1)} m ${n(l.x2)} ${n(l.y2)} l`).join('\n');

  // pictures and text in one draw order; each is clipped to its panel, or to the blank plus bleed
  const clipTo = (clip?: [number, number][]) =>
    clip?.length
      ? `${clip.map(([x, y], i) => `${n(x)} ${n(y)} ${i ? 'l' : 'm'}`).join(' ')} h W n`
      : `${n(-bleed)} ${n(-bleed)} ${n(o.w + 2 * bleed)} ${n(o.h + 2 * bleed)} re W n`;
  const items: { z: number; ops: string[] }[] = [];
  images.forEach((img, i) => {
    const a = ((img.rot ?? 0) * Math.PI) / 180;
    items.push({
      z: img.z ?? i,
      ops: [
        'q',
        clipTo(img.clip),
        `1 0 0 1 ${n(img.cx)} ${n(img.cy)} cm`,
        `${n(Math.cos(a))} ${n(Math.sin(a))} ${n(-Math.sin(a))} ${n(Math.cos(a))} 0 0 cm`,
        `${n(img.w)} 0 0 ${n(-img.h)} 0 0 cm`,
        '1 0 0 1 -0.5 -0.5 cm',
        `/${img.key} Do`,
        'Q',
      ],
    });
  });
  const texts = o.texts ?? [];
  texts.forEach((t, i) => {
    const a = ((t.rot ?? 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    // the line starts half its width left of centre, with the baseline 0.35 em below it (matches the screen drawing)
    const [dx, dy] = [-t.w / 2, 0.35 * t.size];
    items.push({
      z: t.z ?? 1000 + i,
      ops: [
        'q',
        clipTo(t.clip),
        'BT',
        `/${t.bold ? 'F2' : 'F1'} ${n(t.size)} Tf`,
        `${t.color.map(n).join(' ')} rg`,
        `${n(cos)} ${n(sin)} ${n(sin)} ${n(-cos)} ${n(t.cx + cos * dx - sin * dy)} ${n(t.cy + sin * dx + cos * dy)} Tm`,
        `(${pdfString(t.text)}) Tj`,
        'ET',
        'Q',
      ],
    });
  });
  for (const it of items.sort((p, q) => p.z - q.z)) c.push(...it.ops);

  const cuts = o.lines.filter((l) => l.type === 'cut');
  // never with artwork: a viewer or RIP that shows the layer would paint over the print
  if (bleed > 0 && cuts.length && !images.length && !texts.length) {
    // a band `bleed` wide on each side of every cut line — shows where ink must reach
    c.push('/OC /ocBleed BDC', 'q', '/CSB CS 1 SCN', `${n(2 * bleed)} w 1 J 1 j`, path(cuts), 'S', 'Q', 'EMC');
  }

  c.push('/OC /ocDie BDC', 'q', '/OP gs', '0.25 w 1 J 1 j');
  for (const s of spaces) c.push(`/${s.key} CS 1 SCN`, path(o.lines.filter((l) => l.type === s.type)), 'S');
  c.push('Q', 'EMC');

  // registration crosses at the four corners, clear of the bleed
  const m = bleed + (margin - bleed) / 2;
  const r = Math.min(2, (margin - bleed) / 4);
  const k = r * 0.5523;
  c.push('q', '/CSR CS 1 SCN', '0.1 w');
  for (const [x, y] of [
    [-m, -m],
    [o.w + m, -m],
    [-m, o.h + m],
    [o.w + m, o.h + m],
  ] as const) {
    c.push(
      `${n(x + r)} ${n(y)} m`,
      `${n(x + r)} ${n(y + k)} ${n(x + k)} ${n(y + r)} ${n(x)} ${n(y + r)} c`,
      `${n(x - k)} ${n(y + r)} ${n(x - r)} ${n(y + k)} ${n(x - r)} ${n(y)} c`,
      `${n(x - r)} ${n(y - k)} ${n(x - k)} ${n(y - r)} ${n(x)} ${n(y - r)} c`,
      `${n(x + k)} ${n(y - r)} ${n(x + r)} ${n(y - k)} ${n(x + r)} ${n(y)} c`,
      `${n(x - 1.6 * r)} ${n(y)} m ${n(x + 1.6 * r)} ${n(y)} l`,
      `${n(x)} ${n(y - 1.6 * r)} m ${n(x)} ${n(y + 1.6 * r)} l`,
      'S',
    );
  }
  c.push('Q');

  if (o.jobText) {
    const size = 3;
    // 0.5 em is a fair average glyph width for centring Helvetica without metrics
    const x = Math.max(0, o.w / 2 - o.jobText.length * size * 0.25);
    c.push('q', '0 0 0 1 k', 'BT', `/F1 ${size} Tf`, `1 0 0 -1 ${n(x)} ${n(o.h + m + size / 3)} Tm`, `(${pdfString(o.jobText)}) Tj`, 'ET', 'Q');
  }

  const content = ascii(c.join('\n'));
  const contentObj = add(`<< /Length ${content.length} >>\nstream\n`, content, '\nendstream');

  const box = (inset: number) => `[${n(inset * PT)} ${n(inset * PT)} ${n((pageW - inset) * PT)} ${n((pageH - inset) * PT)}]`;
  const csRes = [...spaces.map((s) => `/${s.key} ${s.num} 0 R`), `/CSR ${regSpace} 0 R`, `/CSB ${bleedSpace} 0 R`].join(' ');
  const xRes = images.map((i) => `/${i.key} ${i.num} 0 R`).join(' ');
  fill(
    page,
    `<< /Type /Page /Parent ${pages} 0 R /MediaBox ${box(0)} /BleedBox ${box(margin - bleed)} /TrimBox ${box(margin)} ` +
      `/Resources << /ColorSpace << ${csRes} >> /Font << /F1 ${font} 0 R /F2 ${fontBold} 0 R >> /ExtGState << /OP ${overprint} 0 R >> ` +
      `/XObject << ${xRes} >> /Properties << /ocDie ${ocDie} 0 R /ocBleed ${ocBleed} 0 R >> >> /Contents ${contentObj} 0 R >>`,
  );
  fill(pages, `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`);
  fill(
    catalog,
    `<< /Type /Catalog /Pages ${pages} 0 R /OCProperties << /OCGs [${ocDie} 0 R ${ocBleed} 0 R] ` +
      `/D << /Order [${ocDie} 0 R ${ocBleed} 0 R] /OFF [${ocBleed} 0 R] >> >> >>`,
  );

  const out: Uint8Array[] = [ascii('%PDF-1.6\n%\xe2\xe3\xcf\xd3\n')];
  let offset = out[0]!.length;
  const push = (b: Uint8Array) => {
    out.push(b);
    offset += b.length;
  };
  const offsets: number[] = [];
  objects.forEach((parts, i) => {
    offsets.push(offset);
    push(ascii(`${i + 1} 0 obj\n`));
    parts.forEach(push);
    push(ascii('\nendobj\n'));
  });
  const xref = offset;
  push(ascii(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`));
  push(ascii(offsets.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')));
  push(ascii(`trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const file = new Uint8Array(offset);
  let at = 0;
  for (const part of out) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}

export interface PdfOpts {
  images?: PdfImage[];
  texts?: PdfText[];
  bleed?: number;
  jobText?: string;
}

/** one dieline, 1:1, in blank coordinates */
export function dielineToPdf(d: Dieline, o: PdfOpts = {}): Uint8Array<ArrayBuffer> {
  return sheetToPdf({ ...o, w: d.bbox.w, h: d.bbox.h, lines: d.segments });
}

/** the whole gang sheet, 1:1 — the sheet edge is the trim */
export function gangToPdf(g: GangLayout, o: PdfOpts = {}): Uint8Array<ArrayBuffer> {
  return sheetToPdf({ ...o, w: g.sheet.w, h: g.sheet.h, lines: gangLines(g) });
}
