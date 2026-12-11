# S3 Report — GasPass Phase 8.5.78, Feature 5 + Verification

> **8.5.81 status update:** historical Phase 1 report. The live
> paymaster is 23,520 B (1,056 B margin); any 24,562 B / 14 B figure
> below was stale and is retired. Current status:
> `../SUBMISSION_README.md`.


**Sergeant S3.** Worktree `~/workspace/8578-feature-expansion/worktree`
(branch `phase-8578-feature-expansion`, base HEAD `91998ce`, no commits
made anywhere). Report dir `~/workspace/8578-feature-expansion/s3/`.
Main repo untouched; no live transactions; no deployment; no Simular Box
touch; no Nemotron/OpenRouter use; no submission. No production contract
was modified by this sergeant (test + script code only).

## 1. What was built

### Harness design

`tests/quota-proof/QuotaProofHarness.t.sol` extends the repo's
`GasPassHarness` with:

- **`QpSnapshot`** — a before/after state capture (userSpent,
  policySpent, remainingQuota, remainingBudget, remainingDailySpend,
  reservedForUser, reservedByPolicy, liveCount, EntryPoint deposit,
  settledSpent) plus `qpLogSnapshot` console output, so every scenario
  leaves a readable trace in the forge log.
- **`qpReserve` + policy builders** — tight (perUserCap 0.0015 ether),
  exact-boundary (all caps == one worst case), and mandatory
  (`requiresReservation`) policies; constants `QP_WORST = 1,170,000
  gwei`, `QP_COST = 0.00032 ether`, `QP_RESERVE_COST = 650,000 gwei`,
  `QP_SETTLED = 0.00097 ether` (mirroring `ReservationRace.t.sol`).
- **Gas metering** via `gasleft()` deltas (`QuotaProofGas.t.sol`).

`tests/quota-proof/QuotaProofScenarios.t.sol` (26 tests) implements all
16 scenarios; `QuotaProofAdversarial.t.sol` (13 tests) the attack
suite; `QuotaProofGas.t.sol` (13 tests) the benchmarks.
`scripts/QuotaProofSim.s.sol` deploys the full system on local Anvil
(one defender + paymaster per policy — the registry enforces one policy
per paymaster, F-U7-3) and prints `QP_ADDR` lines; the runner
`scripts/run_quota_proof_anvil.sh` executes the reserve-level scenarios
as real `cast send` transactions and records receipts, revert logs, and
before/after state in `s3/evidence/anvil/`.

Feature detection by env var (`GASPASS_QUOTA_ENGINE` /
`GASPASS_EIP712_AUTH`) was the original design while S1's contracts
were unlanded; it has been **removed** — scenarios 3/7/8/12 now deploy
S1's `QuotaEngine` / `ScopedAuthorization` directly and execute against
them.

### Environment fixes (durable, worth keeping)

- Forge is at `~/.foundry/bin/forge` (not on PATH); export it.
- The worktree's `lib/openzeppelin-contracts` submodule was unpopulated;
  copied from the main repo (read-only source) and deleted the nested
  `.git` files inside the copy, which broke `git status`.
- `forge test` died with solc SIGKILL (OOM) under parallel compile;
  `RAYON_NUM_THREADS=1` serializes solc. Full compile ~4–6 min;
  full suite ~15+ min on this cell.
- `forge script`'s dry-run simulation executes as its default sender,
  not the broadcaster: the deploy script must call
  `vm.startBroadcast(<owner pk>)` **and** the runner must pass
  `--sender <owner>` with the contract as `path:ContractName`.
  (Anvil account #0's key is `…bf4f2ff80`, not the `…bf4f3ff80` I first
  used — a one-digit typo that cost two debug rounds; verified against
  the `test … junk` mnemonic derivation.)

## 2. Scenario results (honest)

Forge quota-proof suite: **51 passed, 1 failed, 0 skipped (52 total)**
— `s3/logs/quota_proof_rerun.log`. Detail in
`QUOTA_PROOF_REPORT.md`.

| # | Scenario | Result |
|---|----------|--------|
| 1 | Normal sponsorship succeeds | PASS |
| 2 | User quota exceeded | PASS |
| 3 | Application quota exceeded | **PARTIAL** (engine logic PASS; live settlement feed FAIL — S1 defect, §4) |
| 4 | Global budget exhausted | PASS |
| 5 | Duplicate reservation | PASS |
| 6 | Concurrent reservation race | PASS |
| 7 | Replayed authorization | PASS |
| 8 | Expired authorization | PASS |
| 9 | Unauthorized contract (+ grant-registration probe) | PASS |
| 10 | Unauthorized function selector (+ grant-registration probe) | PASS |
| 11 | Cancellation and re-reservation | PASS |
| 12 | Revocation during authorization lifecycle | PASS |
| 13 | Policy isolation | PASS |
| 14 | Monitor downtime | PASS |
| 15 | PostOp failure and recovery | PASS |
| 16 | Maximum budget boundary | PASS |

