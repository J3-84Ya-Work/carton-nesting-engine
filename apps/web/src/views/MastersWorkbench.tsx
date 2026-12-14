import { Ban, Plus, RotateCcw, Search, Trash2, UserPlus, X } from 'lucide-react';
import { Segmented } from '@/components/Segmented.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { api, type AdminCustomerRow, type ErpMachineRow, type ErpSheetRow, type SheetRow } from '@/lib/api.ts';

/** one row of the unified paper list — same shape whether it came from the
 * ERP or (for a handful of pre-ERP legacy rows) this app's own DB, so the
 * table doesn't have to treat them differently. Only a local row can be
 * deleted here (an ERP row is managed in the ERP, not this app). */
type SheetListRow = (SheetRow | ErpSheetRow) & { gsm?: number | null; local: boolean };

export function MastersWorkbench({
  sheets,
  erpSheets,
  erpMachines,
  onChange,
}: {
  /** legacy locally-stored sheets, from before papers came live from the ERP —
   * kept visible (and deletable) rather than silently dropped, but nothing
   * new is created this way any more */
  sheets: SheetRow[];
  /** live paper stock from the ERP — this is now the paper master, full stop */
  erpSheets?: ErpSheetRow[];
  /** live machine masters from the ERP — read-only here, same as papers */
  erpMachines?: ErpMachineRow[];
  onChange: () => void;
}) {
  const [tab, setTab] = useState<'papers' | 'machines'>('papers');

  return (
    <div className="grid min-h-0 grid-cols-[320px_1fr]">
      <aside className="panel bg-background flex flex-col overflow-auto border-r">
        <CustomersCard />
      </aside>

      <div className="bg-canvas flex min-h-0 flex-col overflow-hidden p-6">
        <div className="mb-4 flex shrink-0 flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Masters</h1>
            <p className="text-muted-foreground text-sm">Paper stock and press envelopes — local sheets plus live ERP data.</p>
          </div>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'papers', label: 'Papers' },
              { value: 'machines', label: 'Machines' },
            ]}
          />
        </div>
        {tab === 'papers' ? (
          <PapersTab sheets={sheets} erpSheets={erpSheets} onChange={onChange} />
        ) : (
          <MachinesTab erpMachines={erpMachines} />
        )}
      </div>
    </div>
  );
}

