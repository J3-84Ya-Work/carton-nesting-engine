import { REFERENCE_SLOTTED, type StyleOpts } from 'carton-core';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';

/** the die shop's rules for the reference slotted box; unset = the value measured from the reference export */
export type SlottedRules = Pick<StyleOpts, 'glueFlapWidth' | 'slotInset' | 'foldOffset' | 'panelTrim'>;

const FIELDS: { key: keyof SlottedRules; label: string; ref: number; hint: string }[] = [
  { key: 'glueFlapWidth', label: 'Glue tab', ref: REFERENCE_SLOTTED.glueTab, hint: 'Width of the manufacturer’s joint tab.' },
  { key: 'slotInset', label: 'Slot inset', ref: REFERENCE_SLOTTED.slotInset, hint: 'Each flap stops this far short of its panel edge. The slot between flaps is twice this, with a round bottom of this radius.' },
  { key: 'foldOffset', label: 'Fold offset', ref: REFERENCE_SLOTTED.foldOffset, hint: 'Long panels fold their flaps this far outside the body end, so those panels are this much taller each end.' },
  { key: 'panelTrim', label: 'Last panel trim', ref: REFERENCE_SLOTTED.panelTrim, hint: 'The last short panel is this much narrower than W, so the seam closes flush.' },
];

/** editable rules for the reference slotted box (FEFCO 0201) — tune to your die shop */
export function CorrugatedRules({ rules, onChange }: { rules: SlottedRules; onChange: (r: SlottedRules) => void }) {
  const changed = FIELDS.some((f) => rules[f.key] !== undefined && rules[f.key] !== f.ref);
  return (
    <div className="flex flex-col gap-3">
      {FIELDS.map((f) => (
        <div key={f.key} className="flex items-center justify-between gap-2" title={f.hint}>
          <Label htmlFor={`rule-${f.key}`}>{f.label}</Label>
          <div className="flex items-center gap-2">
            {rules[f.key] !== undefined && rules[f.key] !== f.ref && <span className="text-muted-foreground text-[11px] tabular-nums">ref {f.ref}</span>}
            <div className="relative w-24">
              <Input
                id={`rule-${f.key}`}
                type="number"
                min={0}
                step={0.5}
                value={rules[f.key] ?? f.ref}
                onChange={(e) => onChange({ ...rules, [f.key]: Number(e.target.value) })}
                className="pr-9 text-right tabular-nums"
              />
              <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">mm</span>
            </div>
          </div>
        </div>
      ))}
      <p className="text-muted-foreground text-[11px] leading-snug">
        Defaults are measured from your FEFCO 0201 export. Change them to match another die shop’s standard.
      </p>
      {changed && (
        <Button size="sm" variant="ghost" className="h-7 self-start px-2 text-xs" onClick={() => onChange({})}>
          <RotateCcw /> Reset to reference
        </Button>
      )}
    </div>
  );
}
