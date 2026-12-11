# Quota explainability (`sdk/src/explain.ts`)

Phase 8.5.89 Session 4 (S1). One structured explanation shape for every
accept / reject / limited outcome, instead of a bare code. Pure local
computation: no network, no signing, no broadcast, no quota consumed,
and the explain functions never throw — malformed input yields an
`inconclusive` explanation with warnings.

## API

```ts
import {
  explainChallengeSponsorDecision, // ChallengeSponsor checkPayment Decision
  explainGasPassRejection,         // GasPass typed error / record / unknown failure
  explainSimulation,               // unify a simulatePolicy result
  formatQuotaExplanation,          // plain-text rendering, exact integers
} from '@pharos-gaspass/sdk';
```

### `explainChallengeSponsorDecision({ decisionCode, ...context })`

Only three Decision codes are verified from repo evidence
(`evidence/challenge-sponsor/RESULTS.md`, read-only boundaries at block
34,405,378 plus the two on-chain reserve transactions):

| Code | Name | Meaning |
|---|---|---|
| 0 | Approved | reserve fits; deducted upfront, kept even if the target reverts |
| 8 | GasLimitTooHigh | `gasLimit > maxGasLimitPerTx` (bound inclusive; checked before quota) |
| 9 | InsufficientBudget | `reserve = gasLimit × maxFeePerGas` exceeds remaining quota (exact edge `reserve == quota` approves) |

Codes 1–7 and 10+ may exist in the sponsor's enum, but their semantics
are **not documented in this repo** and are reported as
`inconclusive` with the raw code preserved — never guessed as an
approval or a rejection.

Optional arithmetic context (`gasLimit`, `maxFeePerGasWei`,
`maxGasLimitPerTx`, `quotaRemainingWei`, `authorized`, `provenance`)
is cross-checked against the code: agreement gives
`confidence: 'cross-checked'`; a code with no context is `'reported'`;
a contradiction between code and context (e.g. Approved but the
supplied reserve exceeds the supplied quota — stale or mismatched
context) is `inconclusive`, with both sides preserved.

### `explainGasPassRejection({ error, ...context })`

Accepts a typed `GasPassError`, a plain `{ code, revertName, message,
details }` record, or any unknown failure (decoded via
`decodeSponsorshipError` first). Every `GasPassErrorCode` maps to its
boundary and remediation — the mapping is exhaustive by construction
(`Record<GasPassErrorCode, …>`), so adding an SDK error code without an
explanation is a compile error. Numeric revert arguments
(`worstCaseCost`/`available`, gas bound, gas floors, reservation
amounts, …) become exact current/limit/shortfall. `UNKNOWN_ERROR` and
`USEROP_RECEIPT_TIMEOUT` are `inconclusive` (outcome genuinely
unknown), and an ambiguous bundler submission is inconclusive until a
receipt is checked.

### `explainSimulation(result, { window })`

Unifies `simulatePolicy` output (see `sdk/SIMULATION.md`) into the same
shape without changing the simulation result (backward compatible).
Verdict, per-boundary checks, Decision parity code, and
provenance/staleness are preserved; daily/window boundaries gain
reset timing when window context is supplied.

## The explanation shape

```ts
interface QuotaExplanation {
  outcome: 'accepted' | 'rejected' | 'limited' | 'inconclusive';
  headline: string;
  summary: string;
  triggeredRule: string | null;  // first failing/unknown rule
  bindingRule: string | null;    // binding constraint even on accept
  boundaries: BoundaryExplanation[]; // rule, status, current, limit,
                                     // remainingAfter, shortfall/excess,
                                     // unit, message, window, remediation
  reserve: { gasLimit, maxFeePerGasWei, reserveWei, formula } | null;
  quota: { remainingBeforeWei, remainingAfterWei, unlimited, shortfallWei };
  remediation: { action, detail, maxGasLimit, maxFeePerGasWei,
                 additionalQuotaWei, waitUntil } | null;
  raw: { decisionCode, decisionCodeRaw, decisionName,
         errorCode, revertName, reason };
  provenance: { source, capturedAt, blockNumber, ageSeconds, stale, note };
  confidence: 'cross-checked' | 'derived' | 'reported' | 'inconclusive';
  warnings: string[];
}
```

## Honesty rules

- **Unknown is `null`, never 0.** A value that was not supplied or was
  malformed (negative, NaN, Infinity, a float, a string where wei
  belong, > uint256) is unknown with a warning. A genuine zero quota
  stays 0 and is explained as zero.
- **No invented semantics.** Undocumented Decision codes and unknown
  error codes are inconclusive; raw codes/reasons are always preserved
  in `raw`.
- **Provenance is carried, not laundered.** Source, capture time,
  block, age, and staleness pass through verbatim; unknown freshness is
  `stale: null`, never silently "fresh"; a future capture time beyond
  the 300 s clock-skew allowance is freshness-unknown.
- **Window resets are earliest-possible, labelled as such.** Daily
  buckets are indexed by UTC day and window buckets by
  `timestamp / windowSeconds`, but the registry's stored epochs advance
  via permissionless rollover — so a computed reset is the earliest the
  allowance can reset, not a guarantee it has. Without window context
  the reset is unknown, not guessed.
- **Remediation numbers are exact or null.** Max affordable gas/fee
  and additional quota are integer-derived from the supplied values
  (floor division, so the suggested value always fits).

## Evidence parity (pinned in `sdk/test/explain.test.ts`)

Session 2 ChallengeSponsor cases, explained end-to-end: A planned
150,000 × 1 gwei → Decision 0, quota 0.02 → 0.01985 PROS; B planned →
0.01 → 0.00985; C zero quota (not granted) → Decision 9, shortfall =
full 0.00015 PROS reserve; gasLimit 300,000 passes, 300,001 →
Decision 8, excess 1; exact edge 100,000 × 200 gwei == 0.02 →
Decision 0, nothing left; over edge +1 wei fee → Decision 9,
shortfall 100,000 wei, max affordable fee exactly 200 gwei.

## Dashboard surfaces

The dashboard mirrors this layer in `app/src/quotaExplainability.ts`
(it does not depend on the SDK package, the same pattern as
`policySimulation.ts`) and renders it via
`app/src/components/QuotaExplanation.tsx` on the Policy Engine
simulator panel, the Transaction Explorer rejection detail, and the
Security Center (rejection reference next-action + event detail).
Dashboard records do not carry current/limit numbers, so those fields
render as unknown there; the simulator surface carries exact values.
