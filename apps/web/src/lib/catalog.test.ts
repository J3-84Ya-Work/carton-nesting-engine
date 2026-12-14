import { describe, expect, it } from 'vitest';
import type { SavedDielineRow } from '@/lib/api.ts';
import { isCorrugatedSource } from '@/lib/catalog.ts';

const saved = (id: string, material: string) => ({ id, data: { dieline: { board: { material } } } }) as unknown as SavedDielineRow;

describe('isCorrugatedSource', () => {
  it('knows corrugated coded styles from paperboard ones', () => {
    expect(isCorrugatedSource('RSC')).toBe(true);
    expect(isCorrugatedSource('F0840')).toBe(true);
    expect(isCorrugatedSource('RTE')).toBe(false);
    expect(isCorrugatedSource('tpl:abc')).toBe(false);
  });
  it('reads an exact import from its saved board', () => {
    const list = [saved('a', 'corrugated'), saved('b', 'paperboard')];
    expect(isCorrugatedSource('exact:a', list)).toBe(true);
    expect(isCorrugatedSource('exact:b', list)).toBe(false);
    expect(isCorrugatedSource('exact:missing', list)).toBe(false);
    expect(isCorrugatedSource('exact:a')).toBe(false);
  });
});
