import type { Dieline, TemplateSpec } from 'carton-core';


export interface TemplateRow {
  id: string;
  name: string;
  spec: TemplateSpec;
  customerVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SheetRow {
  id: string;
  name: string;
  w: number;
  h: number;
  grain: 'w' | 'h';
}
export type SheetInput = Omit<SheetRow, 'id'>;

/** live paper stock from the ERP (read-only — edited in the ERP, not here) */
export interface ErpSheetRow {
  id: string;
  name: string;
  w: number;
  h: number;
  grain: 'w' | 'h';
  gsm: number | null;
  caliper: number | null;
  quality: string | null;
  /** Paper_Master's `Rate_Type` — "kg" (weight × rate, the common case) or
   * "sheet" (flat per-sheet rate); null on a locally-added sheet with no ERP
   * rate on record */
  rateType: 'kg' | 'sheet' | null;
  /** Paper_Master's `Rate_To_Charge`, in ₹/kg or ₹/sheet per `rateType` */
  rate: number | null;
}

/** live machine/press master from the ERP, incl. the sheet-size envelope a
 * paper must fit within (in either orientation) to run on it */
export interface ErpMachineRow {
  id: string;
  name: string;
  minLength: number | null;
  maxLength: number | null;
  minWidth: number | null;
  maxWidth: number | null;
  gripper: number | null;
  colors: number | null;
  type: string | null;
  minimumSheets: number;
  makeReadySheets: number;
  makeReadyCharges: number;
  basicPrintingCharges: number;
  roundOfImpressions: number;
  chargesType: string | null;
  wastageType: string | null;
  wastageCalculationOn: string | null;
}

/** a machine's volume-tiered press rate (Machine_Slab_Master, linked by
 * Machine_ID) — the run cost per 1,000 sheets drops as the sheet-count
 * bracket [sheetRangeFrom, sheetRangeTo] goes up, matching a standard
 * bulk-printing discount curve. */
export interface ErpMachineSlabRow {
  machineId: string;
  sheetRangeFrom: number;
  sheetRangeTo: number;
  rate: number;
  plateCharges: number;
  wastage: number;
  minCharges: number;
  plateRate: number;
  coatingCharges: number;
  specialColorFrontCharges: number;
  specialColorBackCharges: number;
}

/** a selectable post-press/production operation (lamination, foiling, UV
 * coating, cutting, …) — live ERP data (Operation_Master), same source and
 * degrade-to-[] convention as ErpSheetRow/ErpMachineRow. `typeOfCharges` is
 * the ERP's pricing basis label (e.g. "Rate/1000 Sheets", "Rate/Unit"); this
 * app doesn't replicate the ERP's per-basis formula engine, `rate` is just
 * offered as an editable default in the cost dialog. */
export interface ProcessRow {
  id: string;
  name: string;
  typeOfCharges: string | null;
  rate: number;
  minimumCharges: number;
  setupCharges: number;
  chargeApplyOnSheets: string | null;
  moduleType: string | null;
}

export interface GangLayoutRow<T = unknown> {
  id: string;
  name: string;
  data: T;
  createdAt: string;
  updatedAt: string;
}

export interface SavedDielineData {
  dieline: Dieline;
  warnings: string[];
}
export type SavedDielineRow = GangLayoutRow<SavedDielineData> & { customerVisible: boolean };

export type Role = 'internal' | 'customer';
export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  role: Role;
}

/* Demo backend: the production app talks to a Hono + Prisma API on SQL Server.
 * This showcase keeps the same `api` surface but stores everything in the
 * visitor's browser (localStorage), seeded with invented masters. */
const KEY = 'carton-demo/v1:';
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2, 10);
const read = <T,>(k: string, seed: T): T => {
  try { const s = localStorage.getItem(KEY + k); if (s) return JSON.parse(s) as T; } catch { /* fresh sandbox */ }
  return seed;
};
const write = (k: string, v: unknown) => localStorage.setItem(KEY + k, JSON.stringify(v));
const ok = <T,>(v: T) => Promise.resolve(structuredClone(v));
const missing = () => Promise.reject(new Error('Not found'));

