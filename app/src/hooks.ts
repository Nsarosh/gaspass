/** useLoad — one loading/error/data cycle for an adapter read. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdapterError } from './adapter';

export interface LoadState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Stable key for a deps array. Adapter instances are keyed by their
 * `source` only (stringifying a viem client would throw on circular
 * structure); primitives by value. A rebuilt adapter with the same
 * source does not spuriously reload — callers bump `refreshTick` when
 * the underlying config (e.g. RPC override) changes.
 */
function depsKey(deps: unknown[]): string {
  return deps
    .map((d) => {
      if (d === null || d === undefined) return String(d);
      if (typeof d === 'object') {
        const maybe = d as { source?: unknown; constructor?: { name?: string } };
        if (typeof maybe.source === 'string') return `adapter:${maybe.source}`;
        return `obj:${maybe.constructor?.name ?? 'object'}`;
      }
      return String(d);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}
