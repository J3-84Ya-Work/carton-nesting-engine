# Carton Dynamic Layout + Gang Job System — Build Plan

> Standalone project. Scope: parametric carton dielines (RTE, STE, Auto-bottom),
> single-SKU imposition, multi-SKU gang job, full production output (SVG / PDF / DXF / CF2).
> Targets sheet-fed **offset** and **digital** cut-sheet. Web/flexo out of scope for v1.

---

## 1. Architecture — two engines + a shell

```
┌─────────────────────────────────────────────────────────────┐
│  apps/web  (Next.js)                                         │
│  editor UI · job builder · previews · exports · masters CRUD │
└───────────────┬─────────────────────────┬───────────────────┘
                │                         │
     ┌──────────▼─────────┐    ┌──────────▼──────────┐
     │ packages/geometry  │    │ packages/nesting    │
     │ dims → dieline      │    │ dielines + qty →    │
     │ (pure TS, 0 deps)  │    │ sheet imposition    │
     └──────────┬─────────┘    └──────────┬──────────┘
                └────────────┬────────────┘
                   ┌─────────▼──────────┐
                   │ packages/dieline-io│
                   │ SVG · PDF · DXF·CF2│
                   └────────────────────┘
```

**Rule:** `geometry` and `nesting` are framework-free, dependency-free, fully unit-tested.
The web app is a thin shell. Anything that could run in a Node script must not import React.

---

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript 5.x, `strict: true` | one language across engines + UI |
| Runtime | Node 20 LTS | stable, native `structuredClone`, test runner |
| Monorepo | pnpm workspaces + Turborepo | share engine packages, cache builds |
| Web framework | Next.js 15 (App Router) + React 19 | SSR for reports, RSC for masters, one deploy |
| Styling | Tailwind CSS + shadcn/ui (Radix) | fast, accessible components, no design debt |
| Editor state | Zustand | dieline/job state without Redux ceremony |
| Rendering | **native inline SVG** | dieline + imposition are line art; no canvas lib |
| Pan/zoom | custom `viewBox` transform (~40 lines) | avoid a lib for one gesture |
| Schema / validation | Zod | one source of truth for types + runtime checks at trust boundaries |
| DB | PostgreSQL + Prisma | jobs, SKUs, board masters, press masters, saved layouts |
| — dev start | SQLite via Prisma | zero infra until multi-user |
| PDF export | `pdf-lib` | pure JS, client or server, no headless Chrome |
| DXF export | hand-rolled ASCII DXF R12 writer (~150 lines) | spec is trivial for LINE/LWPOLYLINE; no maintained lib worth the dep |
| CF2 export | hand-rolled CF2 writer | plain text; die-makers need it; no JS lib exists |
| Gang qty solver | brute-force / greedy in TS (Phase 4b) | search space tiny (≤6 SKUs). Add `glpk.js` only if it provably falls short |
| Polygon ops (Phase 6) | `@flatten-js/core` | true-shape nesting only; **not v1** |
| Testing (engines) | Vitest | fast, TS-native, `expect` |
| Testing (app) | Playwright | export files + editor flows |
| Lint / format | Biome | one tool, fast, replaces eslint+prettier |
| CI | GitHub Actions | typecheck · test · build on PR |
| Deploy | Vercel (web) + Neon/Supabase (Postgres) | or Docker if on-prem needed |

**Dependency policy:** every new dep needs a one-line justification in the PR. Engines stay at zero.

---

## 3. Repo layout

