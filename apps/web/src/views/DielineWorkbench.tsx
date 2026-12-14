import { BUILTIN_CATALOG, type BuildInput, type Dieline, DIM_COLOR, FLUTE_PITCH, boxDims, buildDieline, buildFromTemplate, isApproximate } from 'carton-core';
import { importDxfExact, importPdfExact, importSvgExact } from 'dieline-io';
import { AlertTriangle, Box, Check, Columns2, Grid2x2, Layers, Loader2, RotateCcw, Square, Upload } from 'lucide-react';
import { blankFootprint, checkCorrugatorSheet, fitCorrugatorSheet, type InterlockResult, imposeInterlock, totalWastePct } from 'nesting';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ApproximateNote } from '@/components/ApproximateNote.tsx';
import { ArtworkPanel } from '@/components/ArtworkPanel.tsx';
import { BoardPicker } from '@/components/BoardPicker.tsx';
import { CompareCanvas, CompareControls, type CompareState, compareSels, CompareTable } from '@/components/BoardCompare.tsx';
import { CorrugatedRules, type SlottedRules } from '@/components/CorrugatedRules.tsx';
import { CorrugatorPanel, useCorrugatorRules } from '@/components/CorrugatorPanel.tsx';
import { DielineView } from '@/components/DielineView.tsx';
import { ImposeSheetView } from '@/components/ImposeSheetView.tsx';
import { SearchSelect } from '@/components/SearchSelect.tsx';
import { Segmented } from '@/components/Segmented.tsx';
import { Button } from '@/components/ui/button.tsx';

const Carton3D = lazy(() => import('@/components/Carton3D.tsx').then((m) => ({ default: m.Carton3D })));
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import { useArtwork } from '@/lib/artwork.ts';
import { CODED_STYLES, CORRUGATED_STYLES, codedStyle, isManufactureSel } from '@/lib/catalog.ts';
import { loadPdfJs } from '@/lib/pdfjs.ts';
import { type BoardSel, defaultBoardSel, toBoard, toOpts, useBoardSel, withMaterial } from '@/lib/board.ts';
import { api, type ErpMachineRow, type ErpSheetRow, type SheetRow, type TemplateRow } from '@/lib/api.ts';
import { machinesForSheet, pressFromErpMachine } from '@/lib/erpFit.ts';

/** an exact/verbatim imported dieline, in flight between a file upload (or a
 * "use exact trace instead" handoff from Template Builder) and this view */
export interface ExactSeed {
  dieline: Dieline;
  warnings: string[];
  name: string;
}

/** one file's outcome in a bulk import — the verification ledger so "50 files
 * uploaded" turns into "50 confirmed ready, 2 flagged" instead of a guess */
interface BatchRow {
  id: string;
  name: string;
  status: 'pending' | 'saved' | 'error';
  warnings: string[];
  error?: string;
  item?: ExactSeed;
  file?: File;
}

/** catches the two ways a "successful" parse can still be junk: nothing on
 * any cut/crease layer, or a degenerate zero-size result — either means the
 * file isn't actually ready to use even though parsing itself didn't throw */
function verifyDieline(d: Dieline): string | null {
  if (d.segments.length === 0) return 'no cut/crease lines found on any recognized layer';
  if (!(d.bbox.w > 0 && d.bbox.h > 0)) return 'zero-size bounding box — geometry looks degenerate';
  return null;
}

