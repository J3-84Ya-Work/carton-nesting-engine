import { useEffect, useRef, useState } from 'react';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/**
 * Debounced auto-save: `delayMs` after `value` last changes, calls `save(value)`.
 * Skips the very first render (nothing changed yet, no point saving the initial
 * state) and coalesces bursts of edits into one call, so a closed tab or a
 * crash mid-edit never loses more than `delayMs` of work.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<void | false>, delayMs = 1200): SaveState {
  const [state, setState] = useState<SaveState>('idle');
  const first = useRef(true);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setState('dirty');
    const timer = setTimeout(async () => {
      setState('saving');
      try {
        // `false` = the caller deliberately skipped — don't claim "saved"
        setState((await saveRef.current(value)) === false ? 'idle' : 'saved');
      } catch {
        setState('error');
      }
    }, delayMs);
    return () => clearTimeout(timer);
    // biome-ignore lint/correctness/useExhaustiveDependencies: save is read via saveRef so callers can pass an inline closure
  }, [value, delayMs]);

  return state;
}
