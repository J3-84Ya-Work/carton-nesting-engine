/**
 * Core geometry types. ALL lengths are millimetres (Mm). Origin top-left, +x right, +y down.
 * Convert to pixels/points/inches only at IO edges (SVG/PDF/DXF), never inside the engine.
 */

export type Mm = number;

export type SegType = 'cut' | 'crease' | 'perf' | 'bleed' | 'score-half' | 'text';

export interface Segment {
  x1: Mm;
  y1: Mm;
  x2: Mm;
  y2: Mm;
  type: SegType;
  /** free-form group name for export layers; defaults to `type` */
  layer?: string;
}

export interface Label {
  x: Mm;
  y: Mm;
  text: string;
  /** mm, rendered size */
  size?: Mm;
  anchor?: 'start' | 'middle' | 'end';
}

export type CartonStyle =
  | 'RTE'
  | 'STE'
  | 'AUTOBOTTOM'
  | 'SEALEND'
  | 'SLEEVE'
  | 'TRAY'
  | 'FIVEPANEL'
  | 'GABLE'
  | 'MAILER'
  | 'RETT'
  | 'CRASHLOCK'
  | 'PILLOW'
  | 'HINGEDMAILER'
  | 'RSC'
  | 'HSC'
  | 'FOL'
  | 'OSC'
  | 'CSSC'
  /** exact FEFCO styles, drawn from the shop's reference exports (see styles/fefco) */
  | 'F0215'
  | 'F0300'
  | 'F0409'
  | 'F0422'
  | 'F0427'
  | 'F0439'
  | 'F0840'
  | 'CUSTOM';

export type BoardGrade = 'FBB' | 'SBS' | 'CCNB' | 'kraft';

/** corrugated flute profile. Single wall: F E B C A. Double wall: EB BC. */
export type Flute = 'F' | 'E' | 'B' | 'C' | 'A' | 'EB' | 'BC';

/** which side of the wall the typed L x W x D refers to */
export type DimBasis = 'inside' | 'outside';

/**
 * Internal product dimensions.
 *   L = footprint length  (front/back panel width)
 *   W = footprint width   (side panel width == box depth)
 *   D = box height        (body panel height)
 * Top/bottom opening is L x W.
 */
export interface Product {
  L: Mm;
  W: Mm;
  D: Mm;
}

export interface Board {
  caliper: Mm;
  gsm?: number;
  grade?: BoardGrade;
  /** board machine direction */
  grain?: 'along-L' | 'along-W';
  /** 'corrugated' turns thickness compensation on by default (see compensate.ts) */
  material?: 'paperboard' | 'corrugated';
  flute?: Flute;
  /** corrugated only: which way the flutes run across the flat blank — 'h' = up/down the blank (parallel to a
   * vertical body fold), 'w' = left/right. Absent = the style's own rule (with the main body folds). Geometry
   * never changes; it decides how the blank may sit on a sheet. */
  fluteDir?: 'w' | 'h';
}

export interface StyleOpts {
  glueFlapSide: 'left' | 'right';
  /** override computed glue flap width (the "pasting" flap) */
  glueFlapWidth?: Mm;
  /** override the tuck lid's own depth — defaults to W (a full-width lid). Real
   * dielines often run this much shallower (the "open flap" on a job card) with
   * `tuckDepth` as a separate, usually small, insert tongue beyond it. */
  lidDepth?: Mm;
  /** override computed tuck tongue depth (the insert tab beyond the lid) */
  tuckDepth?: Mm;
  /** tuck styles: `'reference'` draws the proportions measured from the shop's reference exports
   * (see REFERENCE_TUCK) instead of the generic defaults. Explicit widths/depths still win. */
  proportions?: 'reference';
  /** FEFCO 0202: how far the two outer flaps overlap */
  flapOverlap?: Mm;
  /** slotted `proportions: 'reference'` only (see REFERENCE_SLOTTED): each flap stops this far short of its panel edge */
  slotInset?: Mm;
  /** …long panels fold their flaps this far outside the body end */
  foldOffset?: Mm;
  /** …the last short panel is this much narrower than W */
  panelTrim?: Mm;
  thumbNotch: boolean;
  hangHole: 'euro' | 'round' | null;
  bleed: Mm;
  /** thickness compensation strength: panel allowance = mult * caliper (see compensate.ts).
   * Read from the caller's own opts, not the default — unset means 0 for paperboard, 1 for corrugated. */
  foldAllowanceCaliperMult: number;
}

/** one flat panel of the blank, a polygon in blank coords (mm) */
export interface FoldPanel {
  id: string;
  /** outer boundary, in order (may be concave — thumb notches, chamfers) */
  poly: [Mm, Mm][];
  /** interior cut-outs (hang holes, windows) */
  holes?: [Mm, Mm][][];
  /** print shows on the reverse face when folded (glue flaps) */
  flipTexture?: boolean;
}

/** a crease: `child` folds relative to `parent` about the shared edge a–b by `angleDeg` at t=1 */
export interface FoldHinge {
  parent: string;
  child: string;
  a: [Mm, Mm];
  b: [Mm, Mm];
  /** signed fold angle in degrees (90 = square corner, 180 = flat back, negative = valley) */
  angleDeg: number;
}

/** structured fold instructions so the flat dieline can be assembled into 3D exactly */
export interface FoldModel {
  root: string;
  panels: FoldPanel[];
  hinges: FoldHinge[];
}

export interface Dieline {
  style: CartonStyle;
  product: Product;
  board: Board;
  opts: StyleOpts;
  segments: Segment[];
  labels: Label[];
  /** present when the style knows how to fold itself into 3D */
  foldModel?: FoldModel;
  bbox: { w: Mm; h: Mm };
  /** direction of the main body panel folds — 'none' when genuinely unknown
   * (an exact/verbatim import has no formula that says which way is grain,
   * unlike a coded/template style) rather than fabricating a guess */
  scoresAxis: 'horizontal' | 'vertical' | 'none';
  meta: {
    blankWidth: Mm;
    blankHeight: Mm;
    /** bounding-box area, NOT the true blank area */
    areaMm2: Mm;
    glueFlapWidth: Mm;
    tuckDepth: Mm;
    templateName?: string;
    panels: { name: string; x0: Mm; x1: Mm }[];
    /** present only when board thickness changed the geometry */
    thickness?: {
      basis: DimBasis;
      caliper: Mm;
      /** per-fold allowance actually applied (mult * caliper) */
      allowance: Mm;
      /** inside dims the carton ends up with once folded */
      inside: Product;
      /** flat panel sizes the style was drawn with (inside + allowance) */
      panel: Product;
    };
  };
}

export interface BuildInput {
  style: CartonStyle;
  /** L x W x D on `dimBasis` (default inside) */
  product: Product;
  board: Board;
  opts?: Partial<StyleOpts>;
  dimBasis?: DimBasis;
}

export const defaultOpts: StyleOpts = {
  glueFlapSide: 'left',
  thumbNotch: true,
  hangHole: null,
  bleed: 3,
  foldAllowanceCaliperMult: 1,
};