/** a CRUD collection with the same shape as the API's list/get/create/update/remove */
function coll<R extends { id: string }>(k: string, seed: R[] = []) {
  const all = () => read<R[]>(k, seed);
  const set = (rows: R[]) => write(k, rows);
  return {
    list: () => ok(all()),
    get: (id: string) => { const r = all().find((x) => x.id === id); return r ? ok(r) : missing(); },
    add: (r: R) => { set([r, ...all()]); return ok(r); },
    patch: (id: string, p: Partial<R>) => {
      const rows = all(); const i = rows.findIndex((x) => x.id === id);
      if (i < 0) return missing();
      rows[i] = { ...rows[i], ...p }; set(rows); return ok(rows[i]);
    },
    remove: (id: string) => { set(all().filter((x) => x.id !== id)); return ok(undefined as void); },
  };
}

const SHEETS: SheetRow[] = [
  { id: 's1', name: '28 × 40 in board', w: 711, h: 1016, grain: 'h' },
  { id: 's2', name: '25 × 36 in board', w: 635, h: 914, grain: 'h' },
  { id: 's3', name: '700 × 1000 mm', w: 700, h: 1000, grain: 'w' },
];
const ERP_SHEETS: ErpSheetRow[] = [
  { id: 'p1', name: 'FBB 300 gsm 28×40', w: 711, h: 1016, grain: 'h', gsm: 300, caliper: 0.42, quality: 'FBB', rateType: 'kg', rate: 92 },
  { id: 'p2', name: 'Duplex 350 gsm 25×36', w: 635, h: 914, grain: 'h', gsm: 350, caliper: 0.48, quality: 'Duplex', rateType: 'kg', rate: 64 },
  { id: 'p3', name: 'SBS 280 gsm 700×1000', w: 700, h: 1000, grain: 'w', gsm: 280, caliper: 0.38, quality: 'SBS', rateType: 'sheet', rate: 18.5 },
];
const ERP_MACHINES: ErpMachineRow[] = [
  { id: 'm1', name: '4-colour offset 28×40', minLength: 360, maxLength: 1020, minWidth: 280, maxWidth: 720, gripper: 10, colors: 4, type: 'Offset', minimumSheets: 1000, makeReadySheets: 150, makeReadyCharges: 1200, basicPrintingCharges: 900, roundOfImpressions: 1000, chargesType: 'Rate/1000 Sheets', wastageType: 'Percentage', wastageCalculationOn: 'Sheets' },
  { id: 'm2', name: '6-colour offset + UV 25×36', minLength: 330, maxLength: 920, minWidth: 250, maxWidth: 640, gripper: 10, colors: 6, type: 'Offset', minimumSheets: 1000, makeReadySheets: 200, makeReadyCharges: 1800, basicPrintingCharges: 1300, roundOfImpressions: 1000, chargesType: 'Rate/1000 Sheets', wastageType: 'Percentage', wastageCalculationOn: 'Sheets' },
];
const ERP_SLABS: ErpMachineSlabRow[] = ERP_MACHINES.flatMap((m, i) =>
  [[1, 5000, 900], [5001, 20000, 750], [20001, 999999, 600]].map(([a, b, rate]) => ({
    machineId: m.id, sheetRangeFrom: a, sheetRangeTo: b, rate: rate + i * 250, plateCharges: 450, wastage: 3, minCharges: 1500, plateRate: 450, coatingCharges: 300, specialColorFrontCharges: 400, specialColorBackCharges: 400,
  })));
const PROCESSES: ProcessRow[] = [
  { id: 'o1', name: 'Gloss lamination', typeOfCharges: 'Rate/Sq.inch', rate: 0.0035, minimumCharges: 800, setupCharges: 200, chargeApplyOnSheets: 'Printed', moduleType: 'Post-press' },
  { id: 'o2', name: 'Spot UV', typeOfCharges: 'Rate/1000 Sheets', rate: 650, minimumCharges: 1200, setupCharges: 500, chargeApplyOnSheets: 'Printed', moduleType: 'Post-press' },
  { id: 'o3', name: 'Die cutting', typeOfCharges: 'Rate/1000 Sheets', rate: 450, minimumCharges: 1000, setupCharges: 700, chargeApplyOnSheets: 'Printed', moduleType: 'Converting' },
  { id: 'o4', name: 'Folder gluing', typeOfCharges: 'Rate/1000 Units', rate: 180, minimumCharges: 900, setupCharges: 400, chargeApplyOnSheets: 'Units', moduleType: 'Converting' },
];
const DEMO_USER: AuthUser = { id: 'u-demo', email: 'demo@example.com', name: 'Demo planner', role: 'internal' };

