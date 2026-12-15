/** useLoad — one loading/error/data cycle for an adapter read. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdapterError } from './adapter.ts';

export interface LoadState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  /** True when the loader rejected because no query has been entered yet
   *  (N3) — an idle/empty state, NOT a load failure. */
  needsQuery: boolean;
  reload: () => void;
}

/** Sentinel for "no query entered yet" (Phase 8.5.80, N3). Screens reject
 *  with this instead of a plain Error so the UI renders an empty state
 *  ("enter a policy / user to inspect") rather than an error card on
 *  first paint in live mode. Real failures keep their own errors. */
export class NoQueryError extends Error {
  readonly code = 'NO_QUERY';
  constructor(message: string) {
    super(message);
    this.name = 'NoQueryError';
  }
}

export function isNoQueryError(e: Error | null): boolean {
  return e instanceof NoQueryError || (e !== null && 'code' in e && (e as { code?: unknown }).code === 'NO_QUERY');
}

/**
 * Stable key for a deps array. Objects (adapters) are keyed by
 * identity via a WeakMap — stringifying a viem client would throw on
 * circular structure, and keying by `source` alone conflated two
 * live adapters on different RPCs. Primitives are type-tagged.
 */
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

export function depsKey(deps: unknown[]): string {
  return deps
    .map((d) => {
      if (d === null) return 'null';
      if (d === undefined) return 'undefined';
      if (typeof d === 'object' || typeof d === 'function') {
        // Identity, not shape (bughunt 2026-12-12): two LiveAdapter
        // instances share source 'live' but point at different RPCs;
        // keying by source alone kept stale data after an adapter
        // swap that did not also bump a refresh tick.
        let id = objectIds.get(d as object);
        if (id === undefined) {
          id = nextObjectId++;
          objectIds.set(d as object, id);
        }
        return `obj#${id}`;
      }
      // Type-tagged so 1/'1', true/'true' and separator-bearing
      // strings can never collide into the same key.
      return `${typeof d}:${JSON.stringify(String(d))}`;
    })
    .join('|');
}

/**
 * Runs `loader` on mount, whenever `deps` change, and on `reload()`.
 * A failed load leaves `data` null and surfaces the error — the UI
 * renders it explicitly, never as a blank or as zeros.
 */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]): LoadState<T> {
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const key = depsKey(deps);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // N11: clear stale data at load start so secondary reads never render
    // the previous refresh's values as current during a reload.
    setData(null);
    loaderRef
      .current()
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e : new AdapterError('READ_FAILED', String(e)));
          setData(null);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, needsQuery: isNoQueryError(error), reload };
}

/**
 * Debounce a value (Phase 8.5.84, S3 — RPC volume). The shared query
 * bar feeds every screen's adapter reads; editing a valid policy ID
 * character-by-character previously fired a full screen reload
 * (dozens of RPC calls in live mode) per keystroke. Screens now
 * receive the parsed query debounced by `delayMs`; validation errors
 * still render instantly from the undebounced parse.
 *
 * `resetKey` bypasses the debounce when it changes: switching
 * demo<->live must apply the new query immediately, otherwise screens
 * would briefly read the live adapter with demo identifiers (or vice
 * versa) — a demo/live leakage window.
 */
export function useDebouncedValue<T>(value: T, delayMs: number, resetKey: unknown): T {
  const [debounced, setDebounced] = useState(value);
  const [seenResetKey, setSeenResetKey] = useState(resetKey);
  useEffect(() => {
    if (resetKey !== seenResetKey) {
      setSeenResetKey(resetKey);
      setDebounced(value);
      return;
    }
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs, resetKey, seenResetKey]);
  return resetKey !== seenResetKey ? value : debounced;
}

/** Schedule a copy-feedback reset (1.5s), clearing any pending reset
 * on re-click and on unmount so no timer fires into a gone or
 * already-reset button (A-Z S2). */
export function useResetTimer(): (fn: () => void) => void {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (fn) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, 1500);
  };
}
