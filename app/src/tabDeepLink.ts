/**
 * tabDeepLink.ts — shareable tab deep links for hash-routed screens
 * (A-Z audit S2 retry).
 *
 * Proof Verification already had this (`#/proof?tab=userops`), but
 * Security Center (incl. the Attack Replay tab) and Developer Hub
 * did not: Attack Replay was reachable only by clicking through
 * Security, and Developer Hub recognised only `tab=playground` via a
 * substring match (`tab=playgroundXYZ` also matched, every other tab
 * was unshareable, and tab clicks never updated the URL).
 *
 * Pure parser so it is unit-testable under plain Node: unknown,
 * absent, or malformed tab values fall back, never throw.
 */

/** Parse `?tab=` from a location hash against an allowlist. */
export function parseTabParam<T extends string>(
  hash: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const qIndex = hash.indexOf('?');
  if (qIndex < 0) return fallback;
  // Same cosmetic tolerance as route parsing: tab=UserOps or
  // tab=userops/ (hand-typed/pasted) still names that tab.
  const tab = new URLSearchParams(hash.slice(qIndex + 1))
    .get('tab')
    ?.replace(/\/+$/, '')
    .toLowerCase();
  return tab !== undefined && (allowed as readonly string[]).includes(tab)
    ? (tab as T)
    : fallback;
}

/** Hash for one tab of one route, e.g. `#/security?tab=replay`. */
export function tabHash(route: string, tab: string): string {
  return `#/${route}?tab=${tab}`;
}
