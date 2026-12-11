# Policy simulation / dry-run (`simulatePolicy`)

Phase 8.5.88 Session 3 (S2). **Simulation — no transaction sent.**
`simulatePolicy` is a pure, synchronous, local evaluation of one
sponsored call against a policy/quota **snapshot the caller supplies**.
It does no network I/O, no signing, no broadcast, and consumes no
quota. It never fetches state and never presents a snapshot as live:
every result carries the snapshot's provenance (source, capture time,
block when known) and age, and an otherwise-accepting verdict is
downgraded to `limited` when the snapshot is stale (default: older
than 60 s) or a boundary could not be evaluated from the supplied
state. Malformed input throws the SDK's typed `ValidationError` —
never a silent accept. A well-formed call that crosses a policy bound
is a `reject` verdict, not an exception.

The dashboard Policy Engine screen exposes the same evaluation as a
dry-run panel (app-local mirror `app/src/policySimulation.ts`, pinned
by the same parity cases; the dashboard does not depend on this
package).

## API

```ts
import { simulatePolicy } from '@pharos-gaspass/sdk';

const result = simulatePolicy({
  wallet,            // Address
  snapshot: {        // state to evaluate against — caller-supplied
    kind: 'challenge-sponsor' | 'gaspass-policy', // default 'gaspass-policy'
    maxGasLimit,     // bigint > 0 (maxGasLimitPerTx / maxGasPerTx)
    quotaRemainingWei, // bigint; UNLIMITED = unlimited
    capturedAt,      // unix seconds
    source: 'live-read' | 'demo' | 'manual' | 'evidence' | 'unknown',
    blockNumber?,    // bigint
    // optional boundaries — omitted = 'unknown' check, never a silent pass
    maxSpendPerTxWei?,          // 0 = unlimited (GasPass semantics)
    sponsorBudgetRemainingWei?, dailySpendRemainingWei?,
    dailyTxRemaining?, windowTxRemaining?,
    allowedTargets?, allowedSelectors?,  // empty = deny-by-default
    authorized?, policyStatus?, policyExpiry?, paused?,
  },
  gasLimit,          // bigint > 0
  maxFeePerGas,      // bigint >= 0 (wei/gas)
  target,            // Address
  selector,          // 4-byte Hex, e.g. '0xa444f5e9'
  amountWei?,        // call value; NOT part of the gas reserve
  maxValuePerTxWei?, // optional value cap to check amountWei against
  nowSeconds?,       // inject for deterministic evaluation
  staleAfterSeconds?,// default 60
});
```

Result (`SimulationResult`):

- `simulation: true`, `verdict: 'accept' | 'reject' | 'limited'`
- `decisionCode` / `decisionName` — ChallengeSponsor `checkPayment`
  parity (`0 Approved`, `8 GasLimitTooHigh`, `9 InsufficientBudget`),
  set only when one of those exact boundaries (or a clean accept)
  decides; `null` when a GasPass-only boundary decides, so no numeric
  code is invented for a check `checkPayment` does not have.
- `reserveWei = gasLimit × maxFeePerGas`, `quotaRemainingAfterWei`
  (null when unlimited, negative = shortfall), `atQuotaBoundary`
  (reserve exactly equals remaining quota),
  `maxAffordableGasLimit`, `maxAffordableFeePerGas` (exact floors).
- `checks[]` — one explanation-shaped entry per boundary:
  `{ id, status: 'pass'|'fail'|'unknown', boundary, current, limit,
  remaining, unit, message, remediation }`.
- `explanation` — `{ verdict, boundary, current, limit, remaining,
  remediation, summary }` for the binding boundary (first failure,
  else first unknown, else quota). These types are local to
  `sdk/src/simulate.ts` (`SimulationExplanation` / `SimulationCheck`),
  `explainSimulation` in `sdk/src/explain.ts` unifies this output
  into the shared `QuotaExplanation` shape (see
  `sdk/EXPLAINABILITY.md`) without changing simulation semantics.
- `provenance` — `{ source, capturedAt, blockNumber, ageSeconds,
  stale, staleAfterSeconds }`, plus human-readable `warnings`.

Boundaries that do not exist in the snapshot's model (GasPass daily
caps under `challenge-sponsor`; the sponsor `paused` flag under
`gaspass-policy`) are not emitted as unknown — they are not
applicable. A field supplied anyway is always evaluated. Evaluation
order mirrors sponsor validation: liveness → authorization →
allowlist → gas bound → money (gas bound before quota, matching
`checkPayment` Decision 8 before 9).

