import { useCallback, useState } from 'react';

/** a small string list remembered in this browser (favourites, recently opened) */
export function useStoredList(key: string) {
  const [list, setList] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const update = useCallback(
    (next: (prev: string[]) => string[]) =>
      setList((prev) => {
        const value = next(prev);
        try {
          localStorage.setItem(key, JSON.stringify(value));
        } catch {
          /* private mode / full: keep it for this visit */
        }
        return value;
      }),
    [key],
  );
  return [list, update] as const;
}