```
carton-gang/
├─ package.json            # pnpm workspace root
├─ turbo.json
├─ biome.json
├─ tsconfig.base.json
├─ PLAN.md                 # this file
├─ CLAUDE.md               # agent working rules (see §8)
├─ packages/
│  ├─ geometry/
│  │  ├─ src/
│  │  │  ├─ types.ts       # Segment, Dieline, Product, Board, units
│  │  │  ├─ units.ts       # mm helpers, caliper↔gsm tables
│  │  │  ├─ styles/
│  │  │  │  ├─ rte.ts      # reverse tuck end
│  │  │  │  ├─ ste.ts      # straight tuck end
│  │  │  │  └─ autobottom.ts
│  │  │  ├─ styles/config/*.json   # flap/notch defaults per style
│  │  │  ├─ bbox.ts
│  │  │  └─ index.ts
│  │  └─ test/*.test.ts
│  ├─ nesting/
│  │  ├─ src/
│  │  │  ├─ types.ts       # Sheet, Press, GangJob, Placement
│  │  │  ├─ grain.ts       # grain lock rules
│  │  │  ├─ shelf-packer.ts
│  │  │  ├─ single-sku.ts  # step & repeat + waste
│  │  │  ├─ gang.ts        # placement + qty balancing
│  │  │  └─ index.ts
│  │  └─ test/*.test.ts
│  └─ dieline-io/
│     ├─ src/{svg,pdf,dxf,cf2}.ts
│     └─ test/*.test.ts
└─ apps/
   └─ web/
      ├─ app/
      │  ├─ layout/[style]/page.tsx     # dynamic carton editor
      │  ├─ gang/page.tsx               # gang job builder
      │  ├─ masters/{board,press}/…     # CRUD
      │  └─ api/export/[fmt]/route.ts
      ├─ components/
      └─ lib/store.ts
```

---

## 4. Core data model (`packages/geometry/src/types.ts`)

```ts
type Mm = number;                       // ALL geometry in millimetres

type SegType = 'cut' | 'crease' | 'perf' | 'bleed' | 'score-half' | 'text';

interface Segment { x1: Mm; y1: Mm; x2: Mm; y2: Mm; type: SegType; layer?: string; }

interface Product { L: Mm; W: Mm; D: Mm; }          // internal dims

interface Board {
  caliper: Mm;                          // e.g. 0.45
  gsm: number;
  grade: 'FBB' | 'SBS' | 'CCNB' | 'kraft';
  grain: 'along-L' | 'along-W';         // machine direction of the board
}

interface StyleOpts {
  glueFlapSide?: 'left' | 'right';
  glueFlapWidth?: Mm;                   // default min(15, W*0.6)
  tuckDepth?: Mm;                       // default 0.7 * W, capped
  dustFlapClearance?: Mm;
  thumbNotch?: boolean;
  hangHole?: 'euro' | 'round' | null;
  bleed?: Mm;                           // default 3
}

interface Dieline {
  style: 'RTE' | 'STE' | 'AUTOBOTTOM';
  product: Product;
  board: Board;
  opts: Required<StyleOpts>;
  segments: Segment[];
  bbox: { w: Mm; h: Mm };
  scoresAxis: 'horizontal' | 'vertical'; // main body scores direction
  meta: { blankWidth: Mm; blankHeight: Mm; areaMm2: Mm; };
}
```

```ts
// packages/nesting/src/types.ts
interface Press {
  name: string;
  process: 'offset' | 'digital';
  sheetMin: { w: Mm; h: Mm };
  sheetMax: { w: Mm; h: Mm };
  gripper: Mm;                          // e.g. 12
  sideLay: Mm;                          // e.g. 5
  maxColors?: number;
}

interface Sheet { w: Mm; h: Mm; grain: 'along-w' | 'along-h'; }

interface GangItem { dieline: Dieline; qtyRequired: number; lockUps?: number; }

interface GangJob {
  items: GangItem[];
  press: Press;
  sheet: Sheet;
  knifeGap: Mm;                         // 6–10, stripping clearance
  allowRotate: boolean;                 // subject to per-item grain lock
  scrapPct: number;                     // 0.03–0.08
}

interface Placement { itemIndex: number; x: Mm; y: Mm; rot: 0 | 90; ups: number; }

interface GangResult {
  placements: Placement[];
  upsPerSku: number[];
  runLength: number;                    // impressions
  overrun: number[];                    // per SKU, cartons over target
  sheetFillPct: number;
  wastePct: number;
  sheetsNeeded: number;
}
```

---

## 5. Geometry conventions (follow everywhere)

