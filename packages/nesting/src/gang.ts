import { blankFootprint, r1, r2 } from './footprint.ts';
import { type MrRect, maxRectsPack } from './maxrects.ts';
import type { GangItem, GangResult, ImposeOpts, Placement, Press, Sheet } from './types.ts';

interface Resolved {
  index: number;
  label: string;
  w: number;
  h: number;
  rot: 0 | 90;
  /** no grain constraint pins this one — let the packer rotate it if that fits tighter */
  canRotate: boolean;
}

/**
 * Place several different blanks (RTI / straight-tuck / custom) on one sheet.
 * Each item carries its own `ups` count. Grain-locked items are pre-rotated so
 * the grain aligns to the sheet; items with `grainLock: false` (or no grain
 * constraint) are left free for the packer to rotate wherever it fits tighter.
 */
export function imposeGang(items: GangItem[], sheet: Sheet, press: Press, o: ImposeOpts = {}): GangResult {
  if (!items.length) throw new Error('no gang items');
  const gap = o.knifeGap ?? 8;
  const printW = sheet.w - 2 * press.sideLay;
  const printH = sheet.h - press.gripper - press.sideLay;
  if (printW <= 0 || printH <= 0) throw new Error('press margins exceed the sheet');

  const resolved: Resolved[] = items.map((it, index) => {
    const fp = blankFootprint(it.dieline, it.footprint);
    const lock = it.grainLock ?? true;
    const canRotate = !lock || fp.grainAxis === 'none';
    let w = fp.w;
    let h = fp.h;
    let rot: 0 | 90 = 0;
    if (!canRotate && fp.grainAxis !== sheet.grain) {
      w = fp.h;
      h = fp.w;
      rot = 90;
    }
    return { index, label: it.label ?? `${it.dieline.style} #${index + 1}`, w, h, rot, canRotate };
  });

  const rects: MrRect[] = [];
  const meta = new Map<string, Resolved>();
  resolved.forEach((res, i) => {
    for (let k = 0; k < items[i]!.ups; k++) {
      const key = `${i}:${k}`;
      rects.push({ key, w: res.w, h: res.h, canRotate: res.canRotate });
      meta.set(key, res);
    }
  });

  const { packed, unpacked } = maxRectsPack(rects, { w: printW, h: printH }, gap);

  const placements: Placement[] = packed.map((p) => {
    const m = meta.get(p.key)!;
    const rot: 0 | 90 = m.canRotate ? (p.rotated ? 90 : 0) : m.rot;
    return {
      index: m.index,
      label: m.label,
      x: r2(p.x + press.sideLay),
      y: r2(p.y + press.gripper),
      w: r2(p.w),
      h: r2(p.h),
      rot,
    };
  });

  const upsPlaced = items.map((_, i) => placements.filter((p) => p.index === i).length);
  const unplacedMap = new Map<number, number>();
  for (const key of unpacked) {
    const idx = meta.get(key)!.index;
    unplacedMap.set(idx, (unplacedMap.get(idx) ?? 0) + 1);
  }
  const unplaced = [...unplacedMap.entries()].map(([index, count]) => ({
    index,
    label: resolved[index]!.label,
    count,
  }));

  const placedArea = placements.reduce((s, p) => s + p.w * p.h, 0);
  const util = (placedArea / (sheet.w * sheet.h)) * 100;
  const usedH = placements.length ? Math.max(...placements.map((p) => p.y + p.h)) : press.gripper;

  return {
    placements,
    unplaced,
    sheet,
    printable: { w: r2(printW), h: r2(printH) },
    usedH: r2(usedH),
    upsPlaced,
    utilisationPct: r1(util),
    wastePct: r1(100 - util),
  };
}
