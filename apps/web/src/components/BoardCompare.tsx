import type { Dieline, Flute } from 'carton-core';
import { useState } from 'react';
import { DielineView } from '@/components/DielineView.tsx';
import { Segmented } from '@/components/Segmented.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select.tsx';
import { type BoardSel, FLUTE_GROUPS, fluteDefault, MATERIALS, PAPERBOARD_CALIPER } from '@/lib/board.ts';

/** what the Compare tab lets you change; unset values follow the board picked in the other tabs */
export interface CompareState {
  paperCal?: number;
  flute?: Flute;
  fluteCal?: number;
}

/** the two boards compared: same L x W x D and fold allowance, paperboard (compensated) vs a flute */
export function compareSels(board: BoardSel, c: CompareState): { normal: BoardSel; corr: BoardSel } {
  const flute = c.flute ?? (board.material !== 'paperboard' ? board.material : 'B');
  const paperCal = c.paperCal ?? (board.material === 'paperboard' ? board.caliper : PAPERBOARD_CALIPER);
  const fluteCal = c.fluteCal ?? (board.material === flute ? board.caliper : fluteDefault(flute));
  return {
    normal: { ...board, material: 'paperboard', caliper: paperCal, compensate: true },
    corr: { ...board, material: flute, caliper: fluteCal },
  };
}

const GREY = '#64748b'; // the "normal" outline in the overlay; red / blue stay the corrugated cut / crease

const boardName = (d: Dieline) =>
  `${d.board.material === 'corrugated' ? `${d.board.flute} flute` : 'paperboard'} ${d.board.caliper} mm · blank ${d.meta.blankWidth} × ${d.meta.blankHeight}`;

function Field({ label, value, set, unit = 'mm', step = 0.05 }: { label: string; value: number; set: (n: number) => void; unit?: string; step?: number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label>{label}</Label>
      <div className="relative w-28">
        <Input type="number" min={0} step={step} value={value} onChange={(e) => set(Number(e.target.value))} className="pr-12 text-right tabular-nums" />
        <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">{unit}</span>
      </div>
    </div>
  );
}

