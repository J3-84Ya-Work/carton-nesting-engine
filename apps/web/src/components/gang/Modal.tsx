import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button.tsx';

/** native <dialog>: focus trap, Escape and backdrop for free */
export function Modal({
  title,
  onClose,
  actions,
  width = 'max-w-3xl',
  children,
}: {
  title: string;
  onClose: () => void;
  actions?: React.ReactNode;
  width?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closing on backdrop click is intentional, native <dialog> semantics
    <dialog
      ref={ref}
      onClose={(e) => e.target === ref.current && onClose()}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className={`bg-card text-card-foreground m-auto w-full ${width} rounded-xl border p-0 shadow-xl backdrop:bg-black/40`}
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex items-center gap-1.5">
          {actions}
          <Button size="icon" variant="ghost" className="size-7" aria-label="Close" onClick={() => ref.current?.close()}>
            <X className="size-4" />
          </Button>
        </div>
      </div>
      {children}
    </dialog>
  );
}
