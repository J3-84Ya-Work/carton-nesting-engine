import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { PRESSES, SHEETS, pickBestSheet } from '../src/index.ts';
import type { SolveItem } from '../src/index.ts';

const rte = buildDieline({ style: 'RTE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });
const ste = buildDieline({ style: 'STE', product: { L: 90, W: 35, D: 120 }, board: { caliper: 0.4 } });

describe('pickBestSheet', () => {
  const items: SolveItem[] = [
    { dieline: rte, qtyRequired: 3000, label: 'A' },
    { dieline: ste, qtyRequired: 1500, label: 'B' },
  ];
  const sheets = [SHEETS.SRA3, SHEETS.B2, SHEETS.B1, SHEETS.digiB3];

  it('ranks every candidate and picks the one with least total board consumed', () => {
    const r = pickBestSheet(items, sheets, PRESSES.offsetB1, { scrapPct: 0.05 });
    expect(r.ranked).toHaveLength(sheets.length);
    expect(r.best).not.toBeNull();
    // ok candidates sorted ascending by total board area
    const okAreas = r.ranked.filter((c) => c.ok).map((c) => c.totalBoardArea!);
    for (let i = 1; i < okAreas.length; i++) expect(okAreas[i]!).toBeGreaterThanOrEqual(okAreas[i - 1]!);
    expect(r.best!.totalBoardArea).toBe(Math.min(...okAreas));
  });

  it('marks a sheet the blank cannot fit at all, without throwing', () => {
    const tiny = { name: 'tiny', w: 60, h: 60, grain: 'h' as const };
    const r = pickBestSheet(items, [...sheets, tiny], PRESSES.offsetB1);
    const t = r.ranked.find((c) => c.sheet.name === 'tiny')!;
    expect(t.ok).toBe(false);
    expect(t.error).toBeTruthy();
    expect(t.solve).toBeUndefined();
  });

  it('failed candidates sort to the bottom', () => {
    const tiny = { name: 'tiny', w: 60, h: 60, grain: 'h' as const };
    const r = pickBestSheet(items, [tiny, ...sheets], PRESSES.offsetB1);
    expect(r.ranked[r.ranked.length - 1]!.ok).toBe(false);
  });

  it('throws with no candidate sheets', () => {
    expect(() => pickBestSheet(items, [], PRESSES.offsetB1)).toThrow(/no candidate/);
  });
});
