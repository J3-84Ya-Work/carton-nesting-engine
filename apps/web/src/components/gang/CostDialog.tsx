import { AlertTriangle, Download, FileDown, ReceiptText } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/gang/Modal.tsx';
import { QuoteDialog } from '@/components/gang/QuoteDialog.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import type { ProcessRow } from '@/lib/api.ts';
import { downloadText, slug } from '@/lib/download.ts';
import { csvCell, esc, printHtml } from '@/lib/html.ts';
import type { CostBreakdown } from '@/lib/jobCost.ts';

export const fmtMoney = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

export function CostDialog({
  jobName,
  breakdown,
  sizes,
  canQuote,
  paperRate,
  setPaperRate,
  autoPaperRate,
  machineRate,
  setMachineRate,
  processRates,
  setProcessRates,
  usedProcesses,
  onClose,
}: {
  jobName: string;
  breakdown: CostBreakdown | null;
  /** "L × W × H" per SKU, for the quote */
  sizes: string[];
  /** internal users only: margin and customer quotes */
  canQuote: boolean;
  paperRate: number;
  setPaperRate: (v: number) => void;
  /** from Paper_Master — null on a sheet with no ERP rate */
  autoPaperRate: number | null;
  machineRate: number;
  setMachineRate: (v: number) => void;
  processRates: Record<string, number>;
  setProcessRates: (v: Record<string, number>) => void;
  usedProcesses: ProcessRow[];
  onClose: () => void;
}) {
  const [quoting, setQuoting] = useState(false);
  const showOwn = breakdown?.skuRows.some((r) => r.hasOwnProcesses) ?? false;
  const cols = showOwn ? 7 : 5;
  const run = breakdown?.print;
  const slabRate = run?.slab ? run.slab.rate / 1000 : null;

  /** one table, rendered to screen, CSV and print from the same rows */
  const head = showOwn
    ? ['SKU', 'Qty required', 'Produced', 'Processes', 'SKU-own process cost', 'Rate per carton', 'Total']
    : ['SKU', 'Qty required', 'Produced', 'Rate per carton', 'Total'];
  const skuCells = (r: CostBreakdown['skuRows'][number]) =>
    showOwn
      ? [r.label, r.qtyRequired, r.produced, r.processNames.join(', ') || '—', r.ownProcessCost, r.perCartonCost, r.skuJobCost]
      : [r.label, r.qtyRequired, r.produced, r.perCartonCost, r.skuJobCost];
  const summary: [string, number][] = breakdown
    ? [
        ['Paper', breakdown.paperCost],
        ...(run
          ? ([
              ['Printing', run.printing],
              ['Plates', run.plateAmount],
              ...(run.makeReadyAmount ? [['Make-ready', run.makeReadyAmount] as [string, number]] : []),
            ] as [string, number][])
          : ([['Machine', breakdown.machineCost]] as [string, number][])),
        ...breakdown.jobProcessRows.map((r) => [`${r.label}${r.typeOfCharges ? ` (${r.typeOfCharges})` : ''}`, r.amount] as [string, number]),
        ['Full job cost', breakdown.grandTotal],
      ]
    : [];
  const sheetLine = breakdown
    ? run
      ? `${run.actualSheets.toLocaleString()} order sheets + ${run.makeReadySheets.toLocaleString()} make-ready + ${run.wastageSheets.toLocaleString()} wastage = ${run.totalSheets.toLocaleString()} sheets · ${run.impressions.toLocaleString()} impressions × ${run.passes} pass${run.passes === 1 ? '' : 'es'} · ${run.plates} plates`
      : `${breakdown.sheets.toLocaleString()} sheets (solver run length)`
    : '';

  const exportCsv = () => {
    if (!breakdown) return;
    const lines = [
      head,
      ...breakdown.skuRows.map(skuCells),
      [],
      ['Whole run', sheetLine],
      ...summary,
    ].map((row) => row.map(csvCell).join(','));
    downloadText(`${slug(jobName)}_cost.csv`, lines.join('\n'), 'text/csv');
  };

  const exportPdf = () => {
    if (!breakdown) return;
    const tr = (cells: unknown[], tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`;
    printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(jobName)} — cost breakdown</title><style>
      body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:16px}table{width:100%;border-collapse:collapse;margin-top:12px}
      th,td{border:1px solid #ccc;padding:6px 10px;font-size:12px;text-align:right}th{background:#f3f3f3}td:first-child,th:first-child{text-align:left}p{font-size:12px}
    </style></head><body><h1>${esc(jobName)} — internal cost breakdown</h1><p>${esc(sheetLine)}</p>
    <table><thead>${tr(head, 'th')}</thead><tbody>${breakdown.skuRows.map((r) => tr(skuCells(r))).join('')}</tbody></table>
    <table><tbody>${summary.map((r) => tr(r)).join('')}</tbody></table></body></html>`);
  };

  const num = (v: number) => (v ? Number(v.toPrecision(6)) : 0);

  return (
    <Modal
      title="Cost breakdown"
      onClose={onClose}
      actions={
        <>
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download /> CSV
          </Button>
          <Button size="sm" variant="outline" onClick={exportPdf}>
            <FileDown /> PDF
          </Button>
          {canQuote && (
            <Button size="sm" disabled={!breakdown} onClick={() => setQuoting(true)}>
              <ReceiptText /> Customer quote
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-wrap gap-4 border-b p-4 text-sm">
        <label className="flex items-center gap-2" title={autoPaperRate != null ? 'from Paper_Master (kg weight × its rate)' : undefined}>
          Paper rate (per sheet){autoPaperRate != null && !paperRate ? ' (auto)' : ''}
          <Input type="number" min={0} step="any" value={paperRate || num(autoPaperRate ?? 0)} onChange={(e) => setPaperRate(Number(e.target.value))} className="h-8 w-24" />
        </label>
        <label className="flex items-center gap-2" title="Replaces the machine slab rate. 0 = use the slab.">
          Press rate per impression{slabRate != null && !machineRate ? ' (auto)' : ''}
          <Input type="number" min={0} step="any" value={machineRate || num(slabRate ?? 0)} onChange={(e) => setMachineRate(Number(e.target.value))} className="h-8 w-24" />
        </label>
        {usedProcesses.map((p) => (
          <label key={p.id} className="flex items-center gap-2" title={p.typeOfCharges ?? undefined}>
            {p.name} rate
            <Input
              type="number"
              min={0}
              step="any"
              value={processRates[p.id] ?? p.rate}
              onChange={(e) => setProcessRates({ ...processRates, [p.id]: Number(e.target.value) })}
              className="h-8 w-24"
            />
          </label>
        ))}
      </div>

      <div className="max-h-[60vh] overflow-auto p-4">
        {!breakdown ? (
          <p className="text-muted-foreground text-sm">Generate a layout first.</p>
        ) : (
          <>
            {breakdown.warnings.map((w) => (
              <p key={w} className="text-destructive mb-2 flex items-center gap-1.5 text-xs">
                <AlertTriangle className="size-3.5 shrink-0" /> {w}
              </p>
            ))}
            <p className="bg-muted/50 mb-3 rounded-lg px-3 py-2 text-xs tabular-nums">{sheetLine}</p>
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  {head.map((h, i) => (
                    <th key={h} className={`py-1 ${i === 0 ? '' : 'px-2 text-right'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {breakdown.skuRows.map((r, i) => (
                  <tr key={i} className="border-t">
                    {skuCells(r).map((c, k) => (
                      <td key={k} className={`py-1 ${k === 0 ? 'font-medium' : 'px-2 text-right'}`}>
                        {typeof c === 'number' ? fmtMoney(c) : c}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t">
                  <td className="label-caps pt-3 pb-1" colSpan={cols}>
                    Whole run
                  </td>
                </tr>
                {summary.map(([label, amount], i) => (
                  <tr key={label + i} className={i === summary.length - 1 ? 'border-t-2 font-semibold' : ''}>
                    <td className="py-1 font-medium" colSpan={cols - 1}>
                      {label}
                    </td>
                    <td className="px-2 text-right font-medium">{fmtMoney(amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <details className="text-muted-foreground mt-3 text-xs">
          <summary className="hover:text-foreground cursor-pointer font-medium">How these numbers are calculated</summary>
          <p className="mt-2">
            Follows the ERP's rules. Order sheets = the largest quantity ÷ ups. Make-ready sheets come from the machine
            master per colour pass; wastage from the machine's rate slab; paper is billed on the total of the three. Printing
            bills impressions rounded to the machine's block (part blocks round up from .25) at the slab rate, honouring any
            minimum; plates are billed per colour. The scrap % in settings only affects how ups are balanced — it is not
            added again here. Post-press processes use Operation_Master's basis, minimum, setup and sheet count. Two-sided
            jobs are billed as two passes; special colours, coating charges and work-and-turn are not included. Shared cost
            splits across SKUs by sheet area used.
          </p>
        </details>
      </div>
      {quoting && breakdown && <QuoteDialog breakdown={breakdown} sizes={sizes} onClose={() => setQuoting(false)} />}
    </Modal>
  );
}
