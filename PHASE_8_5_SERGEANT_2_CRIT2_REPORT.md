# Phase 8.5 Fix Pass — Sergeant 2 Report: 8.5-CRIT-2

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Mode:** Local implementation, testing and code review ONLY. No deployment, no broadcast, no wallet, no private keys, no PHRS, no Mainnet, no unsafe bundler mode.
- **Finding:** 8.5-CRIT-2 — anyone can self-create a policy bound to the live paymaster and drain its shared EntryPoint deposit (proven empirically by the auditors).
- **Status:** **FIXED AND VERIFIED (regression tests 10/10; full suite 599 passed / 2 failed, both failures sibling-owned — see §7).**

## 1. The vulnerability (recap)

`GasPassRegistry.createPolicy` accepted `msg.sender == policy.sponsor` with no admin gate, no funding/escrow, and no check that the named paymaster consents. `sponsorBudget` / `perUserCap` / `maxSpendPerTx` are self-declared accounting caps (0 = unlimited), not collateral. The paymaster validated any ACTIVE policy whose `paymaster == address(this)` and whose sponsor authorized the sender. The EntryPoint deposit is a single shared pool per paymaster, not per-policy. Attack chain: `createPolicy` (sponsor = self, paymaster = live, caps 0) → `authorizeUser(self)` → `activatePolicy` → sponsored UserOps in a loop until the deposit is empty. No victim sponsor, admin, or funder involved. The threat model (`docs/ARCHITECTURE.md` §5) only considered an attacker spending a *victim sponsor's* budget; self-created policies were never considered.

## 2. Fix — defence in depth (all three verdict options addressed)

### (a) `createPolicy` restricted to `DEFAULT_ADMIN_ROLE` — IMPLEMENTED

**Choice:** `DEFAULT_ADMIN_ROLE` only — NOT a new allowlisted-sponsor role. Reason: it fits the existing role architecture. The registry already uses `DEFAULT_ADMIN_ROLE` for emergency management, and its header explicitly states "There is intentionally no separate SPONSOR_ROLE: sponsorship is per-policy (`policy.sponsor`), not global." Introducing a `SPONSOR_ROLE` would contradict that documented design decision and add a new grant/revoke surface; a self-service sponsor role would also re-open the CRIT-2 chain unless paired with the paymaster allowlist, so it buys nothing the allowlist does not already provide.

