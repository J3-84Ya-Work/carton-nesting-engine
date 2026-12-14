/**
 * Compare reference dielines (Pacdora / die-maker DXF or SVG exports) against our engine.
 *
 *   npm run calibrate                       # every file in calibration/pacdora/
 *   npm run calibrate -- path/to/file.dxf --style RSC --L 300 --W 200 --D 150 --flute B [--caliper 3] [--basis inside]
 *
 * File names in a folder run: <STYLE>__L300_W200_D150__B.dxf   (optional measured caliper: __B_3.2.dxf)
 * Exit code 1 while any delta is over 0.05 mm, so "keep tuning until it's exact" is mechanical.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { buildDieline, FLUTE_CALIPER, type BuildInput, type CartonStyle, type Flute } from 'carton-core';
import { compare, implied, measure, parseDxf, parseSvg, segsOf } from '../src/index.ts';

const TOL = 0.05;
interface Job { file: string; style: CartonStyle; L: number; W: number; D: number; flute: Flute; caliper: number; basis: 'inside' | 'outside' }

function fromName(path: string, dir: string): Job | null {
  const m = /^(?<style>[A-Z]+)__L(?<L>[\d.]+)_W(?<W>[\d.]+)_D(?<D>[\d.]+)__(?<flute>F|E|B|C|EB|BC)(?:_(?<cal>[\d.]+))?(?:__(?<basis>outside))?\.(dxf|svg)$/i.exec(basename(path));
  if (!m?.groups) return null;
  const g = m.groups as Record<string, string>;
  const flute = g.flute!.toUpperCase() as Flute;
  return { file: join(dir, basename(path)), style: g.style!.toUpperCase() as CartonStyle, L: Number(g.L), W: Number(g.W), D: Number(g.D), flute, caliper: g.cal ? Number(g.cal) : FLUTE_CALIPER[flute], basis: g.basis ? 'outside' : 'inside' };
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function jobs(args: string[]): Job[] {
  const target = args.find((a) => !a.startsWith('--') && (a.includes('/') || a.includes('.'))) ?? 'calibration/pacdora';
  if (/\.(dxf|svg)$/i.test(target)) {
    const style = flag(args, 'style');
    if (!style) throw new Error('single file needs --style --L --W --D [--flute] [--caliper] [--basis]');
    const flute = (flag(args, 'flute') ?? 'B').toUpperCase() as Flute;
    return [{ file: target, style: style.toUpperCase() as CartonStyle, L: Number(flag(args, 'L')), W: Number(flag(args, 'W')), D: Number(flag(args, 'D')), flute, caliper: Number(flag(args, 'caliper') ?? FLUTE_CALIPER[flute]), basis: (flag(args, 'basis') as 'inside' | 'outside') ?? 'inside' }];
  }
  const found = readdirSync(target).filter((f) => /\.(dxf|svg)$/i.test(f));
  const out = found.map((f) => fromName(f, target));
  const bad = found.filter((_, i) => !out[i]);
  if (bad.length) console.warn(`skipped (name doesn't match <STYLE>__L_W_D__FLUTE): ${bad.join(', ')}`);
  return out.filter((j): j is Job => !!j);
}

let worst = 0;
const list = jobs(process.argv.slice(2));
if (!list.length) {
  console.log('no reference files found in calibration/pacdora — see calibration/README.md');
  process.exit(1);
}
for (const j of list) {
  const text = readFileSync(j.file, 'utf8');
  const ref = extname(j.file).toLowerCase() === '.svg' ? parseSvg(text) : parseDxf(text);
  const theirs = measure(ref.segments);
  const input: BuildInput = { style: j.style, product: { L: j.L, W: j.W, D: j.D }, board: { caliper: j.caliper, material: 'corrugated', flute: j.flute }, dimBasis: j.basis };
  const ours = measure(segsOf(buildDieline(input)));
  console.log(`\n== ${basename(j.file)}  ${j.style} ${j.L}x${j.W}x${j.D} ${j.basis}, ${j.flute} flute, caliper ${j.caliper}`);
  console.log(`   reference segments: cut ${theirs.counts.cut}, crease ${theirs.counts.crease}, perf ${theirs.counts.perf}`);
  for (const r of compare(theirs, ours)) {
    const off = r.delta === null || Math.abs(r.delta) > TOL;
    if (off) worst = Math.max(worst, r.delta === null ? Infinity : Math.abs(r.delta));
    console.log(`   ${off ? 'XX' : 'ok'}  ${r.name.padEnd(18)} ref ${String(r.theirs).padStart(9)}   ours ${String(r.ours).padStart(9)}   ${r.delta === null ? '' : `d ${r.delta}`}`);
  }
  const imp = implied(theirs, { L: j.L, W: j.W, D: j.D }, j.caliper);
  if (imp) console.log(`   implied by reference: ${Object.entries(imp).map(([k, v]) => `${k}=${v}`).join('  ')}`);
}
console.log(worst > TOL ? `\nNOT EXACT yet (worst delta ${worst === Infinity ? 'structural' : `${worst} mm`})` : '\nall references match within 0.05 mm');
process.exit(worst > TOL ? 1 : 0);
