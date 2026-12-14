import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { PRESSES, SHEETS, blankFootprint, imposeGang, imposeNest } from '../src/index.ts';

const sheet = SHEETS.B1;
const press = PRESSES.offsetB1;
const rte = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });
const ste = buildDieline({ style: 'STE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });

describe('imposeNest (custom-die true-shape nesting)', () => {
  it('packs a small SKU tighter than MaxRects with a stripping gap', () => {
    const small = buildDieline({ style: 'STE', product: { L: 80, W: 30, D: 100 }, board: { caliper: 0.4 } });
    const loose = imposeGang([{ dieline: small, ups: 60 }], sheet, press, { knifeGap: 8 });
    const tight = imposeNest([{ dieline: small, ups: 60 }], sheet, press, { dieRuleGap: 1 });
    expect(tight.upsPlaced[0]!).toBeGreaterThan(loose.upsPlaced[0]!);
    expect(tight.utilisationPct).toBeGreaterThan(loose.utilisationPct);
  });

  it('interlocks: some blanks share vertical span (flap in the neighbour gap)', () => {
    const g = imposeNest([{ dieline: rte, ups: 12 }], sheet, press, { dieRuleGap: 1 });
    let overlapPairs = 0;
    const p = g.placements;
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        const a = p[i]!;
        const b = p[j]!;
        const xOv = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1;
        const yOv = a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
        if (xOv && yOv) overlapPairs++;
      }
    // true-shape nesting means bounding boxes DO overlap where flaps mesh
    expect(overlapPairs).toBeGreaterThan(0);
  });

  it('every blank sits inside the printable area', () => {
    const g = imposeNest([{ dieline: rte, ups: 20 }], sheet, press, { dieRuleGap: 1 });
    for (const pl of g.placements) {
      expect(pl.x).toBeGreaterThanOrEqual(press.sideLay - 1e-6);
      expect(pl.y).toBeGreaterThanOrEqual(press.gripper - 1e-6);
      expect(pl.x + pl.w).toBeLessThanOrEqual(sheet.w - press.sideLay + 1e-6);
      expect(pl.y + pl.h).toBeLessThanOrEqual(sheet.h - press.sideLay + 1e-6);
    }
  });

  it('tuck cartons stay at 0° / 180° — never a 90° turn (grain + readability)', () => {
    const locked = imposeNest([{ dieline: rte, ups: 8, grainLock: true }], sheet, press);
    expect(locked.placements.length).toBeGreaterThan(0);
    expect(locked.placements.every((p) => p.rot === 0 || p.rot === 180)).toBe(true);

    // even with grainLock: false, a blank that HAS a grain axis is not turned 90°
    const free = imposeNest([{ dieline: rte, ups: 8, grainLock: false }], sheet, press);
    expect(free.placements.every((p) => p.rot === 0 || p.rot === 180)).toBe(true);
  });

  it('turns a cross-grain blank 90° / 270° so its grain runs along the sheet', () => {
    const axis = blankFootprint(rte).grainAxis;
    expect(axis).not.toBe('none');
    const along = axis === 'h' ? 'h' : 'w';
    const across = along === 'w' ? 'h' : 'w';
    // sheet grain matches the blank -> 0 / 180; sheet grain the other way -> 90 / 270
    const same = imposeNest([{ dieline: rte, ups: 8 }], { ...sheet, grain: along }, press);
    expect(same.placements.every((p) => p.rot === 0 || p.rot === 180)).toBe(true);
    const turned = imposeNest([{ dieline: rte, ups: 8 }], { ...sheet, grain: across }, press);
    expect(turned.placements.length).toBeGreaterThan(0);
    expect(turned.placements.every((p) => p.rot === 90 || p.rot === 270)).toBe(true);
    // an explicit axis override on the item counts the same as the outline's own rule
    const forced = imposeNest([{ dieline: rte, ups: 4, footprint: { grainAxis: across } }], { ...sheet, grain: along }, press);
    expect(forced.placements.every((p) => p.rot === 90 || p.rot === 270)).toBe(true);
  });

  it('only a grain-free blank may take 90° / 270°', () => {
    const tight = { name: 't', w: 260, h: 317, grain: 'h' as const };
    const g = imposeNest(
      [{ dieline: ste, ups: 1, grainLock: false, footprint: { grainAxis: 'none' } }],
      tight,
      press,
      { dieRuleGap: 1 },
    );
    expect(g.unplaced).toEqual([]);
    expect([90, 270]).toContain(g.placements[0]!.rot);
  });

  it('handles a multi-SKU nest', () => {
    const g = imposeNest(
      [
        { dieline: rte, ups: 3, label: 'A' },
        { dieline: ste, ups: 3, label: 'B' },
      ],
      sheet,
      press,
      { dieRuleGap: 1 },
    );
    expect(g.unplaced).toEqual([]);
    expect(g.placements.length).toBe(6);
    expect(g.upsPlaced).toEqual([3, 3]);
  });

  it('does not overlap carton material (raster check, mixed rotations)', () => {
    const g = imposeNest(
      [
        { dieline: rte, ups: 8, label: 'A', grainLock: false },
        { dieline: ste, ups: 4, label: 'B', grainLock: false },
      ],
      sheet,
      press,
      { dieRuleGap: 2, bucket: 1 },
    );
    const dls = [rte, ste];
    const bbs = dls.map((d) => d.bbox);
    const insideAt = (px: number, py: number, di: number, pl: (typeof g.placements)[number]) => {
      const bb = bbs[di]!;
      const rx = px - pl.x;
      const ry = py - pl.y;
      let lx: number;
      let ly: number;
      if (pl.rot === 0) [lx, ly] = [rx, ry];
      else if (pl.rot === 90) [lx, ly] = [ry, bb.h - rx];
      else if (pl.rot === 180) [lx, ly] = [bb.w - rx, bb.h - ry];
      else [lx, ly] = [bb.w - ry, rx];
      let c = false;
      for (const s of dls[di]!.segments) {
        if (s.type !== 'cut') continue;
        if ((s.y1 > ly) !== (s.y2 > ly) && lx < ((s.x2 - s.x1) * (ly - s.y1)) / (s.y2 - s.y1) + s.x1) c = !c;
      }
      return c;
    };
    const cell = 4;
    let both = 0;
    let any = 0;
    for (let y = press.gripper; y < sheet.h - press.sideLay; y += cell) {
      for (let x = press.sideLay; x < sheet.w - press.sideLay; x += cell) {
        let hits = 0;
        for (const pl of g.placements) {
          if (x < pl.x || x > pl.x + pl.w || y < pl.y || y > pl.y + pl.h) continue;
          if (insideAt(x, y, pl.index, pl)) hits++;
        }
        if (hits > 0) any++;
        if (hits > 1) both++;
      }
    }
    expect(both / Math.max(any, 1)).toBeLessThan(0.01);
  });

  it('dieRuleGap 0 (common knife) packs at least as tight as gap 2', () => {
    const g0 = imposeNest([{ dieline: rte, ups: 30 }], sheet, press, { dieRuleGap: 0 });
    const g2 = imposeNest([{ dieline: rte, ups: 30 }], sheet, press, { dieRuleGap: 2 });
    expect(g0.placements.length).toBeGreaterThanOrEqual(g2.placements.length);
    expect(g0.usedH).toBeLessThanOrEqual(g2.usedH + 1e-6);
  });
});