**Trade-off (documented, not hidden):** sponsors cannot self-onboard. Every policy creation is an admin action (recorded on-chain by the `PolicyCreated` event + the admin's identity). If self-service onboarding is ever wanted, the follow-up is a `SPONSOR_ROLE` (admin-managed, default empty) — see §6. Sponsors still manage their OWN policies once an admin creates them: `activatePolicy` / `pausePolicy` / `revokePolicy` / `updatePolicy` / `authorizeUser` / `revokeAuthorization` remain sponsor-or-admin (unchanged). Only creation is the admin gate.

**Change:** `contracts/GasPassRegistry.sol:342–344` — the `msg.sender != policy.sponsor` branch is gone; a non-admin now reverts `NotAdmin(msg.sender)` (existing error). Header SECURITY MODEL note at `:135–156`; `createPolicy` NatSpec rewritten.

### (b) Per-policy escrow/funding before activation — DOCUMENTED AS FOLLOW-UP, NOT IMPLEMENTED

**Reason:** it would require inventing a new funding model, which the task explicitly forbids. The EntryPoint deposit is per-paymaster, not per-policy — the EntryPoint has no per-policy deposit concept. A per-policy escrow would be a second collateral pool needing new debit/reconcile logic at validation AND settlement, plus answers to questions the codebase has never decided:

- **Option A — escrow contract holding PHRS per policy.** The registry (or a new escrow contract) holds PHRS per policyId; validation checks `escrowBalance(policyId) >= worstCaseCost`; `postOp` debits the escrow and forwards the settled amount to the EntryPoint deposit (or the paymaster pre-funds the deposit from escrow). New trust assumptions: who funds/top-ups, who can withdraw unspent escrow, what happens when escrow < deposit already charged (the EntryPoint charges the paymaster's deposit regardless — the escrow is a *second* pool that must be reconciled, not a replacement). Requires a new contract, new accounting invariants, and a migration for existing policies.
- **Option B — split the deposit by deploying one paymaster per policy.** No new funding model, but multiplies deployment/ops cost (one paymaster + deposit + stake per policy) and breaks the shared-paymaster architecture (SDK/dashboard assume one paymaster). Only viable for a small number of high-value policies.
- **Option C — keep the implemented defence (admin gate + allowlist + defender caps) and treat per-policy funding as unnecessary.** The deposit is protected by two independent admission gates plus a cumulative cap; a policy can only spend what an admin created, an owner allowlisted, and the defender cap permits. This is the position this pass takes; options A/B are recorded here for the re-audit to accept or reject.

**What was NOT done:** no escrow contract, no new funding flow, no `sponsorBudget`-vs-deposit enforcement at creation (that would be a weak form of escrow with no collateral behind it — a check that `sponsorBudget <= <something>` cannot be enforced because the registry cannot see the paymaster's deposit at creation time without a new cross-contract read, and the deposit is shared across policies so no per-policy share exists to compare against).

### (c) Paymaster-side policy allowlist, default DENY — IMPLEMENTED

**Change:** `contracts/GasPassPaymaster.sol`
- State `:575` — `mapping(bytes32 => bool) public allowedPolicies;` (default `false` for every policy, including policies created before this gate existed — fail-closed migration).
- Error `:687` — `PolicyNotAllowlisted(bytes32 policyId)`.
- Event `:659` — `PolicyAllowlistUpdated(bytes32 indexed policyId, bool allowed)`.
- Setter `:873–881` — `setPolicyAllowed(bytes32 policyId, bool allowed) external onlyOwner`. Allowlisting (`true`) requires the policy to EXIST in the registry (`registry.getPolicy` reverts `PolicyNotFound` for an unknown id) AND be bound to THIS paymaster (else `WrongPaymasterBound`) — fail-closed against a typo'd id or a policy bound to another paymaster. Removal (`false`) needs no check: denial is always safe.
- Enforcement `:1491` in `_checkPolicyAndAuthorization` (validation check 3), immediately after the paymaster-binding check: `if (!allowedPolicies[policyId]) revert PolicyNotAllowlisted(policyId);`.
- Advisory mirror `:1141` in `evaluateSponsorship`: a non-allowlisted policy reports `eligible = false`, so the SDK/dashboard never advertise it as sponsorable.
- Header decision 13 at `:353–372`.

**Why this gate matters even with (a):** it holds even if an admin is tricked (or a sponsor is compromised) into creating a policy for an attacker — the attacker can activate + authorize themself under it and STILL cannot spend through this paymaster. It also holds for policies created before this gate existed (they are DENIED until explicitly allowlisted). Either gate alone closes the attack chain; both together are defence in depth. Removal takes effect at the next validation (an already-validated op still settles per Invariant VIII — the money is spent; use pause/revoke for an immediate kill, the allowlist for the admission gate).

### Defender backstop — ENABLED VIA DEPLOYMENT-TIME CONFIGURATION (documented, not constructor defaults)

**Choice:** deployment-time configuration, NOT non-zero constructor defaults. Reason, recorded explicitly: the values must derive from the deployment's own funding, which the contracts cannot know. `globalSpendCap` should equal the funded EntryPoint deposit; `spendRateWindow` starts at 3600 s; `spendRateThreshold` = `cap / window`. A hard-coded constructor default would be either meaningless (too high) or bricking (too low), and `ARCHITECTURE.md` §7 Q5 requires load-test data for any stronger claim. Setting an arbitrary default to satisfy the letter of "non-zero defaults" while knowing it is unjustified would be inventing policy silently — the opposite of what the verdict asks.

**What was implemented:**
- `scripts/ConfigureGasPass.s.sol` — new `GASPASS_SPEND_RATE_WINDOW` env support (`:191`, `:379–388`). Previously the script could set the threshold but never the window — and WITHOUT a window `evaluateAndTrip()` can NEVER fire even with a threshold set, so the rate backstop was unwirable. All three values now have loud `WARNING` output when unset (`:362–388`), and the header docs mark them REQUIRED at deployment with the derivation above.
- `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` Step 2 — the defender backstop is a REQUIRED deployment step with the concrete derivation (cap = funded deposit; window = 3600; threshold = cap / window) and the monitor duty: the monitor MUST call `defender.evaluateAndTrip()` on its cadence — the trip is permissionless, but nothing calls it automatically. Env reference (Appendix C) updated.
- `docs/ARCHITECTURE.md` §3.4 + §5 row 11 — the backstop documented as required deployment configuration; row 11 is the new threat-model entry for the self-created-policy attack (previously unconsidered).

**No contract change to the defender itself** — `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` already exist and are admin-only; the gap was that nothing ever set them. `checkGlobalCaps` (cumulative, reads the registry's authoritative total) and `evaluateAndTrip` (permissionless auto-trip) already exist and are proven by the new tests below.

## 3. Deployment-time steps (new)

1. **Create the policy as admin** (unchanged flow — the ConfigureGasPass operator IS the admin).
2. **Allowlist it on the paymaster** — `GASPASS_ALLOWLIST_POLICY=1` together with `GASPASS_ACTIVATE_POLICY=1` in ConfigureGasPass (calls `paymaster.setPolicyAllowed`, post-checked), or later as a deliberate owner step: `cast send <paymaster> "setPolicyAllowed(bytes32,bool)" <policyId> true`. **Pre-existing policies are DENIED until explicitly allowlisted** — run the allowlist step for every pre-existing policy at upgrade time.
3. **Set the defender backstop** — all three env vars (`GASPASS_GLOBAL_SPEND_CAP` = funded deposit, `GASPASS_SPEND_RATE_WINDOW` = 3600, `GASPASS_SPEND_RATE_THRESHOLD` = cap / window) before running ConfigureGasPass.
4. **Monitor calls `defender.evaluateAndTrip()`** on its cadence.

## 4. Files changed

| File | Change |
|---|---|
| `contracts/GasPassRegistry.sol` | `:135–156` header SECURITY MODEL note; `:342–344` `createPolicy` admin-only (`NotAdmin`); NatSpec rewritten |
| `contracts/GasPassPaymaster.sol` | `:353–372` header decision 13; `:561` `allowedPolicies` mapping (default DENY); `:645` `PolicyAllowlistUpdated` event; `:673` `PolicyNotAllowlisted` error; `:859–867` `setPolicyAllowed` (owner-only, existence + binding checked on allow); `:1477` validation check; `:1127` `evaluateSponsorship` mirror |
| `tests/helpers/GasPassHarness.sol` | `:251,264` `createActivePolicy` / `createActivePolicyFrom` also allowlist (deployment flow: admin creates → owner allowlists; the harness test contract is both) — BUT only when the policy is bound to THIS paymaster. A first version allowlisted unconditionally and broke `ReservationGasTest.setUp` (it creates a policy bound to a SECOND paymaster via `createActivePolicyFrom` — `setPolicyAllowed` correctly reverted `WrongPaymasterBound`). Fixed with a binding guard: foreign-bound policies are left unallowlisted instead of reverting the helper. Same guard in `EntryPointInclusion.t.sol` `:164,175` (no foreign-bound use there today; guard is preventive). `tests/gas/ReservationGas.t.sol` setUp now allowlists its second-paymaster policy ON that paymaster (`paymaster2.setPolicyAllowed(policyId2, true)`) — the deployment-flow step for a second paymaster. |
| `tests/integration/EntryPointInclusion.t.sol` | `:164,175` same allowlist step in the local `_createActivePolicy[_From]` helpers (with the binding guard above) |
| `tests/unit/GasPassRegistry.t.sol` | `test_createPolicy_rejectsStranger` now expects `NotAdmin`; `test_createPolicy_sponsorMayCreateOwnPolicy` REPLACED by `test_createPolicy_sponsorMayNotCreateOwnPolicy` (reverts `NotAdmin`) + `test_createPolicy_adminMayCreatePolicyForAnySponsor` (positive control). The replaced test asserted the vulnerable behaviour — intended behaviour change, not a weakening (same precedent as F-GUARD-1 in 8.4.1). |
| `tests/regression/PolicyAllowlist.t.sol` | NEW — 10 regression tests (§5) |
| `scripts/ConfigureGasPass.s.sol` | `GASPASS_ALLOWLIST_POLICY` step (`:197,251`, `:437–449` + post-check); `GASPASS_SPEND_RATE_WINDOW` support + loud unset warnings (`:191,362–388`); header docs |
| `sdk/src/errors.ts` | `:486–499` `PolicyNotAllowlisted` → `PolicyInactiveError` / `POLICY_INACTIVE` (same code as `PolicyNotActive`: the policy is not sponsorable). The regenerated ABIs carry the new error fragment so the SDK decodes it. |
| `tests/gas/ReservationGas.t.sol` | setUp allowlists the second-paymaster policy on that paymaster (see harness row above) |
| `sdk/src/abis.generated.ts`, `sdk/src/inspection-abis.generated.ts`, `sdk/src/reservation-abi.generated.ts`, `app/src/abis.generated.ts` | Regenerated (4 generators run twice, `md5sum -c` OK ×4): paymaster ABI gains `setPolicyAllowed`, `allowedPolicies`, `PolicyAllowlistUpdated`, `PolicyNotAllowlisted`; registry ABI unchanged in shape (no new functions). NOTE: the regenerated files also carry sibling changes (e.g. reservation LOW-4 entries) — regen was run on the shared tree, so the diff is not mine alone. A final regen is still needed on the quiesced tree. |
| `docs/ARCHITECTURE.md` | §3.1 "who can do what" (admin-only creation + allowlist); §3.4 new bullet (admin-created + allowlisted + backstop required); §5 threat-model row 11 (self-created policy, previously unconsidered) |
| `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` | Step 2: backstop REQUIRED with derivation + monitor duty; allowlist step + pre-existing-policy migration note; Appendix C env reference |

No other files touched. In particular: no change to `activatePolicy` / `authorizeUser` / `updatePolicy` (sponsor-or-admin preserved), no change to the defender contract, no change to budget/quota enforcement, no weakening of any check.

## 5. Regression tests (new file `tests/regression/PolicyAllowlist.t.sol`, contract `PolicyAllowlistTest`)

Self-contained; etches the REAL canonical EntryPoint v0.7.0 bytecode (same pinned fixture/codehash as `EntryPointInclusionTest`) so the end-to-end and deposit assertions run through real `handleOps`, and reads the REAL EntryPoint `balanceOf(paymaster)` — "deposit unchanged" is a real charge proof, not a mock. `WORST = 0.00117 ether` (call 100k + verification 100k + preVerification 20k + pmVerification 300k + pmPostOp 650k at 1 gwei).

| # | Test | Proves |
|---|---|---|
| 1 | `test_crit2_nonAdminCannotCreatePolicy` | Attacker's exact first step (sponsor=self, live paymaster, caps 0/unlimited) reverts `NotAdmin` |
| 2 | `test_crit2_sponsorCannotSelfCreatePolicy` | A legitimate non-admin sponsor also cannot self-create |
| 3 | `test_crit2_adminCanCreatePolicyForAnySponsor` | Positive control: admin CAN create a policy naming any sponsor |
| 4 | `test_crit2_attackerSponsorActivateAuthorizeCannotSpend` | Worst case — admin-created policy naming the attacker as sponsor; attacker activates + authorizes themself (both succeed) but validation reverts `PolicyNotAllowlisted` AND real `handleOps` rejects (`FailedOpWithRevert` AA33) with the deposit unchanged |
| 5 | `test_crit2_nonAdminCannotActivateOrAuthorizeVictimPolicy` | Non-admin cannot activate/authorize under a VICTIM's policy (`NotSponsorOrAdmin`) |
| 6 | `test_crit2_allowlistedPolicyWorksEndToEnd` | Full legitimate flow through real `handleOps`: target called, spend recorded, deposit charged |
| 7 | `test_crit2_nonAllowlistedActivePolicyRejected` | ACTIVE + authorized but non-allowlisted policy rejected at validation AND inclusion; `evaluateSponsorship` agrees (eligible=false); allowlist-then-remove takes effect at next validation |
| 8 | `test_crit2_setPolicyAllowedIsOwnerOnlyAndBindingChecked` | Setter is owner-only; allowlisting an unknown id reverts `PolicyNotFound`; allowlisting a policy bound to ANOTHER paymaster reverts `WrongPaymasterBound`; removal of an unknown id is safe |
| 9 | `test_crit2_globalSpendCapBindsCumulatively` | Cap below one op's worst-case cost rejects (`GlobalCapExceeded`); cap above admits and the op settles; lowering the cap to `totalSpent + WORST - 1` rejects the NEXT op (cumulative, registry total) |
| 10 | `test_crit2_spendRateThresholdTripsBreaker` | One real settled op feeds the defender's spend buckets via `postOp`'s `recordSpend`; rate >> 1 wei/s over 60 s; `evaluateAndTrip()` returns true and latches the breaker; next validation reverts `DefenderHalted` |

**Results (final run, tree at ~16:30 UTC 2026-12-07): `forge test --match-contract PolicyAllowlistTest` — 10 passed, 0 failed, 0 skipped, exit 0.**

**Fail-on-old-code (by construction, not by stash — see §7):** the new tests cannot pass on pre-fix contracts. (1)/(2): old `createPolicy` accepted a self-named sponsor, so the expected `NotAdmin` revert never happens and `vm.expectRevert` fails. (4)/(7)/(8): the tests reference `allowedPolicies`, `PolicyNotAllowlisted`, and `setPolicyAllowed`, which do not exist on the old paymaster — the test file does not even compile against it. (9)/(10): old defender caps defaulted to 0 = disabled and were never set, so `checkGlobalCaps` always passes and `evaluateAndTrip` never fires. A stash-based re-proof by the coordinator is still welcome, but the failure on old code follows directly from the code.

## 6. Follow-ups / open decisions (for the coordinator / re-audit)

1. **Per-policy escrow (verdict option (b))** — not implemented; design options A/B/C in §2(b). Needs a design decision before any deployment claims per-policy funding. The implemented defence does not depend on it.
2. **Dashboard rejection mapping for `PolicyNotAllowlisted`** — the SDK decodes it (errors.ts entry + regenerated ABI); the dashboard has no mapping entry, so it will render as `UNKNOWN_ERROR` with the revert name preserved (same display-only pattern as 8.5-INFO-2). A dashboard row is a one-line follow-up, out of scope for this finding.
3. **`SPONSOR_ROLE` self-service onboarding** — deliberately NOT introduced (§2(a)). If ever wanted, it must be admin-managed, default empty, and is safe ONLY because the paymaster allowlist remains the second gate.
4. **Defender backstop values are starting points, not load-tested claims** — cap = funded deposit, window = 3600 s, threshold = cap/window. Re-tune after load-test data (ARCHITECTURE.md §7 Q5). The monitor's `evaluateAndTrip()` cadence is an ops duty, not a contract guarantee.
5. **Pre-existing policies on any already-deployed registry are DENIED until allowlisted** — the runbook records the migration step; there is no deployed instance yet, so this is prospective only.

## 7. Verification status and blockers

- `forge build` — exit 0 (pre-existing `vm.warp` lint warnings only). One of my own `console.log` strings in ConfigureGasPass.s.sol used a non-ASCII em-dash/`§` (Solidity string literals must be ASCII) — fixed to ASCII in this pass.
- **Full regression (final run, ~16:21–16:28 UTC): `forge test --fuzz-runs 1000` — 599 passed, 2 failed, 2 skipped (603 total, 34 suites), ~421 s.** Baseline was 558/0/2 (32 suites); net +41 tests (my 10 + 1 registry + siblings' new tests). **The 2 failures are NOT mine — both are sibling-owned and were left for their owners:**
  1. `tests/gas/ReservationGas.t.sol::test_gas_reserveMarkValidatedReleaseSettle` — "reserve must stay cheap: 365409 >= 300000". Cause: the sibling LOW-4 fix adds a `_liveReservationCount[policyId][user] += 1` storage write in `reserve()` (`SponsorshipReservation.sol:552`); my changes never touch the reservation contract or `reserve()`.
  2. `tests/integration/EntryPointInclusion.t.sol::test_t4ext_streamCancelledBetweenSimulationAndInclusion` — `InsufficientDailySpend(1.17e15, 5e14)`. Cause: the sibling LOW-10 fix (`recordStreamDailySpend` from paymaster `postOp`, `:1887`) makes stream settlement consume the daily ledger; my changes never touch daily-spend accounting.
  An earlier full run (before my harness binding-guard fix) showed 12 failures; 10 of those were fixed since — 2 by my guard + the ReservationGas setUp allowlist, the rest by siblings (HIGH-1 floor test updates, LOW-10 test updates). The `test_validate_revertsWhenPolicyBoundToAnotherPaymaster` failure in that run is also resolved: a sibling adapted the test to raw registry calls (it passes in isolation and in the final full run).
- **ABI regeneration** — 4 generators run twice, `md5sum -c` OK ×4; new allowlist entries present in `sdk/src/abis.generated.ts` (error fragment), `sdk/src/inspection-abis.generated.ts` (4 entries), `app/src/abis.generated.ts` (4 entries). A FINAL regen is still needed on the quiesced tree (siblings are still editing contracts — the paymaster was last modified 16:23 UTC, after my regen).
- **SDK:** `npx tsc -p tsconfig.json --noEmit` exit 0; `npx vitest run` 142 passed (142) — one earlier vitest run showed 5 failures that did not reproduce on two consecutive re-runs (flaky/timeout under concurrent load; not related to my one-entry ERROR_MAP addition).
- **Dashboard:** `npm run typecheck` exit 0; `npm run build` exit 0 (pre-existing chunk-size warning only); `npm run test:rejections` 7/7; `npm run test:optimizer` 19/19.
- **TIMESTAMP scan:** `python3 scripts/erc7562_timestamp_scan.py` exit 0 — 35 occurrences, all classified, bytecode counts match; validation-path residue only the legacy-R1 line. My changes add no `block.timestamp`.
- **CAVEAT (concurrent shared tree):** sibling sergeants landed CRIT-1 / HIGH-1 / MED-1 / LOW fixes in the SAME working tree throughout this pass (files re-written minute by minute). The tree did NOT compile at every instant: the sibling MED-1 `addStake` edit referenced `MIN_STAKE_WEI` / `StakeBelowMinimum` before the constants landed; the sibling CRIT-1 `_reservationExpiry` signature change and LOW-4 reservation change produced transient `Stack too deep` / `Undeclared identifier` errors (one `forge build` failed on a mid-write read). None of those failures are in files I own, and I did not touch sibling code. All verification numbers above were measured AFTER the tree stabilized enough to build; if a sibling edits contracts again, the coordinator must re-run the full suite + ABI regen on the final quiesced tree.
- **STOP CONDITIONS:** none triggered. No budget enforcement was weakened; no reservation bypass; no broadcast/transaction risk (all local); no test was weakened to pass — the one replaced test (`test_createPolicy_sponsorMayCreateOwnPolicy`) asserted the vulnerable behaviour itself and is documented as an intended behaviour change. Two pre-existing tests were ADAPTED (not weakened) to the new required step: the harness helpers now allowlist (with a binding guard) and `ReservationGasTest.setUp` allowlists its second-paymaster policy — both are the documented deployment-flow step, not a weakening.

## 8. Stop-condition / honesty notes

- The `test_crit2_*` pass (10/10) and the full-suite numbers in §7 were measured on the shared tree at ~16:21–16:30 UTC, which also contained sibling changes (CRIT-1, HIGH-1, MED-1, LOW-4, LOW-10). My tests do not depend on sibling code paths except the shared `validatePaymasterUserOp`/`postOp` flow — the end-to-end tests passed WITH the sibling changes present, which is the stronger result. The 2 remaining full-suite failures are sibling-owned (LOW-4 reserve gas, LOW-10 daily spend) and are named in §7 with their causes.
- I did not commit anything (coordinator commits). I did not deploy, broadcast, or touch any private key. No audit report was modified.
