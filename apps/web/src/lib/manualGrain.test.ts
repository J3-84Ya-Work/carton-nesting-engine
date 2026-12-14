import { describe, expect, it } from 'vitest';
import { allowedRots, grainAlongSheet } from './manualGrain.ts';

describe('manual gang sheet grain', () => {
  it('a locked blank whose grain already matches the sheet only flips 0/180', () => {
    expect(allowedRots('h', true, 'h')).toEqual([0, 180]);
  });

  it('a locked blank whose grain runs the other way starts turned 90 and only flips 90/270', () => {
    expect(allowedRots('w', true, 'h')).toEqual([90, 270]);
  });

  it('an unlocked blank, or an outline with no grain rule, may sit any way', () => {
    expect(allowedRots('w', false, 'h')).toEqual([0, 90, 180, 270]);
    expect(allowedRots('none', true, 'h')).toEqual([0, 90, 180, 270]);
  });

  it('every allowed turn of a locked blank keeps its grain along the sheet', () => {
    for (const axis of ['w', 'h'] as const)
      for (const sheet of ['w', 'h'] as const)
        for (const r of allowedRots(axis, true, sheet)) expect(grainAlongSheet(axis, r, sheet)).toBe(true);
  });

  it('reads a cross-grain placement', () => {
    expect(grainAlongSheet('h', 0, 'w')).toBe(false);
    expect(grainAlongSheet('h', 90, 'w')).toBe(true);
    expect(grainAlongSheet('none', 90, 'w')).toBe(true);
  });
});
