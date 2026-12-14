# Carton Dieline + Gang Nesting Engine

**Live demo:** [carton-nesting-engine.vercel.app](https://carton-nesting-engine.vercel.app)

A CAD-grade packaging tool. Type a box's dimensions and get a production dieline (with a live 3D fold); add several boxes and it packs them onto press sheets with the least board.

> Showcase build. The production app has a Hono + Prisma API on SQL Server for accounts, shared templates and live ERP masters. Here `apps/web/src/lib/api.ts` keeps the same interface but stores everything in your browser, with invented sheet, machine and process masters. The AI "draft a dieline from a photo" feature needs the private API and is switched off.

## What it does

- **30 parametric styles** (tuck ends, auto-bottom crash lock, seal-end, sleeves, trays, hangers, mailers, gable top, 13 FEFCO corrugated codes). Every panel and flap is a formula over `L W D caliper`, run by a custom expression evaluator (`min max clamp round …`).
- **Caliper compensation**, inside vs outside dimensions, glue flap sizing, artwork on the dieline and the 3D box.
- **Template builder**: compose your own style as a strip of panels with tuck/dust/glue/lock flaps; import an SVG dieline and fit it into a parametric template.
- **Imposition**: grid, interlocking flip-and-brick stagger, and **true-shape bottom-left-fill nesting** where flaps drop into the neighbour's notches (~1 mm die-rule gap). `imposeBest` runs every packer and keeps the tightest.
- **Gang jobs**: mixed SKUs and quantities solved for the fewest sheets with capped overrun (MaxRects + free rotation), with drag-and-drop manual adjustment, and ranking of every sheet size by total board consumed.
- **Export**: SVG, **DXF R12** (layer per line type), CF2 and PDF. A calibration harness back-solves allowances so output matches a reference CAD tool to within 0.05 mm.

## Packages

| Path | What |
|---|---|
| `packages/carton-core` | Styles, template engine, formula evaluator, SVG, `fitTemplate`. Zero runtime deps. |
| `packages/dieline-io` | SVG/DXF/PDF import, DXF/CF2 export, calibration. |
| `packages/nesting` | `imposeSingle`, `imposeInterlock`, `imposeNest`, `imposeGang`, `imposeBest`, `solveGang`, `pickBestSheet`. Zero deps. |
| `apps/web` | Vite + React + Three.js + shadcn/ui front end. |

**272 tests** across the packages and the web app (`npm test`).

## Run locally

```bash
npm install
npm run dev     # http://localhost:5173
npm test
```

---

Built by [Jatin Chourasiya](https://jatinchourasiya.com).