- **Units:** millimetres, `number`. No pixels, no points, no inches inside engines. Convert only at IO edges.
- **Origin:** top-left. `+x` right, `+y` down. SVG matches directly.
- **Colours (standard, in SVG/PDF):** cut = `#ff0000`, crease = `#0000ff`, perf = `#00a000`, bleed = `#00a0a0`.
- **Fold allowance:** add `~1 × caliper` per parallel body crease. Expose as a per-press calibration knob — real board pull differs by machine and stock.
- **Blank width (tuck styles):** `Σ(panel widths) + glueFlapWidth`, panels = `D, W, D, W`.
- **Tuck depth:** `min(userOverride ?? 0.7*W, maxTuck)`. **Dust flap:** `W/2 − dustFlapClearance`.
- **Grain:** main body scores run **perpendicular** to board grain. `nesting/grain.ts` enforces the lock; rotation is only offered when grain still resolves.
- **Bleed:** default 3 mm outward on outer cut contour. Shared bleed between ganged blanks handled in `dieline-io`, not geometry.
- **Determinism:** style functions are pure. Same input → byte-identical segments. Enables snapshot tests.

---

## 6. Phased delivery — with acceptance criteria

### Phase 0 — Foundation
- pnpm workspace, Turbo, Biome, tsconfig base, CI green.
- `geometry/types.ts` + `units.ts` (gsm↔caliper tables for FBB/SBS/CCNB/kraft).
- **Done when:** `pnpm test` runs; a `demo()` asserts a hand-calculated blank width for one known carton.

### Phase 1 — Parametric carton library
- `styles/rte.ts`, `styles/ste.ts`, `styles/autobottom.ts` → `Dieline`.
- Per-style JSON config for flap/notch/glue defaults; formula reads config.
- **Done when:** each style's blank width == `Σpanels + glueFlap` (test); auto-bottom lock-tab geometry closes; snapshot tests locked.

### Phase 2 — Dieline geometry + preview
- `dieline-io/svg.ts`: `Dieline → SVG` (colour by type, dimension labels).
- Web: `app/layout/[style]/page.tsx` — enter L/W/D + board, live SVG, pan/zoom.
- **Done when:** typing dims re-renders a correct RTE/STE/auto-bottom dieline; SVG opens clean in Illustrator with layers.

### Phase 3 — Single-SKU imposition
- `nesting/single-sku.ts`: step & repeat on a sheet. Gripper, side lay, knife gap, grain lock. Try 0° and 90°, pick lower waste.
- Outputs: ups across × down, waste %, sheets per 1000, board yield.
- **Done when:** known carton + SRA3 / B1 sheet matches a hand imposition within 1 up; waste % sane.

### Phase 4 — Gang job engine
- **4a placement:** `nesting/shelf-packer.ts` — bounding-rect shelf/guillotine pack, per-item grain lock, gripper + knife gap. Returns `(x, y, rot)` + fill %.
- **4b quantity balancing:** choose `upsᵢ` to minimise `overrun = Σ(runLength·upsᵢ − qtyRequiredᵢ)` where `runLength = maxᵢ(qtyRequiredᵢ / upsᵢ)`, subject to blanks fitting. Brute-force over ups combos (≤6 SKUs → trivial). Honour `lockUps`, min 1 up/SKU, `scrapPct`.
- Web: `app/gang/page.tsx` — add SKUs + quantities + press, see layout + ups + run length + overrun + waste.
- **Done when:** 3–6 mixed SKUs produce a valid non-overlapping layout inside the printable area; overrun minimised vs a manual check; changing a quantity re-solves.

### Phase 5 — Production output + costing
- `dieline-io/pdf.ts` (dieline + imposition sheet, registration marks, job block).
- `dieline-io/dxf.ts` (R12 LINE/LWPOLYLINE, layer per SegType).
- `dieline-io/cf2.ts` (cut/crease/perf line types).
- Costing: sheets needed, board cost, make-ready, wastage, per-1000 rate. Pull rates from masters.
- `api/export/[fmt]/route.ts`.
- **Done when:** die-maker opens the DXF/CF2 with correct layers; PDF prints to scale (measure a panel with a ruler); cost sheet reconciles with a manual estimate.

