/**
 * rpcProbe.ts — bounded first-check + background retry for RPC liveness.
 *
 * Previously the live transport was `timeout: 20_000, retryCount: 1`,
 * so a hung endpoint kept the dashboard in UNKNOWN for up to ~40 s
 * (two 20 s attempts) before anything rendered. Now:
 * - the FIRST connection check is raced against a 6 s deadline and
 *   resolves (connected / disconnected / still-checking) within it;
 * - if that first check times out or reports disconnected, ONE
 *   background retry is scheduled. When it settles, `onSettled`
 *   pushes the result to the shell immediately (no waiting for the
 *   next poll tick), and the settled value is cached briefly so
 *   every caller sees the same truth instead of the first caller
 *   consuming it.
 * No result is ever invented: a pending retry reports disconnected
 * with an explicit "retry in progress" reason, never a guessed
 * connected state.
 */

/** First-check deadline: the UI must leave UNKNOWN within ~6 s. */
export const RPC_FIRST_CHECK_TIMEOUT_MS = 6_000;
/** Main read transport ceiling (single attempt, no retry multiply). */
export const RPC_READ_TIMEOUT_MS = 12_000;
/**
 * Probe transport ceiling. Deliberately LONGER than the 6 s UI
 * first-check deadline: Atlantic answers in ~1-2 s normally, but a
 * congested endpoint can take 6-12 s. When both budgets were 6 s
 * the background retry could never succeed in that latency band,
 * so the banner stayed NOT CONNECTED while panel reads (12 s)
 * worked. The UI still leaves UNKNOWN within 6 s; only the
 * background attempt gets the full read budget.
 */
export const RPC_PROBE_TRANSPORT_TIMEOUT_MS = 12_000;
/** A background attempt older than this is presumed hung and dropped.
 * Must exceed retry delay (3 s) + probe transport ceiling (12 s)
 * with margin: backgroundStartedAt is stamped when the retry is
 * scheduled, so a 15 s watchdog could drop a legit retry that
 * settles near the 12 s transport ceiling before onSettled fires. */
export const RPC_BACKGROUND_WATCHDOG_MS = 18_000;
/** How long a settled background result is shared with all callers. */
export const RPC_SETTLED_CACHE_MS = 4_000;
/** Delay before the single background retry after a failed first check. */
export const RPC_BACKGROUND_RETRY_DELAY_MS = 3_000;

export type FirstCheckResult<T> =
  | { status: 'settled'; value: T }
  | { status: 'pending' };

/** Race a promise against a deadline; never rejects on timeout. */
export function raceFirstCheck<T>(
  promise: Promise<T>,
  timeoutMs: number = RPC_FIRST_CHECK_TIMEOUT_MS,
): Promise<FirstCheckResult<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve({ status: 'pending' }), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve({ status: 'settled', value });
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/**
 * First-check + one background retry coordinator.
 * `probe` performs one liveness check; `isHealthy` decides whether a
 * settled result needs a background retry. `pendingValue` is what the
 * caller shows while a retry is still in flight.
 */
export class BackgroundRetryProbe<T> {
  private background: Promise<T> | null = null;
  private backgroundSettled: T | null = null;
  private backgroundSettledAt = 0;
  private backgroundStartedAt = 0;
  private readonly probe: () => Promise<T>;
  private readonly isHealthy: (value: T) => boolean;
  private readonly pendingValue: () => T;
  private readonly firstCheckTimeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly watchdogMs: number;
  private readonly settledCacheMs: number;
  private readonly onSettled?: (value: T) => void;
  private readonly onError?: (err: unknown) => void;

