# Invariant catalogue — what the property tests actually guard

GasPass's Foundry suite includes stateful invariant tests: a handler
drives random sequences of calls and, after every sequence, these
properties must still hold. This page lists every `invariant_*`
function in `tests/invariants/`, in plain English, so a reviewer
does not have to read Solidity to know what is being guarded.
`scripts/check-invariant-catalogue.mjs` fails if this list and the
test files ever disagree — the catalogue cannot silently go stale.

Honest scope: an invariant is only as strong as its handler. These
properties cover the sequences the handlers generate; they are not
a formal proof, not an external audit, and they say nothing about
properties nobody wrote down. Where an assertion is weaker than its
name suggests, the row below says so rather than dressing it up.
Counts of the full suites live in the README; this page
deliberately repeats no headline number.

## Sponsorship accounting — `tests/invariants/GasPassInvariants.t.sol`

| Invariant | Property, plainly |
|---|---|
| `invariant_perUserCapBounded` | Per-user spend stays within the per-user cap plus one max-spend-per-tx (the validation-vs-inclusion race bound; the handler's own comment notes the local overshoot is 0 because validation enforces the cap). |
| `invariant_sponsorBudgetBounded` | Policy spend stays within the sponsor budget plus one max-spend-per-tx (same race bound as above). |
| `invariant_spendPerTxBounded` | Counted spend never exceeds tx count × max-spend-per-tx — every counted tx cost at most the per-tx bound. |
| `invariant_streamNeverExceedsCap` | Stream spending never exceeds the stream cap. |
| `invariant_replayNeverDoubleCounts` | Replaying a settled op never counts spend twice (handler replay counter stays 0). |
| `invariant_pausedPolicySpendIsFrozen` | Weak form, stated as such in the test: total spend stays within the cap bound and tx count matches the settled-op count. The stronger "no new op validates while paused" behaviour is exercised through the handler catching validation reverts, not asserted directly here. |
| `invariant_failedOpsStillCounted` | Failed UserOps are still charged: tx count equals successful + reverted settled ops. |
| `invariant_settledSpendWithinWorstCasePerOp` | Settled spend per op stays within the handler's worst-case bound. (In the live system the quota reserve is `gasLimit × maxFeePerGas` and settlement is `gasUsed × fee`; this invariant bounds the settled total, it does not re-derive that identity.) |
| `invariant_settledOpsAreValidatedOps` | Accounting identity form, stated as such in the test: settled count matches the validated count. That postOp requires a validation-produced context is covered by unit tests, not by this invariant alone. |

## Quota engine — `tests/invariants/QuotaEngineInvariants.t.sol`

| Invariant | Property, plainly |
|---|---|
| `invariant_committedMatchesGhost` | Aggregate committed counters always equal the test's independent ghost model (sum of live reservations), per sponsor and per policy. |
| `invariant_spentMatchesGhostAndIsolated` | Spent quota matches ghost accounting per sponsor, and spend under one sponsor never leaks into another's counters. |
| `invariant_committedWithinCap` | Committed quota never exceeds its configured cap, per sponsor and per policy. |
| `invariant_monthIndexMonotone` | The calendar-month index at a later timestamp is never smaller than at an earlier one (sampled one year apart in the assertion). |

## Trust / detector — `tests/invariants/TrustInvariants.t.sol`

| Invariant | Property, plainly |
|---|---|
| `invariant_denylistedIsAlwaysDenied` | A denylisted target is Denied for every cost, whatever the allowlist, rules, or history say. |
| `invariant_unknownNeverTrustedUnlessExplicitlyAllowed` | An unknown (not allowlisted) target is never Trusted unless the policy explicitly allows unknown targets. |
| `invariant_trustedImpliesNoTriggerAndListed` | Trusted implies: not denylisted, allowlisted or unknown-targets-allowed, and no threshold trigger fired. |
| `invariant_triggeredImpliesNotTrusted` | Any fired trigger implies the decision is not Trusted (a denylisted target reports Denied instead). |
| `invariant_verifiedEvidenceRequiresVerifiedOutcome` | A Verified evidence label always traces to at least one verified outcome or violation. |

## Native willPay rail — `tests/invariants/WillPayNativeInvariants.t.sol`

| Invariant | Property, plainly |
|---|---|
| `invariant_wpUserAndGlobalIdentity` | Per-user and global willPay accounting identities hold together (remaining + consumed + revoked = granted, and the global split matches). |
| `invariant_wpSettleAccountingAndIds` | Settlement accounting split (success + revert + unsettled = global consumed) holds, and ids are issued sequentially from 1 with no gaps and no reuse. |
| `invariant_natSenderIdentity` | Native sender ledger identity holds (remaining + consumed + revoked = granted; settle split never exceeds consumed). |
| `invariant_natReplayNeverApproves` | A consumed native nonce is never approved again. |

## Run them

```bash
forge test --match-path 'tests/invariants/*'
node scripts/check-invariant-catalogue.mjs   # this page vs the test files
```

That runs only the invariant suites, not the full Foundry suite
(README has the full-suite command). Handler configuration (runs,
depth) is whatever `foundry.toml` pins — this page claims no
stronger configuration than the repo actually uses.