/** sidebar: the two boards' settings */
export function CompareControls({
  board,
  state,
  onState,
  onBoard,
}: {
  board: BoardSel;
  state: CompareState;
  onState: (s: CompareState) => void;
  onBoard: (b: BoardSel) => void;
}) {
  const { normal, corr } = compareSels(board, state);
  const flute = corr.material as Flute;
  return (
    <div className="flex flex-col gap-3">
      <Field label="Normal caliper" value={normal.caliper} set={(n) => onState({ ...state, paperCal: n })} />
      <div className="flex items-center justify-between gap-2">
        <Label>Flute</Label>
        <Select value={flute} onValueChange={(v) => onState({ ...state, flute: v as Flute, fluteCal: undefined })}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FLUTE_GROUPS.map((g) => (
              <SelectGroup key={g.label}>
                <SelectLabel>{g.label}</SelectLabel>
                {g.flutes.map((f) => (
                  <SelectItem key={f} value={f}>
                    {MATERIALS.find((m) => m.value === f)?.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Field label="Flute caliper" value={corr.caliper} set={(n) => onState({ ...state, fluteCal: n })} />
      <Field label="Fold allowance" value={board.allowMult} step={0.1} unit="× cal" set={(n) => onBoard({ ...board, allowMult: n })} />
      <div className="flex items-center justify-between gap-2">
        <Label>Dimensions are</Label>
        <Select value={board.basis} onValueChange={(v) => onBoard({ ...board, basis: v as BoardSel['basis'] })}>
          <SelectTrigger className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="inside">inside</SelectItem>
            <SelectItem value="outside">outside</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="text-muted-foreground text-[11px] leading-snug">
        Same box, same fold allowance. Normal paperboard is compensated here too, so the only difference is the board.
      </p>
    </div>
  );
}

const mm = (n: number) => Math.round(n * 100) / 100;
const delta = (a: number, b: number) => {
  const d = mm(b - a);
  return d === 0 ? '—' : `${d > 0 ? '+' : ''}${d}`;
};

/** sidebar: blank size and every panel width, normal vs corrugated, with the difference */
export function CompareTable({ normal, corr }: { normal: Dieline; corr: Dieline }) {
  const rows: [string, number, number][] = [
    ['Blank width', normal.meta.blankWidth, corr.meta.blankWidth],
    ['Blank height', normal.meta.blankHeight, corr.meta.blankHeight],
    ['Glue flap', normal.meta.glueFlapWidth, corr.meta.glueFlapWidth],
  ];
  const pn = normal.meta.panels;
  const pc = corr.meta.panels;
  if (pn.length === pc.length) pn.forEach((p, i) => rows.push([`${p.name} width`, p.x1 - p.x0, pc[i]!.x1 - pc[i]!.x0]));
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-muted-foreground text-[11px]">
            <th className="pb-1 text-left font-medium" />
            <th className="pb-1 text-right font-medium">Normal</th>
            <th className="pb-1 text-right font-medium">Corrug.</th>
            <th className="pb-1 text-right font-medium">Diff</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, a, b]) => (
            <tr key={k} className="border-t">
              <td className="text-muted-foreground py-1 pr-2">{k}</td>
              <td className="text-right">{mm(a)}</td>
              <td className="text-right">{mm(b)}</td>
              <td className="text-right font-medium">{delta(a, b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-muted-foreground text-[11px] leading-snug">
        All sizes mm, flat. Fold allowance per fold: normal {normal.meta.thickness?.allowance ?? 0}, corrugated{' '}
        {corr.meta.thickness?.allowance ?? 0}.
      </p>
    </div>
  );
}

/** the canvas: two dielines at one shared scale, or one on top of the other */
export function CompareCanvas({ normal, corr }: { normal: Dieline; corr: Dieline }) {
  const [view, setView] = useState<'sbs' | 'overlay'>('sbs');
  // renderSvg adds 10 mm padding around the blank and up to ~32 mm of legend below it
  const fitTo = { w: Math.max(normal.bbox.w, corr.bbox.w) + 20, h: Math.max(normal.bbox.h, corr.bbox.h) + 52 };
  const chip = 'bg-background/95 pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium shadow-sm';
  return (
    <div className="relative h-full min-h-0">
      <Segmented
        size="sm"
        className="absolute top-3 right-3 z-20 shadow-sm"
        value={view}
        onChange={setView}
        options={[
          { value: 'sbs', label: 'Side by side' },
          { value: 'overlay', label: 'Overlay' },
        ]}
      />
      {view === 'sbs' ? (
        <div className="grid h-full grid-cols-2 divide-x">
          <div className="relative min-h-0">
            <div className={chip}>Normal · {boardName(normal)}</div>
            <DielineView dieline={normal} fitTo={fitTo} />
          </div>
          <div className="relative min-h-0">
            <div className={chip}>Corrugated · {boardName(corr)}</div>
            <DielineView dieline={corr} fitTo={fitTo} />
          </div>
        </div>
      ) : (
        <>
          <div className={`${chip} flex-col items-start gap-1 rounded-xl`}>
            <span className="flex items-center gap-2">
              <i className="h-0.5 w-4 bg-[#ff0000]" />
              <i className="-ml-1 h-0.5 w-4 bg-[#0000ff]" />
              Corrugated · {boardName(corr)}
            </span>
            <span className="flex items-center gap-2">
              <i className="h-0.5 w-9 border-t-2 border-dashed" style={{ borderColor: GREY }} />
              Normal · {boardName(normal)}
            </span>
            <span className="text-muted-foreground font-normal">aligned at the top-left corner</span>
          </div>
          <DielineView dieline={corr} ghost={{ dieline: normal, color: GREY }} />
        </>
      )}
    </div>
  );
}
