export { parseSvg, classify } from './svg-import.ts';
export type { SvgParseResult } from './svg-import.ts';
export { parseDxf } from './dxf-import.ts';
export type { DxfParseResult } from './dxf-import.ts';
export { toDxf, linesToDxf } from './dxf-export.ts';
export type { DxfOptions, DxfLine } from './dxf-export.ts';
export { gangToSvg, gangToDxf, gangToCf2 } from './gang-export.ts';
export { toCf2, linesToCf2, CF2_TYPE } from './cf2-export.ts';
export { dielineToPdf, gangToPdf, sheetToPdf, jpegInfo } from './pdf-export.ts';
export type { PdfImage, PdfInput, PdfOpts, PdfText } from './pdf-export.ts';
export { parsePdf } from './pdf-import.ts';
export type { PdfJs, PdfParseResult } from './pdf-import.ts';
export type { GangLayout, GangPlacement } from './gang-export.ts';

import { autoFoldModel, bboxOf, defaultOpts, fitTemplate, type Dieline, type FitResult, type ImportSeg } from 'carton-core';
import { parseDxf } from './dxf-import.ts';
import { parsePdf, type PdfJs } from './pdf-import.ts';
import { parseSvg } from './svg-import.ts';

/** SVG text -> parametric TemplateSpec draft (parse + fit in one call) */
export function importSvgAsTemplate(svgText: string): FitResult & { mmPerUnit: number } {
  const { segments, mmPerUnit, warnings } = parseSvg(svgText);
  const fit = fitTemplate(segments);
  return { ...fit, mmPerUnit, warnings: [...warnings, ...fit.warnings] };
}

/** DXF text (R12+ ASCII — Pacdora's "Dieline... without the design" export) -> parametric TemplateSpec draft */
export function importDxfAsTemplate(dxfText: string): FitResult & { mmPerUnit: number } {
  const { segments, warnings } = parseDxf(dxfText);
  const fit = fitTemplate(segments);
  return { ...fit, mmPerUnit: 1, warnings: [...warnings, ...fit.warnings] };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const IN_TO_MM = 25.4;

/** Pacdora (and most die-line libraries) name exports like
 * "..._12.4016×7.9528×2.4409_in" — the box's own real L×W×D, already in the
 * filename. When present, that's the true physical size; an exact import has
 * no other way to know it (the traced blank's own width/height is the flat
 * sheet size, not the assembled box). Two numbers (an envelope/pouch, L×W only)
 * or one (e.g. a sphere template's diameter) are left alone rather than guessed. */
function parseRealDimsFromName(name: string): { L: number; W: number; D: number } | null {
  const m = name.match(/([\d.]+)\s*[×x]\s*([\d.]+)\s*[×x]\s*([\d.]+)\s*_(in|mm)\b/i);
  if (!m) return null;
  const [, a, b, c, unit] = m;
  const k = unit!.toLowerCase() === 'in' ? IN_TO_MM : 1;
  const L = Number(a) * k;
  const W = Number(b) * k;
  const D = Number(c) * k;
  return Number.isFinite(L) && Number.isFinite(W) && Number.isFinite(D) && L > 0 && W > 0 && D > 0
    ? { L: r3(L), W: r3(W), D: r3(D) }
    : null;
}

/** every parsed segment, verbatim, wrapped as a fixed (non-resizable) Dieline — no
 * panel-fitting, no "disconnected segment" dropping, no chamfer simplification.
 * The only thing not carried over is the bleed/registration-guide layer, which
 * parseDxf already excludes as non-physical (keeping it re-corrupts the outline —
 * verified: 80 spurious lines on a real Pacdora export). Everything real stays,
 * including notches and curve chords that fitTemplate would smooth away. */
function toFixedDieline(segs: ImportSeg[], name: string): { dieline: Dieline; warnings: string[] } {
  const raw = segs.map((s) => ({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, type: s.kind }));
  const bb = bboxOf(raw);
  // every nesting/render/export consumer assumes a dieline's own drawing sits at
  // local [0,w] x [0,h] (bbox is a SIZE, no origin field) — a source SVG/DXF's
  // artwork can sit anywhere on its artboard, so without this every exact import
  // renders shifted by (minX,minY) relative to the slot the solver reserved for
  // it, which reads as neighboring copies overlapping even though the solver's
  // own non-overlapping math was correct
  const segments = raw.map((s) => ({ ...s, x1: r3(s.x1 - bb.minX), y1: r3(s.y1 - bb.minY), x2: r3(s.x2 - bb.minX), y2: r3(s.y2 - bb.minY) }));
  const w = r3(bb.maxX - bb.minX);
  const h = r3(bb.maxY - bb.minY);
  const realDims = parseRealDimsFromName(name);

  // best-effort 3D fold, reconstructed from the cut/crease geometry alone — see
  // autoFoldModel's own doc comment for how and why it can come back empty
  const auto = autoFoldModel(segments);

  const dieline: Dieline = {
    style: 'CUSTOM',
    product: realDims ?? { L: w, W: h, D: 0 },
    board: { caliper: 0.4 },
    opts: defaultOpts,
    segments,
    labels: [{ x: w / 2, y: -4, text: `${name} (exact import, fixed size)`, anchor: 'middle', size: 4 }],
    foldModel: auto?.foldModel,
    bbox: { w, h },
    // no formula tells us which way is grain for a verbatim trace (unlike a
    // coded/template style) — 'none' lets the nester rotate it freely once the
    // caller explicitly drops grain-lock, instead of a fabricated axis silently
    // vetoing that override (see nest.ts's `grainSwapsAt90` check)
    scoresAxis: 'none',
    meta: {
      blankWidth: w,
      blankHeight: h,
      areaMm2: r3(w * h),
      glueFlapWidth: 0,
      tuckDepth: 0,
      panels: [],
    },
  };
  return { dieline, warnings: auto?.warnings ?? [] };
}

/** DXF text -> an exact, fixed-size Dieline (every real cut/crease/perf line kept, not fitted to a resizable template) */
export function importDxfExact(dxfText: string, name = 'imported'): { dieline: Dieline; warnings: string[] } {
  const { segments, warnings } = parseDxf(dxfText);
  const fixed = toFixedDieline(segments, name);
  return { dieline: fixed.dieline, warnings: [...warnings, ...fixed.warnings] };
}

/** vector PDF -> an exact, fixed-size Dieline, same as importDxfExact. A size or board thickness
 * printed in the file wins over anything guessed from its name. */
export async function importPdfExact(data: Uint8Array, name: string, pdfjs: PdfJs): Promise<{ dieline: Dieline; warnings: string[] }> {
  const { segments, warnings, product, caliper } = await parsePdf(data, pdfjs);
  if (!segments.length) throw new Error(warnings.join('; ') || 'no dieline strokes found');
  const fixed = toFixedDieline(segments, name);
  const dieline: Dieline = {
    ...fixed.dieline,
    product: product ?? fixed.dieline.product,
    board: caliper ? { caliper } : fixed.dieline.board,
  };
  return { dieline, warnings: [...warnings, ...fixed.warnings] };
}

/** SVG text -> an exact, fixed-size Dieline, same as importDxfExact */
export function importSvgExact(svgText: string, name = 'imported'): { dieline: Dieline; warnings: string[] } {
  const { segments, warnings } = parseSvg(svgText);
  const fixed = toFixedDieline(segments, name);
  return { dieline: fixed.dieline, warnings: [...warnings, ...fixed.warnings] };
}

export { measure, segsOf, compare, implied } from './calibrate.ts';
export type { Measure, Row } from './calibrate.ts';
