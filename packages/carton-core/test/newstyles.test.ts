import { describe, expect, it } from 'vitest';
import { buildDieline, isApproximate, type CartonStyle, type Dieline } from '../src/index.ts';

const build = (style: CartonStyle, L = 300, W = 200, D = 150, opts = {}) =>
  buildDieline({ style, product: { L, W, D }, board: { caliper: 3, material: 'corrugated' }, opts: { foldAllowanceCaliperMult: 0, ...opts } });
const depth = (d: Dieline, panel: string) => {
  const ys = d.foldModel!.panels.find((p) => p.id === panel)!.poly.map(([, y]) => y);
  return Math.max(...ys) - Math.min(...ys);
};

describe('slotted variants', () => {
  it('0202: outer flaps overlap by flapOverlap', () => {
    const d = build('OSC', 300, 200, 150, { flapOverlap: 40 });
    expect(depth(d, 'lid-t-front')).toBe(120);
    expect(d.bbox.h).toBe(150 + 2 * 120);
  });
  it('0204: every flap meets at the centre of the face it closes', () => {
    const d = build('CSSC');
    expect(depth(d, 'lid-t-front')).toBe(100); // W/2
    expect(depth(d, 'dust-side-r-t')).toBe(150); // L/2
    expect(d.bbox.h).toBe(150 + 2 * 150);
  });
});

describe('isApproximate', () => {
  it('flags stand-in lock geometry only', () => {
    expect(isApproximate(build('AUTOBOTTOM', 90, 40, 120))).toBe(true);
    expect(isApproximate(build('RTE', 90, 40, 120))).toBe(false);
  });
});
