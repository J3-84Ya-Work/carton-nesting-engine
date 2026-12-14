import { buildDieline } from 'carton-core';
import { describe, expect, it } from 'vitest';
import { gangToCf2, gangToSvg, toCf2 } from '../src/index.ts';

describe('toCf2', () => {
  const d = buildDieline({ style: 'RTE', product: { L: 100, W: 40, D: 150 }, board: { caliper: 0.45 } });
  const lines = toCf2(d, 'rte test').split('\r\n');

  it('wraps a MAIN block sized to the blank, in mm', () => {
    expect(lines.slice(0, 6)).toEqual(['$BOF', 'V2', 'ORDER', 'END', 'MAIN,rte_test', 'UM']);
    expect(lines).toContain(`UR,${d.bbox.w.toFixed(4)},${d.bbox.h.toFixed(4)}`);
    expect(lines.at(-2)).toBe('$EOF');
  });

  it('writes one rule per physical segment, cut=1 crease=2, Y flipped', () => {
    const rules = lines.filter((l) => l.startsWith('L,'));
    const physical = d.segments.filter((s) => s.type === 'cut' || s.type === 'crease' || s.type === 'perf' || s.type === 'score-half');
    expect(rules).toHaveLength(physical.length);
    const s0 = physical[0]!;
    const [, pt, type, , x1, y1] = rules[0]!.split(',');
    expect(pt).toBe('2');
    expect(type).toBe(s0.type === 'cut' ? '1' : '2');
    expect(Number(x1)).toBeCloseTo(s0.x1, 3);
    expect(Number(y1)).toBeCloseTo(d.bbox.h - s0.y1, 3);
  });
});

describe('gang sheet output', () => {
  const d = buildDieline({ style: 'RTE', product: { L: 60, W: 30, D: 80 }, board: { caliper: 0.45 } });
  const g = {
    dielines: [d],
    placements: [
      { index: 0, x: 10, y: 20, rot: 0 as const },
      { index: 0, x: 300, y: 20, rot: 180 as const },
    ],
    sheet: { w: 640, h: 450 },
    press: { gripper: 10, sideLay: 5 },
  };

  it('CF2 carries every placed rule, sheet-sized', () => {
    const lines = gangToCf2(g).split('\r\n');
    expect(lines).toContain('UR,640.0000,450.0000');
    expect(lines.filter((l) => l.startsWith('L,'))).toHaveLength(2 * toCf2(d).split('\r\n').filter((l) => l.startsWith('L,')).length);
  });

  it('job block is opt-in and escapes user text', () => {
    expect(gangToSvg(g)).not.toContain('job-block');
    const svg = gangToSvg(g, { jobBlock: '<script>x</script> & co' });
    expect(svg).toContain('id="registration"');
    expect(svg).toContain('&lt;script&gt;x&lt;/script&gt; &amp; co');
    expect(svg).not.toContain('<script>');
  });
});
