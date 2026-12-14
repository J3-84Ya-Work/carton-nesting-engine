import type { Press, Sheet } from './types.ts';

/** common press sheet sizes (mm). `grain` defaults to 'h' — set per stock. */
export const SHEETS = {
  SRA3: { name: 'SRA3', w: 320, h: 450, grain: 'h' },
  SRA2: { name: 'SRA2', w: 450, h: 640, grain: 'h' },
  B2: { name: 'B2', w: 500, h: 707, grain: 'h' },
  SRA1: { name: 'SRA1', w: 640, h: 900, grain: 'h' },
  B1: { name: 'B1', w: 707, h: 1000, grain: 'h' },
  digiB3: { name: 'Digital B3+', w: 330, h: 488, grain: 'h' },
} as const satisfies Record<string, Sheet>;

export const PRESSES = {
  offsetB1: { name: 'Offset B1', process: 'offset', gripper: 12, sideLay: 5 },
  offsetB2: { name: 'Offset B2', process: 'offset', gripper: 11, sideLay: 5 },
  digital: { name: 'Digital', process: 'digital', gripper: 5, sideLay: 4 },
} as const satisfies Record<string, Press>;
