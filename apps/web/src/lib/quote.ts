import { esc } from './html.ts';
import type { CostBreakdown } from './jobCost.ts';

export interface QuoteSettings {
  company: string;
  customer: string;
  number: string;
  marginPct: number;
  taxPct: number;
  validDays: number;
  terms: string;
}

export interface QuoteLine {
  label: string;
  size: string;
  qty: number;
  rate: number;
  amount: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** customer prices from the internal cost: each SKU's full cost plus margin, billed on the ORDERED
 * quantity (so the overrun is recovered inside the rate, never shown) */
export function buildQuote(cost: CostBreakdown, sizes: string[], s: Pick<QuoteSettings, 'marginPct' | 'taxPct'>) {
  const lines: QuoteLine[] = cost.skuRows.map((r, i) => {
    const rate = r.qtyRequired > 0 ? round4((r.skuJobCost * (1 + s.marginPct / 100)) / r.qtyRequired) : 0;
    return { label: r.label, size: sizes[i] ?? '', qty: r.qtyRequired, rate, amount: round2(rate * r.qtyRequired) };
  });
  const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
  const tax = round2((subtotal * s.taxPct) / 100);
  return { lines, subtotal, tax, total: round2(subtotal + tax) };
}

const money = (n: number, digits = 2) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: digits });

/** the customer-facing document: prices only — no costs, rates, margin or layout data */
export function quoteHtml(q: ReturnType<typeof buildQuote>, s: QuoteSettings, date: Date): string {
  const valid = new Date(date.getTime() + s.validDays * 86_400_000);
  const rows = q.lines
    .map(
      (l, i) =>
        `<tr><td>${i + 1}</td><td>${esc(l.label)}</td><td>${esc(l.size)}</td><td class="n">${esc(l.qty.toLocaleString('en-IN'))}</td><td class="n">${money(l.rate, 4)}</td><td class="n">${money(l.amount)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(s.number)}</title><style>
    body{font-family:system-ui,-apple-system,sans-serif;color:#111;padding:32px;font-size:13px}
    h1{font-size:22px;margin:0}header{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #111;padding-bottom:12px}
    table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border-bottom:1px solid #ddd;padding:7px 8px;text-align:left}
    th{font-size:11px;text-transform:uppercase;color:#555}.n{text-align:right;font-variant-numeric:tabular-nums}
    tfoot td{border:0}tfoot tr:last-child td{font-weight:700;border-top:2px solid #111}.muted{color:#555}pre{white-space:pre-wrap;font:inherit}
  </style></head><body>
  <header><div><h1>Quotation</h1><div>${esc(s.company)}</div></div>
    <div class="n"><div><b>${esc(s.number)}</b></div><div>Date: ${esc(date.toLocaleDateString('en-IN'))}</div><div>Valid until: ${esc(valid.toLocaleDateString('en-IN'))}</div></div></header>
  <p><span class="muted">To:</span> <b>${esc(s.customer)}</b></p>
  <table><thead><tr><th>#</th><th>Item</th><th>Size (L × W × H mm)</th><th class="n">Quantity</th><th class="n">Rate (₹)</th><th class="n">Amount (₹)</th></tr></thead>
  <tbody>${rows}</tbody>
  <tfoot><tr><td colspan="5" class="n">Subtotal</td><td class="n">${money(q.subtotal)}</td></tr>
  <tr><td colspan="5" class="n">Tax (${esc(s.taxPct)}%)</td><td class="n">${money(q.tax)}</td></tr>
  <tr><td colspan="5" class="n">Total</td><td class="n">₹ ${money(q.total)}</td></tr></tfoot></table>
  ${s.terms.trim() ? `<h3>Terms</h3><pre>${esc(s.terms)}</pre>` : ''}
  </body></html>`;
}
