import { type Dieline, isApproximate, renderSvg } from 'carton-core';
import { dielineToPdf, toCf2, toDxf } from 'dieline-io';
import { type Artwork, artworkToPdf, BLEED } from './artwork.ts';

export const downloadText = (filename: string, text: string, mime: string) => downloadBytes(filename, text, mime);

export function downloadBytes(filename: string, data: BlobPart, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'carton';

/** ask before a die-making file leaves with stand-in lock geometry */
export const okToCut = (dielines: Dieline[]) =>
  !dielines.some(isApproximate) ||
  confirm('This design has APPROXIMATE lock / auto-bottom geometry. It is for preview and layout only.\n\nExport the die file anyway? Have the die maker check the locks.');

/** every single-dieline export, shared by the Library panel and the dieline toolbar */
export const dielineExports = (d: Dieline, base: string, artwork: Artwork | null = null) =>
  [
    { label: 'SVG', title: 'Download SVG (die lines only)', run: () => downloadText(`${base}.svg`, renderSvg(d, { showLabels: false }), 'image/svg+xml') },
    { label: 'DXF', title: 'DXF for the die-maker (layer per line type)', run: () => okToCut([d]) && downloadText(`${base}.dxf`, toDxf(d), 'image/vnd.dxf') },
    { label: 'CF2', title: 'CF2 for the die-maker — confirm rule-type codes with your die shop', run: () => okToCut([d]) && downloadText(`${base}.cf2`, toCf2(d, base), 'text/plain') },
    {
      label: 'PDF',
      title: `1:1 print PDF — ${BLEED} mm bleed, die lines as overprinting spot colours${artwork ? ', with artwork' : ''}`,
      run: async () => {
        if (!okToCut([d])) return;
        try {
          const images = artwork ? [await artworkToPdf(artwork)] : [];
          const size = d.product.D > 0 ? `${d.product.L} x ${d.product.W} x ${d.product.D} mm` : `blank ${d.bbox.w} x ${d.bbox.h} mm`;
          downloadBytes(`${base}.pdf`, dielineToPdf(d, { images, bleed: BLEED, jobText: `${base} · ${size} · 1:1` }), 'application/pdf');
        } catch (e) {
          alert((e as Error).message);
        }
      },
    },
  ] as const;
