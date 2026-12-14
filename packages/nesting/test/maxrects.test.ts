import { describe, expect, it } from 'vitest';
import { maxRectsPack } from '../src/index.ts';
import type { MrRect } from '../src/index.ts';

const noOverlap = (ps: { x: number; y: number; w: number; h: number }[]) => {
  const e = 1e-6;
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i]!;
      const b = ps[j]!;
      if (a.x < b.x + b.w - e && b.x < a.x + a.w - e && a.y < b.y + b.h - e && b.y < a.y + a.h - e) return false;
    }
  return true;
};

describe('maxRectsPack', () => {
  it('fills the gap under a short item next to a tall one (shelf packer cannot)', () => {
    // area 210x310. one 200x300 tall block leaves a 200x300 column; two 200x145 fit under nothing,
    // but beside: total width 210 forces them into the leftover height band the shelf packer wastes.
    const rects: MrRect[] = [
      { key: 'tall', w: 100, h: 300 },
      { key: 's1', w: 100, h: 145 },
      { key: 's2', w: 100, h: 145 },
    ];
    const { packed, unpacked } = maxRectsPack(rects, { w: 210, h: 305 }, 0);
    expect(unpacked).toEqual([]);
    expect(packed).toHaveLength(3);
    expect(noOverlap(packed)).toBe(true);
    for (const p of packed) {
      expect(p.x + p.w).toBeLessThanOrEqual(210 + 1e-6);
      expect(p.y + p.h).toBeLessThanOrEqual(305 + 1e-6);
    }
  });

  it('honours the knife gap between pieces', () => {
    const { packed } = maxRectsPack(
      [
        { key: 'a', w: 100, h: 100 },
        { key: 'b', w: 100, h: 100 },
      ],
      { w: 210, h: 100 },
      8,
    );
    expect(packed).toHaveLength(2);
    const [a, b] = [...packed].sort((p, q) => p.x - q.x);
    expect(b!.x - (a!.x + a!.w)).toBeGreaterThanOrEqual(8 - 1e-6);
  });

  it('reports rectangles that do not fit', () => {
    const { packed, unpacked } = maxRectsPack(
      [
        { key: 'ok', w: 50, h: 50 },
        { key: 'huge', w: 500, h: 500 },
      ],
      { w: 100, h: 100 },
      0,
    );
    expect(packed.map((p) => p.key)).toEqual(['ok']);
    expect(unpacked).toEqual(['huge']);
  });

  it('rotates when allowed and it helps', () => {
    // a 300x40 strip only fits a 100x300 area if rotated to 40x300
    const { packed, unpacked } = maxRectsPack([{ key: 'strip', w: 300, h: 40, canRotate: true }], { w: 100, h: 320 }, 0);
    expect(unpacked).toEqual([]);
    expect(packed[0]!.rotated).toBe(true);
  });
});