const templates = coll<TemplateRow>('templates');
const sheets = coll<SheetRow>('sheets', SHEETS);
const gang = coll<GangLayoutRow>('gang');
const dielines = coll<SavedDielineRow>('dielines');
const customers = coll<AdminCustomerRow>('customers', [{ id: 'c1', email: 'buyer@acme.example', name: 'Acme Foods (demo)', active: true, createdAt: now() }]);

export const api = {
  health: () => Promise.resolve(true),
  list: () => templates.list(),
  get: (id: string) => templates.get(id),
  create: (name: string, spec: TemplateSpec) => templates.add({ id: uid(), name, spec, customerVisible: false, createdAt: now(), updatedAt: now() }),
  update: (id: string, name: string, spec: TemplateSpec) => templates.patch(id, { name, spec, updatedAt: now() }),
  remove: (id: string) => templates.remove(id),
  /** AI vision drafting calls a vision model through the private API; not available in the static demo */
  draftFromImage: (_image: string, _mediaType: string, _hint?: string): Promise<{ spec: TemplateSpec; dims: { L: number; W: number; D: number } | null; notes: string }> =>
    Promise.reject(new Error('AI drafting from a photo runs on the private API and is switched off in this demo.')),
  setVisibility: (id: string, customerVisible: boolean) => templates.patch(id, { customerVisible }),

  sheets: {
    list: () => sheets.list(),
    create: (s: SheetInput) => sheets.add({ id: uid(), ...s }),
    update: (id: string, s: SheetInput) => sheets.patch(id, s),
    remove: (id: string) => sheets.remove(id),
  },

  gangLayouts: {
    list: <T = unknown>() => gang.list() as Promise<GangLayoutRow<T>[]>,
    get: <T = unknown>(id: string) => gang.get(id) as Promise<GangLayoutRow<T>>,
    create: <T = unknown>(name: string, data: T) => gang.add({ id: uid(), name, data, createdAt: now(), updatedAt: now() }) as Promise<GangLayoutRow<T>>,
    update: <T = unknown>(id: string, name: string, data: T) => gang.patch(id, { name, data, updatedAt: now() }) as Promise<GangLayoutRow<T>>,
    remove: (id: string) => gang.remove(id),
  },

  dielines: {
    list: () => dielines.list(),
    get: (id: string) => dielines.get(id),
    create: (name: string, data: SavedDielineData) => dielines.add({ id: uid(), name, data, customerVisible: false, createdAt: now(), updatedAt: now() }),
    update: (id: string, name: string, data: SavedDielineData) => dielines.patch(id, { name, data, updatedAt: now() }),
    remove: (id: string) => dielines.remove(id),
    setVisibility: (id: string, customerVisible: boolean) => dielines.patch(id, { customerVisible }),
  },

  /** the demo signs everyone in as an internal planner */
  auth: {
    me: () => ok(DEMO_USER),
    signup: (_e: string, _p: string, _n?: string) => ok(DEMO_USER),
    login: (_e: string, _p: string) => ok(DEMO_USER),
    logout: () => ok(undefined as void),
  },

  erp: {
    sheets: () => ok(ERP_SHEETS),
    machines: () => ok(ERP_MACHINES),
    machineSlabs: () => ok(ERP_SLABS),
  },

  processes: {
    list: () => ok(PROCESSES),
  },

  admin: {
    createCustomer: (email: string, _password: string, name?: string) => customers.add({ id: uid(), email, name: name ?? null, active: true, createdAt: now() }),
    listCustomers: () => customers.list(),
    setCustomerActive: (id: string, active: boolean) => customers.patch(id, { active }),
  },
};

export interface AdminCustomerRow {
  id: string;
  email: string;
  name: string | null;
  active: boolean;
  createdAt?: string;
}
