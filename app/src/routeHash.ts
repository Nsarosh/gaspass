/**
 * routeHash.ts — hash-route parsing for the dashboard shell.
 *
 * Pure parser so it is unit-testable under plain Node (uxRoutes.test.ts).
 * Shareable deep links may carry a query (`#/proof?tab=userops`); routing
 * owns only the part before '?'. Cosmetic variations a person pasting or
 * hand-typing a link plausibly produces — a trailing slash (`#/proof/`),
 * doubled slashes (`#//proof`), or capitalisation (`#/Proof`) — resolve
 * to the same screen instead of an honest-but-unhelpful 404. Anything
 * genuinely unknown still returns 'notfound': nothing is guessed or
 * redirected to a different screen.
 */

export const ROUTE_IDS = [
  'overview', 'sponsorship', 'policies', 'streams', 'entitlements',
  'transactions', 'reservations', 'security', 'trust', 'analytics',
  'intelligence', 'ai', 'optimizer', 'accounting', 'developer', 'proof',
  'settings',
] as const;

export type AppRouteId = (typeof ROUTE_IDS)[number];

/** Parse a location hash into a route id, or 'notfound' when unknown. */
export function parseRouteHash(hash: string): AppRouteId | 'notfound' {
  const raw = hash
    .replace(/^#+/, '')
    .replace(/^\/+/, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .toLowerCase();
  if (raw === '') return 'overview';
  // Sponsor Inspector lives as a tab on the lazy Sponsor
  // Intelligence route; #/inspector is its shareable alias (the
  // screen reads the alias and opens the Inspector tab). An alias,
  // not an 18th route: nav, titles, and the eager bundle stay put.
  if (raw === 'inspector') return 'intelligence';
  return (ROUTE_IDS as readonly string[]).includes(raw)
    ? (raw as AppRouteId)
    : 'notfound';
}
