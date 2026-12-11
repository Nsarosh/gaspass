# Round 4 — Contracts Security Deepening (10H mission, Sergeant 1)

Base: `76c3da0` (Foundry 1830 / SDK 445 / app 832). Branch `10h-r4-s1`.
Scope: quota / reservation / scoped-auth / willPay fuzz, invariant and
adversarial additions; safe gas optimization; Slither re-run triage
delta. **No redeploy, no form, no email, no spend.** Contract changes
are source-only; the live Atlantic deployment is untouched and the
stream-controller codehash pin is unaffected (GasStreamController and
the paymaster/lib are not modified).

This is internal hardening, **not an external audit**.

## Findings (all pinned by tests; none required an emergency fix)

| # | Severity | Finding | Disposition |
|---|---|---|---|
| F-R4-1 | Medium (operational) | QuotaEngine caps are **not retroactive**: a reservation made while a level is unconfigured commits nothing there (bitmap snapshot), so tightening/setting a cap afterwards neither commits nor spent-records the live reservation — its settlement can exceed the new cap and stays invisible to it. New checks do see the new cap. | Documented semantics (bitmap design, QE-1); pinned by `test_r4_capSetAfterReserve_notRetroactive_pin`. Operational rule: sweep/release live reservations before tightening a cap that must bind total spend. A retroactive fix would require always committing every level (gas + semantics change) — owner decision, not done here. |
| F-R4-2 | Low (fail-closed) | QuotaEngine committed window counters are not epoch-scoped: a day-D reservation still counts against day D+2's daily cap after rollover until released. Denial only. | Pinned `test_r4_committedWindowSurvivesRollover_failClosedPin`. |
| F-R4-3 | Low (fail-closed + observability) | QuotaEngine `consume()` auto-releases committed at the consume call's target/selector, not the reservation's; a mismatched settlement strands the original target's committed until the reservation is released. There is no `committedTarget`/`committedSelector` getter, so the stranded pool is observable only via `checkScoped`. | Pinned `test_r4_consumeCrossTarget_strandsOriginalCommitted_pin`. Getter addition is a candidate follow-up (ABI addition, no behaviour change). |
| F-R4-4 | Low (audit read) | `SponsorshipReservation.markFailed` frees the aggregate exactly like `release` but leaves `releasedAmount == 0` (release records the full amount). Indexers must key off status. | Pinned `test_r4_markFailed_releasedAmountZero_unlikeRelease_pin`. |
| F-R4-5 | Low (operational) | Owner is **not** implicitly an operator on `GasPassWillPayPolicy` / `GasPassNativeSponsor`: consume/settle revert for the owner unless `setOperator` was called. | Pinned `test_r4_ownerIsNotImplicitOperator_pin`; deployment checklists must set the operator explicitly. |
| F-R4-6 | Info (benign) | `ScopedAuthorization.preRevokeGrant` on an already-revoked pair returns silently for any caller (idempotent early return before the auth check). No state change, no event. | Pinned `test_r4_preRevoke_alreadyRevoked_strangerSilentNoop_pin`. |
| F-R4-7 | Info (by design) | QuotaEngine `check()` on an unregistered policy is fail-open (opt-in governance) while `reserve()` reverts. Integrators must register before relying on `check()`. | Pinned `test_r4_unregistered_checkFailOpen_reserveReverts_pin`. |
| F-R4-8 | Info (log-only) | `GasPassNativeSponsor.willPay` emits `WillPayRejected` for unauthorized callers, so anyone can spam rejection logs for any (sender, nonce). No state change and the nonce is not burned (proven). | Pinned in `test_r4_nat_deniedWillPay_doesNotBurnNonce_topUpThenSucceeds`. Indexers should not treat rejection events as sender-attributable. |

Positive confirmations added this round: failed scoped registrations
(including late scope/maxCost failures) never burn the nonce;
sponsor-global nonce replay across policies reverts; `releaseAll` is
atomic under duplicate/foreign hashes; denied willPay/consume never
deducts and never burns a nonce/id; decision-code precedence under
stacked violations matches the documented order on both native
contracts, including per-call order in multi-call contexts.

## Tests added

Full suite after this round: **1856 passed / 0 failed / 0 skipped**
(117 suites; base was 1830 / 113 suites — +25 deepening tests and
+1 invariant suite containing 4 invariants).

