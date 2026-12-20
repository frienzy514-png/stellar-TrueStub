"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export const SEARCH_DEBOUNCE_MS = 300;

/**
 * Debounced search input state for the ticket event search flow (#760).
 *
 * - Typing only commits a query after SEARCH_DEBOUNCE_MS of inactivity.
 * - `flush()` commits the current value immediately (used on Enter/submit).
 * - A latest-value guard prevents an older timer from overwriting a query
 *   that was already committed by a newer keystroke or an immediate submit.
 */
export function useDebouncedSearch(onQueryChange: (query: string) => void) {
  const [inputValue, setInputValue] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestQueryRef = useRef("");

  const commit = useCallback(
    (value: string) => {
      if (latestQueryRef.current === value) return;
      latestQueryRef.current = value;
      onQueryChange(value);
    },
    [onQueryChange],
  );

  const handleChange = useCallback(
    (value: string) => {
      setInputValue(value);
      if (timerRef.current) clearTimeout(timerRef.current);

      // Clearing the field should stop filtering right away.
      if (!value) {
        commit("");
        return;
      }

      timerRef.current = setTimeout(() => {
        // Stale guard: skip if a newer query was committed meanwhile.
        if (latestQueryRef.current === value) return;
        commit(value);
      }, SEARCH_DEBOUNCE_MS);
    },
    [commit],
  );

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    commit(inputValue);
  }, [commit, inputValue]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return { inputValue, handleChange, flush };
}
