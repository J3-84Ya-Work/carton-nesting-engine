import { describe, expect, it } from 'vitest';
import { csvCell } from './html.ts';
import type { CostBreakdown } from './jobCost.ts';
import { buildQuote, quoteHtml } from './quote.ts';

const cost = {
  skuRows: [
    { label: '<img src=x onerror=alert(1)>', qtyRequired: 2000, skuJobCost: 4000 },
    { label: 'B', qtyRequired: 1000, skuJobCost: 1000 },
  ],
} as unknown as CostBreakdown;
const s = { company: 'Co', customer: 'A & B', number: 'Q-1', marginPct: 25, taxPct: 18, validDays: 15, terms: 'net 30' };

describe('quote', () => {
  it('adds margin on cost, bills the ordered quantity, then tax', () => {
    const q = buildQuote(cost, ['90×35×120'], s);
    expect(q.lines[0]).toMatchObject({ rate: 2.5, amount: 5000, qty: 2000 });
    expect(q.subtotal).toBe(6250);
    expect(q.tax).toBe(1125);
    expect(q.total).toBe(7375);
  });
  it('escapes names and never prints cost or margin', () => {
    const html = quoteHtml(buildQuote(cost, [], s), s, new Date(2026, 0, 1));
    expect(html).not.toContain('<img');
    expect(html).toContain('A &amp; B');
    expect(html.toLowerCase()).not.toMatch(/margin:\s*25|cost|4,000\.00/);
  });
  it('csv cells cannot start a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell(-5)).toBe('"-5"');
  });
});
