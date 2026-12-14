import { describe, expect, it } from 'vitest';
import { boxDims, buildDieline, type Dieline } from '../src/index.ts';

// FEFCO 0201 from the shop's library (434 x 214 x 278 mm): blank 1340 x 494, creases measured from the file
const REF_CREASES = [
  'v 45 110 384', 'v 479 110 384', 'v 693 110 384', 'v 1127 110 384',
  'h 108 47.83 476.17', 'h 108 695.83 1124.17', 'h 110 479 693', 'h 110 1127 1340',
  'h 384 479 693', 'h 384 1127 1340', 'h 386 47.83 476.17', 'h 386 695.83 1124.17',
];

const make = (L = 434, W = 214, D = 278, opts = {}): Dieline =>
  buildDieline({
    style: 'RSC',
    product: { L, W, D },
    board: { caliper: 3, material: 'corrugated', flute: 'B' },
    opts: { proportions: 'reference', ...opts },
  });

const r = (n: number) => Math.round(n * 100) / 100;
const creases = (d: Dieline) =>
  d.segments
    .filter((s) => s.type === 'crease')
    .map((s) => (s.x1 === s.x2 ? `v ${r(s.x1)} ${r(Math.min(s.y1, s.y2))} ${r(Math.max(s.y1, s.y2))}` : `h ${r(s.y1)} ${r(Math.min(s.x1, s.x2))} ${r(Math.max(s.x1, s.x2))}`))
    .sort();

describe('RSC reference proportions (FEFCO 0201 export)', () => {
  const d = make();

  it('reproduces the reference blank and every crease', () => {
    expect([d.meta.blankWidth, d.meta.blankHeight]).toEqual([1340, 494]);
    expect(creases(d)).toEqual([...REF_CREASES].sort());
  });

  it('takes the typed size as manufacture dimensions: thickness adds nothing', () => {
    const thin = buildDieline({ style: 'RSC', product: { L: 434, W: 214, D: 278 }, board: { caliper: 1.5, material: 'corrugated', flute: 'E' }, opts: { proportions: 'reference' } });
    expect(thin.meta.blankWidth).toBe(1340);
    expect(thin.meta.blankHeight).toBe(494);
  });

  it('cuts the flap sides 3 mm in from the panel edge, with a round-bottomed slot and a 15° glue tab corner', () => {
    const cut = d.segments.filter((s) => s.type === 'cut');
    const at = (x: number, y: number) => cut.some((s) => [[s.x1, s.y1], [s.x2, s.y2]].some(([px, py]) => Math.abs(px! - x) < 0.01 && Math.abs(py! - y) < 0.01));
    expect(at(48, 0)).toBe(true);
    expect(at(48, 107)).toBe(true);
    expect(at(45, 110)).toBe(true); // slot bottom
    expect(at(0, 122.06)).toBe(true); // 45 * tan 15° = 12.06 below the body top
    expect(at(1337, 0)).toBe(true); // last panel's flap, 3 mm in from x = 1340
  });

  it('the rules are editable, and bad ones are refused', () => {
    const wide = make(434, 214, 278, { glueFlapWidth: 30, foldOffset: 0, panelTrim: 0 });
    expect(wide.meta.blankWidth).toBe(30 + 2 * 434 + 2 * 214);
    expect(wide.meta.blankHeight).toBe(2 * (107 + 3) + 278); // no offset: body is the full D
    expect(() => make(434, 214, 4)).toThrow(/fold offsets/);
    expect(() => make(5, 214, 278)).toThrow(/slot insets/);
  });

  it('does not claim inside / outside sizes it cannot know', () => {
    expect(boxDims(d)).toBeNull();
  });

  it('folds up: every flap has a hinge and a panel', () => {
    const fm = d.foldModel!;
    expect(fm.panels.length).toBe(4 + 1 + 8);
    expect(fm.hinges.length).toBe(4 + 8);
  });

  it('the generic RSC is untouched without the reference option', () => {
    const plain = buildDieline({ style: 'RSC', product: { L: 434, W: 214, D: 278 }, board: { caliper: 3, material: 'corrugated', flute: 'B' } });
    expect(plain.meta.glueFlapWidth).toBe(35);
  });
});
