# Sponsor risk indicators — explainable, no score

`assessSponsorRisk(input)` answers, for a sponsor/policy: *given only the
evidence actually supplied, which risk indicators are low / moderate /
elevated / critical — and which are UNKNOWN because nobody read them?*

It is deliberately **not a reputation score**. There is no numeric
score, grade, or average: a critical indicator can never be diluted by
healthy ones, and missing evidence can never be averaged into a
reassuring number. Every indicator carries the observed value, the
threshold it was judged against, a plain-language explanation, the
evidence provenance, missing input names, and a remediation when the
level is not `low`.

## Honesty rules

- Pure/offline arithmetic on caller-supplied evidence. No RPC, signing,
  or spending.
- `null`/omitted = **not read** → that indicator is `unknown`, never
  zero, never healthy. `0` and `false` are observations and are judged
  as such — do not pass them for "not read".
- Zero denominators are `unknown`, not 0%: zero observed attempts says
  nothing about reliability; a zero budget total is ambiguous (the
  registry also uses 0 for unlimited — pass `null` when unlimited).
- Overall level is the worst **known** indicator, except that `low`
  requires complete evidence: all-low plus any unknown indicator yields
  overall `unknown`.
- Stale evidence is itself an indicator and caps confidence.
  `confidence` reflects coverage + freshness; it is not a probability.
- Thresholds are exported as `SPONSOR_RISK_THRESHOLDS` and stated on
  every indicator, so a reader can disagree with a threshold without
  distrusting the data.

## Indicators

| Indicator | Evidence | Judgement (summary) |
|---|---|---|
| `paymaster-liveness` | `paymasterLive`, `paymasterPaused` | paused / not live = critical |
| `deposit-coverage` | `depositWei`, `reservedWei` (+ `reservedScope`) | deposit/reserved <100% critical, <150% elevated, <300% moderate |
| `budget-utilization` | `budgetTotalWei`, `budgetSpentWei` | spent/total ≥95% critical, ≥85% elevated, ≥70% moderate |
| `defender-protection` | `defenderConfigured`, `defenderTripped`, `defenderHalted` | tripped/halted = critical; known-absent = elevated |
| `spend-velocity` | `spendRateWeiPerSecond`, `spendRateThresholdWeiPerSecond` | rate/threshold ≥100% critical, ≥80% elevated, ≥50% moderate; threshold 0 (cap disabled) = moderate |
| `failure-rate` | `failedAttempts`, `totalAttempts` (same window) | ≥50% critical, ≥25% elevated, ≥10% moderate; thin samples are called out |
| `settlement-integrity` | `reconciledOps`, `mismatchedOps` | any mismatch ≥ elevated; ≥10% mismatched = critical |
| `evidence-freshness` | `observedAtSeconds`, `nowSeconds`, `staleAfterSeconds` (default 3600) | age vs staleness bound |

If `reservedWei` covers only part of the exposure (e.g. one user's
remaining quota), pass `reservedScope` saying so — coverage is then
labelled an upper bound in the explanation.

## Example

```ts
import { assessSponsorRisk, formatSponsorRiskAssessment } from 'gaspass-sdk';

const assessment = assessSponsorRisk({
  paymasterLive: true,
  paymasterPaused: false,
  depositWei: 5_000_000_000_000_000_000n,
  reservedWei: 1_000_000_000_000_000_000n,
  // budget / defender / failure evidence not read -> UNKNOWN indicators
  observedAtSeconds: 1_700_000_000n,
  nowSeconds: 1_700_000_100n,
  provenance: { source: 'on-chain reads', detail: 'block 34,357,252' },
});

console.log(formatSponsorRiskAssessment(assessment));
// sponsorRisk=UNKNOWN confidence=low coverage=3/8 drivers=paymaster-liveness,...
// (judged indicators are low, but overall risk is UNKNOWN — not "low" —
//  because five indicators could not be judged)

for (const i of assessment.indicators) {
  console.log(i.id, i.level, i.value ?? 'UNKNOWN', '—', i.explanation);
}
```

## Dashboard

The hosted dashboard's Security Center renders the same assessment
(`app/src/sponsorRisk.ts`, a threshold-identical port with mirrored
test vectors) from the reads that screen already performs. Inputs with
no source on that screen — live failure rate (no indexer history) and
settlement integrity (no per-op reconciliation source there) — render
UNKNOWN, and demo sample reads are labelled DEMO with no freshness
claim.
