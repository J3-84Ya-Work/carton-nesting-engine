import { describe, expect, it } from 'vitest';
import { buildDieline } from '../src/index.ts';

const board = { caliper: 0.4 };

describe('hinged-lid mailer', () => {
  it('blank height = 2W + 3D (top flap + wall + bottom + wall + pill flap)', () => {
    const d = buildDieline({ style: 'HINGEDMAILER', product: { L: 315, W: 202, D: 62 }, board });
    expect(d.meta.blankHeight).toBeCloseTo(2 * 202 + 3 * 62, 6);
  });

  it('blank width = L + 2*(wall) + 2*(tab), wall/tab scaling with D', () => {
    const d = buildDieline({ style: 'HINGEDMAILER', product: { L: 100, W: 80, D: 20 }, board });
    const wallW = 20 + 5; // D + wallClearance
    expect(d.meta.blankWidth).toBeCloseTo(100 + 4 * wallW, 6);
  });

  it('has a plain top flap and a rounded (curved) bottom lid', () => {
    const d = buildDieline({ style: 'HINGEDMAILER', product: { L: 120, W: 90, D: 30 }, board });
    const lid = d.segments.filter((s) => s.layer === 'lid');
    // the rounded corners produce several short, non-axis-aligned chords
    const diag = lid.filter((s) => Math.abs(s.x1 - s.x2) > 0.5 && Math.abs(s.y1 - s.y2) > 0.5);
    expect(diag.length).toBeGreaterThan(4);
    expect(d.segments.some((s) => s.layer === 'flap' && s.type === 'cut')).toBe(true);
  });

  it('rejects non-positive dims', () => {
    expect(() => buildDieline({ style: 'HINGEDMAILER', product: { L: 0, W: 90, D: 30 }, board })).toThrow();
  });

  it('fold model: connected tree, 9 panels, no corner-to-corner diagonal edges', () => {
    const d = buildDieline({ style: 'HINGEDMAILER', product: { L: 200, W: 130, D: 40 }, board });
    const fm = d.foldModel!;
    expect(fm.panels.length).toBe(9);
    const ids = new Set(fm.panels.map((p) => p.id));
    const reach = new Set([fm.root]);
    for (let i = 0; i < fm.panels.length; i++)
      for (const h of fm.hinges) {
        expect(ids.has(h.parent) && ids.has(h.child)).toBe(true);
        if (reach.has(h.parent)) reach.add(h.child);
      }
    for (const p of fm.panels) expect(reach.has(p.id)).toBe(true);
    for (const p of fm.panels) {
      for (let i = 0; i < p.poly.length; i++) {
        const [x1, y1] = p.poly[i]!;
        const [x2, y2] = p.poly[(i + 1) % p.poly.length]!;
        expect(Math.abs(x1 - x2) < 12 || Math.abs(y1 - y2) < 12).toBe(true);
      }
    }
  });

  it('scales proportionally: the lid stays a closed, sane polygon at very different sizes', () => {
    for (const [L, W, D] of [
      [80, 50, 15],
      [400, 300, 100],
    ] as const) {
      const d = buildDieline({ style: 'HINGEDMAILER', product: { L, W, D }, board });
      const lidPanel = d.foldModel!.panels.find((p) => p.id === 'pill-flap')!;
      expect(lidPanel.poly.length).toBeGreaterThan(10);
      const xs = lidPanel.poly.map((p) => p[0]);
      const ys = lidPanel.poly.map((p) => p[1]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0);
    }
  });
});
