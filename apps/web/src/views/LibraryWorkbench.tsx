import { isApproximate } from 'carton-core';
import { ArrowLeft, ArrowRight, Box, Columns2, Grid2x2, Loader2, PackageOpen, Search, Square, Star } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ApproximateNote } from '@/components/ApproximateNote.tsx';
import { ArtworkPanel } from '@/components/ArtworkPanel.tsx';
import { BoardPicker } from '@/components/BoardPicker.tsx';
import { DielineThumb } from '@/components/DielineThumb.tsx';
import { DielineView } from '@/components/DielineView.tsx';
import { Segmented } from '@/components/Segmented.tsx';

const Carton3D = lazy(() => import('@/components/Carton3D.tsx').then((m) => ({ default: m.Carton3D })));
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { defaultBoardSel, useBoardSel, withMaterial } from '@/lib/board.ts';
import { api, type AuthUser, type SavedDielineRow, type TemplateRow } from '@/lib/api.ts';
import { buildCatalog, type CatalogEntry, catalogSearch } from '@/lib/catalog.ts';
import { useArtwork } from '@/lib/artwork.ts';
import { dielineExports, slug } from '@/lib/download.ts';
import { useStoredList } from '@/lib/useStoredList.ts';

export function LibraryWorkbench({
  templates,
  dielines,
  dielinesLoading,
  onAddToGang,
  user,
  onCatalogChange,
  openId,
  onOpen,
}: {
  templates: TemplateRow[];
  dielines?: SavedDielineRow[];
  /** true while the (possibly slow, on a large library) saved-dielines fetch is in flight */
  dielinesLoading?: boolean;
  onAddToGang: (e: CatalogEntry, dims: Record<string, number>) => void;
  user: AuthUser;
  /** called after toggling a customer-visibility flag, so the parent's cached lists refresh */
  onCatalogChange?: () => void;
  /** catalog entry shown in Detail — lives in the URL hash (App) so refresh/Back keep it */
  openId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const catalog = useMemo(
    () => buildCatalog(templates, dielines ?? [], user.role !== 'customer'),
    [templates, dielines, user.role],
  );
  const categories = useMemo(
    () => [...new Set(catalog.map((e) => e.category))].sort(),
    [catalog],
  );
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);

  const [favs, setFavs] = useStoredList(`library:favs:${user.id}`);
  const [recent, setRecent] = useStoredList(`library:recent:${user.id}`);
  const toggleFav = (id: string) => setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [id, ...f]));
  // ids that no longer resolve (deleted design, withdrawn from customers) drop out here
  const listed = (ids: string[]) => ids.flatMap((id) => catalog.find((e) => e.id === id) ?? []);

  const results = useMemo(
    () =>
      cat === FAVS || cat === RECENT
        ? catalogSearch(listed(cat === FAVS ? favs : recent), q, null)
        : catalogSearch(catalog, q, cat),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, q, cat, favs, recent],
  );
  const open = catalog.find((e) => e.id === openId) ?? null;
  const openedId = open?.id;
  useEffect(() => {
    if (openedId) setRecent((r) => [openedId, ...r.filter((x) => x !== openedId)].slice(0, 12));
  }, [openedId, setRecent]);
  // build each preview once per catalog change, not on every keystroke in search
  const previews = useMemo(() => {
    const m = new Map<string, ReturnType<CatalogEntry['build']> | null>();
    for (const e of catalog) {
      try {
        m.set(e.id, e.build(e.defaultDims, { ...defaultBoardSel, caliper: 0.4 }));
      } catch {
        m.set(e.id, null);
      }
    }
    return m;
  }, [catalog]);

  if (open) {
    return (
      <Detail
        key={open.id}
        entry={open}
        onBack={() => onOpen(null)}
        favourite={favs.includes(open.id)}
        onToggleFavourite={() => toggleFav(open.id)}
        onAddToGang={onAddToGang}
        canCurate={user.role === 'internal' && (open.kind === 'template' || open.kind === 'exact')}
        onCatalogChange={onCatalogChange}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-col overflow-auto">
      <header className="bg-background border-b px-6 pt-6 pb-4">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Dieline library</h1>
              <p className="text-muted-foreground text-sm">
                Pick a structure, set L × W × D, preview in 2D and 3D, export or send to a gang job.
              </p>
            </div>
            <div className="relative w-full max-w-md">
              <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search styles, categories, tags…"
                className="bg-muted/50 h-10 rounded-full border-transparent pl-9 focus-visible:bg-background"
                aria-label="Search the library"
              />
            </div>
          </div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Categories">
            <Chip active={cat === null} onClick={() => setCat(null)} count={catalog.length}>
              All
            </Chip>
            <Chip active={cat === FAVS} onClick={() => setCat(cat === FAVS ? null : FAVS)} count={listed(favs).length}>
              <Star className="size-3.5" /> Favourites
            </Chip>
            <Chip active={cat === RECENT} onClick={() => setCat(cat === RECENT ? null : RECENT)} count={listed(recent).length}>
              Recent
            </Chip>
            {categories.map((c) => (
              <Chip key={c} active={cat === c} onClick={() => setCat(cat === c ? null : c)} count={catalog.filter((e) => e.category === c).length}>
                {c}
              </Chip>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1400px] p-6">
        <div className="text-muted-foreground mb-4 flex items-center gap-2 text-sm">
          {results.length} {results.length === 1 ? 'style' : 'styles'}
          {q && <> matching “{q}”</>}
          {dielinesLoading && (
            <span className="ml-auto flex items-center gap-1.5 text-xs">
              <Loader2 className="size-3.5 animate-spin" /> loading imported designs…
            </span>
          )}
        </div>
        {results.length === 0 ? (
          <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-xl border border-dashed py-16 text-sm">
            <PackageOpen className="size-8 opacity-60" />
            {cat === FAVS && !q
              ? 'No favourites yet — press the star on any design.'
              : cat === RECENT && !q
                ? 'Designs you open will show up here.'
                : 'No styles match. Try another word or clear the category.'}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4">
            {results.map((e) => {
              const d = previews.get(e.id) ?? null;
              const dims = e.vars.length ? e.vars.map((v) => e.defaultDims[v]).join(' × ') : d ? `${Math.round(d.bbox.w)} × ${Math.round(d.bbox.h)}` : '';
              const fav = favs.includes(e.id);
              return (
                <div key={e.id} className="group/card relative flex">
                <button
                  type="button"
                  aria-label={fav ? `Remove ${e.name} from favourites` : `Add ${e.name} to favourites`}
                  aria-pressed={fav}
                  onClick={() => toggleFav(e.id)}
                  className={`bg-background/95 focus-visible:ring-ring/50 absolute top-2 right-2 z-10 flex size-8 items-center justify-center rounded-full border shadow-sm outline-none transition focus-visible:ring-[3px] ${
                    fav ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100'
                  }`}
                >
                  <Star className={`size-4 ${fav ? 'fill-warning text-warning' : 'text-muted-foreground'}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onOpen(e.id)}
                  className="group bg-card w-full hover:border-primary/40 focus-visible:ring-ring/50 flex flex-col overflow-hidden rounded-xl border text-left transition duration-150 ease-out outline-none hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-[3px]"
                >
                  <div className="bg-muted/60 relative aspect-[4/3] overflow-hidden">
                    <DielineThumb dieline={d} className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)] transition-transform duration-200 group-hover:scale-[1.04]" />
                    <span className="bg-primary text-primary-foreground absolute right-2 bottom-2 flex translate-y-1 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium opacity-0 shadow-sm transition group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                      Customize <ArrowRight className="size-3" />
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 px-3 py-2.5">
                    <div className="truncate text-sm font-medium" title={e.name}>
                      {e.name}
                    </div>
                    <div className="text-muted-foreground flex items-center gap-1.5 text-xs whitespace-nowrap">
                      <span className="min-w-0 truncate">{e.kind === 'exact' ? 'Exact import' : e.category}</span>
                      {dims && <span className="shrink-0 tabular-nums">· {dims}</span>}
                      {e.kind !== 'builtin' && (
                        <Badge variant="outline" className="ml-auto h-4 shrink-0 px-1.5 text-[10px]">
                          {e.kind === 'exact' ? 'fixed' : 'custom'}
                        </Badge>
                      )}
                    </div>
                  </div>
                </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const FAVS = '@favourites';
const RECENT = '@recent';

function Chip({ active, onClick, count, children }: { active: boolean; onClick: () => void; count: number; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors ${
        active ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-muted text-foreground/80'
      }`}
    >
      {children}
      <span className={`text-xs tabular-nums ${active ? 'opacity-70' : 'text-muted-foreground'}`}>{count}</span>
    </button>
  );
}

function Detail({
  entry,
  onBack,
  onAddToGang,
  canCurate,
  onCatalogChange,
  favourite,
  onToggleFavourite,
}: {
  entry: CatalogEntry;
  favourite: boolean;
  onToggleFavourite: () => void;
  onBack: () => void;
  onAddToGang: (e: CatalogEntry, dims: Record<string, number>) => void;
  /** internal viewer, on a curatable (template/exact) entry — show the customer-visibility toggle */
  canCurate: boolean;
  onCatalogChange?: () => void;
}) {
  const [dims, setDims] = useState<Record<string, number>>({ ...entry.defaultDims });
  const corrugatedEntry = entry.category === 'Corrugated (FEFCO)';
  const [board, setBoard] = useBoardSel(
    corrugatedEntry ? 'library-corrugated' : 'library',
    corrugatedEntry ? withMaterial(defaultBoardSel, 'B') : { ...defaultBoardSel, caliper: 0.4 },
  );
  const [mode, setMode] = useState<'2d' | '3d' | 'split'>('split');
  const [visible, setVisible] = useState(!!entry.customerVisible);
  const [visBusy, setVisBusy] = useState(false);

  const toggleVisible = async (next: boolean) => {
    setVisBusy(true);
    try {
      if (entry.kind === 'template' && entry.templateId) await api.setVisibility(entry.templateId, next);
      else if (entry.kind === 'exact') await api.dielines.setVisibility(entry.id.slice(2), next);
      setVisible(next);
      onCatalogChange?.();
    } finally {
      setVisBusy(false);
    }
  };

  const { dieline, error } = useMemo(() => {
    try {
      return { dieline: entry.build(dims, board), error: null as string | null };
    } catch (e) {
      return { dieline: null, error: (e as Error).message };
    }
  }, [entry, dims, board]);

  const base = `${slug(entry.name)}_${entry.vars.map((v) => dims[v]).join('x')}`;
  const [art, setArt] = useArtwork(entry.id);

  const loading3d = <div className="text-muted-foreground flex h-full items-center justify-center text-sm">loading 3D…</div>;

  return (
    <div className="grid min-h-0 grid-cols-[1fr_340px]">
      <div className="relative flex min-h-0 flex-col">
        <div className="bg-background flex h-14 shrink-0 items-center gap-3 border-b px-4">
          <Button size="sm" variant="ghost" onClick={onBack} className="-ml-2">
            <ArrowLeft /> Library
          </Button>
          <div className="bg-border h-5 w-px" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{entry.name}</div>
          </div>
          <Segmented
            className="ml-auto"
            value={mode}
            onChange={setMode}
            options={[
              { value: '2d', label: 'Dieline', icon: <Square /> },
              { value: '3d', label: '3D', icon: <Box /> },
              { value: 'split', label: 'Split', icon: <Columns2 /> },
            ]}
          />
        </div>
        <div className={`grid min-h-0 flex-1 ${mode === 'split' && dieline ? 'grid-cols-2 divide-x' : ''}`}>
          {!dieline ? (
            <div className="text-destructive flex h-full items-center justify-center p-6 text-sm">{error}</div>
          ) : (
            <>
              {mode !== '3d' && <DielineView dieline={dieline} artwork={art} />}
              {mode !== '2d' && (
                <Suspense fallback={loading3d}>
                  <Carton3D dieline={dieline} artwork={art} />
                </Suspense>
              )}
            </>
          )}
        </div>
      </div>

      <aside className="panel bg-background flex min-h-0 flex-col overflow-auto border-l">
        <div className="border-b p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="label-caps">{entry.category}</div>
            <Button size="icon" variant="ghost" className="size-7" aria-pressed={favourite} title={favourite ? 'Remove from favourites' : 'Add to favourites'} onClick={onToggleFavourite}>
              <Star className={favourite ? 'fill-warning text-warning' : ''} />
            </Button>
          </div>
          <h2 className="mt-1 text-base leading-snug font-semibold">{entry.name}</h2>
          {entry.kind !== 'builtin' && (
            <Badge variant="outline" className="mt-2">
              {entry.kind === 'exact' ? 'exact import · fixed size' : 'custom template'}
            </Badge>
          )}
        </div>

        <section className="flex flex-col gap-3 border-b p-4">
          <div className="label-caps">Dimensions</div>
          {entry.vars.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {entry.vars.map((v) => (
                <label key={v} className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs font-medium">{v}</span>
                  <div className="relative">
                    <Input
                      type="number"
                      min={1}
                      value={dims[v] ?? 0}
                      onChange={(e) => setDims((p) => ({ ...p, [v]: Number(e.target.value) }))}
                      className="pr-8 text-right tabular-nums"
                    />
                    <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[11px]">mm</span>
                  </div>
                </label>
              ))}
            </div>
          )}
          {entry.kind === 'exact' ? (
            <p className="text-muted-foreground text-xs">Fixed size, traced exactly from the source file — no dimensions to adjust.</p>
          ) : (
            <BoardPicker value={board} onChange={setBoard} />
          )}
        </section>

        {dieline && (
          <section className="grid grid-cols-2 gap-2 border-b p-4">
            <Tile k="Blank" v={`${dieline.meta.blankWidth} × ${dieline.meta.blankHeight}`} unit="mm" />
            <Tile k="Glue flap" v={String(dieline.meta.glueFlapWidth)} unit="mm" />
          </section>
        )}

        {dieline && (
          <section className="flex flex-col gap-2 border-b p-4">
            <div className="label-caps">Artwork</div>
            <ArtworkPanel art={art} onChange={setArt} blank={dieline.bbox} />
          </section>
        )}

        {dieline && isApproximate(dieline) && (
          <section className="border-b p-4">
            <ApproximateNote />
          </section>
        )}

        {canCurate && (
          <section className="border-b p-4">
            <label className="flex items-center justify-between gap-2 text-sm">
              <span>
                Visible to customers
                <span className="text-muted-foreground block text-xs">Shows in the customer portal library</span>
              </span>
              <input
                type="checkbox"
                checked={visible}
                disabled={visBusy}
                onChange={(e) => toggleVisible(e.target.checked)}
                className="accent-primary size-4"
              />
            </label>
          </section>
        )}

        <section className="mt-auto flex flex-col gap-2 border-t p-4">
          <Button disabled={!dieline} onClick={() => dieline && onAddToGang(entry, dims)}>
            <Grid2x2 /> Add to Gang job
          </Button>
          <div className="grid grid-cols-4 gap-1.5">
            {dieline &&
              dielineExports(dieline, base, art).map((x) => (
                <Button key={x.label} size="sm" variant="outline" title={x.title} onClick={x.run}>
                  {x.label}
                </Button>
              ))}
          </div>
          {error && <p className="text-destructive text-xs">{error}</p>}
        </section>
      </aside>
    </div>
  );
}

function Tile({ k, v, unit }: { k: string; v: string; unit?: string }) {
  return (
    <div className="bg-muted/50 rounded-lg px-3 py-2">
      <div className="text-muted-foreground text-[11px]">{k}</div>
      <div className="text-sm font-semibold tabular-nums">
        {v}
        {unit && <span className="text-muted-foreground ml-1 text-xs font-normal">{unit}</span>}
      </div>
    </div>
  );
}
