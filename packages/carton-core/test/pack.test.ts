import { describe, expect, it } from 'vitest';
import { BUILTIN_CATALOG, REFERENCE_ONLY, buildDieline } from '../src/index.ts';
import type { BuildInput } from '../src/types.ts';

const board = { caliper: 0.4 };

describe('sleeve', () => {
  it('is a bare tube: height = D, width = glue + 2L + 2W, no end flaps', () => {
    const d = buildDieline({ style: 'SLEEVE', product: { L: 120, W: 40, D: 90 }, board });
    expect(d.meta.blankHeight).toBeCloseTo(90, 6);
    expect(d.meta.blankWidth).toBeCloseTo(d.meta.glueFlapWidth + 2 * 120 + 2 * 40, 6);
    expect(d.segments.some((s) => s.layer === 'tuck' || s.layer === 'seal')).toBe(false);
    expect(d.segments.some((s) => s.layer === 'rim')).toBe(true);
  });
});

describe('seal-end', () => {
  it('has four glued flaps at each end, height = 2*sideFlap + D', () => {
    const d = buildDieline({ style: 'SEALEND', product: { L: 90, W: 45, D: 200 }, board });
    const sideFlap = 45 - 3; // W - clearance
    expect(d.meta.blankHeight).toBeCloseTo(2 * sideFlap + 200, 6);
    const seal = d.segments.filter((s) => s.layer === 'seal');
    expect(seal.length).toBeGreaterThan(20); // 4 flaps x 2 ends, chamfered
    // hinge crease at both body fold lines
    expect(d.segments.filter((s) => s.layer === 'flap-fold').length).toBeGreaterThanOrEqual(8);
  });
});

describe('tray', () => {
  it('cross blank: W = 2D + L, H = 2D + W, base creases + corner tabs', () => {
    const d = buildDieline({ style: 'TRAY', product: { L: 180, W: 120, D: 40 }, board });
    expect(d.meta.blankWidth).toBeCloseTo(2 * 40 + 180, 6);
    expect(d.meta.blankHeight).toBeCloseTo(2 * 40 + 120, 6);
    expect(d.segments.filter((s) => s.layer === 'base-fold').length).toBe(4);
    expect(d.segments.some((s) => s.layer === 'corner-tab')).toBe(true);
    expect(d.scoresAxis).toBe('horizontal');
  });

  it('rejects non-positive dims', () => {
    expect(() => buildDieline({ style: 'TRAY', product: { L: 0, W: 120, D: 40 }, board })).toThrow();
  });
});

describe('five-panel hanger', () => {
  it('has a display header on the front + euro hang holes', () => {
    const d = buildDieline({ style: 'FIVEPANEL', product: { L: 80, W: 30, D: 150 }, board });
    expect(d.segments.some((s) => s.layer === 'header')).toBe(true);
    expect(d.segments.filter((s) => s.layer === 'hang-hole').length).toBeGreaterThan(40); // 2 circles + 2 slots
    // header raises the top by ~2 * headerH
    const plainSte = buildDieline({ style: 'STE', product: { L: 80, W: 30, D: 150 }, board });
    expect(d.meta.blankHeight).toBeGreaterThan(plainSte.meta.blankHeight);
  });
});

describe('gable top', () => {
  it('has roof panels, gusset folds and a seal strip', () => {
    const d = buildDieline({ style: 'GABLE', product: { L: 90, W: 90, D: 200 }, board });
    expect(d.segments.some((s) => s.layer === 'roof')).toBe(true);
    expect(d.segments.some((s) => s.layer === 'gusset-fold')).toBe(true);
    expect(d.segments.some((s) => s.layer === 'seal')).toBe(true);
    // gusset diagonals are neither horizontal nor vertical
    const diag = d.segments.filter(
      (s) => s.layer === 'gusset-fold' && Math.abs(s.x1 - s.x2) > 1 && Math.abs(s.y1 - s.y2) > 1,
    );
    expect(diag.length).toBeGreaterThanOrEqual(4); // 2 sides x 2 diagonals
  });
});

describe('roll-end mailer', () => {
  it('strip layout: width = 2D + L, has a tuck flap, dust wings and a slot', () => {
    const d = buildDieline({ style: 'MAILER', product: { L: 220, W: 160, D: 60 }, board });
    expect(d.meta.blankWidth).toBeCloseTo(2 * 60 + 220, 6);
    expect(d.segments.some((s) => s.layer === 'tuck')).toBe(true);
    expect(d.segments.some((s) => s.layer === 'wing')).toBe(true);
    expect(d.segments.some((s) => s.layer === 'slot' && s.type === 'perf')).toBe(true);
    expect(d.scoresAxis).toBe('horizontal');
  });
});

