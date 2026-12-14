import { Check, ChevronsUpDown, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';

export interface SearchSelectItem {
  id: string;
  label: string;
  /** shown smaller, to the right of the label (e.g. "707×1000" or a machine's size range) */
  sub?: string;
}

/** a Select-alike for a list too long to comfortably scroll (hundreds of ERP
 * papers/machines) — same trigger-button shape as the Radix Select used
 * elsewhere, but opens a native, searchable list instead of a plain dropdown */
export function SearchSelect({
  items,
  value,
  onChange,
  placeholder = 'Select…',
  title,
  className = '',
}: {
  items: SearchSelectItem[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  title?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = items.find((i) => i.id === value);

  return (
    <>
      <button
        type="button"
        title={title ?? current?.label}
        onClick={() => setOpen(true)}
        className={`border-input data-[placeholder]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs outline-none focus-visible:ring-[3px] ${className}`}
      >
        <span className={`min-w-0 truncate ${current ? '' : 'text-muted-foreground'}`}>
          {current?.label ?? placeholder}
        </span>
        <ChevronsUpDown className="text-muted-foreground size-4 shrink-0 opacity-50" />
      </button>
      {open && (
        <SearchSelectDialog
          items={items}
          value={value}
          onPick={(id) => {
            onChange(id);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
          title={title ?? placeholder}
        />
      )}
    </>
  );
}

function SearchSelectDialog({
  items,
  value,
  onPick,
  onClose,
  title,
}: {
  items: SearchSelectItem[];
  value: string;
  onPick: (id: string) => void;
  onClose: () => void;
  title: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? items.filter((i) => i.label.toLowerCase().includes(t)) : items;
  }, [items, q]);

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
        <h2 className="text-sm font-semibold">{title}</h2>
        <Button size="icon" variant="ghost" className="size-7" onClick={() => dialogRef.current?.close()}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="p-3">
        <div className="relative mb-2">
          <Search className="text-muted-foreground absolute top-2.5 left-2 size-4" />
          <Input autoFocus placeholder="search…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-8" />
        </div>
        <div className="flex max-h-80 flex-col gap-0.5 overflow-auto">
          {results.length === 0 ? (
            <p className="text-muted-foreground p-2 text-sm">No match for "{q}".</p>
          ) : (
            results.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => onPick(i.id)}
                className="hover:bg-accent flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Check className={`size-3.5 shrink-0 ${i.id === value ? 'opacity-100' : 'opacity-0'}`} />
                  <span className="truncate font-medium">{i.label}</span>
                </span>
                {i.sub && <span className="text-muted-foreground shrink-0 pl-2 text-xs tabular-nums">{i.sub}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
}
