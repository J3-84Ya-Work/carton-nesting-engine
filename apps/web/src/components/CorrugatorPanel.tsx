import { CORRUGATOR_DEFAULTS, type CorrugatorCheck, type CorrugatorRules } from 'nesting';
import { AlertTriangle, RotateCcw, Wand2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';

const KEY = 'corrugator-rules';

/** the plant's corrugator limits — kept in this browser so they only get typed in once */
export function useCorrugatorRules() {
  const [rules, setRules] = useState<CorrugatorRules>(() => {
    try {
      return { ...CORRUGATOR_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    } catch {
      return CORRUGATOR_DEFAULTS;
    }
  });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(rules)), [rules]);
  return [rules, setRules] as const;
}

const FIELDS: { key: keyof CorrugatorRules; label: string; hint: string }[] = [
  { key: 'maxWeb', label: 'Widest web', hint: 'The widest board the corrugator makes. A sheet’s width across the web, plus the edge trim on each side, has to fit inside it.' },
  { key: 'edgeTrim', label: 'Edge trim', hint: 'Board trimmed off each side of the web. It is lost on every run, so it counts as waste.' },
  { key: 'widthStep', label: 'Width step', hint: 'The slitter sets widths in steps of this. A sheet width that is not a multiple of it has to be ordered up.' },
  { key: 'minWidth', label: 'Narrowest sheet', hint: 'Smallest sheet width across the web (across the flutes).' },
  { key: 'minCut', label: 'Shortest cut-off', hint: 'Shortest sheet along the flutes.' },
  { key: 'maxCut', label: 'Longest cut-off', hint: 'Longest sheet along the flutes.' },
];

/** what the corrugator can't (red) or won't quite (amber) make of this sheet */
export function CorrugatorIssues({ check }: { check: CorrugatorCheck | null }) {
  if (!check || !check.issues.length) return null;
  return (
    <ul className="flex flex-col gap-1.5" role="status">
      {check.issues.map((i) => (
        <li key={i.text} className={`flex items-start gap-1.5 text-xs leading-snug ${i.level === 'error' ? 'text-destructive' : 'text-amber-600'}`}>
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {i.text}
        </li>
      ))}
    </ul>
  );
}

/** corrugator limits for a custom sheet: what is wrong with it, and the limits behind that */
export function CorrugatorPanel({
  rules,
  onChange,
  check,
  onSnap,
}: {
  rules: CorrugatorRules;
  onChange: (r: CorrugatorRules) => void;
  check: CorrugatorCheck | null;
  /** set the custom sheet to the nearest size the corrugator can make */
  onSnap?: () => void;
}) {
  const edited = FIELDS.some((f) => rules[f.key] !== CORRUGATOR_DEFAULTS[f.key]);
  return (
    <div className="flex flex-col gap-3">
      <CorrugatorIssues check={check} />
      {check && check.issues.length > 0 && onSnap && (
        <Button size="sm" variant="outline" className="h-7 self-start px-2 text-xs" onClick={onSnap}>
          <Wand2 /> Use nearest valid sheet
        </Button>
      )}
      {FIELDS.map((f) => (
        <div key={f.key} className="flex items-center justify-between gap-2" title={f.hint}>
          <Label htmlFor={`cor-${f.key}`}>{f.label}</Label>
          <div className="relative w-28">
            <Input
              id={`cor-${f.key}`}
              type="number"
              min={0}
              step={f.key === 'edgeTrim' || f.key === 'widthStep' ? 1 : 10}
              value={rules[f.key]}
              onChange={(e) => onChange({ ...rules, [f.key]: Number(e.target.value) })}
              className="pr-9 text-right tabular-nums"
            />
            <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">mm</span>
          </div>
        </div>
      ))}
      <p className="text-muted-foreground text-[11px] leading-snug">
        {edited
          ? 'Your corrugator’s limits, kept in this browser.'
          : 'Typical figures, not your plant’s. Enter your corrugator’s limits — they are kept in this browser.'}
      </p>
      {edited && (
        <Button size="sm" variant="ghost" className="h-7 self-start px-2 text-xs" onClick={() => onChange(CORRUGATOR_DEFAULTS)}>
          <RotateCcw /> Reset to typical
        </Button>
      )}
    </div>
  );
}
