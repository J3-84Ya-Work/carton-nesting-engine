import { ImagePlus, RotateCw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { type Artwork, artDpi, artHeight, fitArtwork, loadArtwork } from '@/lib/artwork.ts';

/** upload one picture and place it on the blank; it shows under the die lines, on the 3D box and in the PDF */
export function ArtworkPanel({ art, onChange, blank }: { art: Artwork | null; onChange: (a: Artwork | null) => void; blank: { w: number; h: number } }) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (f: File) => {
    setError(null);
    try {
      onChange(await loadArtwork(f, blank));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const field = (label: string, value: number, set: (v: number) => void, min?: number) => (
    <label className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <Input
        type="number"
        step="1"
        min={min}
        value={Math.round(value * 10) / 10}
        onChange={(e) => set(Number(e.target.value))}
        className="h-8 text-right tabular-nums"
      />
    </label>
  );
  const dpi = art ? artDpi(art) : null;

  return (
    <div
      className="flex flex-col gap-2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const f = e.dataTransfer.files[0];
        if (f) pick(f);
      }}
    >
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        aria-label="Artwork file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) pick(f);
          e.target.value = '';
        }}
      />
      <Button size="sm" variant="outline" onClick={() => file.current?.click()}>
        <ImagePlus /> {art ? 'Replace picture' : 'Add artwork'}
      </Button>
      {!art && <p className="text-muted-foreground text-xs">PNG, JPG, WebP or SVG. Shows on the dieline, the 3D box and the PDF.</p>}
      {art && (
        <>
          <div className="text-muted-foreground truncate text-xs" title={art.name}>
            {art.name}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {field('Centre X', art.cx, (cx) => onChange({ ...art, cx }))}
            {field('Centre Y', art.cy, (cy) => onChange({ ...art, cy }))}
            {field('Width', art.w, (w) => onChange({ ...art, w: Math.max(1, w) }), 1)}
          </div>
          <input
            type="range"
            aria-label="Artwork size"
            min={10}
            max={Math.round(Math.max(blank.w, blank.h) * 3)}
            value={art.w}
            onChange={(e) => onChange({ ...art, w: Number(e.target.value) })}
            className="accent-primary"
          />
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="flex-1" onClick={() => onChange(fitArtwork(art, blank, 'cover'))}>
              Cover
            </Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => onChange(fitArtwork(art, blank, 'contain'))}>
              Fit
            </Button>
            <Button size="icon" variant="outline" className="size-8" title="Turn 90°" onClick={() => onChange({ ...art, rot: (art.rot + 90) % 360 })}>
              <RotateCw />
            </Button>
            <Button size="icon" variant="outline" className="text-destructive size-8" title="Remove artwork" onClick={() => onChange(null)}>
              <Trash2 />
            </Button>
          </div>
          <p className={`text-xs ${dpi != null && dpi < 200 ? 'text-destructive' : 'text-muted-foreground'}`}>
            {Math.round(art.w)} × {Math.round(artHeight(art))} mm · {dpi == null ? 'vector' : `${dpi} dpi${dpi < 200 ? ' — low for print' : ''}`}
          </p>
        </>
      )}
      {error && <p className="text-destructive text-xs">{error}</p>}
    </div>
  );
}
