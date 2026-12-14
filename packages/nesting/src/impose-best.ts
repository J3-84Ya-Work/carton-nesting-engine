import { imposeGang } from './gang.ts';
import { imposeInterlock } from './interlock.ts';
import { r1, r2 } from './footprint.ts';
import { imposeNest, type NestItem } from './nest.ts';
import type { GangItem, GangResult, Placement, Press, Sheet } from './types.ts';

export interface ImposeBestOpts {
  /** stripping / die-rule gap between blanks (mm). Use ~8 for stripped tools, ~1 for a custom die. */
  gap?: number;
  allowRotate?: boolean;
  /** column resolution for the true-shape nester (mm). Default 2. */
  bucket?: number;
  /** which strategies to try. Default: all applicable. */
  strategies?: ('maxrects' | 'nest' | 'interlock')[];
}

export interface ImposeBestResult extends GangResult {
  strategy: 'maxrects' | 'nest' | 'interlock';
}

/**
 * Run every applicable packer and keep the layout that seats the most cartons
 * (tie: highest sheet fill). Never worse than any single strategy — the
 * true-shape nester contributes its wins without its greedy losses hurting.
 */
export function imposeBest(items: GangItem[], sheet: Sheet, press: Press, o: ImposeBestOpts = {}): ImposeBestResult {
  if (!items.length) throw new Error('no items');
  const gap = o.gap ?? 8;
  const want = o.strategies ?? ['maxrects', 'nest', 'interlock'];
  const total = items.reduce((s, it) => s + it.ups, 0);
  const candidates: ImposeBestResult[] = [];

  if (want.includes('maxrects')) {
    try {
      candidates.push({ ...imposeGang(items, sheet, press, { knifeGap: gap }), strategy: 'maxrects' });
    } catch {
      /* skip */
    }
  }
  if (want.includes('nest')) {
    try {
      const nestItems: NestItem[] = items.map((it) => ({
        dieline: it.dieline,
        ups: it.ups,
        label: it.label,
        grainLock: it.grainLock,
        footprint: it.footprint,
      }));
      candidates.push({
        ...imposeNest(nestItems, sheet, press, { dieRuleGap: gap, bucket: o.bucket, allowRotate: o.allowRotate }),
        strategy: 'nest',
      });
    } catch {
      /* skip */
    }
  }
  if (want.includes('interlock') && items.length === 1) {
    try {
      const it = items[0]!;
      const il = imposeInterlock(it.dieline, sheet, press, { knifeGap: gap, allowRotate: o.allowRotate, footprint: it.footprint });
      const label = it.label ?? `${it.dieline.style} #1`;
      // imposeInterlock fills the whole sheet; cap to what this call actually asked for
      const capped = [...il.placements]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .slice(0, it.ups);
      const placements: Placement[] = capped.map((p) => {
        const swap = p.rot === 90 || p.rot === 270;
        return {
          index: 0,
          label,
          x: p.x,
          y: p.y,
          w: swap ? il.blank.h : il.blank.w,
          h: swap ? il.blank.w : il.blank.h,
          rot: p.rot,
        };
      });
      const usedH = placements.length ? Math.max(...placements.map((p) => p.y + p.h)) : press.gripper;
      const rawArea = placements.reduce((s, p) => s + p.w * p.h, 0);
      const placedArea = Math.min(rawArea, il.printable.w * Math.max(usedH - press.gripper, 1));
      const util = (placedArea / (sheet.w * sheet.h)) * 100;
      candidates.push({
        placements,
        unplaced: placements.length < it.ups ? [{ index: 0, label, count: it.ups - placements.length }] : [],
        sheet,
        printable: il.printable,
        usedH: r2(usedH),
        upsPlaced: [placements.length],
        utilisationPct: r1(util),
        wastePct: r1(100 - util),
        strategy: 'interlock',
      });
    } catch {
      /* skip */
    }
  }

  if (!candidates.length) throw new Error('no layout fits the sheet');
  candidates.sort((a, b) => {
    const ap = Math.min(a.placements.length, total);
    const bp = Math.min(b.placements.length, total);
    // most cartons, then the tightest vertical pack (least sheet used)
    return bp - ap || a.usedH - b.usedH || b.utilisationPct - a.utilisationPct;
  });
  return candidates[0]!;
}
