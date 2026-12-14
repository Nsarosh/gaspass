/**
 * liveFreshness.ts — how old is the last successful RPC check, and
 * when should the shell re-check on its own (Round 5 S2).
 *
 * Before this, the env-bar showed a wall-clock "Last check/sync
 * HH:MM:SS" and nothing else: a judge who left the tab open for ten
 * minutes still saw "LIVE · connected · block N" with no hint the
 * reading was ten minutes old, and going offline changed nothing on
 * screen. That is a stale-data honesty gap in exactly the axis this
 * dashboard exists to keep honest.
 *
 * Model (deliberately narrow):
 * - Only the CONNECTION + configured-address check auto-refresh
 *   (2 bounded reads). Panel data still refreshes on the explicit
 *   Refresh button / navigation, so auto-recheck never turns into
 *   dozens of RPC calls a minute — and the UI says so.
 * - Auto-recheck runs only in live mode, tab visible, browser
 *   online, and not while a check is already in flight.
 * - Age is classified fresh / aging / stale; stale is labelled in
 *   the env-bar, never silently presented as current. Offline is
 *   its own banner state: values on screen are the last check's,
 *   aged, not live.
 * Pure functions only — App.tsx owns timers and listeners, so every
 * boundary here is unit-tested (liveFreshness.test.ts).
 */

/** Auto-recheck cadence for the connection axis in live mode. */
export const CONNECTION_RECHECK_MS = 60_000;
/**
 * Faster recheck cadence while the last check was NOT connected.
 * A slow first check (6 s probe deadline) reports disconnected with
 * a background retry that usually settles seconds later — but the
 * settled retry is only handed out on the next getConnection(), so
 * waiting the full 60 s cadence left the "RPC not connected" banner
 * up for ~a minute after the endpoint had already answered. While
 * disconnected/error, re-ask every 5 s so recovery shows promptly;
 * the healthy cadence stays 60 s (no extra load when connected).
 */
export const DISCONNECTED_RECHECK_MS = 5_000;
/** Age at which a check stops being "fresh" (one missed recheck). */
export const AGING_AFTER_MS = 75_000;
/** Age at which a check must be labelled STALE (three missed). */
export const STALE_AFTER_MS = 180_000;

export type Freshness = 'fresh' | 'aging' | 'stale' | 'unknown';

/** Classify the age of the last check. Null/invalid/future-dated
 *  checks are 'unknown', never 'fresh' (clock skew must not mint
 *  freshness). */
export function classifyFreshness(
  checkedAt: Date | null | undefined,
  now: Date,
): { freshness: Freshness; ageMs: number | null } {
  if (!checkedAt || Number.isNaN(checkedAt.getTime())) {
    return { freshness: 'unknown', ageMs: null };
  }
  const ageMs = now.getTime() - checkedAt.getTime();
  if (ageMs < 0) return { freshness: 'unknown', ageMs: null };
  if (ageMs >= STALE_AFTER_MS) return { freshness: 'stale', ageMs };
  if (ageMs >= AGING_AFTER_MS) return { freshness: 'aging', ageMs };
  return { freshness: 'fresh', ageMs };
}

/** Compact age label: "12s ago", "3m 05s ago", "1h 02m ago". */
export function formatAge(ageMs: number | null): string | null {
  if (ageMs === null || ageMs < 0) return null;
  const totalSeconds = Math.floor(ageMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s ago`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m ${String(totalSeconds % 60).padStart(2, '0')}s ago`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, '0')}m ago`;
}

export interface RecheckInputs {
  source: 'live' | 'demo';
  /** Browser online state (navigator.onLine / online-offline events). */
  online: boolean;
  /** document.visibilityState === 'visible'. */
  visible: boolean;
  /** A connection/verification read is already in flight. */
  inFlight: boolean;
  /** Age of the last completed check; null = never checked. */
  ageMs: number | null;
  /**
   * Status of the last completed check, when known. Anything other
   * than 'connected' uses the faster DISCONNECTED_RECHECK_MS cadence
   * so a transient slow/failed first check recovers on screen as
   * soon as the background retry settles, instead of at 60 s.
   */
  lastStatus?: 'connected' | 'disconnected' | 'error' | null;
}

/**
 * Should the shell re-run the connection check now? True only when
 * live + online + visible + idle + the last check is at least one
 * cadence old (or never happened). Demo never auto-rechecks: there
 * is no chain to check and a ticking "sync" would imply one.
 */
export function shouldRecheckConnection(input: RecheckInputs): boolean {
  if (input.source !== 'live') return false;
  if (!input.online || !input.visible || input.inFlight) return false;
  if (input.ageMs === null) return true;
  const cadence =
    input.lastStatus != null && input.lastStatus !== 'connected'
      ? DISCONNECTED_RECHECK_MS
      : CONNECTION_RECHECK_MS;
  return input.ageMs >= cadence;
}