There is deliberately **no** optional read-only `checkPayment` call in
this API: the pure evaluator is the completable, testable core, and
bolting an RPC read onto it would blur the provenance story (which
state, at which block, how old). Callers who want fresh state read it
through `GasPassInspector` (or their own RPC) and pass the snapshot
in — the result then labels that provenance honestly.

## Worked examples — Session 2 evidence parity

Fixtures are the recorded ChallengeSponsor cases in
`evidence/challenge-sponsor/` (block 34,405,378: `maxGasLimitPerTx`
300,000, allowed target ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, allowed selector
`run(uint256)` `0xa444f5e9`, `paused=false`; wallet A quota 0.02 PROS
granted, B 0.01 granted, C 0 not granted). Expected decisions are the
recorded `checkPayment` outcomes; `sdk/test/simulate.test.ts` and
`app/src/policySimulation.test.ts` pin every row.

| Case | gasLimit × maxFeePerGas | Reserve | Quota | Recorded | Simulated |
|---|---|---|---|---|---|
| A planned `run(0)` | 150,000 × 1 gwei | 0.00015 PROS | 0.02 | 0 Approved | accept, code 0, leaves 0.01985 |
| B planned `run(1)` | 150,000 × 1 gwei | 0.00015 PROS | 0.01 | 0 Approved | accept, code 0, leaves 0.00985 |
| C zero-quota | 150,000 × 1 gwei | 0.00015 PROS | 0 (not granted) | 9 InsufficientBudget | reject; authorization fails first, quota check records the Decision-9 condition (code 9 when quota is isolated) |
| A gas bound | 300,001 × 1 gwei | — | 0.02 | 8 GasLimitTooHigh | reject, code 8, remediation "lower gasLimit to at most 300000" |
| A exact edge | 100,000 × 200 gwei | 0.02 PROS | 0.02 | 0 Approved | accept, code 0, `atQuotaBoundary`, leaves 0 |
| A over edge | 100,000 × (200 gwei + 1 wei) | 0.02 PROS + 100,000 wei | 0.02 | 9 InsufficientBudget | reject, code 9, shortfall 100,000 wei, max affordable fee 200 gwei |

The two broadcast rows also match the on-chain quota movement:
A 0.02 → 0.01985 PROS (tx
`0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
target reverted yet quota kept) and B 0.01 → 0.00985 PROS (tx
`0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`).
Simulation predicts the reserve/quota side of those outcomes; it does
not predict whether the target call itself reverts.

```ts
const r = simulatePolicy({
  wallet: '0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54',
  snapshot: {
    kind: 'challenge-sponsor',
    maxGasLimit: 300_000n,
    quotaRemainingWei: 20_000_000_000_000_000n, // 0.02 PROS
    capturedAt: 1_800_000_000n,
    source: 'evidence',
    blockNumber: 34_405_378n,
    allowedTargets: ['0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983'],
    allowedSelectors: ['0xa444f5e9'],
    authorized: true,
    paused: false,
  },
  gasLimit: 100_000n,
  maxFeePerGas: 200_000_000_001n, // exact edge + 1 wei of fee
  target: '0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983',
  selector: '0xa444f5e9',
  nowSeconds: 1_800_000_000n,
});
// r.verdict === 'reject', r.decisionCode === 9,
// r.reserveWei === 20_000_000_000_100_000n,
// r.quotaRemainingAfterWei === -100_000n,
// r.maxAffordableFeePerGas === 200_000_000_000n
```

## Limits (honest)

- A simulation is only as good as its snapshot: concurrent quota
  consumption, stream accrual/pauses, defender rate limits and
  EntryPoint deposit state are outside this evaluator unless the
  caller folds them into the snapshot fields. Stale/partial snapshots
  are labelled, not hidden.
- `amountWei` (call value) is excluded from the reserve — sponsored
  gas and call value are different money. It is checked only against
  an explicitly supplied `maxValuePerTxWei`.
- A zero `maxFeePerGas` yields a zero reserve but a `limited`
  verdict: pricing is unproven, not free.
- The verdict predicts sponsor approval at the snapshot, not target
  execution success and not inclusion.
