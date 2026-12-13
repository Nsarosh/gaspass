/**
 * rpcProbe.ts — bounded first-check + background retry for RPC liveness.
 *
 * Previously the live transport was `timeout: 20_000, retryCount: 1`,
 * so a hung endpoint kept the dashboard in UNKNOWN for up to ~40 s
 * (two 20 s attempts) before anything rendered. Now:
 * - the FIRST connection check is raced against a 6 s deadline and
 *   resolves (connected / disconnected / still-checking) within it;
 * - if that first check times out or reports disconnected, ONE
 *   background retry is scheduled; the next `getConnection()` joins
 *   that retry instead of starting another long wait, and returns
 *   its result as soon as it has settled.
 * No result is ever invented: a pending retry reports disconnected
 * with an explicit "retry in progress" reason, never a guessed
 * connected state, and a settled retry is returned at most once
 * (then cleared, so later refreshes re-probe the chain).
 */

/** First-check deadline: the UI must leave UNKNOWN within ~6 s. */
export const RPC_FIRST_CHECK_TIMEOUT_MS = 6_000;
/** Main read transport ceiling (single attempt, no retry multiply). */
export const RPC_READ_TIMEOUT_MS = 12_000;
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
  private readonly probe: () => Promise<T>;
  private readonly isHealthy: (value: T) => boolean;
  private readonly pendingValue: () => T;
  private readonly firstCheckTimeoutMs: number;
  private readonly retryDelayMs: number;

  constructor(opts: {
    probe: () => Promise<T>;
    isHealthy: (value: T) => boolean;
    pendingValue: () => T;
    firstCheckTimeoutMs?: number;
    retryDelayMs?: number;
  }) {
    this.probe = opts.probe;
    this.isHealthy = opts.isHealthy;
    this.pendingValue = opts.pendingValue;
    this.firstCheckTimeoutMs = opts.firstCheckTimeoutMs ?? RPC_FIRST_CHECK_TIMEOUT_MS;
    this.retryDelayMs = opts.retryDelayMs ?? RPC_BACKGROUND_RETRY_DELAY_MS;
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
    retry.then(
      (value) => {
        if (this.background === retry) this.backgroundSettled = value;
      },
      () => {
        // A rejected retry is dropped; the next check probes afresh.
        if (this.background === retry) {
          this.background = null;
          this.backgroundSettled = null;
        }
      },
    );
  }

  async check(): Promise<T> {
    // A settled background retry is the freshest known state: hand it
    // out once, then clear so the next refresh re-probes.
    if (this.backgroundSettled !== null) {
      const value = this.backgroundSettled;
      this.background = null;
      this.backgroundSettled = null;
      if (!this.isHealthy(value)) this.scheduleRetry();
      return value;
    }
    // Retry still running: answer immediately with the explicit
    // pending value instead of blocking another deadline.
    if (this.background !== null) return this.pendingValue();

    const first = this.probe();
    const raced = await raceFirstCheck(first, this.firstCheckTimeoutMs);
    if (raced.status === 'pending') {
      // Keep the original probe as the background attempt: when it
      // settles, the next check returns it; if it settles unhealthy,
      // that next check schedules the retry.
      this.background = first;
      first.then(
        (value) => {
          if (this.background === first) this.backgroundSettled = value;
        },
        () => {
          if (this.background === first) {
            this.background = null;
            this.backgroundSettled = null;
          }
        },
      );
      return this.pendingValue();
    }
    if (!this.isHealthy(raced.value)) this.scheduleRetry();
    return raced.value;
  }
}
