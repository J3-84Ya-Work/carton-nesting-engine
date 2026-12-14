import { Copy, FolderOpen, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/gang/Modal.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';

export interface JobRow {
  id: string;
  name: string;
  updatedAt: string;
  /** SKU names, sources and sizes, lower-cased — what search looks through besides the name */
  haystack: string;
  summary: string;
}

/** find, open, copy or delete saved gang jobs */
export function ManageJobsDialog({
  jobs,
  activeId,
  onOpen,
  onDuplicate,
  onDelete,
  onClose,
}: {
  jobs: JobRow[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDuplicate: (id: string) => Promise<void>;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // every word has to appear somewhere: "rte 90" finds RTE jobs with a 90 mm side
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = jobs.filter((j) => words.every((w) => `${j.name.toLowerCase()} ${j.haystack}`.includes(w)));

  return (
    <Modal title={`Saved gang jobs (${jobs.length})`} onClose={onClose} width="max-w-lg">
      <div className="border-b p-3">
        <div className="relative">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, SKU, style or size…" aria-label="Search saved jobs" className="pl-9" />
        </div>
        {error && <p className="text-destructive mt-2 text-xs">{error}</p>}
      </div>
      <div className="flex max-h-96 flex-col gap-1 overflow-auto p-3">
        {shown.length === 0 ? (
          <p className="text-muted-foreground p-2 text-sm">{jobs.length ? 'No job matches.' : 'No saved jobs yet.'}</p>
        ) : (
          shown.map((j) => (
            <div key={j.id} className={`flex items-center gap-1 rounded-lg border px-3 py-2 text-sm ${j.id === activeId ? 'border-primary bg-accent' : ''}`}>
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(j.id)}>
                <div className="truncate font-medium">{j.name}</div>
                <div className="text-muted-foreground truncate text-xs">
                  {j.summary} · {new Date(j.updatedAt).toLocaleString()}
                </div>
              </button>
              <Button size="icon" variant="ghost" className="size-7 shrink-0" title="Open" onClick={() => onOpen(j.id)}>
                <FolderOpen className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 shrink-0"
                title="Duplicate"
                disabled={busy === j.id}
                onClick={async () => {
                  setBusy(j.id);
                  setError(null);
                  try {
                    await onDuplicate(j.id);
                  } catch (e) {
                    setError(`Could not duplicate: ${(e as Error).message}`);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                <Copy className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="text-destructive size-7 shrink-0"
                title="Delete"
                onClick={() => confirm(`Delete the saved job “${j.name}”? This cannot be undone.`) && onDelete(j.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}