- `tests/invariants/WillPayNativeInvariants.t.sol` — first stateful
  invariant suite for the native contracts (4 invariants): user/global
  and sender accounting identities under grant/revoke/freeze/consume/
  settle sequences, settle-split accounting, sequential reservation
  ids, and consumed-nonce replay never approving.
- `tests/security/Round4ContractsDeepening.t.sol` — adversarial, fuzz
  and boundary pins across QuotaEngine (check monotonicity,
  remaining()/check agreement, cross-counter lockstep over fuzzed
  sequences), SponsorshipReservation (releaseAll atomicity, multi-user
  aggregate consistency incl. settle shortfall), ScopedAuthorization
  (nonce survival, cross-policy replay, expiry boundary, forCalls
  all-or-nothing fuzz) and the native pair (precedence stacks,
  check/consume consistency fuzz, overflow, value saturation).

## Gas optimization (behaviour-preserving)

1. `SponsorshipReservation.reserve`: `registry.getPolicy` full-struct
   copy (incl. both allowlist arrays) replaced by the light
   `getPolicyBounds` read — only `maxSpendPerTx` was used. Same
   `PolicyNotFound` failure mode. Also dropped a duplicate
   `_reservedByUser` SLOAD in `_checkBudgetAndDaily`.
2. `QuotaEngine.consume`: cap bitmap computed once and shared by the
   spend and auto-release legs (previously twelve cap slots were
   re-read). No external call between the legs, so no staleness.
3. `GasPassWillPayPolicy.checkPayment`: each storage slot cached once
   (per-tx cap, selector cap/set, global remaining).
4. `GasPassNativeSponsor.checkPayment`: cached calls length/calldata
   element, cached allowlist flag and per-tx cap, unchecked loop
   counters (bounded by `maxCalls`).
A `ScopedAuthorization` unchecked-loop variant was measured at
+10 gas on a 10-call `isAuthorizedScopedForCalls` probe and reverted —
no bytecode churn without a measured benefit.

Measured with a temporary gas probe (same harness state, before =
`76c3da0` contracts, after = this branch; probe not committed):

| Path | Before | After | Delta |
|---|---:|---:|---:|
| `SponsorshipReservation.reserve` | 376,208 | 335,345 | **-40,863 (-10.9%)** |
| `GasPassNativeSponsor.checkPayment` (8 calls, allowlist+selector cap) | 65,263 | 52,594 | **-12,669 (-19.4%)** |
| `QuotaEngine.consume` (fully configured) | 340,470 | 337,700 | -2,770 |
| `GasPassWillPayPolicy.checkPayment` | 23,221 | 22,402 | -819 |
| `QuotaEngine.check` (fully configured, untouched) | 109,688 | 109,688 | 0 |

Decision precedence and accounting are pinned by the tests above so
any regression fails the suite.

## Slither re-run triage delta

Re-run with Slither 0.11.6, same command as
`docs/STATIC_ANALYSIS_REPORT.md`:
`slither . --exclude-dependencies --exclude-informational --exclude-low`,
on both the base (`76c3da0`, contracts stashed) and this branch, so
the delta is measured, not inferred:

| | Contracts | Findings |
|---|---:|---:|
| Recorded in STATIC_ANALYSIS_REPORT (earlier tree) | 80 | 22 (1 High, 21 Medium) |
| Base `76c3da0` re-run | 83 | 30 (1 High, 29 Medium) |
| This branch | 83 | 31 (1 High, 30 Medium) |

- The recorded 22 undercounts the current tree: at `76c3da0` the same
  command already yields 30 (uninitialized-local 18 not 11,
  unused-return 5 not 4; the other detectors match the recorded
  triage exactly: arbitrary-send-eth 1 High false-positive in context,
  divide-before-multiply 3, incorrect-equality 2, reentrancy-no-eth 1).
  `docs/STATIC_ANALYSIS_REPORT.md` is updated with this correction.
- **Branch delta: exactly +1** `unused-return` (Medium) in
  `SponsorshipReservation.reserve` — the intentional tuple discard
  `(, maxSpendPerTx,,) = registry.getPolicyBounds(policyId)` from the
  gas optimization above. The other three bounds fields are
  deliberately not consumed there. No other finding appeared or
  disappeared; nothing was suppressed in code.
