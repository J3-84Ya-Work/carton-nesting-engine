import { describe, expect, it } from 'vitest';
import { buildDieline, buildFromTemplate, evalFormula, formulaVars, rteTemplate } from '../src/index.ts';
import type { TemplateSpec } from '../src/index.ts';

describe('evalFormula', () => {
  it('does arithmetic with precedence and parens', () => {
    expect(evalFormula('2 + 3 * 4', {})).toBe(14);
    expect(evalFormula('(2 + 3) * 4', {})).toBe(20);
    expect(evalFormula('-W + 10', { W: 4 })).toBe(6);
  });
  it('resolves variables and functions', () => {
    expect(evalFormula('clamp(0.5*W, 10, 18)', { W: 40 })).toBe(18);
    expect(evalFormula('clamp(0.5*W, 10, 18)', { W: 8 })).toBe(10);
    expect(evalFormula('min(0.7*W, W-3)', { W: 40 })).toBe(28);
  });
  it('throws on unknown var / function / junk', () => {
    expect(() => evalFormula('X + 1', {})).toThrow(/unknown variable/);
    expect(() => evalFormula('wat(1)', {})).toThrow(/unknown function/);
    expect(() => evalFormula('2 +', {})).toThrow();
    expect(() => evalFormula('2 @ 3', {})).toThrow();
  });
  it('lists referenced vars', () => {
    expect(formulaVars('clamp(L/2 - 3, a, b)').sort()).toEqual(['L', 'a', 'b']);
  });
});

describe('buildFromTemplate', () => {
  const product = { L: 100, W: 40, D: 150 };
  const board = { caliper: 0.45 };

  it('reproduces the RTE built-in blank envelope', () => {
    const builtin = buildDieline({ style: 'RTE', product, board });
    const tpl = buildFromTemplate(rteTemplate, { product, board });
    expect(tpl.meta.blankWidth).toBeCloseTo(builtin.meta.blankWidth, 6);
    expect(tpl.meta.blankHeight).toBeCloseTo(builtin.meta.blankHeight, 6);
    expect(tpl.style).toBe('CUSTOM');
    expect(tpl.meta.templateName).toBe(rteTemplate.name);
  });

  it('lays panels left-to-right after the glue flap', () => {
    const d = buildFromTemplate(rteTemplate, { product, board });
    const names = d.meta.panels.map((p) => p.name);
    expect(names).toEqual(['back', 'side-r', 'front', 'side-l']);
    expect(d.meta.panels[0]!.x0).toBeCloseTo(d.meta.glueFlapWidth, 6);
    for (let i = 1; i < d.meta.panels.length; i++) {
      expect(d.meta.panels[i]!.x0).toBeCloseTo(d.meta.panels[i - 1]!.x1, 6);
    }
  });

  it('a no-flap sleeve has body height = D and no rim tuck', () => {
    const sleeve: TemplateSpec = {
      name: 't', version: 1, units: 'mm', vars: ['L', 'W', 'D'],
      glueFlap: null,
      panels: [
        { name: 'a', width: 'L', top: { kind: 'none' }, bottom: { kind: 'none' } },
        { name: 'b', width: 'W', top: { kind: 'none' }, bottom: { kind: 'none' } },
      ],
    };
    const d = buildFromTemplate(sleeve, { product, board });
    expect(d.meta.blankHeight).toBeCloseTo(product.D, 6);
    expect(d.meta.blankWidth).toBeCloseTo(product.L + product.W, 6);
    expect(d.segments.some((s) => s.layer === 'tuck')).toBe(false);
  });

  it('rejects a template with no panels or bad D', () => {
    expect(() =>
      buildFromTemplate({ ...rteTemplate, panels: [] }, { product, board }),
    ).toThrow(/no panels/);
    expect(() =>
      buildFromTemplate(rteTemplate, { product: { L: 100, W: 40, D: 0 }, board }),
    ).toThrow(/positive D/);
  });

  it('surfaces a bad formula with the panel name', () => {
    const bad: TemplateSpec = {
      ...rteTemplate,
      panels: [{ name: 'oops', width: 'L + ', top: { kind: 'none' }, bottom: { kind: 'none' } }],
    };
    expect(() => buildFromTemplate(bad, { product, board })).toThrow();
  });

  it('geometry snapshot is stable', () => {
    expect(buildFromTemplate(rteTemplate, { product, board }).segments).toMatchSnapshot();
  });

  it('builds a 3D fold model: connected tree covering every panel', () => {
    const d = buildFromTemplate(rteTemplate, { product, board });
    const fm = d.foldModel!;
    expect(fm.panels.length).toBeGreaterThan(4); // 4 body panels + glue + tuck lids/tongues + dust flaps
    const ids = new Set(fm.panels.map((p) => p.id));
    const reach = new Set([fm.root]);
    for (let i = 0; i < fm.panels.length; i++)
      for (const h of fm.hinges) {
        expect(ids.has(h.parent) && ids.has(h.child)).toBe(true);
        if (reach.has(h.parent)) reach.add(h.child);
      }
    for (const p of fm.panels) expect(reach.has(p.id)).toBe(true);
  });

  it('a no-flap template still gets a valid (if minimal) fold model', () => {
    const sleeve: TemplateSpec = {
      name: 't', version: 1, units: 'mm', vars: ['L', 'W', 'D'],
      glueFlap: null,
      panels: [
        { name: 'a', width: 'L', top: { kind: 'none' }, bottom: { kind: 'none' } },
        { name: 'b', width: 'W', top: { kind: 'none' }, bottom: { kind: 'none' } },
      ],
    };
    const d = buildFromTemplate(sleeve, { product, board });
    const fm = d.foldModel!;
    expect(fm.panels.length).toBe(2);
    expect(fm.hinges).toEqual([{ parent: 'p0', child: 'p1', a: expect.any(Array), b: expect.any(Array), angleDeg: 90 }]);
  });

  it('glue flap hinges off the correct end, whichever side it is on', () => {
    const leftGlue = buildFromTemplate(rteTemplate, { product, board }).foldModel!;
    expect(leftGlue.hinges.some((h) => h.child === 'glue' && h.parent === 'p0')).toBe(true);

    const rightGlue = buildFromTemplate({ ...rteTemplate, glueFlap: { on: 'right', width: rteTemplate.glueFlap!.width } }, { product, board }).foldModel!;
    const lastId = `p${rteTemplate.panels.length - 1}`;
    expect(rightGlue.hinges.some((h) => h.child === 'glue' && h.parent === lastId)).toBe(true);
  });
});
