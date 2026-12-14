import { type Board, type DimBasis, FLUTE_CALIPER, type Flute, type StyleOpts } from 'carton-core';
import { type Dispatch, type SetStateAction, useEffect, useState } from 'react';

export type MaterialKey = 'paperboard' | Flute;

/** what the board controls hold: material, measured caliper, how L/W/D are read, optional paperboard compensation */
export interface BoardSel {
  material: MaterialKey;
  caliper: number;
  basis: DimBasis;
  /** paperboard only — corrugated always compensates */
  compensate: boolean;
  /** extra panel width per fold, in calipers (the engine's foldAllowanceCaliperMult) */
  allowMult: number;
  /** corrugated only: which way the flutes run across the blank; absent = the style's own rule */
  fluteDir?: 'w' | 'h';
}

export const PAPERBOARD_CALIPER = 0.45;
export const defaultBoardSel: BoardSel = { material: 'paperboard', caliper: PAPERBOARD_CALIPER, basis: 'inside', compensate: false, allowMult: 1 };

export const MATERIALS: { value: MaterialKey; label: string; hint: string }[] = [
  { value: 'paperboard', label: 'Paperboard (folding carton)', hint: 'Solid board for retail folding cartons. Caliper is typically 0.3–0.6 mm.' },
  { value: 'F', label: 'F flute · ~0.8 mm', hint: 'Finest flute. Smooth, very printable: cosmetics, small retail boxes.' },
  { value: 'E', label: 'E flute · ~1.5 mm', hint: 'Fine flute with good print quality: mailers, retail and subscription boxes.' },
  { value: 'B', label: 'B flute · ~3 mm', hint: 'The all-rounder: e-commerce and general shipping cartons, good stacking strength.' },
  { value: 'C', label: 'C flute · ~4 mm', hint: 'Thicker, stronger stacking: standard heavier shipping cartons.' },
  { value: 'A', label: 'A flute · ~4.8 mm', hint: 'Thickest single wall: best cushioning for fragile goods, weaker for stacking.' },
  { value: 'EB', label: 'EB double wall · ~4.5 mm', hint: 'Double wall (two flute layers): sturdier than single wall with a printable face.' },
  { value: 'BC', label: 'BC double wall · ~7 mm', hint: 'Heavy duty double wall: heavy items, export and pallet loads.' },
];

/** flutes grouped the way a buyer thinks of them */
export const FLUTE_GROUPS: { label: string; flutes: Flute[] }[] = [
  { label: 'Single wall', flutes: ['F', 'E', 'B', 'C', 'A'] },
  { label: 'Double wall', flutes: ['EB', 'BC'] },
];

/**
 * Common board thicknesses per flute, mm — what mills quote for that flute (the first is the built-in typical).
 * ponytail: ranges from general practice, not from your mill's spec sheet; type the measured value, or save
 * it as the default for the flute.
 */
export const FLUTE_PRESETS: Record<Flute, number[]> = {
  F: [0.8, 1.0],
  E: [1.5, 1.2, 1.8],
  B: [3.0, 2.5, 3.5],
  C: [4.0, 3.5, 4.5],
  A: [4.8, 4.5, 5.0],
  EB: [4.5, 4.0, 5.0],
  BC: [7.0, 6.5, 7.5],
};

const defaultKey = (f: Flute) => `flute-default:${f}`;
/** this flute's thickness when picked: the one the user saved as default, else the built-in typical */
export function fluteDefault(f: Flute): number {
  try {
    const v = Number(localStorage.getItem(defaultKey(f)));
    if (v > 0) return v;
  } catch {
    /* storage blocked: built-in */
  }
  return FLUTE_CALIPER[f];
}
/** save (or, with null, clear) the user's default thickness for a flute */
export function setFluteDefault(f: Flute, mm: number | null) {
  try {
    if (mm && mm > 0) localStorage.setItem(defaultKey(f), String(mm));
    else localStorage.removeItem(defaultKey(f));
  } catch {
    /* storage blocked: the default just won't stick */
  }
}

/** switching material resets caliper to that material's default; the user can then type a measured one */
export function withMaterial(sel: BoardSel, material: MaterialKey): BoardSel {
  return { ...sel, material, caliper: material === 'paperboard' ? PAPERBOARD_CALIPER : fluteDefault(material) };
}

export const toBoard = (s: BoardSel): Board =>
  s.material === 'paperboard'
    ? { caliper: s.caliper }
    : { caliper: s.caliper, material: 'corrugated', flute: s.material, ...(s.fluteDir && { fluteDir: s.fluteDir }) };

/** extra StyleOpts for the engine: corrugated always compensates, paperboard only when switched on */
export const toOpts = (s: BoardSel): Partial<StyleOpts> =>
  s.material !== 'paperboard' || s.compensate ? { foldAllowanceCaliperMult: s.allowMult } : {};

/** board selection that survives reloads (a per-browser convenience; falls back silently if storage is blocked) */
export function useBoardSel(key: string, fallback: BoardSel): [BoardSel, Dispatch<SetStateAction<BoardSel>>] {
  const [sel, setSel] = useState<BoardSel>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(`board:${key}`) ?? 'null') as Partial<BoardSel> | null;
      if (raw && MATERIALS.some((m) => m.value === raw.material) && typeof raw.caliper === 'number' && raw.caliper > 0) {
        return { ...fallback, ...raw };
      }
    } catch {
      /* storage blocked or corrupt: use the default */
    }
    return fallback;
  });
  useEffect(() => {
    try {
      localStorage.setItem(`board:${key}`, JSON.stringify(sel));
    } catch {
      /* ignore */
    }
  }, [key, sel]);
  return [sel, setSel];
}