  constructor(opts: {
    probe: () => Promise<T>;
    isHealthy: (value: T) => boolean;
    pendingValue: () => T;
    firstCheckTimeoutMs?: number;
    retryDelayMs?: number;
    watchdogMs?: number;
    settledCacheMs?: number;
    onSettled?: (value: T) => void;
    /** Called when a BACKGROUND attempt rejects (bug-hunt
     * 2026-12-16): previously the rejection was dropped silently,
     * so the shell kept showing the pending value until the next
     * poll with no sign the retry had already failed. */
    onError?: (err: unknown) => void;
  }) {
    this.probe = opts.probe;
    this.isHealthy = opts.isHealthy;
    this.pendingValue = opts.pendingValue;
    this.firstCheckTimeoutMs = opts.firstCheckTimeoutMs ?? RPC_FIRST_CHECK_TIMEOUT_MS;
    this.retryDelayMs = opts.retryDelayMs ?? RPC_BACKGROUND_RETRY_DELAY_MS;
    this.watchdogMs = opts.watchdogMs ?? RPC_BACKGROUND_WATCHDOG_MS;
    this.settledCacheMs = opts.settledCacheMs ?? RPC_SETTLED_CACHE_MS;
    this.onSettled = opts.onSettled;
    this.onError = opts.onError;
  }

  private notifyError(err: unknown): void {
    try {
      this.onError?.(err);
    } catch {
      // A throwing listener must not turn a handled background
      // rejection into an unhandled one.
    }
  }

  /** True while a background retry is scheduled or running. */
  get retryInFlight(): boolean {
    return this.background !== null && this.backgroundSettled === null;
  }

  private scheduleRetry(): void {
    if (this.background !== null) return;
    const retry = (async (): Promise<T> => {
      await new Promise((r) => setTimeout(r, this.retryDelayMs));
      return this.probe();
    })();
    this.background = retry;
    this.backgroundStartedAt = Date.now();
    retry.then(
      (value) => {
        if (this.background === retry) {
          this.backgroundSettled = value;
          this.backgroundSettledAt = Date.now();
          this.onSettled?.(value);
        }
      },
      (err: unknown) => {
        // A rejected retry is dropped (the next check probes
        // afresh) but never silently: onError tells the shell the
        // retry already failed instead of leaving it on the
        // pending value until the next poll.
        if (this.background === retry) {
          this.background = null;
          this.backgroundSettled = null;
          this.notifyError(err);
        }
      },
    );
  }

  async check(): Promise<T> {
    // Watchdog: a background attempt that never settles must not
    // block recovery forever.
    if (
      this.background !== null &&
      this.backgroundSettled === null &&
      Date.now() - this.backgroundStartedAt > this.watchdogMs
    ) {
      this.background = null;
    }
    // A settled background result is the freshest known state and is
    // shared with every caller for a short cache window (previously
    // the first caller consumed it, so the shell could miss the
    // recovery a screen had already picked up). After the window,
    // clear it so the next check re-probes the chain.
    if (this.backgroundSettled !== null) {
      const value = this.backgroundSettled;
      if (Date.now() - this.backgroundSettledAt <= this.settledCacheMs) {
        return value;
      }
      this.background = null;
      this.backgroundSettled = null;
      if (!this.isHealthy(value)) {
        this.scheduleRetry();
        return value;
      }
      // Healthy but stale: fall through and re-probe.
    }
    // Retry still running: answer immediately with the explicit
    // pending value instead of blocking another deadline.
    if (this.background !== null) return this.pendingValue();

    const first = this.probe();
    const startedAt = Date.now();
    const raced = await raceFirstCheck(first, this.firstCheckTimeoutMs);
    if (raced.status === 'pending') {
      // Keep the original probe as the background attempt: when it
      // settles, onSettled pushes it to the shell at once and the
      // settled cache serves every caller; if it settles unhealthy,
      // the next check after the cache window schedules the retry.
      this.background = first;
      this.backgroundStartedAt = startedAt;
      first.then(
        (value) => {
          if (this.background === first) {
            this.backgroundSettled = value;
            this.backgroundSettledAt = Date.now();
            this.onSettled?.(value);
          }
        },
        (err: unknown) => {
          if (this.background === first) {
            this.background = null;
            this.backgroundSettled = null;
            this.notifyError(err);
          }
        },
      );
      return this.pendingValue();
    }
    if (!this.isHealthy(raced.value)) this.scheduleRetry();
    return raced.value;
  }
}
