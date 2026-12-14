import { buildDieline, buildFromTemplate, detectFlapDepths, isApproximate, scaleDieline, setFlapDepth } from 'carton-core';
import { gangToCf2, gangToDxf, gangToPdf, gangToSvg } from 'dieline-io';
import { CODED_STYLES, codedStyle, isCorrugatedSource } from '@/lib/catalog.ts';
import { CorrugatorIssues, CorrugatorPanel, useCorrugatorRules } from '@/components/CorrugatorPanel.tsx';
import type { Press, SolveItem, SolveResult } from 'nesting';
import { blankFootprint, checkCorrugatorSheet, fitCorrugatorSheet, solveGang, totalWastePct } from 'nesting';
import type { CorrugatorCheck, CorrugatorRules } from 'nesting';
import { Braces, Copy, Download, FileDown, List, ListChecks, Play, Plus, Receipt, Ruler, RotateCw, Save, Scale, Scissors, Settings2, Trash2, Wand2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GangSeed } from '@/App.tsx';
import { DimensionPreview } from '@/components/DimensionPreview.tsx';
import { ErrorBoundary } from '@/components/ErrorBoundary.tsx';
import { ManualSheet, type Placement } from '@/components/ManualSheet.tsx';
import { SearchSelect } from '@/components/SearchSelect.tsx';
import { Segmented } from '@/components/Segmented.tsx';
import { SheetView } from '@/components/SheetView.tsx';
import { downloadBytes, downloadText, okToCut, slug } from '@/lib/download.ts';
import { ApproximateNote } from '@/components/ApproximateNote.tsx';
import { computeJobCost, type CostBreakdown } from '@/lib/jobCost.ts';
import { CompareDialog } from '@/components/gang/CompareDialog.tsx';
import { CostDialog } from '@/components/gang/CostDialog.tsx';
import { ManageJobsDialog } from '@/components/gang/ManageJobsDialog.tsx';
import { paperRatePerSheet } from '@/lib/processCost.ts';
import { useAutosave } from '@/lib/useAutosave.ts';
import { useUndoable } from '@/lib/useUndoable.ts';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import {
  api,
  type ErpMachineRow,
  type ErpMachineSlabRow,
  type ErpSheetRow,
  type GangLayoutRow,
  type ProcessRow,
  type SavedDielineRow,
  type SheetRow,
  type TemplateRow,
} from '@/lib/api.ts';
import {
  bestMachineForSheet,
  bestSheetForMachine,
  machinesForSheet,
  pressFromErpMachine,
  shortlistMachinePaperCandidates,
} from '@/lib/erpFit.ts';

/** everything needed to fully restore a gang job — the opaque blob saved to GangLayout */
interface GangJobState {
  rows: Row[];
  manual: Placement[];
  sheetId: string;
  /** the typed-in size of the 'Custom sheet' offered on a corrugated job (older saved jobs lack it) */
  customSheet?: { w?: number; h?: number };
  /** an ERP machine id — was a `keyof typeof PRESSES` before machines came
   * live from the ERP; an old saved job's stale value just won't match any
   * current machine; see the `press` fallback below */
  pressKey: string;
  gripper: number;
  grain: 'w' | 'h';
  scrap: number;
  knifeGap: number;
  overrunTol: number;
  freeRotate: boolean;
  customDie: boolean;
  thumbNotch: boolean;
  frontColor: number;
  backColor: number;
  mode: 'auto' | 'manual';
  /** whether Generate has run at least once — a freshly loaded job that was
   * already generated keeps showing its result; a brand-new job shows the
   * "add SKUs, click Generate" placeholder until the first click. Further
   * edits after that first Generate just update the same result live. */
  generated: boolean;
  /** process ids that apply to every SKU in this job (e.g. a shared varnish
   * pass over the whole sheet) — see each Row's own `processes` for
   * SKU-specific ones (e.g. foiling on just one box) */
  jobProcesses: string[];
  /** user-entered cost rates for the breakdown table — see the `showCost`
   * state below for why these aren't API-sourced yet */
  paperRate: number;
  machineRate: number;
  processRates: Record<string, number>;
}

interface Row {
  source: string; // 'RTE' | 'STE' | 'AUTOBOTTOM' | `tpl:<id>`
  name: string; // content/product name shown on the layout — falls back to style+index
  L: number;
  W: number;
  D: number;
  qty: number;
  /** pin this SKU to a fixed ups count — empty/absent = solver decides (older saved jobs lack it) */
  lockUps?: string;
  /** which way this blank's board grain / flutes run, in the blank's own w/h — absent = the style's rule
   * (an imported outline has none, so it may sit any way until set) */
  grainDir?: 'w' | 'h';
  glueFlapWidth: string; // pasting flap — empty = auto-sized from W
  lidDepth: string; // open flap (the lid) depth — empty = auto-sized, defaults to W
  /** process ids that apply to just this SKU, on top of the job-wide ones */
  processes: string[];
}

const newRow = (source = 'RTE'): Row => ({
  source,
  name: '',
  L: 90,
  W: 35,
  D: 120,
  qty: 2000,
  glueFlapWidth: '',
  lidDepth: '',
  processes: [],
});

/** the job as it was when this page was last left; null on first visit or a corrupt value */
function readDraft(key: string): { name: string; layoutId: string | null; data: GangJobState } | null {
  try {
    const d = JSON.parse(localStorage.getItem(key) ?? 'null');
    return d && Array.isArray(d.data?.rows) ? d : null;
  } catch {
    return null;
  }
}