describe('tuck-top tray (RETT)', () => {
  it('tray base + lid folding off the back wall with a tuck flap', () => {
    const d = buildDieline({ style: 'RETT', product: { L: 180, W: 120, D: 45 }, board });
    expect(d.meta.blankWidth).toBeCloseTo(2 * 45 + 180, 6);
    expect(d.segments.filter((s) => s.layer === 'base-fold').length).toBe(4);
    expect(d.segments.some((s) => s.layer === 'lid')).toBe(true);
    expect(d.segments.some((s) => s.layer === 'tuck')).toBe(true);
  });
});

describe('crash-lock tray', () => {
  it('is a tray with auto-lock diagonal corner folds (no glue tab needed)', () => {
    const tray = buildDieline({ style: 'TRAY', product: { L: 180, W: 120, D: 40 }, board });
    const cl = buildDieline({ style: 'CRASHLOCK', product: { L: 180, W: 120, D: 40 }, board });
    expect(cl.style).toBe('CRASHLOCK');
    expect(tray.segments.some((s) => s.layer === 'lock-fold')).toBe(false);
    const locks = cl.segments.filter((s) => s.layer === 'lock-fold');
    expect(locks.length).toBe(4); // one diagonal per corner
    expect(locks.every((s) => Math.abs(s.x1 - s.x2) > 1 && Math.abs(s.y1 - s.y2) > 1)).toBe(true);
  });
});

describe('pillow pack (L3 arcs)', () => {
  it('has curved bulge flaps and pinch creases — many non-axis-aligned chords', () => {
    const d = buildDieline({ style: 'PILLOW', product: { L: 120, W: 60, D: 25 }, board });
    const pillow = d.segments.filter((s) => s.layer === 'pillow');
    const pinch = d.segments.filter((s) => s.layer === 'pinch-fold');
    expect(pinch.length).toBeGreaterThan(8); // arc approximated by chords
    const diag = [...pillow, ...pinch].filter(
      (s) => Math.abs(s.x1 - s.x2) > 0.5 && Math.abs(s.y1 - s.y2) > 0.5,
    );
    expect(diag.length).toBeGreaterThan(10);
    expect(d.segments.some((s) => s.layer === 'lock')).toBe(true); // friction slit on one end
  });
});

describe('catalog', () => {
  it('every built-in entry builds and folds', () => {
    for (const e of BUILTIN_CATALOG) {
      const input: BuildInput = { style: e.style, product: e.defaultDims, board, opts: e.opts };
      const d = buildDieline(input);
      expect(d.segments.length).toBeGreaterThan(4);
      expect(d.meta.blankWidth).toBeGreaterThan(0);
      expect(d.meta.blankHeight).toBeGreaterThan(0);

      // fold model present and forms a connected tree
      const fm = d.foldModel;
      expect(fm).toBeDefined();
      if (!fm) continue;
      const ids = new Set(fm.panels.map((p) => p.id));
      expect(ids.has(fm.root)).toBe(true);
      for (const h of fm.hinges) {
        expect(ids.has(h.parent) && ids.has(h.child)).toBe(true);
        expect(Math.hypot(h.a[0] - h.b[0], h.a[1] - h.b[1])).toBeGreaterThan(0.5);
      }
      const reach = new Set([fm.root]);
      for (let i = 0; i < fm.panels.length; i++)
        for (const h of fm.hinges) if (reach.has(h.parent)) reach.add(h.child);
      for (const p of fm.panels) expect(reach.has(p.id)).toBe(true);

      // no panel edge slashes corner-to-corner: every edge is axis-aligned or a short taper
      // (the FEFCO reference styles draw long shoulders and gusset edges on purpose)
      if (REFERENCE_ONLY.has(e.style)) continue;
      for (const p of fm.panels) {
        for (let i = 0; i < p.poly.length; i++) {
          const [x1, y1] = p.poly[i]!;
          const [x2, y2] = p.poly[(i + 1) % p.poly.length]!;
          const dx = Math.abs(x1 - x2);
          const dy = Math.abs(y1 - y2);
          expect(dx < 12 || dy < 12).toBe(true); // diagonal chamfers/tapers stay small
        }
      }
    }
  });
});
