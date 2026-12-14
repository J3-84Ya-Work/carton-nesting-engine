import { AlertTriangle } from 'lucide-react';

export function ApproximateNote({ what = 'This design' }: { what?: string }) {
  return (
    <p className="bg-warning/15 flex items-start gap-2 rounded-lg px-3 py-2 text-xs">
      <AlertTriangle className="text-warning mt-0.5 size-3.5 shrink-0" />
      <span>
        {what} has <b>approximate</b> lock / auto-bottom geometry: fine for preview and layout, not for cutting a die. Use an exact
        import, or have the die maker check it.
      </span>
    </p>
  );
}
