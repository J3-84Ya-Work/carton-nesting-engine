import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDieline, renderSvg } from '../src/index.ts';
import type { BuildInput } from '../src/types.ts';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'out');
mkdirSync(outDir, { recursive: true });

const jobs: BuildInput[] = [
  { style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45, gsm: 350, grade: 'FBB' } },
  { style: 'STE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4, gsm: 300, grade: 'SBS' } },
  { style: 'AUTOBOTTOM', product: { L: 120, W: 50, D: 180 }, board: { caliper: 0.5, gsm: 400, grade: 'FBB' } },
  { style: 'RSC', product: { L: 300, W: 200, D: 150 }, board: { caliper: 3, material: 'corrugated', flute: 'B' } },
  { style: 'RSC', product: { L: 300, W: 200, D: 150 }, board: { caliper: 7, material: 'corrugated', flute: 'BC' } },
  { style: 'HSC', product: { L: 300, W: 200, D: 150 }, board: { caliper: 3, material: 'corrugated', flute: 'B' } },
  { style: 'FOL', product: { L: 300, W: 200, D: 150 }, board: { caliper: 3, material: 'corrugated', flute: 'B' } },
];

for (const j of jobs) {
  const d = buildDieline(j);
  const name = `${j.style.toLowerCase()}_${j.product.L}x${j.product.W}x${j.product.D}${j.board.flute ? `_${j.board.flute}` : ''}`;
  writeFileSync(join(outDir, `${name}.svg`), renderSvg(d, { showLabels: true }));
  console.log(
    `${name.padEnd(28)} blank ${d.meta.blankWidth} x ${d.meta.blankHeight} mm  ` +
      `glueFlap ${d.meta.glueFlapWidth}  tuck ${d.meta.tuckDepth}  segs ${d.segments.length}`,
  );
}
console.log(`\nSVGs -> ${outDir}`);
