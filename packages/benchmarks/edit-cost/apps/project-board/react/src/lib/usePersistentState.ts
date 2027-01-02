import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

const SAVE_DELAY_MS = 300;

function read<T>(key: string, initial: T): { value: T; error: string | null } {
  try {
    const raw = localStorage.getItem(key);
    return { value: raw === null ? initial : (JSON.parse(raw) as T), error: null };
  } catch (e) {
    return { value: initial, error: String(e) };
  }
}

/** State kept in localStorage under `key`: read once, and written a moment after each change. */
export function usePersistentState<T>(
  key: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>, string | null] {
  const [loaded] = useState(() => read(key, initial));
  const [value, setValue] = useState(loaded.value);
  const [error, setError] = useState(loaded.error);

  useEffect(() => {
    if (value === loaded.value) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        setError(String(e));
      }
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key, value, loaded]);

  return [value, setValue, error];
}
