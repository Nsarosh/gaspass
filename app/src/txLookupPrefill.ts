/**
 * txLookupPrefill.ts — global-search -> Transaction Explorer hash handoff.
 *
 * The hash travels in sessionStorage (consumed once by the explorer on
 * mount, which covers navigating from another screen) AND as a window
 * event: when the reader is already on the Transaction Explorer, the
 * route does not change and the screen does not remount, so a
 * storage-only handoff was silently dropped and the search appeared to
 * do nothing. The event lets the mounted explorer consume it at once.
 *
 * The storage key is shared with the Overview "Look up" links, which
 * write it directly before linking to #/transactions.
 */
export const TX_HASH_PREFILL_KEY = 'gaspass-tx-hash-prefill';
export const TX_HASH_PREFILL_EVENT = 'gaspass:tx-hash-prefill';

/** Queue a hash for the explorer's point-lookup field. Never a claim
 *  the hash exists — the lookup still runs only on the reader's press. */
export function requestTxLookupPrefill(hash: string): void {
  try {
    sessionStorage.setItem(TX_HASH_PREFILL_KEY, hash);
  } catch {
    /* storage unavailable — the event below still covers the mounted case */
  }
  window.dispatchEvent(new Event(TX_HASH_PREFILL_EVENT));
}

/** Take the queued hash, if any, clearing it so it is consumed once. */
export function consumeTxLookupPrefill(): string | null {
  try {
    const prefill = sessionStorage.getItem(TX_HASH_PREFILL_KEY);
    if (prefill) sessionStorage.removeItem(TX_HASH_PREFILL_KEY);
    return prefill;
  } catch {
    return null;
  }
}
