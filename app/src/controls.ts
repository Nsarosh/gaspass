/**
 * controls.ts — pure validation/staging logic behind the dashboard's
 * form controls (bughunt S2, 2026-12-14).
 *
 * Why this exists: several forms parsed user input with BigInt() /
 * parseEther() / a bare address regex, which silently accepted values
 * the UI never claimed to accept (BigInt('') === 0n, BigInt('0x10')
 * === 16n, a bad EIP-55 checksum staged as a trust target, the same
 * address staged on BOTH the allowlist and the denylist, case-variant
 * duplicates). A draft that copies out as JSON must contain exactly
 * what the fields say — no silent reinterpretation.
 */
import { isAddressStrict } from './hex.ts';

/* ---------------- policy draft (Policies screen) ---------------- */

export interface PolicyDraftFields {
  maxGasPerTx: string;
  maxSpendPerTx: string;
  dailySpendLimit: string;
  dailyTxLimit: string;
  status: string;
}

const POLICY_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'REVOKED'] as const;

/** Whole-number field: decimal digits only, no sign/hex/exponent/space. */
function parseWholeField(raw: string): bigint | null {
  if (!/^\d+$/.test(raw)) return null;
  return BigInt(raw);
}

/** PHRS decimal field: plain decimal, at most 18 fractional digits.
 *  Returns exact wei, or null. '.5' and '5.' are accepted (parseEther
 *  accepted them before); signs, exponents, separators and surrounding
 *  whitespace are not — the copied JSON must match the field verbatim. */
export function parsePhrsFieldWei(raw: string): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(raw);
  if (!m || (m[1] === '' && !m[2])) return null;
  const frac = m[2] ?? '';
  if (frac.length > 18) return null;
  return BigInt(m[1] || '0') * 10n ** 18n + BigInt(frac.padEnd(18, '0') || '0');
}

/** First validation error for a policy draft, or null when valid. */
export function validatePolicyDraft(draft: PolicyDraftFields): string | null {
  const gas = parseWholeField(draft.maxGasPerTx);
  if (gas === null) return 'maxGasPerTx must be a whole number of gas (digits only — no sign, hex, exponent or spaces).';
  if (gas <= 0n) return 'maxGasPerTx must be > 0 — a policy with no gas bound is meaningless on Pharos.';
  if (parsePhrsFieldWei(draft.maxSpendPerTx) === null) {
    return 'maxSpendPerTx must be a plain non-negative PHRS amount (max 18 decimal places; 0 = unlimited).';
  }
  if (parsePhrsFieldWei(draft.dailySpendLimit) === null) {
    return 'dailySpendLimit must be a plain non-negative PHRS amount (max 18 decimal places; 0 = unlimited).';
  }
  if (parseWholeField(draft.dailyTxLimit) === null) {
    return 'dailyTxLimit must be a whole number (digits only; 0 = unlimited).';
  }
  if (!(POLICY_STATUSES as readonly string[]).includes(draft.status)) {
    return `Lifecycle status must be one of ${POLICY_STATUSES.join(' / ')}.`;
  }
  return null;
}

/**
 * Field-by-field change summary comparing VALUES, not spellings:
 * '1.0' vs '1' PHRS and '0100' vs '100' gas are not changes. An
 * unparseable draft value still counts as a change (it differs from
 * the current value and the validation error names it separately).
 */
export function policyDraftChanges(
  base: PolicyDraftFields,
  draft: PolicyDraftFields,
): { field: keyof PolicyDraftFields; from: string; to: string }[] {
  const rows: { field: keyof PolicyDraftFields; from: string; to: string }[] = [];
  const whole = (k: 'maxGasPerTx' | 'dailyTxLimit') => {
    const a = parseWholeField(base[k]);
    const b = parseWholeField(draft[k]);
    if (a === null || b === null ? base[k] !== draft[k] : a !== b) {
      rows.push({ field: k, from: base[k], to: draft[k] });
    }
  };
  const phrs = (k: 'maxSpendPerTx' | 'dailySpendLimit') => {
    const a = parsePhrsFieldWei(base[k]);
    const b = parsePhrsFieldWei(draft[k]);
    if (a === null || b === null ? base[k] !== draft[k] : a !== b) {
      rows.push({ field: k, from: base[k], to: draft[k] });
    }
  };
  whole('maxGasPerTx');
  phrs('maxSpendPerTx');
  phrs('dailySpendLimit');
  whole('dailyTxLimit');
  if (base.status !== draft.status) rows.push({ field: 'status', from: base.status, to: draft.status });
  return rows;
}

/* ---------------- trust draft staging (Trust screen) ---------------- */

export interface TrustDraftLists {
  allow: string[];
  deny: string[];
}

export type StageTrustResult =
  | { ok: true; draft: TrustDraftLists; movedFromOther: boolean }
  | { ok: false; error: string };

/**
 * Stage one target address on the allowlist or denylist draft.
 * - Strict EIP-55 (mixed-case must checksum) — same rule as the query
 *   bar, so a typo'd checksummed address is rejected, not staged.
 * - Case-insensitive identity: staging the same address in another
 *   case is a duplicate, never a second row (React keys / draft-change
 *   diffing are case-sensitive, so a case-variant duplicate rendered
 *   as two targets).
 * - An address lives on ONE list: staging it on the other list moves
 *   it (denylist-wins evaluation makes allow+deny membership a
 *   contradiction the draft must not present as two decisions).
 */
export function stageTrustTarget(
  draft: TrustDraftLists,
  list: 'allow' | 'deny',
  rawInput: string,
): StageTrustResult {
  const raw = rawInput.trim();
  if (!isAddressStrict(raw)) {
    return {
      ok: false,
      error: 'Enter a valid 20-byte contract address (0x + 40 hex characters; mixed-case must carry a valid EIP-55 checksum).',
    };
  }
  const key = raw.toLowerCase();
  const same = draft[list].some((a) => a.toLowerCase() === key);
  if (same) {
    return { ok: false, error: `That address is already staged on the ${list === 'allow' ? 'allowlist' : 'denylist'} draft.` };
  }
  const other = list === 'allow' ? 'deny' : 'allow';
  const movedFromOther = draft[other].some((a) => a.toLowerCase() === key);
  return {
    ok: true,
    movedFromOther,
    draft: {
      allow: list === 'allow'
        ? [...draft.allow, raw]
        : draft.allow.filter((a) => a.toLowerCase() !== key),
      deny: list === 'deny'
        ? [...draft.deny, raw]
        : draft.deny.filter((a) => a.toLowerCase() !== key),
    },
  };
}