export function DielineWorkbench({
  templates,
  sheets,
  erpSheets,
  erpMachines,
  seed,
  onSeedUsed,
  onLibraryChange,
}: {
  templates: TemplateRow[];
  /** for the Imposition tab's "how many fit on a sheet" calc — the same box
   * built/imported here, no separate carton picker */
  sheets: SheetRow[];
  /** live paper stock from the ERP, offered alongside the locally-saved sheets */
  erpSheets?: ErpSheetRow[];
  /** live machine masters from the ERP, for the "does this paper run on this machine" hint */
  erpMachines?: ErpMachineRow[];
  /** an exact dieline handed off from another view (e.g. Template Builder's "use exact trace instead") */
  seed?: ExactSeed | null;
  onSeedUsed?: () => void;
  /** called after a successful save-to-library, so callers can refresh their saved-dielines list */
  onLibraryChange?: () => void;
}) {
  const [sel, setSel] = useState('RTE');
  const [L, setL] = useState(100);
  const [W, setW] = useState(40);
  const [D, setD] = useState(150);
  const [board, setBoard] = useBoardSel('dieline', defaultBoardSel);
  const [thumbNotch, setThumbNotch] = useState(true);
  const [hangHole, setHangHole] = useState<'none' | 'round' | 'euro'>('none');
  const [mode, setMode] = useState<'2d' | '3d' | 'split' | 'impose' | 'compare'>('2d');
  const [cmp, setCmp] = useState<CompareState>({});
  const [rules, setRules] = useState<SlottedRules>({});
  const [imported, setImported] = useState<ExactSeed | null>(null);
  const [batch, setBatch] = useState<BatchRow[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Imposition tab — "how many of THIS box fit on a press sheet", reusing
  // whatever dieline is already built/imported above instead of asking you
  // to pick the carton a second time (that duplicate picker is what used to
  // live in the separate top-level Imposition tab)
  const [imposeQty, setImposeQty] = useState(10000);
  const [imposeSheetId, setImposeSheetId] = useState('');
  const [imposePressKey, setImposePressKey] = useState('');
  const [imposeGripper, setImposeGripper] = useState(10);
  const [imposeGrain, setImposeGrain] = useState<'sheet' | 'w' | 'h'>('sheet');
  // corrugated stock is cut to order, so a typed-in sheet beats picking from the paper list
  const [customSheet, setCustomSheet] = useState<{ w?: number; h?: number }>({});
  const [cor, setCor] = useCorrugatorRules();
  const [imposeKnifeGap, setImposeKnifeGap] = useState(8);
  const [imposeAllowRotate, setImposeAllowRotate] = useState(true);

  /** parses a raw file (or reuses an already-parsed seed), verifies it's really
   * usable, and saves it — every outcome (good or bad) is reported back as a
   * row rather than assumed, so a bulk drop can't silently swallow a bad file */
  const processFile = async (file: File): Promise<BatchRow> => {
    const name = file.name.replace(/\.(dxf|svg|pdf)$/i, '');
    const isPdf = /\.pdf$/i.test(file.name);
    let text = '';
    try {
      if (!isPdf) text = await file.text();
    } catch (e) {
      return { id: crypto.randomUUID(), name, status: 'error', warnings: [], error: `couldn't read file: ${(e as Error).message}`, file };
    }
    let dieline: Dieline;
    let warnings: string[];
    try {
      const isDxf = /\.dxf$/i.test(file.name) || /^\s*0\s*[\r\n]+\s*SECTION/.test(text);
      ({ dieline, warnings } = isPdf
        ? await importPdfExact(new Uint8Array(await file.arrayBuffer()), name, await loadPdfJs())
        : isDxf
          ? importDxfExact(text, name)
          : importSvgExact(text, name));
    } catch (e) {
      return { id: crypto.randomUUID(), name, status: 'error', warnings: [], error: `parse failed: ${(e as Error).message}`, file };
    }
    return processParsed(name, dieline, warnings, file);
  };

  const processParsed = async (name: string, dieline: Dieline, warnings: string[], file?: File): Promise<BatchRow> => {
    const id = crypto.randomUUID();
    const problem = verifyDieline(dieline);
    if (problem) return { id, name, status: 'error', warnings, error: problem, item: { dieline, warnings, name }, file };
    try {
      await api.dielines.create(name, { dieline, warnings });
      return { id, name, status: 'saved', warnings, item: { dieline, warnings, name }, file };
    } catch (e) {
      return { id, name, status: 'error', warnings, error: `save failed: ${(e as Error).message}`, item: { dieline, warnings, name }, file };
    }
  };

  useEffect(() => {
    if (!seed) return;
    setImported(seed);
    setSel('exact');
    (async () => {
      const row = await processParsed(seed.name, seed.dieline, seed.warnings);
      setBatch((b) => [row, ...b]);
      if (row.status === 'saved') onLibraryChange?.();
    })();
    onSeedUsed?.();
    // onSeedUsed is a stable callback from the parent's perspective per seed; re-running this
    // on its identity change (rather than only `seed`) would drop the seed before it's consumed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const importFiles = async (fileList: ArrayLike<File>) => {
    const files = Array.from(fileList);
    // show every file as pending immediately — feedback for the whole batch
    // doesn't wait on the slowest one
    const pending: BatchRow[] = files.map((f) => ({
      id: crypto.randomUUID(),
      name: f.name.replace(/\.(dxf|svg|pdf)$/i, ''),
      status: 'pending',
      warnings: [],
      file: f,
    }));
    setBatch((b) => [...pending, ...b]);

    await Promise.all(
      files.map(async (file, i) => {
        const placeholderId = pending[i]!.id;
        const result = await processFile(file);
        setBatch((b) => b.map((r) => (r.id === placeholderId ? result : r)));
      }),
    );
    onLibraryChange?.();
  };

  const retryRow = async (row: BatchRow) => {
    if (!row.file) return;
    setBatch((b) => b.map((r) => (r.id === row.id ? { ...r, status: 'pending' } : r)));
    const result = await processFile(row.file);
    setBatch((b) => b.map((r) => (r.id === row.id ? result : r)));
    if (result.status === 'saved') onLibraryChange?.();
  };

  const preview = (row: BatchRow) => {
    if (!row.item) return;
    setImported(row.item);
    setSel('exact');
  };

  // picking a slotted (corrugated) style on paperboard flips to B flute — paperboard caliper makes no sense there
  useEffect(() => {
    if (CORRUGATED_STYLES.includes(sel)) setBoard((b) => (b.material === 'paperboard' ? withMaterial(b, 'B') : b));
  }, [sel]);

  /** the current style at the current size on board `b` (the Compare tab builds it on two boards) */
  const build = (b: BoardSel): Dieline => {
    const product = { L, W, D };
    if (sel.startsWith('tpl:')) {
      const row = templates.find((t) => t.id === sel.slice(4));
      if (!row) throw new Error('template not found');
      return buildFromTemplate(row.spec, { product, board: toBoard(b), dimBasis: b.basis, opts: toOpts(b) });
    }
    const coded = codedStyle(sel);
    const input: BuildInput = {
      style: coded.style,
      product,
      board: toBoard(b),
      dimBasis: b.basis,
      opts: { ...coded.opts, thumbNotch, hangHole: hangHole === 'none' ? null : hangHole, ...toOpts(b), ...(sel === 'RSC-ref' ? rules : {}) },
    };
    return buildDieline(input);
  };

  const { dieline, error } = useMemo(() => {
    try {
      if (sel === 'exact') {
        if (!imported) throw new Error('no file imported yet');
        return { dieline: imported.dieline, error: null as string | null };
      }
      return { dieline: build(board), error: null as string | null };
    } catch (e) {
      return { dieline: null, error: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, L, W, D, board, thumbNotch, hangHole, templates, imported, rules]);

  // Compare tab: the same box on normal paperboard and on corrugated
  const compare = useMemo((): { error: string } | { normal: Dieline; corr: Dieline } | null => {
    if (mode !== 'compare') return null;
    if (sel === 'exact') return { error: 'Compare needs a resizable style — an exact import has a fixed size and board.' };
    try {
      const { normal, corr } = compareSels(board, cmp);
      return { normal: build(normal), corr: build(corr) };
    } catch (e) {
      return { error: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, sel, L, W, D, board, cmp, thumbNotch, hangHole, templates, rules]);

  const bd = dieline ? boxDims(dieline) : null;
  const [art, setArt] = useArtwork(`dieline:${sel === 'exact' ? `exact:${imported?.name}` : sel}`);
  const isTemplate = sel.startsWith('tpl:') || sel === 'exact';

  const corrugated = dieline?.board.material === 'corrugated';
  const allSheets = useMemo(
    () => [
      ...(corrugated && dieline
        ? [{ id: 'custom', name: 'Custom sheet', grain: 'h' as const, ...fitCorrugatorSheet({ w: Math.ceil(dieline.bbox.w + 40), h: Math.ceil(dieline.bbox.h + 40), grain: 'h' }, cor), ...customSheet }]
        : []),
      ...sheets,
      ...(erpSheets ?? []),
    ],
    [sheets, erpSheets, corrugated, customSheet, dieline, cor],
  );
  const imposeSheet = allSheets.find((s) => s.id === imposeSheetId) ?? allSheets[0];
  const fitMachines = useMemo(() => machinesForSheet(imposeSheet, erpMachines ?? []), [imposeSheet, erpMachines]);
  const imposeMachine = erpMachines?.find((m) => m.id === imposePressKey);
  const imposePress = imposeMachine
    ? { ...pressFromErpMachine(imposeMachine), gripper: imposeGripper }
    : { name: 'No machine selected', process: 'offset' as const, gripper: imposeGripper, sideLay: 5 };
  const selectImposeMachine = (id: string) => {
    setImposePressKey(id);
    const m = erpMachines?.find((x) => x.id === id);
    if (m) setImposeGripper(pressFromErpMachine(m).gripper);
  };
  const { impose, imposeError } = useMemo(() => {
    if (!dieline) return { impose: null, imposeError: error };
    if (!imposeSheet) return { impose: null, imposeError: 'Add a sheet in the Masters tab first.' };
    try {
      const grain = imposeGrain === 'sheet' ? imposeSheet.grain : imposeGrain;
      const r = imposeInterlock(
        dieline,
        { name: imposeSheet.name, w: imposeSheet.w, h: imposeSheet.h, grain },
        imposePress,
        { knifeGap: imposeKnifeGap, allowRotate: imposeAllowRotate },
      );
      return { impose: r as InterlockResult, imposeError: null as string | null };
    } catch (e) {
      return { impose: null, imposeError: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dieline, error, imposeSheet, imposePress, imposeGrain, imposeKnifeGap, imposeAllowRotate]);
  const imposeGain = impose ? impose.ups - impose.baselineUps : 0;
  // the flute direction in force for this layout (sheet's own unless overridden) decides which size is across the web
  const flutes = imposeSheet ? (imposeGrain === 'sheet' ? imposeSheet.grain : imposeGrain) : 'h';
  const corCheck = useMemo(
    () => (corrugated && imposeSheet ? checkCorrugatorSheet({ w: imposeSheet.w, h: imposeSheet.h, grain: flutes }, cor) : null),
    [corrugated, imposeSheet, flutes, cor],
  );
  // the layout's own extent plus the side-lay on the far edges: the smallest sheet that still holds every up
  const minSheet = useMemo(() => {
    if (!impose) return null;
    // `impose.blank` is already the oriented blank, so every up takes the same w × h
    const w = Math.max(...impose.placements.map((p) => p.x)) + impose.blank.w + imposePress.sideLay;
    const h = Math.max(...impose.placements.map((p) => p.y)) + impose.blank.h + imposePress.sideLay;
    // stepped up to a width the corrugator can actually order
    return fitCorrugatorSheet({ w: Math.ceil(w), h: Math.ceil(h), grain: flutes }, cor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [impose, imposePress.sideLay, flutes, cor]);

  return (
    <div
      className="relative grid min-h-0 grid-cols-[1fr_340px]"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const ok = Array.from(e.dataTransfer.files).filter((f) => /\.(dxf|svg|pdf)$/i.test(f.name));
        if (ok.length) importFiles(ok);
      }}
    >
      {dragOver && (
        <div className="border-primary bg-primary/5 text-primary pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-sm font-medium backdrop-blur-[1px]">
          <Upload className="size-6" />
          Drop DXF, SVG or PDF files to import them exactly
        </div>
      )}
      <aside className="panel bg-background order-2 flex min-h-0 flex-col overflow-auto border-l">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Style</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Select
              value={sel}
              onValueChange={(v) => {
                setSel(v);
                // a reference style opens at the size its export was drawn at: its lock details need room
                const ref = isManufactureSel(v) ? BUILTIN_CATALOG.find((e) => e.id === v) : undefined;
                if (ref) {
                  setL(ref.defaultDims.L);
                  setW(ref.defaultDims.W);
                  setD(ref.defaultDims.D);
                }
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {CODED_STYLES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {templates.length > 0 && (
                  <SelectGroup>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={`tpl:${t.id}`}>
                        {t.name} (custom)
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {imported && (
                  <SelectGroup>
                    <SelectItem value="exact">{imported.name} (exact import)</SelectItem>
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload /> Import DXF / SVG / PDF
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".svg,image/svg+xml,.dxf,image/vnd.dxf,.pdf,application/pdf"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) importFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {sel === 'exact' && imported && (
              <p className="text-muted-foreground text-xs">
                Traced verbatim from the file — every cut/crease line kept, not fitted to a resizable template. Fixed size; the 3D fold is worked out from the lines.
              </p>
            )}
          </CardContent>
        </Card>

        {batch.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">
                Import batch — {batch.filter((r) => r.status === 'saved').length}/{batch.length} confirmed ready to use
              </CardTitle>
            </CardHeader>
            <CardContent className="flex max-h-64 flex-col gap-1.5 overflow-auto">
              {batch.map((row) => (
                <div key={row.id} className="flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-xs">
                  <div className="flex items-center gap-1.5">
                    {row.status === 'pending' && <Loader2 className="text-muted-foreground size-3.5 shrink-0 animate-spin" />}
                    {row.status === 'saved' && <Check className="size-3.5 shrink-0 text-green-600" />}
                    {row.status === 'error' && <AlertTriangle className="text-destructive size-3.5 shrink-0" />}
                    <button
                      type="button"
                      disabled={row.status !== 'saved'}
                      onClick={() => preview(row)}
                      className="truncate text-left font-medium disabled:cursor-default disabled:opacity-70"
                      title={row.name}
                    >
                      {row.name}
                    </button>
                    {row.status === 'error' && row.file && (
                      <Button size="sm" variant="ghost" className="ml-auto h-6 px-1.5" onClick={() => retryRow(row)}>
                        <RotateCcw className="size-3" /> Retry
                      </Button>
                    )}
                  </div>
                  {row.status === 'error' && <p className="text-destructive pl-5">{row.error}</p>}
                  {row.warnings.length > 0 && (
                    <p className="text-muted-foreground pl-5">{row.warnings.length} warning(s) — {row.warnings[0]}</p>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {/* an exact import has its own fixed size and board: editable-looking fields would only mislead */}
        {sel !== 'exact' && (
          <>
        <Card>
            <CardHeader>
              <CardTitle className="text-sm">Dimensions ({isManufactureSel(sel) ? 'manufacture' : board.basis})</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <NumRow id="L" label="Length (L)" value={L} set={setL} disabled={sel === 'exact'} />
              <NumRow id="W" label="Width (W)" value={W} set={setW} disabled={sel === 'exact'} />
              <NumRow id="D" label="Height (D)" value={D} set={setD} disabled={sel === 'exact'} />
            </CardContent>
          </Card>
  
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{mode === 'compare' ? 'Normal vs corrugated' : 'Board & options'}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {mode === 'compare' ? (
                <CompareControls board={board} state={cmp} onState={setCmp} onBoard={setBoard} />
              ) : (
                <BoardPicker
                  value={board}
                  onChange={setBoard}
                  disabled={sel === 'exact'}
                  manufacture={isManufactureSel(sel)}
                  fluteAxis={dieline ? blankFootprint(dieline).grainAxis : undefined}
                />
              )}
              <div className="flex items-center justify-between">
                <Label htmlFor="tn">Thumb notch</Label>
                <Switch id="tn" checked={thumbNotch} disabled={isTemplate} onCheckedChange={setThumbNotch} />
              </div>
              <div className="flex items-center justify-between">
                <Label>Hang hole</Label>
                <Select value={hangHole} onValueChange={(v) => setHangHole(v as 'none' | 'round' | 'euro')} disabled={isTemplate}>
                  <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">none</SelectItem>
                    <SelectItem value="round">round</SelectItem>
                    <SelectItem value="euro">euro slot</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {sel === 'RSC-ref' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Corrugated rules</CardTitle>
              </CardHeader>
              <CardContent>
                <CorrugatedRules rules={rules} onChange={setRules} />
              </CardContent>
            </Card>
          )}
          </>
        )}

        {mode === 'compare' && compare && 'normal' in compare && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">What the thickness changes</CardTitle>
            </CardHeader>
            <CardContent>
              <CompareTable normal={compare.normal} corr={compare.corr} />
              {isManufactureSel(sel) && (
                <p className="text-muted-foreground mt-2 text-[11px] leading-snug">
                  This style takes manufacture dimensions, so board thickness changes nothing in the flat blank. Pick a style without "reference" in its name (the plain Slotted RSC) to see the thickness effect.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {mode !== 'compare' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Blank</CardTitle>
          </CardHeader>
          <CardContent>
            {error ? (
              <p className="text-destructive text-sm">{error}</p>
            ) : (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <Stat k="Width" v={`${dieline!.meta.blankWidth} mm`} />
                <Stat k="Height" v={`${dieline!.meta.blankHeight} mm`} />
                {bd && (
                  <>
                    <dt className="font-medium" style={{ color: DIM_COLOR.inside }}>Inside</dt>
                    <dd className="text-right font-medium tabular-nums" style={{ color: DIM_COLOR.inside }}>
                      {bd.inside.L} × {bd.inside.W} × {bd.inside.D}
                    </dd>
                    <dt className="font-medium" style={{ color: DIM_COLOR.outside }}>Outside</dt>
                    <dd className="text-right font-medium tabular-nums" style={{ color: DIM_COLOR.outside }}>
                      {bd.outside.L} × {bd.outside.W} × {bd.outside.D}
                    </dd>
                  </>
                )}
                {dieline!.meta.thickness && (
                  <Stat k="Panel L × W" v={`${dieline!.meta.thickness.panel.L} × ${dieline!.meta.thickness.panel.W} mm`} />
                )}
                <Stat k="Glue flap" v={`${dieline!.meta.glueFlapWidth} mm`} />
                <Stat k="Tuck depth" v={`${dieline!.meta.tuckDepth} mm`} />
                <Stat k="Area (bbox)" v={`${(dieline!.meta.areaMm2 / 100).toFixed(1)} cm²`} />
                <Stat k="Segments" v={String(dieline!.segments.length)} />
              </dl>
            )}
            <Separator className="my-3" />
            <div className="text-muted-foreground flex gap-4 text-[11px]">
              <span className="flex items-center gap-1.5">
                <i className="h-0.5 w-3 bg-[#ff0000]" /> cut
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-0.5 w-3 bg-[#0000ff]" /> crease
              </span>
            </div>
          </CardContent>
        </Card>
        )}

        {dieline && mode !== 'impose' && mode !== 'compare' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Artwork</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ArtworkPanel art={art} onChange={setArt} blank={dieline.bbox} />
              {isApproximate(dieline) && <ApproximateNote />}
            </CardContent>
          </Card>
        )}

        {mode === 'impose' && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Sheet &amp; press</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <NumRow id="imp-qty" label="Quantity" step={100} value={imposeQty} set={setImposeQty} />
                <div className="flex items-center justify-between">
                  <Label>Sheet</Label>
                  <SearchSelect
                    className="w-44"
                    value={imposeSheet?.id ?? ''}
                    onChange={setImposeSheetId}
                    placeholder="none — check the ERP connection"
                    title="Sheet"
                    items={allSheets.map((s) => ({
                      id: s.id,
                      label: s.name,
                      sub: `${s.w}×${s.h}${'gsm' in s && s.gsm ? ` · ${s.gsm}gsm` : ''}`,
                    }))}
                  />
                </div>
                {imposeSheet?.id === 'custom' && (
                  <>
                    <NumRow id="imp-cw" label="Sheet width" value={imposeSheet.w} set={(w) => setCustomSheet((c) => ({ ...c, w }))} />
                    <NumRow id="imp-ch" label="Sheet height" value={imposeSheet.h} set={(h) => setCustomSheet((c) => ({ ...c, h }))} />
                  </>
                )}
                {erpMachines && erpMachines.length > 0 && imposeSheet && (
                  <p className="text-muted-foreground text-xs">
                    {fitMachines.length > 0 ? `Fits: ${fitMachines.join(', ')}` : 'Fits no known ERP machine — check size'}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <Label>Machine</Label>
                  <SearchSelect
                    className="w-44"
                    value={imposePressKey}
                    onChange={selectImposeMachine}
                    placeholder="none — check the ERP connection"
                    title="Machine"
                    items={(erpMachines ?? []).map((m) => ({
                      id: m.id,
                      label: m.name,
                      sub: m.maxLength && m.maxWidth ? `≤${m.maxLength}×${m.maxWidth}` : undefined,
                    }))}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label title={corrugated ? 'Which way the flutes run along the sheet' : undefined}>{corrugated ? 'Sheet flutes' : 'Grain'}</Label>
                  <Select value={imposeGrain} onValueChange={(v) => setImposeGrain(v as 'sheet' | 'w' | 'h')}>
                    <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sheet">from sheet ({imposeSheet ? (imposeSheet.grain === 'h' ? '↕' : '↔') : '—'})</SelectItem>
                      <SelectItem value="h">{corrugated ? 'run up–down ↕' : 'along height ↕'}</SelectItem>
                      <SelectItem value="w">{corrugated ? 'run across ↔' : 'along width ↔'}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <NumRow id="imp-gap" label="Knife gap" value={imposeKnifeGap} set={setImposeKnifeGap} />
                <div className="flex items-center justify-between">
                  <Label htmlFor="imp-rot">Allow 90° rotate</Label>
                  <Switch id="imp-rot" checked={imposeAllowRotate} onCheckedChange={setImposeAllowRotate} />
                </div>
              </CardContent>
            </Card>

            {corrugated && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Corrugator</CardTitle>
                </CardHeader>
                <CardContent>
                  <CorrugatorPanel
                    rules={cor}
                    onChange={setCor}
                    check={corCheck}
                    onSnap={
                      imposeSheet?.id === 'custom'
                        ? () => setCustomSheet(fitCorrugatorSheet({ w: imposeSheet.w, h: imposeSheet.h, grain: flutes }, cor))
                        : undefined
                    }
                  />
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Imposition result</CardTitle>
              </CardHeader>
              <CardContent>
                {imposeError || !impose ? (
                  <p className="text-destructive text-sm">{imposeError}</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums">
                    <Stat k="Ups" v={String(impose.ups)} />
                    <Stat k="vs plain grid" v={imposeGain > 0 ? `+${imposeGain}` : `${impose.baselineUps}`} />
                    <Stat k="Rows" v={String(impose.rows)} />
                    <Stat k="Row pitch" v={`${impose.rowPitch} mm`} />
                    <Stat k="Orientation" v={`${impose.orientation}°${impose.flipRows ? ' + flip' : ''}`} />
                    <Stat k="Stagger" v={impose.staggerFrac ? `${Math.round(impose.staggerFrac * 100)}%` : '—'} />
                    <Stat k={corrugated ? 'Flutes' : 'Grain'} v={impose.grainOk ? 'ok' : 'cross ⚠'} />
                    {corrugated && minSheet && <Stat k="Smallest sheet" v={`${minSheet.w} × ${minSheet.h} mm`} />}
                    <Stat k="Utilisation" v={`${impose.utilisationPct}%`} />
                    <Stat k="Waste" v={`${impose.wastePct}%`} />
                    {corCheck && (
                      <>
                        <Stat k="Web trim" v={`${corCheck.trimPct}% · ${corCheck.lanes} lane${corCheck.lanes > 1 ? 's' : ''}`} />
                        <Stat k="Total waste" v={`${totalWastePct(impose.wastePct, corCheck.trimPct)}%`} />
                      </>
                    )}
                    <Stat k="Sheets" v={impose.sheetsFor(imposeQty).toLocaleString()} />
                  </dl>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </aside>

      <div className="order-1 flex min-h-0 flex-col">
        <div className="bg-background flex h-14 shrink-0 items-center gap-3 border-b px-4">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">
              {sel === 'exact' ? imported?.name : (CODED_STYLES.find((b) => b.value === sel)?.label ?? templates.find((t) => `tpl:${t.id}` === sel)?.name ?? sel)}
            </div>
            <div className="text-muted-foreground text-xs tabular-nums">
              {mode === 'compare' ? 'same box, two boards' : dieline ? `blank ${dieline.meta.blankWidth} × ${dieline.meta.blankHeight} mm` : 'no dieline'}
              {sel !== 'exact' && ` · ${L} × ${W} × ${D} ${isManufactureSel(sel) ? 'manufacture' : board.basis}`}
            </div>
          </div>
          <Segmented
            className="ml-auto"
            value={mode}
            onChange={setMode}
            options={[
              { value: '2d', label: 'Dieline', icon: <Square /> },
              { value: '3d', label: '3D', icon: <Box /> },
              { value: 'split', label: 'Split', icon: <Columns2 /> },
              { value: 'impose', label: 'Imposition', icon: <Grid2x2 /> },
              { value: 'compare', label: 'Compare', icon: <Layers /> },
            ]}
          />
        </div>
        <div className={`grid min-h-0 flex-1 ${mode === 'split' && dieline ? 'grid-cols-2 divide-x' : ''}`}>
          {mode === 'compare' ? (
            compare && 'normal' in compare ? (
              <CompareCanvas normal={compare.normal} corr={compare.corr} />
            ) : (
              <div className="bg-canvas text-muted-foreground flex h-full items-center justify-center p-6 text-sm">{compare?.error}</div>
            )
          ) : mode === 'impose' ? (
            dieline && impose && imposeSheet ? (
              <ImposeSheetView
                dieline={dieline}
                placements={impose.placements}
                sheet={{ name: imposeSheet.name, w: imposeSheet.w, h: imposeSheet.h, grain: imposeSheet.grain }}
                press={imposePress}
                printable={impose.printable}
                flute={
                  corrugated && dieline.board.flute
                    ? {
                        sheetAxis: imposeGrain === 'sheet' ? imposeSheet.grain : imposeGrain,
                        blankAxis: blankFootprint(dieline).grainAxis,
                        pitch: Math.max(...FLUTE_PITCH[dieline.board.flute]),
                      }
                    : undefined
                }
                caption={`${imposeSheet.name} · ${imposeSheet.w}×${imposeSheet.h} · ${impose.ups} ups${imposeGain > 0 ? ` (+${imposeGain} vs grid)` : ''}`}
              />
            ) : (
              <div className="text-muted-foreground flex h-full items-center justify-center text-sm">{imposeError}</div>
            )
          ) : dieline ? (
            <>
              {mode !== '3d' && <DielineView dieline={dieline} artwork={art} />}
              {(mode === '3d' || mode === 'split') && (
                <Suspense fallback={<div className="bg-canvas text-muted-foreground flex h-full items-center justify-center text-sm">loading 3D…</div>}>
                  <Carton3D dieline={dieline} artwork={art} />
                </Suspense>
              )}
            </>
          ) : (
            <div className="bg-canvas text-destructive flex h-full items-center justify-center p-6 text-sm">{error}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function NumRow({
  id,
  label,
  value,
  set,
  step = 1,
  disabled = false,
}: {
  id: string;
  label: string;
  value: number;
  set: (n: number) => void;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative w-28">
        <Input
          id={id}
          type="number"
          min={0}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => set(Number(e.target.value))}
          className="pr-9 text-right tabular-nums"
        />
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">
          mm
        </span>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium tabular-nums">{v}</dd>
    </>
  );
}
