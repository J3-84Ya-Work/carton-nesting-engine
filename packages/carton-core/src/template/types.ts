import type { Board, DimBasis, StyleOpts } from '../types.ts';
/**
 * TemplateSpec — a user-defined folding-carton layout.
 * The carton tube is a left-to-right strip of panels; each panel can carry a
 * flap on its top and/or bottom edge. Sizes are formula strings evaluated
 * against { L, W, D, caliper, ...consts }. See formula.ts for the grammar.
 */

export type Formula = string;

export type FlapKind = 'none' | 'tuck' | 'dust' | 'glue' | 'lock';

export interface FlapSpec {
  kind: FlapKind;
  /** primary flap depth (lid depth for tuck). Ignored when kind = 'none'. */
  depth?: Formula;
  /** tuck only: tongue depth beyond the lid fold. Default 0.7 * depth. */
  tongue?: Formula;
}

export interface PanelSpec {
  name: string;
  width: Formula;
  top: FlapSpec;
  bottom: FlapSpec;
}

export interface TemplateSpec {
  /** stable id once saved */
  id?: string;
  name: string;
  version: 1;
  units: 'mm';
  /** catalog grouping, e.g. 'Tuck boxes', 'Trays', 'Sleeves' */
  category?: string;
  /** free-form search tags */
  tags?: string[];
  /** product dims the form should prompt for, e.g. ['L','W','D'] */
  vars: string[];
  /** side glue seam; null = no seam flap */
  glueFlap: { on: 'left' | 'right'; width: Formula } | null;
  panels: PanelSpec[];
  consts?: Record<string, number>;
  /** extra fold allowance = mult * caliper per parallel body crease */
  foldAllowanceCaliperMult?: number;
  notes?: string;
}

export interface TemplateBuildInput {
  product: Record<string, number>;
  board: Board;
  dimBasis?: DimBasis;
  /** only the fold allowance applies to templates */
  opts?: Pick<Partial<StyleOpts>, 'foldAllowanceCaliperMult'>;
}