Nothing is NOT RUN. Anvil real-transaction evidence exists for
scenarios 1, 2, 4, 5, 6, 11, 14, 16 (tx hashes + receipts + revert
logs in `s3/evidence/anvil/`); scenarios 3, 7, 8, 9, 10, 12, 13, 15
are forge-only (EIP-712 signing, engine internals, or mock-registry
failure injection have no Anvil equivalent in this runner).

## 3. Full battery results

**NOT RUN YET by S3.** The battery (full Foundry suite, fuzz,
invariant, adversarial, SDK vitest, gas report, deployment config
verification) runs only after S1 and S2 report implementation done and
the coordinator signals. S2's report landed 23:06 UTC; S1 was still
actively bisecting the stipend problem at 23:40 UTC (probe log
`s1/test_probe.log`), so the tree is still moving. Running the final
battery now would measure the wrong thing.

What S3 *has* measured independently:
- Quota-proof suite: 51/1/0 (see §2).
- S1's `test_sponsorBudget_enforcedEndToEnd` re-run on the current
  tree: **FAILS** (`engine consumed the settled cost: 0 !=
  970000000000000`, `s3/logs/s1_integration_check.log`) — the same
  defect as QP03 Part B.
- S1's own full run (23:36 UTC, cited not verified): 1,363 pass / 66
  fail (`s1/test_full_after.log`). The 66 include the known by-design
  pin/failure set (S2StreamLinkGap, StreamCheckpoint, Remediation
  stream tests) plus failures from S1's in-flight stipend work.
- 8.5.66 baseline for comparison: full suite 1,269/56/2, detector
  377/377, monitor 38/38, vitest 142/142, Python 198/0.

## 4. Gas numbers

Full table in `GAS_BENCHMARK_REPORT.md`. Headlines (per-op,
`gasleft()` deltas): full op (reserve + validate + postOp) 1,118,202;
reserve first write 354,810; validate 226,866; postOp with reservation
536,559; release 76,050; `releaseAll` (10 holds) 419,036; quota views
~12–16k. Anvil real-tx reserve: 344,514 gas. Feature 5 adds zero
production bytes; the paymaster is 1,056 B under the EIP-170 limit
live (23,520 B; corrected 8.5.81 — 24,562 B was stale).

## 5. Security considerations

1. **The QP03 live-feed defect is the headline finding** (§4 of the
   quota-proof report): the QuotaEngine settlement feed is dead on the
   live path. Enforcement via `check()` is correct in isolation, but
   it reads stale spend, so engine-level budgets do not bind end to
   end. Fail-open direction for quota enforcement; registry I1
   accounting unaffected; failure is loud (`DefenderReportFailed`).
   **Recommendation: do not ship Feature 1 as enforced until the feed
   is fixed or the engine is explicitly documented as advisory-only.**
   The fix space is S1's (stipend redesign vs. the CH-48 postOp bound),
   not S3's to implement.
2. **Reservation settle leg is independent of registry accounting
   (QP15):** on a `recordSpend` failure the reservation still settles
   and the hold is freed; only the registry accounting is lost, visible
   solely via `SpendRecordFailed`. The monitor MUST reconcile that
   event, or quota ledgers silently lag.
3. **The `settled` idempotency mark is not set on the record-failure
   path (QP15, new):** a postOp retry re-enters. Measured safe — the
   retry moves the funding ledger by exactly 0 — but the mark's
   coupling to the successful-record branch (rather than to the settle)
   is a latent footgun if the ledger logic ever changes.
4. **Hour-epoch lag (QP14b, pre-existing R6 residue):** an expired
   reservation still counts in the aggregates until the stored hour
   epoch rolls over; admission stays closed only via the `validUntil`
   clamp. The monitor must call `rolloverHour()` (and the engine's
   `rolloverDay/Week/Month`) or holds linger.
5. **Grants can only narrow, never widen (QP09b/QP10b):** registration
   rejects out-of-allowlist target/selector, and a policy with empty
   allowlists can never receive a grant (deny-by-default preserved).
6. **Grant spend is shared, not per-grant (S1 spec §6):**
   registry-authorized spend depletes a grant's `maxCost` headroom.
   Conservative and exact, but sponsors must understand that a grant
   does not create a separate allowance.
