/** Shared query (what the dashboard is inspecting) + validation. */
import type { Address, Hex } from 'viem';
import { isAddressStrict, isHexString } from './hex.ts';
import { config, DEMO_POLICY_ID, DEMO_STREAM_ID, DEMO_USER } from './config.ts';

export interface Query {
  policyId: string;
  user: string;
  streamId: string;
}

export interface ParsedQuery {
  policyId: Hex | null;
  user: Address | null;
  streamId: Hex | null;
  policyIdError: string | null;
  userError: string | null;
  streamIdError: string | null;
}

export const DEMO_QUERY: Query = {
  policyId: DEMO_POLICY_ID,
  user: DEMO_USER,
  streamId: DEMO_STREAM_ID,
};

export const EMPTY_QUERY: Query = { policyId: '', user: '', streamId: '' };

/**
 * Live default inspection query (hosted demo polish): when the build
 * configures both default identifiers (app/.env.production sets the
 * singleton policy + a public operator address), live mode starts
 * prefilled so Overview/Sponsorship render live values on first load
 * instead of an empty state. The values are public, labelled in the
 * query bar as editable defaults, and never carried into demo mode.
 * Without both values this is exactly EMPTY_QUERY (previous
 * behaviour), so local live builds without the env vars are unchanged.
 */
export const LIVE_DEFAULT_QUERY: Query =
  config.defaultPolicyId && config.defaultUserAddress
    ? { policyId: config.defaultPolicyId, user: config.defaultUserAddress, streamId: '' }
    : EMPTY_QUERY;

export const hasLiveDefaultQuery = LIVE_DEFAULT_QUERY !== EMPTY_QUERY;

/** True while the query still holds the untouched live defaults. */
export function isLiveDefaultQuery(q: Query): boolean {
  return (
    hasLiveDefaultQuery &&
    q.policyId === LIVE_DEFAULT_QUERY.policyId &&
    q.user === LIVE_DEFAULT_QUERY.user &&
    q.streamId === LIVE_DEFAULT_QUERY.streamId
  );
}

function parseBytes32(raw: string): { value: Hex | null; error: string | null } {
  const v = raw.trim();
  if (!v) return { value: null, error: 'Required — enter a policy/stream ID.' };
  if (!isHexString(v) || v.length !== 66) {
    return { value: null, error: 'Must be a 32-byte hex value (0x + 64 hex chars).' };
  }
  return { value: v as Hex, error: null };
}

export function parseQuery(q: Query): ParsedQuery {
  const p = parseBytes32(q.policyId);
  const s = q.streamId.trim()
    ? parseBytes32(q.streamId)
    : { value: null as Hex | null, error: null as string | null };
  const userTrim = q.user.trim();
  const user: Address | null = isAddressStrict(userTrim) ? userTrim : null;
  const userError = !userTrim
    ? 'Required — enter a user address.'
    : isAddressStrict(userTrim)
      ? null
      : 'Must be a valid 0x address.';
  return {
    policyId: p.value,
    user,
    streamId: s.value,
    policyIdError: p.error,
    userError,
    streamIdError: s.error,
  };
}
