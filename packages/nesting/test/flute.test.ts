import { type Board, buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { blankFootprint, imposeGang, imposeSingle } from '../src/index.ts';

const press = { name: 'test', process: 'offset' as const, gripper: 10, sideLay: 5 };
const corr = (extra: Partial<Board> = {}): Board => ({ caliper: 3, material: 'corrugated', flute: 'B', ...extra });
const rsc = (board: Board) => buildDieline({ style: 'RSC', product: { L: 200, W: 150, D: 100 }, board });

describe('flute direction', () => {
  it('defaults to the style rule: RSC folds are vertical, so flutes run up-down', () => {
    expect(blankFootprint(rsc(corr())).grainAxis).toBe('h');
  });

  it('a corrugated board can override it, and a footprint option still wins', () => {
    const d = rsc(corr({ fluteDir: 'w' }));
    expect(blankFootprint(d).grainAxis).toBe('w');
    expect(blankFootprint(d, { grainAxis: 'h' }).grainAxis).toBe('h');
  });

  it('paperboard ignores fluteDir (it has no flutes)', () => {
    const d = buildDieline({ style: 'RTE', product: { L: 60, W: 40, D: 100 }, board: { caliper: 0.45, fluteDir: 'w' } });
    expect(blankFootprint(d).grainAxis).toBe('h');
  });

  it('a sheet whose flutes run across turns the blank so its flutes follow', () => {
    const sheet = { name: 'S', w: 1600, h: 1200, grain: 'w' as const };
    const up = imposeSingle(rsc(corr()), sheet, press);
    const across = imposeSingle(rsc(corr({ fluteDir: 'w' })), sheet, press);
    expect(up.grainOk && across.grainOk).toBe(true);
    expect(up.rotation).toBe(90); // flutes up-down on the blank, across on the sheet -> turn it
    expect(across.rotation).toBe(0);
  });

  it('gang: a per-SKU flute axis pre-rotates a locked blank to the sheet', () => {
    const sheet = { name: 'S', w: 1600, h: 1200, grain: 'w' as const };
    const d = rsc(corr());
    const r = imposeGang([{ dieline: d, ups: 1, footprint: { grainAxis: 'w' } }], sheet, press);
    expect(r.placements[0]!.rot).toBe(0);
    const turned = imposeGang([{ dieline: d, ups: 1 }], sheet, press);
    expect(turned.placements[0]!.rot).toBe(90);
  });
});
