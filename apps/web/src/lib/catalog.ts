import {
  BUILTIN_CATALOG,
  REFERENCE_ONLY,
  type Dieline,
  buildDieline,
  buildFromTemplate,
  type CartonStyle,
  type StyleOpts,
  type TemplateSpec,
} from 'carton-core';
import type { SavedDielineRow, TemplateRow } from '@/lib/api.ts';
import { type BoardSel, toBoard, toOpts } from '@/lib/board.ts';

export interface CatalogEntry {
  id: string;
  name: string;
  category: string;
  tags: string[];
  kind: 'builtin' | 'template' | 'exact';
  /** dimension keys the form should prompt for */
  vars: string[];
  defaultDims: Record<string, number>;
  build: (dims: Record<string, number>, board: BoardSel) => Dieline;
  templateId?: string;
  spec?: TemplateSpec;
  /** present for 'template'/'exact' rows — whether customer-role users can see this entry */
  customerVisible?: boolean;
}

const DIM_FALLBACK: Record<string, number> = { L: 100, W: 40, D: 150 };

/** coded styles for the plain style dropdowns (Dieline / Imposition / Gang) */
export const CODED_STYLES = [
  { value: 'RTE', label: 'RTI / reverse tuck' },
  { value: 'STE', label: 'Straight tuck' },
  { value: 'AUTOBOTTOM', label: 'Auto-bottom' },
  { value: 'SEALEND', label: 'Seal-end (glued)' },
  { value: 'SLEEVE', label: 'Sleeve' },
  { value: 'TRAY', label: 'Four-corner tray' },
  { value: 'FIVEPANEL', label: 'Five-panel hanger' },
  { value: 'GABLE', label: 'Gable top' },
  { value: 'MAILER', label: 'Roll-end mailer' },
  { value: 'RETT', label: 'Tuck-top tray' },
  { value: 'CRASHLOCK', label: 'Crash-lock tray' },
  { value: 'PILLOW', label: 'Pillow pack' },
  { value: 'HINGEDMAILER', label: 'Rollover hinged-lid mailer' },
  { value: 'RTE-ref', label: 'Reverse tuck (reference proportions)' },
  { value: 'STE-ref', label: 'Straight tuck (reference proportions)' },
  { value: 'RSC', label: 'Slotted RSC (FEFCO 0201)' },
  { value: 'RSC-ref', label: 'Slotted RSC (FEFCO 0201, reference)' },
  { value: 'F0215', label: 'Tuck-top snap-lock bottom (FEFCO 0215)' },
  { value: 'F0300', label: 'Full telescope, base + lid (FEFCO 0300)' },
  { value: 'F0409', label: 'Five-panel folder (FEFCO 0409)' },
  { value: 'F0422', label: 'Tray, self-locking wall (FEFCO 0422)' },
  { value: 'F0427', label: 'Roll-end tray, locking cover (FEFCO 0427)' },
  { value: 'F0439', label: 'Tray, locking double walls (FEFCO 0439)' },
  { value: 'F0840', label: 'Display stand + 4 shelf trays (FEFCO 0840)' },
  { value: 'HSC', label: 'Half slotted (FEFCO 0200)' },
  { value: 'FOL', label: 'Full overlap (FEFCO 0203)' },
  { value: 'OSC', label: 'Overlap slotted (FEFCO 0202)' },
  { value: 'CSSC', label: 'Centre special slotted (FEFCO 0204)' },
] as const;

/** coded styles that are made on a corrugator (board, flutes, FEFCO) rather than printed on paperboard */
export const CORRUGATED_STYLES: string[] = ['RSC', 'RSC-ref', 'F0215', 'F0300', 'F0409', 'F0422', 'F0427', 'F0439', 'F0840', 'HSC', 'FOL', 'OSC', 'CSSC'];

/** is this gang-row source made on a corrugator: a corrugated coded style, or a saved exact import with corrugated board */
export const isCorrugatedSource = (source: string, saved?: SavedDielineRow[]): boolean =>
  CORRUGATED_STYLES.includes(source) ||
  (source.startsWith('exact:') && saved?.find((x) => x.id === source.slice(6))?.data.dieline.board.material === 'corrugated');

