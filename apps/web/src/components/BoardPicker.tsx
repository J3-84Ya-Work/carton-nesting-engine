import { FLUTE_CALIPER, type Flute } from 'carton-core';
import { useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import { Segmented } from '@/components/Segmented.tsx';
import { type BoardSel, FLUTE_GROUPS, FLUTE_PRESETS, fluteDefault, MATERIALS, type MaterialKey, setFluteDefault, withMaterial } from '@/lib/board.ts';

const unit = (s: string) => (
  <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs">{s}</span>
);

/** material / flute / caliper / fold allowance / inside-outside — shared by every view that builds a dieline */
export function BoardPicker({
  value,
  onChange,
  disabled = false,
  manufacture = false,
  fluteAxis,
}: {
  value: BoardSel;
  onChange: (next: BoardSel) => void;
  disabled?: boolean;
  /** the style takes manufacture dimensions (reference corrugated): no inside/outside, no fold allowance */
  manufacture?: boolean;
  /** which way the flutes run on the blank as it stands (the style's rule unless overridden) — shown under the control */
  fluteAxis?: 'w' | 'h' | 'none';
}) {
  const [, bump] = useState(0); // re-read the saved default after it changes
  const corrugated = value.material !== 'paperboard';
  const flute = value.material as Flute;
  const typical = corrugated ? fluteDefault(flute) : null;
  const hint = MATERIALS.find((m) => m.value === value.material)?.hint;
  const allowance = Math.round(value.allowMult * value.caliper * 1000) / 1000;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <Label>Material</Label>
        <Select
          value={corrugated ? 'corrugated' : 'paperboard'}
          disabled={disabled}
          onValueChange={(v) => onChange(withMaterial(value, v === 'corrugated' ? 'B' : 'paperboard'))}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="paperboard">Paperboard (folding carton)</SelectItem>
            <SelectItem value="corrugated">Corrugated board</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {corrugated && (
        <div className="flex items-center justify-between gap-2">
          <Label>Flute</Label>
          <Select value={value.material} disabled={disabled} onValueChange={(v) => onChange(withMaterial(value, v as MaterialKey))}>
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
      )}
      <p className="text-muted-foreground -mt-1.5 text-[11px] leading-snug">{hint}</p>

      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="board-cal">{corrugated ? 'Flute thickness' : 'Caliper'}</Label>
        <div className="relative w-28">
          <Input
            id="board-cal"
            type="number"
            min={0.1}
            step={0.05}
            value={value.caliper}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, caliper: Number(e.target.value) })}
            className="pr-9 text-right tabular-nums"
          />
          {unit('mm')}
        </div>
      </div>

      {corrugated && (
        <div className="-mt-1 flex flex-col gap-1.5">
          <div className="flex flex-wrap justify-end gap-1" role="group" aria-label={`${value.material} flute thickness presets`}>
            {[...new Set([...FLUTE_PRESETS[flute], typical!])].sort((a, b) => a - b).map((mm) => (
              <button
                key={mm}
                type="button"
                disabled={disabled}
                aria-pressed={value.caliper === mm}
                onClick={() => onChange({ ...value, caliper: mm })}
                className={`focus-visible:ring-ring rounded-full border px-2 py-0.5 text-[11px] tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50 ${
                  value.caliper === mm ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'
                }`}
              >
                {mm}
                {mm === typical ? ' · default' : ''}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-1">
            {value.caliper !== typical && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-1.5 text-[11px]"
                disabled={disabled}
                title={`Use ${value.caliper} mm whenever ${value.material} flute is picked, on this computer`}
                onClick={() => {
                  setFluteDefault(flute, value.caliper);
                  bump((n) => n + 1);
                }}
              >
                Make {value.caliper} mm the default
              </Button>
            )}
            {typical !== FLUTE_CALIPER[flute] && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-1.5 text-[11px]"
                disabled={disabled}
                title={`Back to the built-in ${FLUTE_CALIPER[flute]} mm`}
                onClick={() => {
                  setFluteDefault(flute, null);
                  bump((n) => n + 1);
                }}
              >
                Reset default ({FLUTE_CALIPER[flute]} mm)
              </Button>
            )}
          </div>
        </div>
      )}

      {corrugated && (
        <div className="flex flex-col gap-1.5">
          <Label title="Which way the flutes run across the flat blank. It never changes the cut lines: it decides how the blank may sit on a sheet.">
            Flute direction
          </Label>
          <Segmented<'auto' | 'h' | 'w'>
            size="sm"
            className="w-full [&_button]:flex-1 [&_button]:justify-center [&_button]:whitespace-nowrap"
            value={value.fluteDir ?? 'auto'}
            onChange={(v) => !disabled && onChange({ ...value, fluteDir: v === 'auto' ? undefined : v })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'h', label: '↕ Up–down' },
              { value: 'w', label: '↔ Across' },
            ]}
          />
          {fluteAxis && (
            <p className="text-muted-foreground text-[11px] leading-snug">
              {fluteAxis === 'none'
                ? 'This outline has no fold rule to read, so the flute direction is free on the sheet until you pick one.'
                : `Flutes run ${fluteAxis === 'h' ? 'up–down' : 'left–right'} on the blank${value.fluteDir ? '' : ', with the main folds'}.`}
            </p>
          )}
        </div>
      )}

      {manufacture && (
        <p className="text-muted-foreground text-[11px] leading-snug">
          This style takes manufacture dimensions: the sizes you type are the panel sizes, so thickness adds nothing to the blank.
        </p>
      )}

      {(corrugated || value.compensate) && !manufacture && (
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="board-allow" title="Extra width each panel gets for the board wrapping around its folds">
            Fold allowance
          </Label>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-[11px] tabular-nums">= {allowance} mm</span>
            <div className="relative w-28">
              <Input
                id="board-allow"
                type="number"
                min={0}
                step={0.1}
                value={value.allowMult}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, allowMult: Number(e.target.value) })}
                className="pr-12 text-right tabular-nums"
              />
              {unit('× cal')}
            </div>
          </div>
        </div>
      )}

      {!manufacture && (
        <div className="flex items-center justify-between gap-2">
          <Label>Dimensions are</Label>
          <Select value={value.basis} disabled={disabled} onValueChange={(v) => onChange({ ...value, basis: v as BoardSel['basis'] })}>
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inside">inside</SelectItem>
              <SelectItem value="outside">outside</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {!corrugated && (
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="board-comp">Compensate for caliper</Label>
          <Switch
            id="board-comp"
            checked={value.compensate}
            disabled={disabled}
            onCheckedChange={(c) => onChange({ ...value, compensate: c })}
          />
        </div>
      )}
    </div>
  );
}
