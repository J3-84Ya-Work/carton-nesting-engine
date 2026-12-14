import { Loader2 } from 'lucide-react';
import type { SolveItem, SolveOpts, SolveResult } from 'nesting';
import { blankFootprint, solveGang } from 'nesting';
import { useEffect, useState } from 'react';
import { fmtMoney } from '@/components/gang/CostDialog.tsx';
import { Modal } from '@/components/gang/Modal.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import type { ErpMachineRow, ErpMachineSlabRow, ErpSheetRow, ProcessRow } from '@/lib/api.ts';
import { paperFitsMachine, pressFromErpMachine } from '@/lib/erpFit.ts';
import { computeJobCost, type CostBreakdown, type JobCostInput } from '@/lib/jobCost.ts';
import { paperRatePerSheet } from '@/lib/processCost.ts';

/** how many papers are real-solved per press */
const PER_PRESS = 5;

interface Option {
  sheet: ErpSheetRow;
  machine: ErpMachineRow;
  result: SolveResult;
  cost: CostBreakdown;
}

/** the same job priced on several paper × press pairs, cheapest first */
export function CompareDialog({
  items,
  solveOpts,
  sheets,
  presses,
  slabs,
  current,
  costBase,
  skus,
  onUse,
  onClose,
}: {
  items: SolveItem[];
  solveOpts: SolveOpts;
  sheets: ErpSheetRow[];
  presses: ErpMachineRow[];
  slabs: ErpMachineSlabRow[];
  current: { sheetId: string; machineId: string };
  costBase: { frontColor: number; backColor: number; jobProcesses: string[]; processes: ProcessRow[]; processRates: Record<string, number> };
  skus: { label: string; qtyRequired: number; processIds: string[] }[];
  onUse: (sheetId: string, machineId: string) => void;
  onClose: () => void;
}) {
  const chosen = sheets.find((s) => s.id === current.sheetId);
  const [sameBoard, setSameBoard] = useState(!!chosen);
  const [options, setOptions] = useState<Option[]>([]);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);

  useEffect(() => {
    let stop = false;
    (async () => {
      const pool = sameBoard && chosen ? sheets.filter((s) => s.quality === chosen.quality && s.gsm === chosen.gsm) : sheets;
      const pairs = presses.flatMap((machine) => {
        const fits = pool.filter((s) => paperFitsMachine(s, machine));
        // one entry per distinct size (the same size repeats per mill), largest first, plus the current paper.
        // The current paper goes in last so it stands for its own size instead of a twin from another mill
        const mine = fits.find((s) => s.id === current.sheetId);
        const ordered = mine ? [...fits.filter((s) => s !== mine), mine] : fits;
        const bySize = new Map(ordered.map((s) => [`${s.w}x${s.h}x${s.gsm}`, s]));
        const top = [...bySize.values()].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, PER_PRESS);
        return (mine && !top.includes(mine) ? [...top, mine] : top).map((sheet) => ({ machine, sheet }));
      });
      setOptions([]);
      setProgress([0, pairs.length]);
      for (let i = 0; i < pairs.length; i++) {
        // yield between solves so the dialog paints and stays closable
        await new Promise((r) => setTimeout(r, 0));
        if (stop) return;
        const { machine, sheet } = pairs[i]!;
        try {
          const result = solveGang(items, sheet, pressFromErpMachine(machine), solveOpts) as SolveResult;
          const input: JobCostInput = {
            ...costBase,
            sheet: { w: sheet.w, h: sheet.h, gsm: sheet.gsm },
            paperRate: paperRatePerSheet({ sheetWmm: sheet.w, sheetHmm: sheet.h, gsm: sheet.gsm, rateType: sheet.rateType, rate: sheet.rate }) ?? 0,
            machine,
            slabs: slabs.filter((s) => s.machineId === machine.id),
            machineRate: 0,
            runLength: result.runLength,
            skus: skus.map((s, n) => {
              const fp = blankFootprint(items[n]!.dieline);
              return { ...s, ups: result.ups[n]!, blankAreaSqInch: (fp.w / 25.4) * (fp.h / 25.4) };
            }),
          };
          const cost = computeJobCost(input);
          setOptions((o) => [...o, { sheet, machine, result, cost }]);
        } catch {
          /* this pair cannot hold the job — leave it out */
        }
        setProgress([i + 1, pairs.length]);
      }
    })();
    return () => {
      stop = true;
    };
    // the job is frozen while this modal is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sameBoard]);

  // complete prices first, cheapest first; rows missing a rate can't compete on total
  const ranked = [...options].sort((a, b) => a.cost.warnings.length - b.cost.warnings.length || a.cost.grandTotal - b.cost.grandTotal);
  const done = progress[0] === progress[1];

  return (
    <Modal title="Compare paper and press" onClose={onClose} width="max-w-5xl">
      <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 text-xs">
        <label className="flex items-center gap-2">
          <Switch checked={sameBoard} onCheckedChange={setSameBoard} disabled={!chosen} />
          Same board only{chosen ? ` (${chosen.quality ?? 'unknown quality'}, ${chosen.gsm ?? '?'} gsm)` : ''}
        </label>
        <span className="flex items-center gap-1.5 tabular-nums">
          {!done && <Loader2 className="size-3.5 animate-spin" />}
          {done ? `${options.length} workable options` : `solving ${progress[0]} of ${progress[1]}…`}
        </span>
      </div>
      <div className="max-h-[65vh] overflow-auto p-4">
        {done && !ranked.length ? (
          <p className="text-muted-foreground text-sm">No paper of this kind fits a printing press with these cartons. Turn off “Same board only”.</p>
        ) : (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-muted-foreground bg-card sticky top-0 text-left text-xs">
              <tr>
                <th className="py-1">Paper</th>
                <th>Press</th>
                <th className="text-right">Ups</th>
                <th className="text-right">Sheets</th>
                <th className="text-right">Fill</th>
                <th className="text-right">Paper ₹</th>
                <th className="text-right">Press ₹</th>
                <th className="text-right">Total ₹</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ranked.map((o, i) => {
                const mine = o.sheet.id === current.sheetId && o.machine.id === current.machineId;
                return (
                  <tr key={`${o.machine.id}-${o.sheet.id}`} className={`border-t ${mine ? 'bg-accent/60' : ''}`}>
                    <td className="max-w-72 py-1.5 pr-2">
                      <div className="truncate" title={o.sheet.name}>
                        {o.sheet.name}
                      </div>
                      {o.cost.warnings.length > 0 && <div className="text-destructive text-xs">{o.cost.warnings[0]}</div>}
                    </td>
                    <td className="pr-2 text-xs">{o.machine.name}</td>
                    <td className="text-right">{o.result.ups.join('/')}</td>
                    <td className="text-right">{o.cost.sheets.toLocaleString()}</td>
                    <td className="text-right">{(100 - o.result.wastePct).toFixed(0)}%</td>
                    <td className="text-right">{fmtMoney(Math.round(o.cost.paperCost))}</td>
                    <td className="text-right">{fmtMoney(Math.round(o.cost.machineCost))}</td>
                    <td className={`text-right font-semibold ${i === 0 && !o.cost.warnings.length ? 'text-success' : ''}`}>
                      {fmtMoney(Math.round(o.cost.grandTotal))}
                    </td>
                    <td className="pl-2 text-right">
                      <Button size="sm" variant={mine ? 'secondary' : 'outline'} className="h-7" onClick={() => onUse(o.sheet.id, o.machine.id)}>
                        {mine ? 'Current' : 'Use'}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="text-muted-foreground mt-3 text-xs">
          Tries the {PER_PRESS} largest fitting sizes on each press. ERP paper rates and machine slabs; your typed rate
          overrides are not applied here.
        </p>
      </div>
    </Modal>
  );
}
