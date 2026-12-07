/** Shared query (what the dashboard is inspecting) + validation. */
import { isAddress, isHex, type Address, type Hex } from 'viem';
import { DEMO_POLICY_ID, DEMO_STREAM_ID, DEMO_USER } from './config';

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

function parseBytes32(raw: string): { value: Hex | null; error: string | null } {
  const v = raw.trim();
  if (!v) return { value: null, error: 'Required — enter a policy/stream ID.' };
  if (!isHex(v) || v.length !== 66) {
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
  const user: Address | null = isAddress(userTrim) ? userTrim : null;
  const userError = !userTrim
    ? 'Required — enter a user address.'
    : isAddress(userTrim)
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
