import { describe, expect, it } from 'vitest';
import { artHeight, fitArtwork } from './artwork.ts';

const blank = { w: 300, h: 200 };
const pic = { px: { w: 1000, h: 1000 }, rot: 0 };

describe('fitArtwork', () => {
  it('cover reaches the bleed on both axes', () => {
    const a = fitArtwork(pic, blank, 'cover');
    expect(a.w).toBe(306);
    expect(artHeight(a)).toBeGreaterThanOrEqual(206);
    expect([a.cx, a.cy]).toEqual([150, 100]);
  });
  it('contain stays inside', () => {
    expect(fitArtwork(pic, blank, 'contain').w).toBe(200);
  });
  it('a quarter turn swaps which side limits', () => {
    const a = fitArtwork({ px: { w: 400, h: 200 }, rot: 90 }, blank, 'contain');
    expect(a.w).toBe(200); // turned: the long side now runs down the 200 mm height
  });
});