function PapersTab({
  sheets,
  erpSheets,
  onChange,
}: {
  sheets: SheetRow[];
  erpSheets?: ErpSheetRow[];
  onChange: () => void;
}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const all: SheetListRow[] = useMemo(
    () => [
      ...sheets.map((s) => ({ ...s, local: true as const })),
      ...(erpSheets ?? []).map((s) => ({ ...s, local: false as const })),
    ],
    [sheets, erpSheets],
  );
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? all.filter((s) => s.name.toLowerCase().includes(t)) : all;
  }, [all, q]);

  const del = async (id: string) => {
    setBusy(true);
    try {
      await api.sheets.remove(id);
      onChange();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Sheet master ({all.length})</h2>
        <div className="relative w-64 max-w-full">
          <Search className="text-muted-foreground absolute top-2.5 left-2 size-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search papers…" className="h-9 pl-8" />
        </div>
      </div>
      {all.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No papers yet — check the ERP connection (server-side env vars) or that Paper_Master has unblocked rows.
        </p>
      ) : results.length === 0 ? (
        <p className="text-muted-foreground text-sm">No match for "{q}".</p>
      ) : (
        <div className="bg-background min-h-0 flex-1 overflow-auto rounded-xl border shadow-xs">
          <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:pr-3 [&_td:first-child]:pl-4 [&_th]:py-2 [&_th]:pr-3 [&_th:first-child]:pl-4">
            <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs backdrop-blur">
              <tr>
                <th className="py-1">Name</th>
                <th>W</th>
                <th>H</th>
                <th>Grain</th>
                <th>GSM</th>
                <th />
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {results.map((s) => (
                <tr key={s.id} className="hover:bg-accent/40 border-t">
                  <td className="py-1 font-medium">{s.name}</td>
                  <td>{s.w}</td>
                  <td>{s.h}</td>
                  <td>{s.grain === 'w' ? '↔ width' : '↕ height'}</td>
                  <td>{s.gsm ?? '—'}</td>
                  <td className="text-right">
                    {s.local && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive size-7"
                        disabled={busy}
                        title="Delete this legacy locally-added sheet"
                        onClick={() => del(s.id)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function MachinesTab({ erpMachines }: { erpMachines?: ErpMachineRow[] }) {
  const [q, setQ] = useState('');
  const all = erpMachines ?? [];
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? all.filter((m) => m.name.toLowerCase().includes(t)) : all;
  }, [all, q]);

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Machine master ({all.length})</h2>
        <div className="relative w-64 max-w-full">
          <Search className="text-muted-foreground absolute top-2.5 left-2 size-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="search machines…" className="h-9 pl-8" />
        </div>
      </div>
      {all.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No machines yet — check the ERP connection (server-side env vars) or that Machine_Master has unblocked
          rows.
        </p>
      ) : results.length === 0 ? (
        <p className="text-muted-foreground text-sm">No match for "{q}".</p>
      ) : (
        <div className="bg-background min-h-0 flex-1 overflow-auto rounded-xl border shadow-xs">
          <table className="w-full text-sm [&_td]:whitespace-nowrap [&_td]:pr-3 [&_td:first-child]:pl-4 [&_th]:py-2 [&_th]:pr-3 [&_th:first-child]:pl-4">
            <thead className="bg-muted/60 text-muted-foreground sticky top-0 text-left text-xs backdrop-blur">
              <tr>
                <th className="py-1">Name</th>
                <th>Min L</th>
                <th>Max L</th>
                <th>Min W</th>
                <th>Max W</th>
                <th>Gripper</th>
                <th>Colors</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {results.map((m) => (
                <tr key={m.id} className="hover:bg-accent/40 border-t">
                  <td className="py-1 font-medium">{m.name}</td>
                  <td>{m.minLength ?? '—'}</td>
                  <td>{m.maxLength ?? '—'}</td>
                  <td>{m.minWidth ?? '—'}</td>
                  <td>{m.maxWidth ?? '—'}</td>
                  <td>{m.gripper ?? '—'}</td>
                  <td>{m.colors ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** manage which ERP customers have portal access — create a login, or deregister
 * (soft-disable) one. Deregistering never deletes the account or its saved data. */
function CustomersCard() {
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refresh = () => api.admin.listCustomers().then(setCustomers).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);

  const [dialogOpen, setDialogOpen] = useState(false);

  const addCustomer = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.admin.createCustomer(form.email.trim(), form.password, form.name.trim() || undefined);
      setForm({ email: '', password: '', name: '' });
      setDialogOpen(false);
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setActive = async (id: string, active: boolean) => {
    setBusy(true);
    try {
      await api.admin.setCustomerActive(id, active);
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Customer portal access</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Button size="sm" onClick={() => setDialogOpen(true)}>
          <UserPlus /> Add customer login
        </Button>
        {dialogOpen && (
          <AddCustomerDialog
            form={form}
            setForm={setForm}
            busy={busy}
            err={err}
            onSubmit={addCustomer}
            onClose={() => setDialogOpen(false)}
          />
        )}

        {customers.length === 0 ? (
          <p className="text-muted-foreground text-xs">No customer accounts yet.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {customers.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium">{c.name || c.email}</div>
                  <div className="text-muted-foreground truncate">{c.email}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge variant={c.active ? 'secondary' : 'outline'} className="h-4 px-1 text-[10px]">
                    {c.active ? 'active' : 'deregistered'}
                  </Badge>
                  <Button
                    size="icon"
                    variant="ghost"
                    className={`size-6 ${c.active ? 'text-destructive' : ''}`}
                    disabled={busy}
                    title={c.active ? 'Deregister portal access' : 'Restore portal access'}
                    onClick={() => setActive(c.id, !c.active)}
                  >
                    {c.active ? <Ban className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AddCustomerDialog({
  form,
  setForm,
  busy,
  err,
  onSubmit,
  onClose,
}: {
  form: { email: string; password: string; name: string };
  setForm: (f: { email: string; password: string; name: string }) => void;
  busy: boolean;
  err: string | null;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closing on backdrop click is intentional, native <dialog> semantics
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current?.close();
      }}
      className="bg-card text-card-foreground m-auto w-full max-w-sm rounded-lg border p-0 shadow-lg backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-sm font-semibold">Add customer login</h2>
        <Button size="icon" variant="ghost" className="size-7" onClick={() => dialogRef.current?.close()}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="flex flex-col gap-2 p-4">
        <Input
          autoFocus
          placeholder="customer@example.com"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <Input
          placeholder="temporary password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <Input
          placeholder="name (optional)"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        {err && <p className="text-destructive text-xs">{err}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t px-4 py-3">
        <Button variant="outline" onClick={() => dialogRef.current?.close()}>
          Cancel
        </Button>
        <Button onClick={onSubmit} disabled={busy || !form.email.trim() || form.password.length < 8}>
          <Plus /> Add
        </Button>
      </div>
    </dialog>
  );
}
