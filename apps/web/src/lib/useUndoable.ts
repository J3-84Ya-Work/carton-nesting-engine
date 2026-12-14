import { useCallback, useState } from 'react';

/**
 * Undo/redo for one piece of state. `set(next)` pushes a history entry by
 * default; pass `{ record: false }` for high-frequency updates (a drag frame)
 * that should replace the live value without spamming the stack — call once
 * with the default (record) at the *start* of the gesture to checkpoint it.
 */
export function useUndoable<T>(initial: T, cap = 50) {
  const [state, setState] = useState<{ past: T[]; present: T; future: T[] }>({
    past: [],
    present: initial,
    future: [],
  });

  const set = useCallback((next: T, opts?: { record?: boolean }) => {
    setState((s) =>
      opts?.record === false
        ? { ...s, present: next }
        : { past: [...s.past, s.present].slice(-cap), present: next, future: [] },
    );
  }, [cap]);

  const undo = useCallback(() => {
    setState((s) => {
      if (!s.past.length) return s;
      const present = s.past[s.past.length - 1] as T;
      return { past: s.past.slice(0, -1), present, future: [s.present, ...s.future] };
    });
  }, []);

  const redo = useCallback(() => {
    setState((s) => {
      if (!s.future.length) return s;
      const present = s.future[0] as T;
      return { past: [...s.past, s.present], present, future: s.future.slice(1) };
    });
  }, []);

  const reset = useCallback((next: T) => setState({ past: [], present: next, future: [] }), []);

  return { value: state.present, set, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