export function GangWorkbench({
  sheets,
  erpSheets,
  erpMachines,
  erpMachineSlabs,
  processes,
  templates,
  savedDielines,
  seed,
  onSeedUsed,
  userId,
  canQuote,
  onNewJob,
}: {
  sheets: SheetRow[];
  /** live paper stock from the ERP, offered alongside the locally-saved sheets */
  erpSheets?: ErpSheetRow[];
  /** live machine masters from the ERP, for the "does this paper run on this machine" hint */
  erpMachines?: ErpMachineRow[];
  /** live volume-tiered press rates (Machine_Slab_Master), for the Cost dialog's auto machine rate */
  erpMachineSlabs?: ErpMachineSlabRow[];
  /** selectable post-press processes (lamination, foiling, …) — live ERP
   * data (Operation_Master), see apps/api/src/erp.ts's fetchErpOperations */
  processes?: ProcessRow[];
  templates: TemplateRow[];
  /** exact/verbatim imports available as SKUs — fixed geometry, no L/W/D to solve for */
  savedDielines?: SavedDielineRow[];
  seed?: GangSeed | null;
  onSeedUsed?: () => void;
  /** keys the in-progress draft, so one browser's accounts never see each other's job */
  userId: string;
  canQuote: boolean;
  /** forget the draft and start a blank job */
  onNewJob: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([newRow('RTE'), { ...newRow('STE'), qty: 1000 }]);
  // whether the current rows have been run through Generate with the current
  // settings — editing the SKU list invalidates this until Generate runs again
  const [generated, setGenerated] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showManageJobs, setShowManageJobs] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [showCompare, setShowCompare] = useState(false);

  // leaving this page and coming back (or reloading) picks the job up where it was
  const draftKey = `gang:draft:${userId}`;
  const [draft] = useState(() => readDraft(draftKey));
  useEffect(() => {
    if (!draft) return;
    applyState(draft.data);
    setName(draft.name);
    setLayoutId(draft.layoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!seed) return;
    const saved = seed.source.startsWith('exact:') ? savedDielines?.find((sd) => sd.id === seed.source.slice(6)) : null;
    const flaps = saved ? detectFlapDepths(saved.data.dieline) : null;
    setRows((r) => [
      ...r,
      {
        source: seed.source,
        name: '',
        L: seed.L,
        W: seed.W,
        D: seed.D,
        qty: 2000,
        glueFlapWidth: flaps?.glue != null ? String(flaps.glue) : '',
        lidDepth: flaps?.lid != null ? String(flaps.lid) : '',
        processes: [],
      },
    ]);
    setGenerated(false);
    touched.current = true;
    onSeedUsed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, onSeedUsed]);
  const [sheetId, setSheetId] = useState('');
  const [customSheet, setCustomSheet] = useState<{ w?: number; h?: number }>({});
  const [cor, setCor] = useCorrugatorRules();
  const [pressKey, setPressKey] = useState('');
  // gripper (leading-edge no-print margin) — overridable per job, defaults from the
  // chosen machine. Only the machine dropdown resets it (a deliberate "switch
  // machines" action) — loading a saved job restores its own gripper value untouched.
  const [gripper, setGripper] = useState<number>(10);
  const selectPress = (id: string) => {
    setPressKey(id);
    const m = erpMachines?.find((x) => x.id === id);
    if (m) setGripper(pressFromErpMachine(m).gripper);
  };
  // falls back to a generic, clearly-labeled press when the id matches no
  // known ERP machine — not configured yet, ERP unreachable, or a stale id
  // from a job saved before machines came live from the ERP
  const press: Press = useMemo(() => {
    const m = erpMachines?.find((x) => x.id === pressKey);
    return m ? { ...pressFromErpMachine(m), gripper } : { name: 'No machine selected', process: 'offset', gripper, sideLay: 5 };
  }, [erpMachines, pressKey, gripper]);
  const [grain, setGrain] = useState<'w' | 'h'>('h');
  const [freeRotate, setFreeRotate] = useState(false);
  // always on by default now — user wants custom die (1mm bridge) as the
  // standing default, not a per-job opt-in
  const [customDie, setCustomDie] = useState(true);
  // off by default — the dimension diagrams are tall enough (with 2+ SKUs)
  // to push the actual generated layout out of easy reach otherwise
  const [showDims, setShowDims] = useState(false);
  // toggling "custom die" also jumps the knife gap to the typical 1mm bridge
  // width — a shared handler so the toolbar shortcut and the Settings dialog's
  // own switch can't drift into different behavior for the "same" toggle
  const toggleCustomDie = (v: boolean) => {
    setCustomDie(v);
    if (v) setKnifeGap(1);
  };
  const [thumbNotch, setThumbNotch] = useState(false);
  // separate front/back color counts (not one combined "number of colors") —
  // printing (sets, if the press can't run all colors in one pass) and plate
  // making (one plate per color per side) both need them split, not summed
  const [frontColor, setFrontColor] = useState(4);
  const [backColor, setBackColor] = useState(0);
  const totalColors = frontColor + backColor;
  // processes that apply to every SKU in the job (a shared lamination/UV pass
  // over the whole sheet, say) — each Row also carries its own SKU-specific
  // ones (foiling on just one box), toggled in the SKU table
  const [jobProcesses, setJobProcesses] = useState<string[]>([]);
  const toggleJobProcess = (id: string) =>
    setJobProcesses((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const [showJobProcessPicker, setShowJobProcessPicker] = useState(false);
  // index of the row whose per-SKU process picker dialog is open, or null
  const [processPickerRow, setProcessPickerRow] = useState<number | null>(null);
  const toggleRowProcess = (i: number, id: string) => {
    const cur = rows[i]?.processes ?? [];
    patch(i, { processes: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const [showCost, setShowCost] = useState(false);
  // real rates aren't wired to anything yet (no costing API/rate master
  // supplied) — these are plain user-entered numbers so the breakdown is
  // useful today; swap for API-sourced defaults later without touching the
  // table/export below
  const [paperRate, setPaperRate] = useState(0); // per sheet
  const [machineRate, setMachineRate] = useState(0); // per sheet (the whole run)
  const [processRates, setProcessRates] = useState<Record<string, number>>({}); // per carton, by process id
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const manualH = useUndoable<Placement[]>([]);
  const manual = manualH.value;

  // a job with any corrugated SKU is made on a corrugator, so its sheet has to be one the corrugator can make
  const corrugated = rows.some((r) => isCorrugatedSource(r.source, savedDielines));
  // corrugated SKUs always keep their flutes: "free rotate" only ever unlocks the paperboard ones
  const freeRotateMoot = rows.length > 0 && rows.every((r) => isCorrugatedSource(r.source, savedDielines));
  // corrugated board is cut to order, so a typed-in sheet is offered first (as on the Dieline page)
  const customRow: SheetRow | null = useMemo(
    () => (corrugated ? { id: 'custom', name: 'Custom sheet', grain, ...fitCorrugatorSheet({ w: 1000, h: 1400, grain }, cor), ...customSheet } : null),
    [corrugated, grain, cor, customSheet],
  );
  const corError = (s: { w: number; h: number; grain: 'w' | 'h' }) => checkCorrugatorSheet(s, cor).issues.some((i) => i.level === 'error');
  // stock the corrugator can't make is never auto-suggested
  const stock = useMemo(() => (corrugated ? erpSheets?.filter((s) => !corError(s)) : erpSheets), [corrugated, erpSheets, cor]); // eslint-disable-line react-hooks/exhaustive-deps
  const allSheets = useMemo(() => [...(customRow ? [customRow] : []), ...sheets, ...(erpSheets ?? [])], [customRow, sheets, erpSheets]);
  const sheet = allSheets.find((s) => s.id === sheetId) ?? allSheets[0];
  const corCheck = useMemo(
    () => (corrugated && sheet ? checkCorrugatorSheet({ w: sheet.w, h: sheet.h, grain }, cor) : null),
    [corrugated, sheet, grain, cor],
  );
  // real per-sheet rate from Paper_Master (kg-weight × its ₹/kg rate, or a
  // flat ₹/sheet rate) — null on a locally-added sheet with no ERP rate on
  // record, or a kg-rate paper with no GSM to weigh; the Cost dialog falls
  // back to a manually-typed rate in that case
  const autoPaperRate = useMemo(() => {
    if (!sheet || !('rateType' in sheet)) return null;
    const erpSheet = sheet as ErpSheetRow;
    return paperRatePerSheet({
      sheetWmm: erpSheet.w,
      sheetHmm: erpSheet.h,
      gsm: erpSheet.gsm,
      rateType: erpSheet.rateType,
      rate: erpSheet.rate,
    });
  }, [sheet]);
  const [scrap, setScrap] = useState(5);
  const [knifeGap, setKnifeGap] = useState(1); // matches customDie's default-on 1mm bridge
  const [overrunTol, setOverrunTol] = useState(15);
  // "custom die" is a preset, not a lock — flip it on to jump the gap to 1mm (a
  // typical steel-rule bridge) but the field stays editable: a genuine common-line
  // die (adjacent blanks sharing one cut, no bridge at all) runs at 0mm.
  const gapUsed = knifeGap;

  // ---- save / load a gang job (SKU rows + manual layout + sheet/press settings) ----
  const [layouts, setLayouts] = useState<GangLayoutRow<GangJobState>[]>([]);
  const [layoutId, setLayoutId] = useState<string | null>(null);
  const [name, setName] = useState('Untitled gang job');
  const refreshLayouts = () => api.gangLayouts.list<GangJobState>().then(setLayouts).catch(() => {});
  useEffect(() => {
    api.gangLayouts
      .list<GangJobState>()
      .then((list) => {
        setLayouts(list);
        // restored a job that has since been deleted: save it as new instead of failing forever.
        // An empty list also means "DB unreachable", so it proves nothing.
        if (list.length) setLayoutId((id) => (id && !list.some((l) => l.id === id) ? null : id));
      })
      .catch(() => {});
  }, []);

  // memoized so this object's REFERENCE only changes when one of its fields
  // actually does — useAutosave below restarts its debounce timer whenever
  // this reference changes, so a plain object literal here (a new reference
  // on every render, including ones caused by the save itself: setLayoutId,
  // refreshLayouts) was retriggering the save loop continuously, which is
  // what showed up as the header buttons flickering
  const sheetIdForState = sheet?.id ?? '';
  const gangState: GangJobState = useMemo(
    () => ({
      rows,
      manual,
      sheetId: sheetIdForState,
      customSheet,
      pressKey,
      gripper,
      grain,
      scrap,
      knifeGap,
      overrunTol,
      freeRotate,
      customDie,
      thumbNotch,
      frontColor,
      backColor,
      mode,
      generated,
      jobProcesses,
      paperRate,
      machineRate,
      processRates,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      rows, manual, sheetIdForState, customSheet, pressKey, gripper, grain, scrap, knifeGap, overrunTol, freeRotate, customDie,
      thumbNotch, frontColor, backColor, mode, generated, jobProcesses, paperRate, machineRate, processRates,
    ],
  );

  const saveLayout = async (data: GangJobState) => {
    const row = layoutId ? await api.gangLayouts.update(layoutId, name, data) : await api.gangLayouts.create(name, data);
    setLayoutId(row.id);
    refreshLayouts();
  };

  // auto-save: every gang job, including one you never explicitly clicked
  // Save on, persists a beat after you stop editing — closing the tab or a
  // crash never loses more than a second of layout work
  // opening the page must not create a job: ERP data arriving auto-picks paper
  // and machine, which changes gangState. Only user input (or an "Add to Gang
  // job" seed) makes a never-saved job worth persisting.
  const touched = useRef(false);
  const autosaveState = useAutosave(gangState, async (data) => {
    if (!touched.current) return false;
    await saveLayout(data);
  });
  useEffect(() => {
    if (!touched.current) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ name, layoutId, data: gangState }));
    } catch {
      /* storage full or blocked: the server autosave still has it */
    }
  }, [draftKey, name, layoutId, gangState]);
  const markTouched = () => {
    touched.current = true;
  };

  const loadLayout = (id: string) => {
    const row = layouts.find((l) => l.id === id);
    if (!row) return;
    applyState(row.data);
    setName(row.name);
    setLayoutId(row.id);
  };
  const duplicateLayout = async (id: string) => {
    const row = layouts.find((l) => l.id === id);
    if (!row) return;
    await api.gangLayouts.create(`${row.name} (copy)`.slice(0, 120), row.data);
    refreshLayouts();
  };
  const applyState = (d: GangJobState) => {
    // older saved rows predate per-SKU processes — default to none
    setRows((d.rows ?? []).map((r) => ({ ...r, processes: r.processes ?? [] })));
    manualH.reset(d.manual ?? []);
    if (d.sheetId) setSheetId(d.sheetId);
    setCustomSheet(d.customSheet ?? {});
    if (d.pressKey) setPressKey(d.pressKey);
    if (d.gripper != null) setGripper(d.gripper);
    if (d.grain) setGrain(d.grain);
    if (d.scrap != null) setScrap(d.scrap);
    if (d.knifeGap != null) setKnifeGap(d.knifeGap);
    if (d.overrunTol != null) setOverrunTol(d.overrunTol);
    if (d.freeRotate != null) setFreeRotate(d.freeRotate);
    if (d.customDie != null) setCustomDie(d.customDie);
    if (d.thumbNotch != null) setThumbNotch(d.thumbNotch);
    if (d.frontColor != null || d.backColor != null) {
      setFrontColor(d.frontColor ?? 0);
      setBackColor(d.backColor ?? 0);
    } else {
      // older saved jobs predate front/back split — had one combined "number
      // of colors" instead; treat it as all-front, no back, closest guess
      const legacyColors = (d as GangJobState & { numColors?: number }).numColors;
      if (legacyColors != null) {
        setFrontColor(legacyColors);
        setBackColor(0);
      }
    }
    if (d.mode) setMode(d.mode);
    // older saved jobs predate the `generated` field — treat them as already
    // generated rather than suddenly hiding a result that was there before
    setGenerated(d.generated ?? true);
    // older saved jobs predate processes entirely — default to none rather
    // than crash on the missing field
    setJobProcesses(d.jobProcesses ?? []);
    if (d.paperRate != null) setPaperRate(d.paperRate);
    if (d.machineRate != null) setMachineRate(d.machineRate);
    if (d.processRates) setProcessRates(d.processRates);
  };
  /** deletes a saved job — `id` defaults to whatever's currently loaded (the
   * toolbar's own delete button); the "manage saved jobs" list passes a
   * specific id so any row can be removed without loading it first */
  const deleteLayout = async (id: string | null = layoutId) => {
    if (!id) return;
    await api.gangLayouts.remove(id);
    if (id === layoutId) setLayoutId(null);
    refreshLayouts();
  };

  // `result` is a live useMemo derived from `rows` (via `items`), so it's
  // always already up to date — these don't reset `generated`, which used to
  // hide the whole sheet back to the "click Generate" placeholder on every
  // keystroke even though the (correct, current) sheet was sitting right
  // there underneath. Once you've generated once, further edits just update
  // the same view live instead of yanking it away.
  const patch = (i: number, p: Partial<Row>) => {
    setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  };
  const addRow = () => {
    setRows((r) => [...r, newRow()]);
  };
  const removeRow = (i: number) => {
    setRows((r) => r.filter((_, k) => k !== i));
  };

  const exportGang = (fmt: 'svg' | 'dxf' | 'cf2' | 'pdf') => {
    if (!sheet) return;
    const manualDielines = items?.map((it) => it.dieline) ?? [];
    const layout =
      mode === 'manual'
        ? {
            placements: manual.map((p) => ({ index: p.index, x: p.x, y: p.y, rot: p.rot })),
            dielines: manualDielines,
            sheet: { w: sheet.w, h: sheet.h, name: sheet.name },
            press,
          }
        : result
          ? {
              placements: result.layout.placements.map((p) => ({ index: p.index, x: p.x, y: p.y, rot: p.rot })),
              dielines,
              sheet: { w: sheet.w, h: sheet.h, name: sheet.name },
              press,
            }
          : null;
    if (!layout) return;
    // SVG is a picture; DXF / CF2 / PDF can end up cutting a die
    if (fmt !== 'svg' && !okToCut(layout.placements.map((p) => layout.dielines[p.index]!))) return;
    const base = `gang_${slug(sheet.name)}_${mode}`;
    if (fmt === 'svg') downloadText(`${base}.svg`, gangToSvg(layout), 'image/svg+xml');
    else if (fmt === 'dxf') downloadText(`${base}.dxf`, gangToDxf(layout), 'image/vnd.dxf');
    else if (fmt === 'cf2') downloadText(`${base}.cf2`, gangToCf2(layout, base), 'text/plain');
    else {
      const run = mode === 'auto' && result ? ` · ups ${result.ups.join('/')} · ${result.runLength.toLocaleString()} sheets` : '';
      const jobBlock = `${name} · ${sheet.name} ${sheet.w}×${sheet.h} mm${run} · ${new Date().toLocaleDateString()}`;
      downloadBytes(`${base}.pdf`, gangToPdf(layout, { jobText: jobBlock }), 'application/pdf');
    }
  };

  /** everything a costing API would need for this generated run — machine,
   * paper, how much of it gets consumed, and the per-SKU production numbers.
   * Only meaningful once Generate has actually run (mirrors `showResult`). */
  const buildCostingJson = () => {
    if (!result || !sheet) return null;
    const machine = erpMachines?.find((m) => m.id === pressKey);
    const paper = [...sheets, ...(erpSheets ?? [])].find((s) => s.id === sheetId);
    const processName = (id: string) => processes?.find((p) => p.id === id)?.name ?? id;
    return {
      job: { name, generatedAt: new Date().toISOString(), processes: jobProcesses.map(processName) },
      machine: machine
        ? {
            id: machine.id,
            name: machine.name,
            gripperMm: press.gripper,
            sideLayMm: press.sideLay,
            envelopeMm: {
              minLength: machine.minLength,
              maxLength: machine.maxLength,
              minWidth: machine.minWidth,
              maxWidth: machine.maxWidth,
            },
          }
        : { id: null, name: press.name, gripperMm: press.gripper, sideLayMm: press.sideLay },
      paper: {
        id: paper?.id ?? null,
        name: sheet.name,
        lengthMm: sheet.h,
        widthMm: sheet.w,
        // "height" of a sheet of paper = its thickness — GSM/caliper, not a
        // third planar dimension the way a carton's L/W/H are
        caliperMm: paper && 'caliper' in paper ? paper.caliper : null,
        gsm: paper && 'gsm' in paper ? paper.gsm : null,
        grain: sheet.grain,
      },
      consumedSheetMm: consumed ? { widthMm: consumed.w, heightMm: consumed.h, note: consumed.note } : null,
      run: {
        strategy: result.layout.strategy ?? result.method,
        runLengthSheets: result.runLength,
        totalOverrun: result.totalOverrun,
        sheetFillPct: round1(100 - result.wastePct),
        wastePct: result.wastePct,
        colors: totalColors,
        frontColor,
        backColor,
        scrapPct: scrap,
        knifeGapMm: gapUsed,
        overrunTolPct: overrunTol,
        grain,
        freeRotate,
        customDie,
      },
      skus: rows.map((r, i) => {
        const perSku = result.perSku.find((s) => s.index === i);
        return {
          label: r.name?.trim() || items?.[i]?.label || `SKU${i + 1}`,
          source: r.source,
          lengthMm: r.L,
          widthMm: r.W,
          heightMm: r.D,
          qtyRequired: r.qty,
          ups: perSku?.ups ?? null,
          produced: perSku?.produced ?? null,
          overrun: perSku?.overrun ?? null,
          overrunPct: perSku?.overrunPct ?? null,
          // job-wide processes plus this SKU's own, deduped — the full set a
          // cost API needs to price for this line item
          processes: [...new Set([...jobProcesses, ...(r.processes ?? [])])].map(processName),
        };
      }),
    };
  };

  const costSkus = () =>
    rows.map((r, i) => ({
      label: r.name?.trim() || items?.[i]?.label || `SKU${i + 1}`,
      qtyRequired: r.qty,
      processIds: r.processes ?? [],
    }));
  const costBase = { frontColor, backColor, jobProcesses, processes: processes ?? [], processRates };
  const buildCostBreakdown = (): CostBreakdown | null => {
    if (!result || !sheet || !items) return null;
    const machine = erpMachines?.find((m) => m.id === pressKey) ?? null;
    return computeJobCost({
      ...costBase,
      sheet: { w: sheet.w, h: sheet.h, gsm: 'gsm' in sheet ? (sheet.gsm as number | null) : null },
      paperRate: paperRate || autoPaperRate || 0,
      machine,
      slabs: (erpMachineSlabs ?? []).filter((x) => x.machineId === pressKey),
      machineRate,
      runLength: result.runLength,
      skus: costSkus().map((k, i) => {
        // each SKU's own footprint is the basis for splitting shared sheet cost
        const fp = blankFootprint(items[i]!.dieline);
        return { ...k, ups: result.ups[i] ?? 0, blankAreaSqInch: (fp.w / 25.4) * (fp.h / 25.4) };
      }),
    });
  };

  const { items, itemsError } = useMemo(() => {
    try {
      const items: SolveItem[] = rows.map((r, i) => {
        const product = { L: r.L, W: r.W, D: r.D };
        const board = { caliper: 0.4 };
        let dieline;
        let fallbackLabel: string;
        if (r.source.startsWith('tpl:')) {
          const t = templates.find((x) => x.id === r.source.slice(4));
          if (!t) throw new Error(`template for SKU ${i + 1} not found`);
          dieline = buildFromTemplate(t.spec, { product, board });
          fallbackLabel = `T${i + 1}`;
        } else if (r.source.startsWith('exact:')) {
          const saved = savedDielines?.find((x) => x.id === r.source.slice(6));
          if (!saved) throw new Error(`saved dieline for SKU ${i + 1} not found`);
          // fixed, verbatim geometry — nesting only ever needs bbox + grain (see
          // blankFootprint), so any real shape places the same way a coded
          // style's rectangle does, no bbox-only special-casing required.
          // L/W/H in the row are editable (user's explicit choice: fully
          // independent per-axis resize) — a non-uniform scale (sx !== sy) is a
          // blind linear stretch and will visibly distort curves/notches, but
          // that trade-off was accepted deliberately, so apply it whenever the
          // row's dims differ from the saved dieline's own native size.
          const native = saved.data.dieline.product;
          const sx = native.L > 0 ? r.L / native.L : 1;
          const sy = native.W > 0 ? r.W / native.W : 1;
          dieline =
            sx === 1 && sy === 1
              ? saved.data.dieline
              : scaleDieline(saved.data.dieline, sx, sy, { L: r.L, W: r.W, D: r.D });
          // paste flap / open flap: same "actually reshape it" treatment as
          // L/W/H — finds the glue/tuck flap in the traced fold tree and
          // stretches just that panel out from its hinge (see flap.ts);
          // no-op when the field is blank or the shape has no such flap
          if (r.glueFlapWidth) dieline = setFlapDepth(dieline, 'glue', Number(r.glueFlapWidth));
          if (r.lidDepth) dieline = setFlapDepth(dieline, 'lid', Number(r.lidDepth));
          fallbackLabel = saved.name;
        } else {
          const coded = codedStyle(r.source);
          dieline = buildDieline({
            style: coded.style,
            product,
            board,
            opts: {
              ...coded.opts,
              thumbNotch,
              glueFlapWidth: r.glueFlapWidth ? Number(r.glueFlapWidth) : undefined,
              lidDepth: r.lidDepth ? Number(r.lidDepth) : undefined,
            },
          });
          fallbackLabel = `${r.source}${i + 1}`;
        }
        return {
          dieline,
          qtyRequired: r.qty,
          lockUps: Number(r.lockUps) >= 1 ? Math.floor(Number(r.lockUps)) : undefined,
          footprint: r.grainDir ? { grainAxis: r.grainDir } : undefined,
          label: r.name?.trim() || fallbackLabel,
          grainLock: !freeRotate || isCorrugatedSource(r.source, savedDielines),
        };
      });
      return { items, itemsError: null as string | null };
    } catch (e) {
      return { items: null, itemsError: (e as Error).message };
    }
  }, [rows, templates, savedDielines, freeRotate, thumbNotch]);

  const solveOpts = { scrapPct: scrap / 100, knifeGap: gapUsed, overrunTolPct: overrunTol };

  // picking either side of paper+machine fills in the other, so there's
  // never a "picked a paper, forgot the machine can't even run it" job —
  // each direction real-solves against the CURRENT SKUs to find its match,
  // not just "any machine this paper's size fits"
  const pickPaper = (id: string) => {
    setSheetId(id);
    if (!items || !erpMachines?.length) return;
    const paper = allSheets.find((s) => s.id === id);
    if (!paper) return;
    const best = bestMachineForSheet(paper, erpMachines, items, solveOpts);
    if (best) selectPress(best.machine.id);
  };
  const pickMachine = (id: string) => {
    selectPress(id);
    if (!items || !stock?.length || sheetId === 'custom') return;
    const machine = erpMachines?.find((m) => m.id === id);
    if (!machine) return;
    const best = bestSheetForMachine(machine, stock, items, solveOpts);
    if (best) setSheetId(best.sheet.id);
  };

  const { result, dielines, error } = useMemo(() => {
    if (itemsError || !items) return { result: null, dielines: [], error: itemsError };
    if (!sheet) return { result: null, dielines: [], error: 'Add a sheet in the Masters tab first.' };
    try {
      const res = solveGang(items, { name: sheet.name, w: sheet.w, h: sheet.h, grain }, press, solveOpts);
      return { result: res as SolveResult, dielines: items.map((it) => it.dieline), error: null as string | null };
    } catch (e) {
      return { result: null, dielines: [], error: (e as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, itemsError, sheet, press, grain, scrap, gapUsed, overrunTol]);

  // best (paper, machine) combo across every ERP machine — see
  // shortlistMachinePaperCandidates for why this doesn't try every paper on
  // every machine (hundreds of full solves, too slow here)
  const suggestion = useMemo(() => {
    if (itemsError || !items || !erpMachines?.length || !stock?.length) return null;
    const candidates = shortlistMachinePaperCandidates(erpMachines, stock);
    let best: { machine: (typeof erpMachines)[number]; sheet: (typeof stock)[number]; result: SolveResult } | null = null;
    for (const c of candidates) {
      try {
        const p = pressFromErpMachine(c.machine);
        const res = solveGang(items, { name: c.sheet.name, w: c.sheet.w, h: c.sheet.h, grain: c.sheet.grain }, p, solveOpts) as SolveResult;
        if (!best || res.runLength < best.result.runLength || (res.runLength === best.result.runLength && res.wastePct < best.result.wastePct)) {
          best = { machine: c.machine, sheet: c.sheet, result: res };
        }
      } catch {
        /* this machine/paper combo can't fit the job at all — skip it */
      }
    }
    return best;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, itemsError, erpMachines, stock, scrap, gapUsed, overrunTol]);

  // auto-apply the best (paper, machine) combo the moment one exists, same as
  // clicking the "Best fit" link — only while nothing's been picked yet, so
  // it never overrides an explicit choice (including a saved job's own,
  // deliberately-empty pressKey)
  useEffect(() => {
    if (!pressKey && !draft?.data.pressKey && suggestion) {
      setSheetId(suggestion.sheet.id);
      selectPress(suggestion.machine.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pressKey, suggestion]);

  // actual footprint of ink on the sheet — the smallest press sheet this run would fit on,
  // not the full stock size. w/h already include the machine's leading/side margins.
  const consumed = useMemo(() => {
    if (!result || !result.layout.placements.length) return null;
    const w = Math.max(...result.layout.placements.map((p) => p.x + p.w)) + press.sideLay;
    const h = result.layout.usedH + press.sideLay;
    // width nearly always comes out ≈ the full sheet width: whatever gap is left over
    // after fitting as many columns as physically fit is usually too small for another
    // column, so there's rarely slack to trim off the width — height is where it varies.
    const cols = new Set(result.layout.placements.map((p) => p.x)).size;
    const blankW = result.layout.placements[0]!.w;
    const note =
      cols > 1
        ? `${cols} × ${blankW}mm blank + ${cols - 1} × ${gapUsed}mm knife gap + ${press.sideLay * 2}mm side-lay (${press.sideLay}mm each side) = ${Math.round(cols * blankW + (cols - 1) * gapUsed + press.sideLay * 2)}mm wide`
        : `${blankW}mm blank + ${press.sideLay * 2}mm side-lay = ${Math.round(blankW + press.sideLay * 2)}mm wide`;
    return { w: Math.min(w, sheet?.w ?? w), h: Math.min(h, sheet?.h ?? h), note };
  }, [result, press, sheet, gapUsed]);

  // smallest sheet in the Sheet Master catalog that's actually big enough for the consumed
  // footprint (either way up) — separate from bestSheets' run-economics ranking above.
  const fitPaper = useMemo(() => {
    if (!consumed || allSheets.length === 0) return null;
    const fits = allSheets.filter(
      (s) => ((s.w >= consumed.w && s.h >= consumed.h) || (s.h >= consumed.w && s.w >= consumed.h)) && !(corrugated && corError(s)),
    );
    if (!fits.length) return null;
    return fits.reduce((a, b) => (a.w * a.h <= b.w * b.h ? a : b));
  }, [consumed, allSheets, corrugated, cor]); // eslint-disable-line react-hooks/exhaustive-deps

  const showResult = mode === 'auto' && generated;

  const modeAndLoadControls = (
    <>
      <Segmented
        className="shrink-0"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'auto', label: 'Auto solve' },
          { value: 'manual', label: 'Manual' },
        ]}
      />

      <div className="flex items-center gap-1">
        <Select value={layoutId ?? ''} onValueChange={loadLayout}>
          <SelectTrigger size="sm" className="w-36 shrink" title={layouts.find((l) => l.id === layoutId)?.name}>
            <SelectValue placeholder="Load job…" />
          </SelectTrigger>
          <SelectContent>
            {layouts.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          title="Manage saved jobs"
          onClick={() => setShowManageJobs(true)}
        >
          <List className="size-4" />
        </Button>
      </div>
    </>
  );

  return (
    <div className="bg-canvas flex min-h-0 flex-col overflow-y-auto pb-24" onPointerDownCapture={markTouched} onKeyDownCapture={markTouched} onInputCapture={markTouched}>
      <div className="bg-background sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="hover:border-border focus-visible:bg-background h-9 min-w-24 flex-1 basis-36 border-transparent bg-transparent text-base font-semibold shadow-none"
          title={name}
          placeholder="Layout name"
          aria-label="Gang job name"
        />
        {modeAndLoadControls}
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0"
          title="Start a blank job (this one stays saved)"
          onClick={() => {
            localStorage.removeItem(draftKey);
            onNewJob();
          }}
        >
          <Plus /> New
        </Button>
        <Button size="sm" variant="outline" className="shrink-0" onClick={() => saveLayout(gangState)}>
          <Save /> {layoutId ? 'Update' : 'Save'}
        </Button>
        {layoutId && (
          <Button size="icon" variant="ghost" className="text-destructive size-8 shrink-0" onClick={() => deleteLayout()}>
            <Trash2 />
          </Button>
        )}
        {autosaveState && autosaveState !== 'idle' && (
          <span
            className={`flex shrink-0 items-center gap-1.5 text-xs ${autosaveState === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            <i
              className={`size-1.5 rounded-full ${
                autosaveState === 'saving' ? 'bg-warning animate-pulse' : autosaveState === 'error' ? 'bg-destructive' : 'bg-success'
              }`}
            />
            {autosaveState === 'saving' ? 'Saving…' : autosaveState === 'saved' ? 'Saved' : 'Autosave failed'}
          </span>
        )}
      </div>

      {/* SKU input — a proper table, full width: add every SKU with its own
          dimensions first, then Generate to solve the layout */}
      <div className="bg-background mx-4 mt-4 shrink-0 rounded-xl border p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="label-caps">SKUs · {rows.length}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={addRow}>
              <Plus /> Add SKU
            </Button>
            <Button
              size="sm"
              variant={customDie ? 'secondary' : 'outline'}
              title="Custom die (1mm bridge preset) — also settable in Paper, machine & settings"
              onClick={() => toggleCustomDie(!customDie)}
            >
              <Scissors /> Custom die
            </Button>
            <Button
              size="sm"
              variant={freeRotate ? 'secondary' : 'outline'}
              disabled={freeRotateMoot}
              title={
                freeRotateMoot
                  ? 'Corrugated blanks always keep their flutes along the sheet, so they never rotate freely'
                  : corrugated
                    ? 'Free rotate (ignore grain) — paperboard SKUs only; corrugated SKUs always keep their flutes'
                    : 'Free rotate (ignore grain) — also settable in Paper, machine & settings'
              }
              onClick={() => setFreeRotate(!freeRotate)}
            >
              <RotateCw /> Free rotate
            </Button>
            <Button
              size="sm"
              variant={showDims ? 'secondary' : 'outline'}
              title="Show/hide the L / W / H / open-flap dimension diagram per SKU"
              onClick={() => setShowDims(!showDims)}
            >
              <Ruler /> {showDims ? 'Hide dimensions' : 'Show dimensions'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowSettings(true)}>
              <Settings2 /> {mode === 'manual' ? 'Sheet & press' : 'Paper, machine & settings'}
            </Button>
          </div>
        </div>

        {/* always-visible reminder of what's currently picked — paper and
            machine live in the Settings dialog, but the two auto-fill each
            other now, so it's easy to lose track of what actually landed */}
        {(sheet || press.name !== 'No machine selected') && (
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="text-muted-foreground hover:text-foreground mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-left text-xs"
          >
            <span>
              Paper: <span className="text-foreground font-medium">{sheet ? `${sheet.name} (${sheet.w}×${sheet.h})` : 'none selected'}</span>
            </span>
            <span>
              Machine: <span className="text-foreground font-medium">{press.name !== 'No machine selected' ? press.name : 'none selected'}</span>
            </span>
          </button>
        )}
        <CorrugatorIssues check={corCheck} />
        {suggestion && (
          <button
            type="button"
            title="Apply this paper + machine"
            onClick={() => {
              setSheetId(suggestion.sheet.id);
              selectPress(suggestion.machine.id);
            }}
            className={`mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-left text-xs ${
              sheetId === suggestion.sheet.id && pressKey === suggestion.machine.id
                ? 'text-muted-foreground'
                : 'text-primary hover:underline'
            }`}
          >
            <Wand2 className="size-3" />
            <span>
              Best fit: <span className="font-medium">{suggestion.sheet.name}</span> on{' '}
              <span className="font-medium">{suggestion.machine.name}</span>
            </span>
            <span className="text-muted-foreground tabular-nums">
              (ups {suggestion.result.ups.join('/')} · {(100 - suggestion.result.wastePct).toFixed(0)}% fill)
            </span>
            {sheetId === suggestion.sheet.id && pressKey === suggestion.machine.id && <span>— applied</span>}
          </button>
        )}

        {items?.some((it) => isApproximate(it.dieline)) && (
          <div className="mb-2">
            <ApproximateNote what="A SKU in this job" />
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="text-muted-foreground bg-muted/50 text-left text-xs">
              <tr>
                <th className="py-1.5 pl-2">Style / source</th>
                <th className="px-1.5">Content name</th>
                <th className="px-1.5 text-right">L (mm)</th>
                <th className="px-1.5 text-right">W (mm)</th>
                <th className="px-1.5 text-right">H (mm)</th>
                <th className="px-1.5 text-right">Qty</th>
                <th className="px-1.5 text-right" title="Pin a SKU to a fixed number of ups on the sheet">Lock ups</th>
                <th className="px-1.5" title="Which way the board grain or flutes run along this blank. Auto uses the style's own rule; an imported outline has none, so set it here to keep it grain-legal on the sheet.">
                  Grain / flute
                </th>
                <th className="px-1.5 text-right">Paste flap</th>
                <th className="px-1.5 text-right">Open flap</th>
                <th className="px-1.5">Processes</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r, i) => {
                const isFixed = r.source.startsWith('exact:');
                const isTemplate = r.source.startsWith('tpl:');
                return (
                  <tr key={i} className="border-t">
                    <td className="py-1 pl-2">
                      <Select
                        value={r.source}
                        onValueChange={(v) => {
                          // switching TO an exact import resets L/W/H and the
                          // flap fields to that design's real traced values,
                          // not whatever the row previously held (a coded
                          // style's placeholder, or another exact import's dims)
                          const saved = v.startsWith('exact:') ? savedDielines?.find((sd) => sd.id === v.slice(6)) : null;
                          if (!saved) {
                            patch(i, { source: v });
                            return;
                          }
                          const flaps = detectFlapDepths(saved.data.dieline);
                          patch(i, {
                            source: v,
                            L: saved.data.dieline.product.L,
                            W: saved.data.dieline.product.W,
                            D: saved.data.dieline.product.D,
                            glueFlapWidth: flaps.glue != null ? String(flaps.glue) : '',
                            lidDepth: flaps.lid != null ? String(flaps.lid) : '',
                          });
                        }}
                      >
                        <SelectTrigger size="sm" className="w-44" title={skuSourceLabel(r.source, templates, savedDielines)}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {CODED_STYLES.map((s) => (
                              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                            ))}
                          </SelectGroup>
                          {templates.length > 0 && (
                            <SelectGroup>
                              {templates.map((t) => (
                                <SelectItem key={t.id} value={`tpl:${t.id}`}>{t.name}</SelectItem>
                              ))}
                            </SelectGroup>
                          )}
                          {savedDielines && savedDielines.length > 0 && (
                            <SelectGroup>
                              {savedDielines.map((d) => (
                                <SelectItem key={d.id} value={`exact:${d.id}`}>{d.name} (exact)</SelectItem>
                              ))}
                            </SelectGroup>
                          )}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-1.5">
                      <Input
                        placeholder={`default: ${isTemplate ? `T${i + 1}` : isFixed ? 'saved name' : `${r.source}${i + 1}`}`}
                        value={r.name}
                        onChange={(e) => patch(i, { name: e.target.value })}
                        className="h-8 w-36"
                      />
                    </td>
                    {(['L', 'W', 'D'] as const).map((k) => (
                      <td key={k} className="px-1.5">
                        <Input
                          type="number"
                          title={isFixed ? 'Resizing an exact import stretches its traced outline — non-uniform L/W/H can distort curves and notches.' : undefined}
                          value={r[k]}
                          onChange={(e) => patch(i, { [k]: Number(e.target.value) } as Partial<Row>)}
                          className={`h-8 w-20 text-right tabular-nums ${isFixed ? 'border-amber-400 focus-visible:ring-amber-400' : ''}`}
                        />
                      </td>
                    ))}
                    <td className="px-1.5">
                      <Input
                        type="number"
                        value={r.qty}
                        onChange={(e) => patch(i, { qty: Number(e.target.value) })}
                        className="h-8 w-20 text-right tabular-nums"
                      />
                    </td>
                    <td className="px-1.5 text-right">
                      <Input
                        type="number"
                        min={1}
                        step={1}
                        placeholder="auto"
                        aria-label={`Lock ups for SKU ${i + 1}`}
                        value={r.lockUps ?? ''}
                        onChange={(e) => patch(i, { lockUps: e.target.value })}
                        className="h-8 w-20 text-right tabular-nums"
                      />
                    </td>
                    <td className="px-1.5">
                      <select
                        aria-label={`Grain or flute direction for SKU ${i + 1}`}
                        value={r.grainDir ?? 'auto'}
                        onChange={(e) => patch(i, { grainDir: e.target.value === 'auto' ? undefined : (e.target.value as 'w' | 'h') })}
                        className="border-input bg-background h-8 rounded-md border px-1.5 text-sm"
                      >
                        <option value="auto">Auto</option>
                        <option value="h">↕ up–down</option>
                        <option value="w">↔ across</option>
                      </select>
                    </td>
                    <td className="px-1.5 text-right">
                      <Input
                        type="number"
                        min={0}
                        placeholder="auto"
                        disabled={isTemplate}
                        title={isFixed ? 'Stretches just the glue-flap panel from its crease — a big change can distort a curved flap corner.' : undefined}
                        value={r.glueFlapWidth}
                        onChange={(e) => patch(i, { glueFlapWidth: e.target.value })}
                        className={`h-8 w-20 text-right tabular-nums ${isFixed ? 'border-amber-400 focus-visible:ring-amber-400' : ''}`}
                      />
                    </td>
                    <td className="px-1.5 text-right">
                      <Input
                        type="number"
                        min={0}
                        placeholder="auto"
                        disabled={isTemplate}
                        title={isFixed ? 'Stretches just the tuck-flap panel(s) from their crease — a big change can distort a curved flap corner.' : undefined}
                        value={r.lidDepth}
                        onChange={(e) => patch(i, { lidDepth: e.target.value })}
                        className={`h-8 w-20 text-right tabular-nums ${isFixed ? 'border-amber-400 focus-visible:ring-amber-400' : ''}`}
                      />
                    </td>
                    <td className="px-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => setProcessPickerRow(i)}
                        title="Processes that apply to just this SKU, on top of any job-wide ones"
                      >
                        <ListChecks className="size-3.5" />
                        {(r.processes ?? []).length || 'none'}
                      </Button>
                    </td>
                    <td className="pr-1.5 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive size-7"
                        disabled={rows.length === 1}
                        onClick={() => removeRow(i)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {processes && processes.length > 0 && (
          <div className="mt-3 flex items-center gap-2 text-sm">
            <span className="text-muted-foreground text-xs font-medium uppercase">Job-wide processes</span>
            <Button size="sm" variant="outline" className="h-8" onClick={() => setShowJobProcessPicker(true)}>
              <ListChecks className="size-3.5" />
              {jobProcesses.length > 0 ? jobProcesses.map((id) => processes.find((p) => p.id === id)?.name ?? id).join(', ') : 'none'}
            </Button>
          </div>
        )}

        {showDims && items && items.length > 0 && (
          <>
            <div className="mt-3 flex flex-wrap items-start gap-3">
              {items.map((it, i) => (
                <DimensionPreview
                  key={i}
                  dieline={it.dieline}
                  label={rows[i]?.name?.trim() || skuSourceLabel(rows[i]?.source ?? '', templates, savedDielines)}
                />
              ))}
            </div>
            <p className="text-muted-foreground mt-2 text-xs">
              L and W set the box's footprint (the top/bottom opening); H sets how tall it stands — together these three set the volume.
              Paste flap and Open flap only add flap material to glue or close the box; they don't change L × W × H.
            </p>
          </>
        )}
      </div>

      <div className={`bg-background mx-4 mt-4 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-sm shadow-xs ${mode === 'auto' && !generated ? 'hidden' : ''}`}>
        {mode === 'auto' && !generated ? null : mode === 'auto' && error ? (
          <span className="text-destructive">{error}</span>
        ) : mode === 'auto' && result ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{result.layout.strategy ?? result.method}</Badge>
              {result.scaleFactor > 1 && <Badge>scaled ×{result.scaleFactor}</Badge>}
              <Stat k="ups" v={result.ups.join(' / ')} />
              <Stat k="run length" v={`${result.runLength.toLocaleString()} sheets`} />
              <Stat k="overrun" v={result.totalOverrun.toLocaleString()} />
              <Stat k="sheet fill" v={`${(100 - result.wastePct).toFixed(1)}%`} />
              {corCheck && <Stat k="web trim" v={`${corCheck.trimPct}% · ${corCheck.lanes} lane${corCheck.lanes > 1 ? 's' : ''}`} title="Board lost to edge trim and width-step rounding across the web" />}
              {corCheck && <Stat k="total waste" v={`${totalWastePct(result.wastePct, corCheck.trimPct)}%`} title="Sheet waste plus web trim" />}
              <Stat k="colors" v={`${totalColors} (${frontColor}F/${backColor}B)`} />
              {consumed && (
                <Stat
                  k="consumed sheet"
                  v={`${Math.ceil(consumed.w)} × ${Math.ceil(consumed.h)} mm`}
                  title={consumed.note}
                />
              )}
              {fitPaper && fitPaper.name !== sheet?.name && (
                <Badge variant="outline">fits on {fitPaper.name}</Badge>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => exportGang('svg')}>
                <Download /> SVG
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportGang('dxf')}>
                <FileDown /> DXF
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportGang('cf2')} title="Die rules for the die-maker">
                <FileDown /> CF2
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportGang('pdf')} title="1:1 proof with registration marks and job block — choose Save as PDF at 100%">
                <FileDown /> PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowJson(true)}>
                <Braces /> JSON
              </Button>
            </div>
          </>
        ) : mode === 'manual' ? (
          <>
            <span className="text-muted-foreground text-xs">
              drag SKUs onto the sheet · drag to move · ⌫ to delete
            </span>
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={!result?.layout.placements.length}
                onClick={() =>
                  manualH.set(
                    (result?.layout.placements ?? []).map((p) => ({
                      id: Math.random().toString(36).slice(2, 9),
                      index: p.index,
                      x: p.x,
                      y: p.y,
                      rot: p.rot as 0 | 90 | 180 | 270,
                    })),
                  )
                }
              >
                <Wand2 /> Auto-arrange
              </Button>
              <Button size="sm" variant="outline" disabled={!manual.length} onClick={() => manualH.set([])}>
                <Trash2 /> Clear
              </Button>
              <Button size="sm" variant="outline" disabled={!manual.length} onClick={() => exportGang('svg')}>
                <Download /> SVG
              </Button>
              <Button size="sm" variant="outline" disabled={!manual.length} onClick={() => exportGang('dxf')}>
                <FileDown /> DXF
              </Button>
              <Button size="sm" variant="outline" disabled={!manual.length} onClick={() => exportGang('cf2')} title="Die rules for the die-maker">
                <FileDown /> CF2
              </Button>
              <Button size="sm" variant="outline" disabled={!manual.length} onClick={() => exportGang('pdf')} title="1:1 proof with registration marks and job block — choose Save as PDF at 100%">
                <FileDown /> PDF
              </Button>
            </div>
          </>
        ) : null}
      </div>

      {mode === 'manual' ? (
        items && sheet ? (
          <div className="bg-background mx-4 mt-4 h-[70vh] min-h-[420px] shrink-0 overflow-hidden rounded-xl border shadow-xs">
            <ErrorBoundary>
              <ManualSheet
                sheetW={sheet.w}
                sheetH={sheet.h}
                sheetName={sheet.name}
                grain={grain}
                press={press}
                skus={items.map((it, i) => ({
                  label: it.label ?? `SKU${i + 1}`,
                  dieline: it.dieline,
                  grainLock: it.grainLock ?? true,
                  grainAxis: blankFootprint(it.dieline, it.footprint).grainAxis,
                }))}
                placements={manual}
                knifeGap={gapUsed}
                onChange={manualH.set}
                onUndo={manualH.undo}
                onRedo={manualH.redo}
                canUndo={manualH.canUndo}
                canRedo={manualH.canRedo}
              />
            </ErrorBoundary>
          </div>
        ) : (
          <div className="text-muted-foreground flex flex-1 items-center justify-center text-sm">
            {itemsError ?? error ?? 'add SKUs and pick a sheet to start placing'}
          </div>
        )
      ) : showResult && result ? (
        // the whole workbench (SKU editor + this result) is one page-level
        // scroll area (see the root div's overflow-y-auto) — the sheet keeps
        // its own generous height and the per-SKU table sits right below it
        // in normal document flow, so it only comes into view if you scroll
        <div className="bg-background mx-4 mt-4 shrink-0 overflow-hidden rounded-xl border shadow-xs">
          <div className="h-[70vh] min-h-[420px]">
            <SheetView
              result={result.layout}
              press={press}
              dielines={dielines}
              labels={items?.map((it) => it.label ?? '')}
            />
          </div>
          <div className="border-t p-4">
            <div className="label-caps mb-2">Per SKU</div>
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  <th className="py-1">SKU</th>
                  <th>ups</th>
                  <th>required</th>
                  <th>produced</th>
                  <th>overrun</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {result.perSku.map((s) => (
                  <tr key={s.index} className="border-t">
                    <td className="py-1 font-medium">{s.label}</td>
                    <td>{s.ups}</td>
                    <td>{s.required.toLocaleString()}</td>
                    <td>{s.produced.toLocaleString()}</td>
                    <td className={s.overrun > s.required * 0.15 ? 'text-destructive' : ''}>
                      {s.overrun.toLocaleString()} ({s.overrunPct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="text-muted-foreground mx-4 mt-4 flex min-h-64 flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-sm">
          <Play className="size-6 opacity-50" />
          {mode === 'auto' ? (itemsError ?? 'Add your SKUs above, then press Generate to solve the sheet.') : (error ?? 'add SKUs to solve a gang')}
        </div>
      )}

      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          onGenerate={() => {
            setShowSettings(false);
            setGenerated(true);
          }}
          isGenerateAction={mode === 'auto'}
          sheets={customRow ? [customRow, ...sheets] : sheets}
          erpSheets={erpSheets}
          erpMachines={erpMachines}
          corrugator={
            corrugated
              ? {
                  rules: cor,
                  onChange: setCor,
                  check: corCheck,
                  custom: sheet?.id === 'custom' ? { w: sheet.w, h: sheet.h, set: (c) => setCustomSheet((p) => ({ ...p, ...c })) } : undefined,
                  onSnap: sheet?.id === 'custom' ? () => setCustomSheet(fitCorrugatorSheet({ w: sheet.w, h: sheet.h, grain }, cor)) : undefined,
                }
              : undefined
          }
          sheetId={sheetId}
          setSheetId={setSheetId}
          onPickPaper={pickPaper}
          pressKey={pressKey}
          selectPress={selectPress}
          onPickMachine={pickMachine}
          gripper={gripper}
          setGripper={setGripper}
          grain={grain}
          setGrain={setGrain}
          scrap={scrap}
          setScrap={setScrap}
          overrunTol={overrunTol}
          setOverrunTol={setOverrunTol}
          knifeGap={knifeGap}
          setKnifeGap={setKnifeGap}
          freeRotate={freeRotate}
          setFreeRotate={setFreeRotate}
          freeRotateMoot={freeRotateMoot}
          customDie={customDie}
          setCustomDie={toggleCustomDie}
          thumbNotch={thumbNotch}
          setThumbNotch={setThumbNotch}
          frontColor={frontColor}
          setFrontColor={setFrontColor}
          backColor={backColor}
          setBackColor={setBackColor}
          suggestion={suggestion}
        />
      )}

      {showManageJobs && (
        <ManageJobsDialog
          jobs={layouts.map((l) => {
            const skus = l.data.rows ?? [];
            return {
              id: l.id,
              name: l.name,
              updatedAt: l.updatedAt,
              summary: `${skus.length} SKU${skus.length === 1 ? '' : 's'}`,
              haystack: skus
                .map((r) => `${r.name} ${skuSourceLabel(r.source, templates, savedDielines)} ${r.L} ${r.W} ${r.D}`)
                .join(' ')
                .toLowerCase(),
            };
          })}
          activeId={layoutId}
          onOpen={(id) => {
            loadLayout(id);
            setShowManageJobs(false);
          }}
          onDuplicate={duplicateLayout}
          onDelete={deleteLayout}
          onClose={() => setShowManageJobs(false)}
        />
      )}

      {showCompare && items && (
        <CompareDialog
          items={items}
          solveOpts={solveOpts}
          sheets={erpSheets ?? []}
          presses={erpMachines ?? []}
          slabs={erpMachineSlabs ?? []}
          current={{ sheetId: sheet?.id ?? '', machineId: pressKey }}
          costBase={costBase}
          skus={costSkus()}
          onUse={(sheet, machine) => {
            setSheetId(sheet);
            selectPress(machine);
            setPaperRate(0);
            setMachineRate(0);
            setShowCompare(false);
          }}
          onClose={() => setShowCompare(false)}
        />
      )}

      {showJson && <JsonDialog data={buildCostingJson()} onClose={() => setShowJson(false)} />}

      {showJobProcessPicker && (
        <ProcessPickerDialog
          title="Job-wide processes"
          processes={processes ?? []}
          selected={jobProcesses}
          onToggle={toggleJobProcess}
          onClose={() => setShowJobProcessPicker(false)}
        />
      )}

      {showCost && (
        <CostDialog
          jobName={name}
          breakdown={buildCostBreakdown()}
          sizes={rows.map((r) => `${r.L} × ${r.W} × ${r.D}`)}
          canQuote={canQuote}
          paperRate={paperRate}
          setPaperRate={setPaperRate}
          autoPaperRate={autoPaperRate}
          machineRate={machineRate}
          setMachineRate={setMachineRate}
          processRates={processRates}
          setProcessRates={setProcessRates}
          usedProcesses={(processes ?? []).filter((p) =>
            jobProcesses.includes(p.id) || rows.some((r) => (r.processes ?? []).includes(p.id)),
          )}
          onClose={() => setShowCost(false)}
        />
      )}

      {processPickerRow != null && rows[processPickerRow] && (
        <ProcessPickerDialog
          title={`Processes — ${rows[processPickerRow]!.name?.trim() || skuSourceLabel(rows[processPickerRow]!.source, templates, savedDielines)}`}
          processes={processes ?? []}
          selected={rows[processPickerRow]!.processes ?? []}
          onToggle={(id) => toggleRowProcess(processPickerRow, id)}
          onClose={() => setProcessPickerRow(null)}
        />
      )}

      {/* floating next-action buttons — Generate/Regenerate while there's SKUs to
          solve, Cost once there's a result to price out */}
      <div className="fixed right-4 bottom-4 z-50 flex gap-2">
        {/* lists paper and press prices side by side — internal only */}
        {canQuote && showResult && result && (erpMachines?.length ?? 0) > 0 && (
          <Button size="lg" variant="outline" className="shadow-lg" onClick={() => setShowCompare(true)}>
            <Scale /> Compare
          </Button>
        )}
        {showResult && result && (
          <Button size="lg" variant="outline" className="shadow-lg" onClick={() => setShowCost(true)}>
            <Receipt /> Cost
          </Button>
        )}
        {mode === 'auto' && (
          <Button size="lg" className="shadow-lg" onClick={() => setShowSettings(true)}>
            <Play /> {generated ? 'Regenerate' : 'Generate'}
          </Button>
        )}
      </div>
    </div>
  );
}

/** paper, machine & press-run settings — collected in one place, opened by Generate
 * (auto mode) or the "Sheet & press" button (manual mode, which has no solve step) */
function SettingsModal({
  onClose,
  onGenerate,
  isGenerateAction,
  sheets,
  erpSheets,
  erpMachines,
  corrugator,
  sheetId,
  setSheetId,
  onPickPaper,
  pressKey,
  selectPress,
  onPickMachine,
  gripper,
  setGripper,
  grain,
  setGrain,
  scrap,
  setScrap,
  overrunTol,
  setOverrunTol,
  knifeGap,
  setKnifeGap,
  freeRotate,
  setFreeRotate,
  freeRotateMoot,
  customDie,
  setCustomDie,
  thumbNotch,
  setThumbNotch,
  frontColor,
  setFrontColor,
  backColor,
  setBackColor,
  suggestion,
}: {
  onClose: () => void;
  onGenerate: () => void;
  isGenerateAction: boolean;
  sheets: SheetRow[];
  /** live paper stock from the ERP, offered alongside the locally-saved sheets */
  erpSheets?: ErpSheetRow[];
  /** live machine masters from the ERP, for the "does this paper run on this machine" hint */
  erpMachines?: ErpMachineRow[];
  /** corrugated job only: the corrugator's limits, how the chosen sheet measures up, and the custom sheet's size */
  corrugator?: {
    rules: CorrugatorRules;
    onChange: (r: CorrugatorRules) => void;
    check: CorrugatorCheck | null;
    custom?: { w: number; h: number; set: (c: { w?: number; h?: number }) => void };
    onSnap?: () => void;
  };
  sheetId: string;
  setSheetId: (id: string) => void;
  /** picking a paper fills in its best matching machine too, so you're never
   * left with a job on paper the chosen machine can't even run */
  onPickPaper: (id: string) => void;
  pressKey: string;
  selectPress: (id: string) => void;
  /** picking a machine fills in its best matching paper too, symmetric with `onPickPaper` */
  onPickMachine: (id: string) => void;
  gripper: number;
  setGripper: (n: number) => void;
  grain: 'w' | 'h';
  setGrain: (g: 'w' | 'h') => void;
  scrap: number;
  setScrap: (n: number) => void;
  overrunTol: number;
  setOverrunTol: (n: number) => void;
  knifeGap: number;
  setKnifeGap: (n: number) => void;
  freeRotate: boolean;
  setFreeRotate: (v: boolean) => void;
  /** every SKU is corrugated, so its flutes stay along the sheet whatever this is set to */
  freeRotateMoot: boolean;
  customDie: boolean;
  setCustomDie: (v: boolean) => void;
  thumbNotch: boolean;
  setThumbNotch: (v: boolean) => void;
  frontColor: number;
  setFrontColor: (n: number) => void;
  backColor: number;
  setBackColor: (n: number) => void;
  suggestion: { machine: ErpMachineRow; sheet: ErpSheetRow; result: SolveResult } | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closing on backdrop click is intentional, native <dialog> semantics
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
      className="bg-card text-card-foreground m-auto w-full max-w-lg rounded-lg border p-0 shadow-lg backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Paper, machine &amp; run settings</h2>
        <Button size="icon" variant="ghost" className="size-7" onClick={() => dialogRef.current?.close()}>
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-4">
        <Row2 label="Paper (sheet)">
          <SearchSelect
            className="w-52"
            value={sheetId}
            onChange={onPickPaper}
            placeholder="none — add in Masters"
            title="Paper (sheet)"
            items={[...sheets, ...(erpSheets ?? [])].map((s) => ({
              id: s.id,
              label: s.name,
              sub: `${s.w}×${s.h}${'gsm' in s && s.gsm ? ` · ${s.gsm}gsm` : ''}`,
            }))}
          />
        </Row2>
        {erpMachines && erpMachines.length > 0 && (() => {
          const chosen = [...sheets, ...(erpSheets ?? [])].find((s) => s.id === sheetId);
          const fits = machinesForSheet(chosen, erpMachines);
          return chosen ? (
            <p className="text-muted-foreground -mt-1.5 text-[11px]">
              {fits.length > 0 ? `Fits: ${fits.join(', ')}` : 'Fits no known ERP machine — check size'}
            </p>
          ) : null;
        })()}

        {corrugator?.custom && (
          <>
            <Row2 label="Sheet width">
              <Input type="number" min={0} step={10} value={corrugator.custom.w} onChange={(e) => corrugator.custom?.set({ w: Number(e.target.value) })} className="w-52" />
            </Row2>
            <Row2 label="Sheet height">
              <Input type="number" min={0} step={10} value={corrugator.custom.h} onChange={(e) => corrugator.custom?.set({ h: Number(e.target.value) })} className="w-52" />
            </Row2>
          </>
        )}
        {corrugator && (
          <div className="rounded-md border p-3">
            <h3 className="mb-2 text-xs font-semibold">Corrugator</h3>
            <CorrugatorPanel rules={corrugator.rules} onChange={corrugator.onChange} check={corrugator.check} onSnap={corrugator.onSnap} />
          </div>
        )}

        <Row2 label="Machine">
          <SearchSelect
            className="w-52"
            value={pressKey}
            onChange={onPickMachine}
            placeholder="none — check the ERP connection"
            title="Machine"
            items={(erpMachines ?? []).map((m) => ({
              id: m.id,
              label: m.name,
              sub: m.maxLength && m.maxWidth ? `≤${m.maxLength}×${m.maxWidth}` : undefined,
            }))}
          />
        </Row2>

        {suggestion && (
          <button
            type="button"
            onClick={() => {
              setSheetId(suggestion.sheet.id);
              selectPress(suggestion.machine.id);
            }}
            className={`hover:bg-accent flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs ${
              sheetId === suggestion.sheet.id && pressKey === suggestion.machine.id ? 'border-primary bg-accent' : ''
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Wand2 className="text-muted-foreground size-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                <span className="font-medium">{suggestion.sheet.name}</span> on{' '}
                <span className="font-medium">{suggestion.machine.name}</span>
              </span>
            </span>
            <span className="text-muted-foreground shrink-0 tabular-nums">
              ups {suggestion.result.ups.join('/')} · {suggestion.result.runLength.toLocaleString()} sheets ·{' '}
              {(100 - suggestion.result.wastePct).toFixed(0)}% fill
            </span>
          </button>
        )}

        <Row2 label="Gripper">
          <Input
            type="number"
            min={0}
            step={1}
            value={gripper}
            onChange={(e) => setGripper(Math.max(0, Number(e.target.value)))}
            className="w-52"
          />
        </Row2>
        <Row2 label="Front color">
          <Input
            type="number"
            min={0}
            step={1}
            value={frontColor}
            onChange={(e) => setFrontColor(Math.max(0, Number(e.target.value)))}
            className="w-52"
          />
        </Row2>
        <Row2 label="Back color">
          <Input
            type="number"
            min={0}
            step={1}
            value={backColor}
            onChange={(e) => setBackColor(Math.max(0, Number(e.target.value)))}
            className="w-52"
          />
        </Row2>
        <Row2 label="Paper grain">
          <Select value={grain} onValueChange={(v) => setGrain(v as 'w' | 'h')}>
            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="h">along height ↕</SelectItem>
              <SelectItem value="w">along width ↔</SelectItem>
            </SelectContent>
          </Select>
        </Row2>
        <Row2 label="Scrap %">
          <Input type="number" min={0} step={1} value={scrap} onChange={(e) => setScrap(Number(e.target.value))} className="w-52" />
        </Row2>
        <Row2 label="Max overrun +%">
          <Input type="number" min={0} step={5} value={overrunTol} onChange={(e) => setOverrunTol(Number(e.target.value))} className="w-52" />
        </Row2>
        <Row2 label="Knife gap">
          <Input
            type="number"
            min={0}
            step={1}
            value={knifeGap}
            onChange={(e) => setKnifeGap(Number(e.target.value))}
            className="w-52"
          />
        </Row2>
        <div className="flex items-center justify-between">
          <Label htmlFor="freeRot">Free rotate (ignore grain)</Label>
          <Switch id="freeRot" checked={freeRotate && !freeRotateMoot} disabled={freeRotateMoot} onCheckedChange={setFreeRotate} />
        </div>
        {freeRotateMoot && (
          <p className="text-muted-foreground -mt-1 text-[11px]">Corrugated blanks always keep their flutes along the sheet, so they never rotate freely.</p>
        )}
        <div className="flex items-center justify-between">
          <Label htmlFor="customDie">Custom die (1mm bridge preset)</Label>
          <Switch id="customDie" checked={customDie} onCheckedChange={setCustomDie} />
        </div>
        <p className="text-muted-foreground -mt-1 text-[11px]">
          A true common-line die (adjacent blanks share one cut) can run knife gap all the way to 0.
        </p>
        <div className="flex items-center justify-between">
          <Label htmlFor="thumbNotch">Thumb notch (tuck styles)</Label>
          <Switch id="thumbNotch" checked={thumbNotch} onCheckedChange={setThumbNotch} />
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t px-4 py-3">
        <Button variant="outline" onClick={() => dialogRef.current?.close()}>
          Cancel
        </Button>
        <Button onClick={onGenerate}>
          <Play /> {isGenerateAction ? 'Generate' : 'Done'}
        </Button>
      </div>
    </dialog>
  );
}

/** the full costing payload for this generated run, viewable and copyable —
 * built once (when the button is clicked) rather than kept live, since it's
 * a snapshot of "what Generate just produced", not something that should
 * silently change under you while the dialog is open */
function JsonDialog({ data, onClose }: { data: unknown; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);
  const text = JSON.stringify(data, null, 2);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closing on backdrop click is intentional, native <dialog> semantics
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
      className="bg-card text-card-foreground m-auto w-full max-w-2xl rounded-lg border p-0 shadow-lg backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Costing JSON</h2>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(text).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            <Copy /> {copied ? 'Copied!' : 'Copy'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadText(`gang_costing_${slug(String((data as { job?: { name?: string } })?.job?.name ?? 'job'))}.json`, text, 'application/json')}
          >
            <Download /> Download
          </Button>
          <Button size="icon" variant="ghost" className="size-7" onClick={() => dialogRef.current?.close()}>
            <X className="size-4" />
          </Button>
        </div>
      </div>
      <pre className="max-h-[70vh] overflow-auto p-4 text-xs">{text}</pre>
    </dialog>
  );
}

/** checklist of every available process, for the processes specific to one SKU */
function ProcessPickerDialog({
  title,
  processes,
  selected,
  onToggle,
  onClose,
}: {
  title: string;
  processes: ProcessRow[];
  selected: string[];
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t
      ? processes.filter((p) => p.name.toLowerCase().includes(t) || p.typeOfCharges?.toLowerCase().includes(t))
      : processes;
  }, [processes, q]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closing on backdrop click is intentional, native <dialog> semantics
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
      className="bg-card text-card-foreground m-auto w-full max-w-md rounded-lg border p-0 shadow-lg backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Button size="icon" variant="ghost" className="size-7" onClick={() => dialogRef.current?.close()}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="p-3 pb-0">
        <Input autoFocus placeholder="search processes…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex max-h-96 flex-col gap-1 overflow-auto p-3">
        {results.length === 0 ? (
          <p className="text-muted-foreground p-2 text-sm">{processes.length === 0 ? 'No processes configured.' : `No match for "${q}".`}</p>
        ) : (
          results.map((p) => (
            <label key={p.id} className="hover:bg-accent flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm">
              <input type="checkbox" checked={selected.includes(p.id)} onChange={() => onToggle(p.id)} />
              <span className="flex-1">{p.name}</span>
              {p.typeOfCharges && <span className="text-muted-foreground text-xs">{p.typeOfCharges}</span>}
              <span className="text-muted-foreground w-16 shrink-0 text-right text-xs tabular-nums">{Number(p.rate.toPrecision(6))}</span>
            </label>
          ))
        )}
      </div>
    </dialog>
  );
}

function Row2({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
/** full name for a SKU's source, for a hover tooltip on the (possibly truncated) picker */
function skuSourceLabel(source: string, templates: TemplateRow[], savedDielines?: SavedDielineRow[]): string {
  if (source.startsWith('tpl:')) return templates.find((t) => t.id === source.slice(4))?.name ?? source;
  if (source.startsWith('exact:')) return savedDielines?.find((d) => d.id === source.slice(6))?.name ?? source;
  return CODED_STYLES.find((s) => s.value === source)?.label ?? source;
}

/** KPI tile (DESIGN.md stat tile) */
function Stat({ k, v, title }: { k: string; v: string; title?: string }) {
  return (
    <span className="bg-muted/50 flex flex-col rounded-lg px-3 py-1.5" title={title}>
      <span className="text-muted-foreground text-[11px] leading-tight">{k}</span>
      <span className="font-semibold tabular-nums">{v}</span>
    </span>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
