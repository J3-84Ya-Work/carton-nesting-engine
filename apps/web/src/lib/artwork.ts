import { jpegInfo, type PdfImage } from 'dieline-io';
import { useCallback, useSyncExternalStore } from 'react';

/** one picture placed on a blank: centre and width in blank mm (height follows the picture), clockwise turn */
export interface Artwork {
  name: string;
  file: File;
  url: string;
  img: HTMLImageElement;
  /** intrinsic pixel size */
  px: { w: number; h: number };
  vector: boolean;
  cx: number;
  cy: number;
  w: number;
  rot: number;
}

/** ink past the cut, mm */
export const BLEED = 3;

export const artHeight = (a: Pick<Artwork, 'w' | 'px'>) => (a.w * a.px.h) / a.px.w;

/** centre on the blank and scale to cover it (plus bleed) or to sit wholly inside it, keeping the current turn */
export function fitArtwork<T extends Pick<Artwork, 'px' | 'rot'>>(a: T, blank: { w: number; h: number }, mode: 'cover' | 'contain') {
  const quarter = Math.abs(a.rot % 180) === 90;
  const aw = quarter ? a.px.h : a.px.w;
  const ah = quarter ? a.px.w : a.px.h;
  const pad = mode === 'cover' ? 2 * BLEED : 0;
  const k = (mode === 'cover' ? Math.max : Math.min)((blank.w + pad) / aw, (blank.h + pad) / ah);
  return { ...a, cx: blank.w / 2, cy: blank.h / 2, w: a.px.w * k };
}

/** effective print resolution; null for vector art, which has none */
export const artDpi = (a: Artwork) => (a.vector ? null : Math.round(a.px.w / (a.w / 25.4)));

export async function loadArtwork(file: File, blank: { w: number; h: number }): Promise<Artwork> {
  if (!/^image\/(png|jpe?g|webp|svg\+xml)$/.test(file.type)) throw new Error('Use a PNG, JPG, WebP or SVG picture.');
  if (file.size > 40 * 1024 * 1024) throw new Error('Picture is over 40 MB.');
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('The browser could not read that picture.');
  }
  const px = { w: img.naturalWidth || 1000, h: img.naturalHeight || 1000 };
  return fitArtwork(
    { name: file.name, file, url, img, px, vector: file.type === 'image/svg+xml', cx: 0, cy: 0, w: 0, rot: 0 },
    blank,
    'cover',
  );
}

/** SVG markup that draws the artwork under the die lines, clipped to blank + bleed */
export function artworkSvg(a: Artwork, blank: { w: number; h: number }): string {
  const h = artHeight(a);
  return (
    `<clipPath id="art-clip"><rect x="${-BLEED}" y="${-BLEED}" width="${blank.w + 2 * BLEED}" height="${blank.h + 2 * BLEED}"/></clipPath>` +
    `<g clip-path="url(#art-clip)"><image href="${a.url}" x="${-a.w / 2}" y="${-h / 2}" width="${a.w}" height="${h}" ` +
    `preserveAspectRatio="none" transform="translate(${a.cx} ${a.cy}) rotate(${a.rot})"/></g>`
  );
}

/**
 * The placed artwork as a PDF image. A plain JPEG goes in byte-for-byte (so CMYK stays CMYK);
 * anything else is flattened on white to JPEG by the browser, which is RGB.
 */
export async function artworkToPdf(a: Artwork): Promise<PdfImage> {
  const place = { cx: a.cx, cy: a.cy, w: a.w, h: artHeight(a), rot: a.rot };
  if (a.file.type === 'image/jpeg') {
    const bytes = new Uint8Array(await a.file.arrayBuffer());
    // an EXIF block may carry a rotation the PDF would ignore — re-encode those (CMYK files keep their bytes)
    const exif = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)).includes('Exif\0');
    if (!exif || jpegInfo(bytes).components === 4) return { ...place, jpeg: bytes };
  }
  // vector art is rasterised at 300 dpi of its placed size
  const wanted = a.vector ? Math.max(a.px.w, (a.w / 25.4) * 300) : a.px.w;
  const k = Math.min(wanted / a.px.w, 10000 / Math.max(a.px.w, a.px.h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(a.px.w * k));
  c.height = Math.max(1, Math.round(a.px.h * k));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(a.img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.95));
  if (!blob) throw new Error('Could not prepare the artwork — it may be too large.');
  return { ...place, jpeg: new Uint8Array(await blob.arrayBuffer()) };
}

// kept for the session, per design, so switching views doesn't drop it.
// ponytail: memory only — a reload forgets it; persist (IndexedDB or server) when artwork must travel with a job
const store = new Map<string, Artwork>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useArtwork(key: string): [Artwork | null, (a: Artwork | null) => void] {
  const art = useSyncExternalStore(subscribe, () => store.get(key) ?? null);
  const set = useCallback(
    (a: Artwork | null) => {
      const old = store.get(key);
      if (old && old.url !== a?.url) URL.revokeObjectURL(old.url);
      if (a) store.set(key, a);
      else store.delete(key);
      for (const fn of listeners) fn();
    },
    [key],
  );
  return [art, set];
}
