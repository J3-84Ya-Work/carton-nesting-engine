import type { TemplateSpec } from '../template/types.ts';

/** A classified straight segment in millimetres, produced by SVG/PDF vectorization. */
export interface ImportSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'cut' | 'crease' | 'perf';
}

export interface FitOptions {
  /** coordinate snap tolerance in mm; default derived from bbox */
  tol?: number;
  /** names for the panel-width clusters, largest first */
  varNames?: string[];
}

export interface FitResult {
  spec: TemplateSpec;
  /** measured dimensions — prefill the preview so the rebuild matches the source */
  sampleDims: Record<string, number>;
  warnings: string[];
  panelCount: number;
  /** bbox delta between the source and the rebuilt parametric dieline, mm */
  fitErrorMm: number | null;
  /** cleaned source segments (origin-normalized), for overlaying on the rebuild */
  sourceSegments: ImportSeg[];
}
