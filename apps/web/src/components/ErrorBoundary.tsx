import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button.tsx';

/**
 * Catches render/runtime errors in whatever it wraps so one bad click can't
 * white-screen the whole app — React unmounts the crashed subtree without a
 * boundary, and with no fallback UI that reads as a blank white page.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
          <AlertTriangle className="text-destructive size-8" />
          <p className="font-medium">Something went wrong in this view.</p>
          <p className="text-muted-foreground max-w-md font-mono text-xs">{this.state.error.message}</p>
          <Button size="sm" variant="outline" onClick={() => this.setState({ error: null })}>
            <RotateCcw /> Try again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
