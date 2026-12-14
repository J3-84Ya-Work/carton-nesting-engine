import { type FlapSpec, type ImportSeg, type TemplateSpec, buildFromTemplate, evalFormula } from 'carton-core';
import { importDxfAsTemplate, importDxfExact, importSvgAsTemplate, importSvgExact } from 'dieline-io';
import { ArrowDown, ArrowUp, Box, Check, Copy, Download, Loader2, Plus, Save, Sparkles, Square, Trash2, Upload } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { DielineView } from '@/components/DielineView.tsx';

const Carton3D = lazy(() => import('@/components/Carton3D.tsx').then((m) => ({ default: m.Carton3D })));
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.tsx';
import { api, type TemplateRow } from '@/lib/api.ts';
import { blankTemplate, emptyPanel, FLAP_KINDS } from '@/lib/blankTemplate.ts';
import { downloadText, slug } from '@/lib/download.ts';
import { imageForUpload } from '@/lib/imageUpload.ts';
import type { ExactSeed } from '@/views/DielineWorkbench.tsx';

export function TemplateBuilder({
  rows,
  onSaved,
  onUseExact,
}: {
  rows: TemplateRow[];
  onSaved: () => void;
  onUseExact?: (seed: ExactSeed) => void;
}) {
  const [spec, setSpec] = useState<TemplateSpec>(blankTemplate);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dims, setDims] = useState({ L: 100, W: 40, D: 150, caliper: 0.45 });
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // true once the current spec has real, user-made content worth persisting —
  // guards against auto-saving a still-blank "New layout" as a junk draft
  const [dirty, setDirty] = useState(false);
  const [importInfo, setImportInfo] = useState<
    { warnings: string[]; fitErrorMm: number | null; segments: ImportSeg[] } | null
  >(null);
  const [lastFile, setLastFile] = useState<{ name: string; text: string; isDxf: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pictureRef = useRef<HTMLInputElement>(null);
  const [drafting, setDrafting] = useState(false);
  const [aiNotes, setAiNotes] = useState<string | null>(null);

  const scope = useMemo<Record<string, number>>(
    () => ({ L: dims.L, W: dims.W, D: dims.D, caliper: dims.caliper, ...spec.consts }),
    [dims, spec.consts],
  );

  const mutate = (fn: (d: TemplateSpec) => void) => {
    const d = structuredClone(spec);
    fn(d);
    setSpec(d);
    setDirty(true);
  };

  const { dieline, error } = useMemo(() => {
    try {
      return {
        dieline: buildFromTemplate(spec, {
          product: { L: dims.L, W: dims.W, D: dims.D },
          board: { caliper: dims.caliper },
        }),
        error: null as string | null,
      };
    } catch (e) {
      return { dieline: null, error: (e as Error).message };
    }
  }, [spec, dims]);

  const loadRow = (r: TemplateRow) => {
    setSpec(r.spec);
    setEditingId(r.id);
    setSaveErr(null);
    setDirty(false);
  };
  const newTemplate = () => {
    setSpec(blankTemplate());
    setEditingId(null);
    setSaveErr(null);
    setDirty(false);
  };
  const cloneCurrent = () => {
    const d = structuredClone(spec);
    d.id = undefined;
    d.name = `${spec.name} copy`;
    setSpec(d);
    setEditingId(null);
    setDirty(true);
  };

  const save = async () => {
    setBusy(true);
    setSaveErr(null);
    try {
      const res = editingId
        ? await api.update(editingId, spec.name, spec)
        : await api.create(spec.name, spec);
      setEditingId(res.id);
      setSpec(res.spec);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      onSaved();
    } catch (e) {
      setSaveErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // auto-save: once the spec has real edits and builds cleanly, persist it a
  // beat after the user stops typing — a closed tab or crash mid-edit then
  // loses at most a second of work instead of the whole draft
  useEffect(() => {
    if (!dirty || error || busy) return;
    const t = setTimeout(save, 1200);
    return () => clearTimeout(t);
    // biome-ignore lint/correctness/useExhaustiveDependencies: save/error close over spec+editingId already; including them would just re-debounce on every render
  }, [spec, dirty]);

  const del = async () => {
    if (!editingId) return;
    setBusy(true);
    try {
      await api.remove(editingId);
      newTemplate();
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  const useExactInstead = () => {
    if (!lastFile || !onUseExact) return;
    const name = lastFile.name.replace(/\.(dxf|svg)$/i, '');
    const { dieline, warnings } = lastFile.isDxf ? importDxfExact(lastFile.text, name) : importSvgExact(lastFile.text, name);
    onUseExact({ dieline, warnings, name });
  };

  const draftFromPicture = async (file: File) => {
    setSaveErr(null);
    setImportInfo(null);
    setAiNotes(null);
    setDrafting(true);
    try {
      const { image, mediaType } = await imageForUpload(file);
      const draft = await api.draftFromImage(image, mediaType, file.name.replace(/\.\w+$/, ''));
      setSpec(draft.spec);
      setEditingId(null);
      setLastFile(null);
      // a draft waits for a person: no autosave until they edit it or press Save
      setDirty(false);
      if (draft.dims) setDims((p) => ({ ...p, ...draft.dims! }));
      setAiNotes(draft.notes || 'Check every panel and flap before using it.');
    } catch (e) {
      setSaveErr((e as Error).message);
    } finally {
      setDrafting(false);
    }
  };

  const importFile = async (file: File) => {
    setSaveErr(null);
    setImportInfo(null);
    setAiNotes(null);
    try {
      const text = await file.text();
      const isDxf = /\.dxf$/i.test(file.name) || /^\s*0\s*[\r\n]+\s*SECTION/.test(text);
      setLastFile({ name: file.name, text, isDxf });
      if (isDxf) {
        const fit = importDxfAsTemplate(text);
        fit.spec.id = undefined;
        fit.spec.name = file.name.replace(/\.dxf$/i, '');
        setSpec(fit.spec);
        setEditingId(null);
        setDims((p) => ({
          ...p,
          L: fit.sampleDims.L ?? p.L,
          W: fit.sampleDims.W ?? p.W,
          D: fit.sampleDims.D ?? p.D,
        }));
        setImportInfo({ warnings: fit.warnings, fitErrorMm: fit.fitErrorMm, segments: fit.sourceSegments });
      } else if (/\.svg$/i.test(file.name) || text.trimStart().startsWith('<')) {
        const fit = importSvgAsTemplate(text);
        fit.spec.id = undefined;
        fit.spec.name = file.name.replace(/\.svg$/i, '');
        setSpec(fit.spec);
        setEditingId(null);
        setDims((p) => ({
          ...p,
          L: fit.sampleDims.L ?? p.L,
          W: fit.sampleDims.W ?? p.W,
          D: fit.sampleDims.D ?? p.D,
        }));
        setImportInfo({ warnings: fit.warnings, fitErrorMm: fit.fitErrorMm, segments: fit.sourceSegments });
      } else {
        const parsed = JSON.parse(text) as TemplateSpec;
        buildFromTemplate(parsed, { product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.5 } });
        parsed.id = undefined;
        setSpec(parsed);
        setEditingId(null);
      }
    } catch (e) {
      setSaveErr(`import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="grid min-h-0 grid-cols-[240px_440px_1fr]">
      {/* saved templates */}
      <aside className="bg-background flex flex-col gap-2 overflow-auto border-r p-3">
        <Button size="sm" onClick={newTemplate}>
          <Plus /> New layout
        </Button>
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload /> Import SVG / DXF / JSON
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".svg,image/svg+xml,application/json,.json,.dxf,image/vnd.dxf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={drafting}
          title="Reads a screenshot or photo of a dieline. The picture is sent to Anthropic's API."
          onClick={() => pictureRef.current?.click()}
        >
          {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {drafting ? 'Reading picture…' : 'Draft from picture (AI)'}
        </Button>
        <input
          ref={pictureRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          aria-label="Dieline picture"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) draftFromPicture(f);
            e.target.value = '';
          }}
        />
        <div className="bg-border my-1 h-px" />
        {rows.length === 0 && <p className="text-muted-foreground px-1 text-xs">No saved layouts yet.</p>}
        {rows.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => loadRow(r)}
            className={`hover:bg-accent rounded-md border px-2.5 py-2 text-left text-sm ${
              editingId === r.id ? 'border-primary bg-accent' : 'border-transparent'
            }`}
          >
            <div className="truncate font-medium">{r.name}</div>
            <div className="text-muted-foreground text-[11px]">{r.spec.panels.length} panels</div>
          </button>
        ))}
      </aside>

      {/* editor */}
      <section className="bg-background flex flex-col gap-3 overflow-auto border-r p-4">
        <div className="flex items-center gap-2">
          <Input
            value={spec.name}
            onChange={(e) => mutate((d) => void (d.name = e.target.value))}
            className="font-medium"
          />
          <Badge variant={editingId ? 'secondary' : 'outline'}>{editingId ? 'saved' : 'draft'}</Badge>
        </div>

        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={cloneCurrent}>
            <Copy /> Clone
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadText(`${slug(spec.name)}.template.json`, JSON.stringify(spec, null, 2), 'application/json')}
          >
            <Download /> Export JSON
          </Button>
        </div>

        {aiNotes != null && (
          <div className="border-warning/60 bg-warning/10 rounded-md border px-3 py-2 text-xs">
            <div className="mb-1 flex items-center justify-between font-medium">
              <span>AI draft — not saved, review it</span>
              <button type="button" className="text-muted-foreground" onClick={() => setAiNotes(null)}>
                dismiss
              </button>
            </div>
            <p className="text-muted-foreground whitespace-pre-wrap">{aiNotes}</p>
          </div>
        )}

        {importInfo && (
          <div className="border-primary/40 bg-primary/5 rounded-md border px-3 py-2 text-xs">
            <div className="mb-1 flex items-center justify-between font-medium">
              <span>
                Imported ·{' '}
                {importInfo.fitErrorMm == null
                  ? 'rebuild check skipped'
                  : `rebuild fits within ${importInfo.fitErrorMm} mm`}
              </span>
              <button type="button" className="text-muted-foreground" onClick={() => setImportInfo(null)}>
                dismiss
              </button>
            </div>
            {importInfo.warnings.length > 0 && (
              <ul className="text-muted-foreground list-disc pl-4">
                {importInfo.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <p className="text-muted-foreground mt-1">Review flap kinds and formulas below, then Save.</p>
            {onUseExact && (
              <p className="mt-2 border-t pt-2">
                Shape looks off? This fits the file into a resizable template, which can't represent curves or
                notches exactly.{' '}
                <button type="button" className="text-primary font-medium underline" onClick={useExactInstead}>
                  Use an exact trace instead
                </button>{' '}
                (fixed size, in Dieline).
              </p>
            )}
          </div>
        )}

        {/* glue seam */}
        <Card>
          <CardContent className="flex flex-col gap-2 py-3">
            <div className="text-muted-foreground text-xs font-medium uppercase">Glue seam</div>
            <div className="flex items-center gap-2">
              <Select
                value={spec.glueFlap ? spec.glueFlap.on : 'none'}
                onValueChange={(v) =>
                  mutate((d) => {
                    d.glueFlap =
                      v === 'none'
                        ? null
                        : { on: v as 'left' | 'right', width: d.glueFlap?.width ?? 'clamp(0.5*W,10,18)' };
                  })
                }
              >
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">none</SelectItem>
                  <SelectItem value="left">left</SelectItem>
                  <SelectItem value="right">right</SelectItem>
                </SelectContent>
              </Select>
              {spec.glueFlap && (
                <>
                  <Input
                    value={spec.glueFlap.width}
                    onChange={(e) => mutate((d) => void (d.glueFlap!.width = e.target.value))}
                    placeholder="width formula"
                    className="h-8 flex-1 font-mono text-xs"
                  />
                  <Ev f={spec.glueFlap.width} scope={scope} />
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* panels */}
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-xs font-medium uppercase">Panels (left → right)</span>
          <Button size="sm" variant="outline" onClick={() => mutate((d) => void d.panels.push(emptyPanel()))}>
            <Plus /> Panel
          </Button>
        </div>

        {spec.panels.map((p, i) => (
          <Card key={i}>
            <CardContent className="flex flex-col gap-2 py-3">
              <div className="flex items-center gap-1.5">
                <Input
                  value={p.name}
                  onChange={(e) => mutate((d) => void (d.panels[i]!.name = e.target.value))}
                  className="h-8 w-24"
                />
                <Input
                  value={p.width}
                  onChange={(e) => mutate((d) => void (d.panels[i]!.width = e.target.value))}
                  placeholder="width"
                  className="h-8 flex-1 font-mono text-xs"
                />
                <Ev f={p.width} scope={scope} />
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  disabled={i === 0}
                  onClick={() => mutate((d) => d.panels.splice(i - 1, 0, d.panels.splice(i, 1)[0]!))}
                >
                  <ArrowUp />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  disabled={i === spec.panels.length - 1}
                  onClick={() => mutate((d) => d.panels.splice(i + 1, 0, d.panels.splice(i, 1)[0]!))}
                >
                  <ArrowDown />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive size-8"
                  disabled={spec.panels.length === 1}
                  onClick={() => mutate((d) => void d.panels.splice(i, 1))}
                >
                  <Trash2 />
                </Button>
              </div>
              <FlapEditor label="top" flap={p.top} scope={scope} onChange={(f) => mutate((d) => void (d.panels[i]!.top = f))} />
              <FlapEditor
                label="bottom"
                flap={p.bottom}
                scope={scope}
                onChange={(f) => mutate((d) => void (d.panels[i]!.bottom = f))}
              />
            </CardContent>
          </Card>
        ))}

        <div className="bg-background sticky bottom-0 flex flex-wrap items-center gap-2 border-t pt-3">
          <Button onClick={save} disabled={busy || !!error}>
            {saved ? <Check /> : <Save />} {saved ? 'Saved' : editingId ? 'Update' : 'Save'}
          </Button>
          {editingId && (
            <Button variant="outline" onClick={del} disabled={busy}>
              <Trash2 /> Delete
            </Button>
          )}
          {error && <span className="text-destructive text-xs">won't build: {error}</span>}
          {saveErr && <span className="text-destructive text-xs">{saveErr}</span>}
        </div>
      </section>

      {/* preview */}
      <div className="relative">
        <div className="bg-card/90 absolute top-3 left-3 z-10 flex items-center gap-3 rounded-lg border px-3 py-1.5 text-xs shadow-sm backdrop-blur">
          {(['L', 'W', 'D'] as const).map((k) => (
            <label key={k} className="flex items-center gap-1">
              <span className="text-muted-foreground">{k}</span>
              <input
                type="number"
                value={dims[k]}
                onChange={(e) => setDims((p) => ({ ...p, [k]: Number(e.target.value) }))}
                className="border-input w-14 rounded border bg-transparent px-1 py-0.5 text-right tabular-nums"
              />
            </label>
          ))}
          {dieline && (
            <span className="text-muted-foreground tabular-nums">
              {dieline.meta.blankWidth} × {dieline.meta.blankHeight} mm
            </span>
          )}
        </div>
        <div className="bg-card/90 absolute top-3 right-3 z-10 flex overflow-hidden rounded-lg border shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => setMode('2d')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium [&_svg]:size-3.5 ${mode === '2d' ? 'bg-secondary' : 'text-muted-foreground'}`}
          >
            <Square /> Dieline
          </button>
          <button
            type="button"
            onClick={() => setMode('3d')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium [&_svg]:size-3.5 ${mode === '3d' ? 'bg-secondary' : 'text-muted-foreground'}`}
          >
            <Box /> 3D
          </button>
        </div>
        {mode === '3d' && dieline ? (
          <Suspense fallback={<div className="bg-muted/40 text-muted-foreground flex h-full items-center justify-center text-sm">loading 3D…</div>}>
            <Carton3D dieline={dieline} />
          </Suspense>
        ) : dieline ? (
          <DielineView dieline={dieline} overlay={importInfo?.segments} />
        ) : (
          <div className="bg-muted/40 text-destructive flex h-full items-center justify-center p-8 text-sm">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

/** live evaluated value of a formula against the current preview dims */
function Ev({ f, scope }: { f: string; scope: Record<string, number> }) {
  let out: string;
  try {
    out = `${Math.round(evalFormula(f, scope) * 100) / 100}`;
  } catch {
    out = '✕';
  }
  return (
    <span
      className={`w-12 shrink-0 text-right text-xs tabular-nums ${out === '✕' ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      {out}
    </span>
  );
}

function FlapEditor({
  label,
  flap,
  scope,
  onChange,
}: {
  label: string;
  flap: FlapSpec;
  scope: Record<string, number>;
  onChange: (f: FlapSpec) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <Label className="text-muted-foreground w-14 text-xs">{label}</Label>
      <Select value={flap.kind} onValueChange={(v) => onChange({ ...flap, kind: v as FlapSpec['kind'] })}>
        <SelectTrigger size="sm" className="w-24">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FLAP_KINDS.map((k) => (
            <SelectItem key={k} value={k}>
              {k}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {flap.kind !== 'none' && (
        <>
          <Input
            value={flap.depth ?? ''}
            placeholder="depth"
            onChange={(e) => onChange({ ...flap, depth: e.target.value })}
            className="h-8 flex-1 font-mono text-xs"
          />
          <Ev f={flap.depth ?? ''} scope={scope} />
        </>
      )}
      {flap.kind === 'tuck' && (
        <>
          <Input
            value={flap.tongue ?? ''}
            placeholder="tongue"
            onChange={(e) => onChange({ ...flap, tongue: e.target.value })}
            className="h-8 flex-1 font-mono text-xs"
          />
          <Ev f={flap.tongue ?? ''} scope={scope} />
        </>
      )}
    </div>
  );
}