### Phase 6 — Later (only if waste demands it)
- True-shape nesting (common-knife, interlocked blanks) via `@flatten-js/core` — big waste win, big effort.
- More styles: seal-end (1-2-3 bottom), FEFCO corrugated (flute allowances).
- Multi-sheet-size auto-selection, plate/colour optimisation, ups-ratio locking UI.

---

## 7. Masters (DB tables, Prisma)

- **BoardMaster:** grade, gsm, caliper, grain default, cost/sheet or cost/kg, supplier.
- **PressMaster:** process, sheet min/max, gripper, side lay, max colours, make-ready cost, run rate.
- **SheetSizeMaster:** name, w, h (SRA3 320×450, B2 500×707, B1 707×1000, digital 330×488, custom).
- **Job / JobItem:** saved gang jobs with SKUs, quantities, chosen layout, computed result snapshot.
- **CartonTemplate:** saved dieline params for reuse.

Calibration lives on **PressMaster** (fold allowance multiplier, real knife gap, real gripper) — the minimal geometry model can't see shop-floor drift.

---

## 8. Working rules for AI agents (put in `CLAUDE.md`)

- Read this PLAN.md and the touched files fully before editing. Trace the real flow first.
- Engines (`geometry`, `nesting`) stay **dependency-free and framework-free**. No React import outside `apps/web`.
- Every new npm dependency: one-line justification in the PR description.
- Non-trivial logic ships one runnable Vitest check that fails if the logic breaks.
- Geometry in **mm**, origin top-left, `+y` down. No unit conversion inside engines.
- Style functions are **pure and deterministic** — snapshot-tested.
- Bug fix = root cause in the shared function, not a patch per caller.
- Shortest working diff **after** understanding the problem. Mark deliberate corners with `// ponytail:` naming the ceiling + upgrade path.
- Prefer stdlib and native SVG/CSS over libraries. One line over fifty.

### Which agents / skills to use

| Task | Use |
|---|---|
| Break a phase into steps | `claude-mem:make-plan` then `claude-mem:do` |
| Architecture / trade-off design | `Plan` agent |
| Find where code lives | `caveman:cavecrew-investigator` (or `codebase-memory` skill once indexed) |
| Bounded 1–2 file edit | `caveman:cavecrew-builder` |
| Broad multi-file research | `Explore` agent |
| Review a diff / PR | `caveman:cavecrew-reviewer` or `/code-review` |
| Security pass before deploy | `/security-review` |
| Waste / yield charts in the UI | `dataviz` skill |
| Index the repo for graph queries | `mcp__codebase-memory-mcp__index_repository` first |

No custom subagents needed at v1 — the built-ins cover it. Revisit if a
carton-math specialist agent proves worth the setup.

---

## 9. Risks / watch-list

- **Grain vs waste conflict** — grain lock can force poor nesting. Surface the trade-off in the UI, let the estimator override with a warning.
- **Auto-bottom geometry** — lock-tab and gusset math is the hardest style. Budget extra time; validate against a real die drawing.
- **DXF/CF2 layer conventions** vary by die-maker. Confirm the target shop's layer names before Phase 5.
- **Digital vs offset gripper/bleed** differ — keep both as press presets, never hardcode.
- **Qty solver blow-up** — if SKU count grows past ~8 or ups ranges widen, brute force gets slow. `glpk.js` is the escape hatch, wired behind the same interface.
- **Scale accuracy in PDF** — always test with a physical ruler; PDF viewers rescale silently.

---

## 10. Glossary

- **RTE** Reverse Tuck End · **STE** Straight Tuck End · **Auto-bottom** crash-lock self-erecting base
- **Blank** flat unfolded carton · **Dieline** cut/crease line drawing · **Ups** copies per sheet
- **Gang job** multiple different jobs imposed on one sheet · **Gripper** press edge margin, no print
- **Knife gap** spacing between blanks for stripping · **Grain / machine direction** board fibre alignment
- **CF2 / DXF** die-maker cutting-file formats · **Make-ready** press setup before good sheets
- **Overrun** cartons produced above the ordered quantity · **Caliper** board thickness (mm)