7. **Concurrent bound (S1 spec §7):** on opt-in policies, N concurrent
   unreserved validations can each pass; overspend bounded by
   (N−1) × `maxSpendPerOp`. Exact only with mandatory reservations.
8. **No test was weakened or deleted** to obtain a pass. Two of my own
   early test-design errors (QP03 probe daily limit, QP15 settle-leg
   assumption) were fixed by correcting my expectations with measured
   evidence, and are recorded in the quota-proof report.

## 6. Remaining limitations

- The full battery awaits the coordinator's signal (see §3).
- The Anvil runner covers reserve-level scenarios only; full UserOp
  flow on Anvil (validate + postOp via a real bundler/EntryPoint) is
  not built — the forge harness covers that path with the mock
  EntryPoint.
- Fuzz runs are 256 runs each (cell memory); S1's invariant suites
  were not re-run by S3.
- The QP03 live-feed defect is S1's open problem; S3's suite pins it
  with a failing test (`test_QP03_applicationQuotaExceeded`, Part B)
  that should turn green when S1 fixes the feed — it must not be
  deleted or weakened.
- S1's spec §9 (raised stipends) contradicts the code as it stands
  (8.5.76 stipends kept); the spec needs a correction pass by S1.
- Deployment configuration verification (Unit/Singleton live state vs
  the phase's changes) is part of the final battery, not yet done.

## 7. Agent-scoped sponsorship — evaluation only (not implemented)

**Question:** per-agent budget, allowed contracts/selectors, max
cost/op, expiry, revocation, quota isolation — can it be built without
destabilizing the system, and would it materially improve the submission?

**Mapping onto what now exists (S1's Feature 3):** an "agent" is a
distinct `user` (agent EOA / smart account), and every requested
property already has a mechanism:

| Requirement | Mechanism (landed) |
|---|---|
| Per-agent budget | per-user cap + grant `maxCost` (enforced via `getRemainingQuota` min) |
| Allowed contracts/selectors | grant target/selector, subset of policy allowlists, enforced at registration + paymaster check 6 |
| Max cost/op | grant `maxCost ≤ policy maxSpendPerTx` |
| Expiry | grant expiry via `validUntil` clamp (AA32 at inclusion) |
| Revocation | sponsor/admin `revokeGrant` (immediate) + policy pause/revoke kills via registry |
| Quota isolation | per-user ledgers (spend under agent A never moves agent B's remaining — proven in QP13 and QP03); plus QuotaEngine per-app/per-sponsor isolation |

**Can it be built without destabilizing?** Yes — the proof is that
S1's design adds **zero paymaster/lib bytes**; the grant is an
additional authorization source consulted by the registry, and the
existing checks enforce everything. The residual risks are bounded:
(1) grant registration is a separate tx before the op (sign → register
→ submit); (2) grant-spend attribution is by derivation, not a
per-grant counter (registry-authorized spend also depletes grant
headroom — conservative, but sponsors must understand it); (3) one
active grant per (policyId, user) — concurrent scopes need
re-registration with a fresh nonce; (4) expiry is wall-clock + AA32
clamp, so an op submitted near expiry can fail at inclusion (same as
existing authorization expiry); (5) **the QP03 feed defect applies
here too** — if an agent's spend is meant to be tracked in the engine,
the settlement feed must work first.

**Would it materially improve the submission?** Yes,
moderately-strongly. It is the standard session-key / scoped-sponsorship
story and directly answers "what stops a compromised agent from draining
the sponsor" (maxCost + scope + expiry + revocation + per-agent budget).
It is additive, not load-bearing for the core paymaster — the submission
stands without it, but the story is materially stronger with it. The
cheapest high-value next step is documentation + an SDK helper that
wraps sign → register → submit for an agent key; no contract changes
are needed beyond what S1 already landed.

## 8. Files delivered

- Suite: `tests/quota-proof/` (4 files, 52 tests),
  `scripts/QuotaProofSim.s.sol`, `scripts/run_quota_proof_anvil.sh`
- Reports (canonical, this dir): `reports/QUOTA_PROOF_REPORT.md`,
  `reports/ADVERSARIAL_TEST_REPORT.md`,
  `reports/GAS_BENCHMARK_REPORT.md`, `reports/S3_Report.md`
  (symlinked from `s3/`)
- Logs: `s3/logs/baseline_full_suite.log`,
  `s3/logs/quota_proof_rerun.log`, `s3/logs/quota_proof_qp15.log`,
  `s3/logs/qp03_diagnose.log`, `s3/logs/s1_integration_check.log`,
  `s3/logs/anvil_sim.log`, `s3/logs/quota_proof_build.log`
- Evidence: `s3/evidence/anvil/` (addresses, receipts, revert logs)
