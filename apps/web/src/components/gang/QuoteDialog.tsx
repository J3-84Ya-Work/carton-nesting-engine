import { AlertTriangle, Printer } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/gang/Modal.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import { printHtml } from '@/lib/html.ts';
import type { CostBreakdown } from '@/lib/jobCost.ts';
import { buildQuote, quoteHtml, type QuoteSettings } from '@/lib/quote.ts';

const KEY = 'quote:settings';
const DEFAULTS: QuoteSettings = { company: '', customer: '', number: '', marginPct: 20, taxPct: 18, validDays: 15, terms: '' };

/** company, margin, tax and terms are remembered on this browser; customer and number are per quote */
function load(): QuoteSettings {
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  let saved: Partial<QuoteSettings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    /* corrupt value: start from defaults */
  }
  return { ...DEFAULTS, ...saved, customer: '', number: `Q-${stamp}` };
}

export function QuoteDialog({ breakdown, sizes, onClose }: { breakdown: CostBreakdown; sizes: string[]; onClose: () => void }) {
  const [s, setS] = useState(load);
  const set = <K extends keyof QuoteSettings>(k: K, v: QuoteSettings[K]) => setS((p) => ({ ...p, [k]: v }));
  const q = buildQuote(breakdown, sizes, s);

  const print = () => {
    if (breakdown.warnings.length && !confirm(`The cost behind this quote is incomplete:\n\n${breakdown.warnings.join('\n')}\n\nPrint the quote anyway?`)) return;
    const { company, marginPct, taxPct, validDays, terms } = s;
    localStorage.setItem(KEY, JSON.stringify({ company, marginPct, taxPct, validDays, terms }));
    printHtml(quoteHtml(q, s, new Date()));
  };

  const text = (k: 'company' | 'customer' | 'number', label: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`q-${k}`}>{label}</Label>
      <Input id={`q-${k}`} value={s[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  const number = (k: 'marginPct' | 'taxPct' | 'validDays', label: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`q-${k}`}>{label}</Label>
      <Input id={`q-${k}`} type="number" min={0} step="any" value={s[k]} onChange={(e) => set(k, Number(e.target.value))} />
    </div>
  );

  return (
    <Modal
      title="Customer quote"
      onClose={onClose}
      width="max-w-2xl"
      actions={
        <Button size="sm" disabled={!s.customer.trim()} title={s.customer.trim() ? 'Print or save as PDF' : 'Enter the customer name first'} onClick={print}>
          <Printer /> Print / PDF
        </Button>
      }
    >
      <div className="max-h-[70vh] overflow-auto p-4">
        <div className="grid grid-cols-3 gap-3">
          {text('company', 'Your company')}
          {text('customer', 'Customer')}
          {text('number', 'Quote no.')}
          {number('marginPct', 'Margin on cost %')}
          {number('taxPct', 'Tax %')}
          {number('validDays', 'Valid (days)')}
        </div>
        <div className="mt-3 flex flex-col gap-1">
          <Label htmlFor="q-terms">Terms</Label>
          <textarea id="q-terms" rows={3} value={s.terms} onChange={(e) => set('terms', e.target.value)} className="border-input bg-background rounded-md border p-2 text-sm" />
        </div>
        {breakdown.warnings.map((w) => (
          <p key={w} className="text-destructive mt-2 flex items-center gap-1.5 text-xs">
            <AlertTriangle className="size-3.5 shrink-0" /> {w}
          </p>
        ))}
        <table className="mt-4 w-full text-sm tabular-nums">
          <thead className="text-muted-foreground text-left text-xs">
            <tr>
              <th className="py-1">Item</th>
              <th className="text-right">Quantity</th>
              <th className="text-right">Rate</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {q.lines.map((l, i) => (
              <tr key={i} className="border-t">
                <td className="py-1 font-medium">{l.label}</td>
                <td className="text-right">{l.qty.toLocaleString()}</td>
                <td className="text-right">{l.rate.toFixed(4)}</td>
                <td className="text-right">{l.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
              </tr>
            ))}
            {(
              [
                ['Subtotal', q.subtotal],
                [`Tax ${s.taxPct}%`, q.tax],
                ['Total', q.total],
              ] as const
            ).map(([k, v]) => (
              <tr key={k} className={k === 'Total' ? 'border-t-2 font-semibold' : 'border-t'}>
                <td className="py-1" colSpan={3}>
                  {k}
                </td>
                <td className="text-right">{v.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-muted-foreground mt-3 text-xs">The printed quote shows prices only: no costs, rates or margin.</p>
      </div>
    </Modal>
  );
}
