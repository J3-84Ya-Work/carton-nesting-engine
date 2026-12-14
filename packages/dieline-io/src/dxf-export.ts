import type { Dieline, SegType } from 'carton-core';

/** layer name + AutoCAD color index per segment type */
const LAYERS: [string, number][] = [
  ['CUT', 1], // red
  ['CREASE', 5], // blue
  ['PERF', 3], // green
  ['SCORE', 6], // magenta
  ['BLEED', 4], // cyan
];
export const LAYER_OF: Record<SegType, string> = {
  cut: 'CUT',
  crease: 'CREASE',
  perf: 'PERF',
  'score-half': 'SCORE',
  bleed: 'BLEED',
  text: 'CUT',
};

export interface DxfLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: SegType;
}

export interface DxfOptions {
  /** flip Y so the drawing opens right-side-up in CAD (DXF is Y-up). Default true. */
  flipY?: boolean;
}

/** a list of typed lines (mm) -> DXF R12 ASCII, one layer per line type */
export function linesToDxf(lines: DxfLine[], o: DxfOptions = {}): string {
  const flip = o.flipY ?? true;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of lines) {
    if (s.type === 'text') continue;
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  if (!Number.isFinite(minY)) {
    minY = 0;
    maxY = 0;
  }
  const fy = (y: number) => (flip ? maxY - (y - minY) : y - minY);

  const out: string[] = [];
  const g = (code: number | string, val: string | number) => {
    out.push(String(code), String(val));
  };
  const n = (v: number) => (Math.round(v * 10000) / 10000).toString();

  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$INSUNITS');
  g(70, 4);
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, LAYERS.length);
  for (const [name, aci] of LAYERS) {
    g(0, 'LAYER');
    g(2, name);
    g(70, 0);
    g(62, aci);
    g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'ENTITIES');
  for (const s of lines) {
    if (s.type === 'text') continue;
    g(0, 'LINE');
    g(8, LAYER_OF[s.type]);
    g(10, n(s.x1));
    g(20, n(fy(s.y1)));
    g(30, 0);
    g(11, n(s.x2));
    g(21, n(fy(s.y2)));
    g(31, 0);
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');

  return `${out.join('\n')}\n`;
}

/** Dieline -> DXF R12 ASCII. LINE entities, one layer per line type, millimetres. */
export function toDxf(d: Dieline, o: DxfOptions = {}): string {
  return linesToDxf(d.segments, o);
}