/** style picker values drawn straight from the shop's reference exports: the typed sizes are manufacture (panel) sizes */
export const isManufactureSel = (value: string): boolean => value === 'RSC-ref' || REFERENCE_ONLY.has(value as CartonStyle);

/** a style picker value -> engine style plus the options that variant stands for */
export const codedStyle = (value: string): { style: CartonStyle; opts: Partial<StyleOpts> } =>
  value.endsWith('-ref')
    ? { style: value.slice(0, -4) as CartonStyle, opts: { proportions: 'reference' } }
    : { style: value as CartonStyle, opts: {} };

/** merge coded styles + saved templates + saved exact imports into one browsable catalog.
 * `includeBuiltins` defaults true for internal users; the server already filters
 * templates/dielines to customer-visible rows for a customer-role caller, but the
 * static coded styles have no DB row to filter on, so pass false to drop them for
 * a customer view instead. */
export function buildCatalog(
  templates: TemplateRow[],
  dielines: SavedDielineRow[] = [],
  includeBuiltins = true,
): CatalogEntry[] {
  const builtins: CatalogEntry[] = !includeBuiltins ? [] : BUILTIN_CATALOG.map((e) => ({
    id: `b:${e.id}`,
    name: e.name,
    category: e.category,
    tags: e.tags,
    kind: 'builtin',
    vars: e.vars as string[],
    defaultDims: { ...e.defaultDims },
    build: (dims, board) =>
      buildDieline({
        style: e.style,
        product: { L: dims.L ?? e.defaultDims.L, W: dims.W ?? e.defaultDims.W, D: dims.D ?? e.defaultDims.D },
        board: toBoard(board),
        dimBasis: board.basis,
        opts: { ...e.opts, ...toOpts(board) },
      }),
  }));

  const custom: CatalogEntry[] = templates.map((t) => {
    const defaultDims: Record<string, number> = {};
    for (const v of t.spec.vars) defaultDims[v] = DIM_FALLBACK[v] ?? 80;
    return {
      id: `t:${t.id}`,
      name: t.name,
      category: t.spec.category ?? 'Custom',
      tags: t.spec.tags ?? [],
      kind: 'template',
      vars: t.spec.vars,
      defaultDims,
      templateId: t.id,
      spec: t.spec,
      customerVisible: t.customerVisible,
      build: (dims, board) =>
        buildFromTemplate(t.spec, {
          product: { ...defaultDims, ...dims },
          board: toBoard(board),
          dimBasis: board.basis,
          opts: toOpts(board),
        }),
    };
  });

  const exact: CatalogEntry[] = dielines.map((d) => ({
    id: `d:${d.id}`,
    name: d.name,
    category: 'Imported (exact)',
    tags: ['imported', 'exact', ...(d.data.warnings.length > 0 ? ['approximated curves'] : [])],
    kind: 'exact',
    vars: [],
    // the dieline's own real L/W/D (parsed from the source filename when
    // possible, else the traced blank's own size) — NOT a generic fallback, so
    // anything reading defaultDims (e.g. adding this to a Gang job) starts from
    // the real size instead of an arbitrary placeholder
    defaultDims: { L: d.data.dieline.product.L, W: d.data.dieline.product.W, D: d.data.dieline.product.D },
    customerVisible: d.customerVisible,
    build: () => d.data.dieline,
  }));

  return [...builtins, ...custom, ...exact];
}

export function catalogSearch(entries: CatalogEntry[], q: string, category: string | null): CatalogEntry[] {
  const t = q.trim().toLowerCase();
  return entries.filter((e) => {
    if (category && e.category !== category) return false;
    if (!t) return true;
    return (
      e.name.toLowerCase().includes(t) ||
      e.category.toLowerCase().includes(t) ||
      e.tags.some((g) => g.toLowerCase().includes(t))
    );
  });
}
