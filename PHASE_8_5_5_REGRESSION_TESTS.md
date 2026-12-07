# Phase 8.5.5 — Regression Test Results

**Phase:** 8.5.5, coordinator synthesis.
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e6c549d`.
**Mode:** Remediation + reproducible testing ONLY. No repo file modified. All 8.5.5 harnesses are disposable copies in `/tmp` — the repo's `tests/` directory was NOT modified. No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**Foundry:** 1.10.1 at `~/.foundry/bin/` (not on PATH; `export PATH="$HOME/.foundry/bin:$PATH"`).

## Reading key

- **RUN** — executed in this phase, in a disposable harness, with the command and result below. The coordinator independently re-ran all three sergeant harnesses and reproduced the sergeants' results exactly.
- **SPECIFIED** — a test plan exists; the test was NOT built or run in this phase. A specification is NOT a result.
- **REPORTED** — a result from a prior phase, cited here, not re-executed in this phase. Stated as such; not presented as 8.5.5 evidence.
- Pass counts are reported as observed (tests passed / failed). Full per-test names and assertions are in the sergeant drafts cited per section; verbatim forge output is not reproduced here because the harnesses live in ephemeral `/tmp` paths and the durable record is the draft + this file.

## 1. Tests RUN in this phase

### 1.1 Sergeant 1 — O-E1 harness (`/tmp/855-oe1/`)

**Command:** `cd /tmp/855-oe1 && forge test -vv` (Foundry 1.10.1, disposable copy of the repo + the actual canonical EntryPoint v0.7.0 fixture; no repo `tests/` modification).

**Result: 13 passed, 0 failed** (coordinator re-ran: same).

| # | Test | What it asserts | Result |
|---|---|---|---|
| 1 | Successful `postOp` (control) | A normal op settles; `SpendSettled` emitted; deposit charged == actual gas cost | PASS |
| 2 | Deliberately reverting `postOp` (stream cancel, op1 cancels, op2 `postOp` reverts `StreamDebitFailed`) | Deposit charged == actualGasCost; zero `SpendSettled`; `PostOpRevertReason` emitted; execution rolled back | PASS |
| 3 | Same trigger, base-covered variant | Same assertions as 2 with prefund covering the base cost; deposit charged 406,679 gwei | PASS |
| 4 | `postOp` called exactly once (no retry) | `postOp` invocation count == 1 after a reverting `postOp` | PASS |
| 5 | `PostOpReverted` is an error, `PostOpRevertReason` is the event | Error/event identity from the canonical EntryPoint source + observed emission | PASS |
| 6 | Out-of-gas / bounded-gas failure where reproducible | `pmPostOpGasLimit` ≥ 650k vs max `postOp` try 431k — INNER_REVERT_LOW_PREFUND unreachable | PASS (unreachability demonstrated) |
| 7 | Same-bundle multiple UserOperations | Bundle with a reverting op: validation of the later op aborts the bundle; prefunds refunded | PASS |
| 8 | Repeated failing operations | Repeated reverting ops each charge exactly their actual gas cost; no accumulation beyond per-op charges | PASS |
| 9 | Attacker-controlled call ordering | Ordering does not change the per-op charge or the revert outcome | PASS |
| 10 | B-DRAIN v2 §9b redesign engages (disposable prototype) | Stateless validation-time gap check engages on the trigger | PASS (proves the redesign, not the delivered design) |
| 11 | B-DRAIN v2 §9b redesign, second variant | Same as 10 under a different trigger ordering | PASS (proves the redesign, not the delivered design) |
| 12 | Halt persistence check (delivered B-DRAIN v2) | State written in `postOp` does not survive the revert boundary | PASS (demonstrates the limitation — S1-N2) |
| 13 | Halt recovery check | No recovery path exists for the delivered mechanism (nothing to recover) | PASS (demonstrates the limitation) |

**What these tests do NOT prove:** that B-DRAIN v2 as delivered protects anything (tests 12–13 demonstrate the opposite — the halt cannot be written). Tests 10–11 prove only the §9b *redesign* engages in a disposable prototype.

### 1.2 Sergeant 2 — U-7 harness (`/tmp/u7-harness/`)

**Command:** `cd /tmp/u7-harness && forge test -vv` (Foundry 1.10.1, disposable copy).

**Result: 10 passed, 0 failed** (coordinator re-ran: same).

| # | Test | What it asserts | Result |
|---|---|---|---|
| 1 | Deposit increase enumeration (control) | Every deposit-increase path in the transition table is exercised | PASS |
| 2 | `depositTo` direct inflow | Permissionless `depositTo` lands in the paymaster's EntryPoint deposit with no paymaster-side record | PASS |
| 3 | Paymaster-mediated deposit | `depositToEntryPoint` forwards native balance to the EntryPoint | PASS |
| 4 | Withdrawal paths | `withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative` move value as specified | PASS |
| 5 | Direct deposit inflates GATE-HOT allowance | Allowance 9.95937 → 10.95937 ether after a 1-ether direct deposit; attributable float −0.95937 | PASS (demonstrates the violation) |
| 6 | Dust-splitting evades per-event rule | 25 × 0.0004 ether deposits evade a per-event threshold | PASS (demonstrates the evasion) |
| 7 | "Masker cannot recover X" is false | Arbitrary `to` in `withdrawFromEntryPoint` recovers the masked amount | PASS (refutes the claim) |
| 8 | Shared deposit double-counts | `F_p + F_q = 20 ether` vs 10 real | PASS (demonstrates the violation) |
| 9 | Masking interleave bound | Gross masking ≤ 59,088,361,804,104,706 wei ≈ 0.0591 ether under interleaving | PASS (proves the §7.3 bound) |
| 10 | Forced native transfer | Plain transfer to the paymaster's `receive()` increases its native balance with no attribution | PASS |

**What these tests do NOT prove:** closure. Tests 5–8 are *falsification* tests — they pass by demonstrating the violation. The enforceable treatment (§7) is specified, not built, so no test of it exists.

### 1.3 Sergeant 3 — B2-9 harness (`/tmp/855-s3-work/repo/tests/integration/S3_B29_Empirical.t.sol`, 422 lines, disposable copy)

**Command:** `cd /tmp/855-s3-work/repo && forge test --match-contract S3B29EmpiricalTest -vv`

**Result: 9 passed, 0 failed** (coordinator re-ran: same).

| # | Test | What it asserts | Result |
|---|---|---|---|
| 1 | `test_s3_b2_globalCap_pSpendBlocksQ` (CH-1) | p spends 1 ether; q (spent 0) validation reverts `GlobalCapExceeded` | PASS (demonstrates CH-1 cross-policy freeze) |
| 2 | `test_s3_b2_rollover_restoresBothPolicies` (CH-2) | One permissionless `rollover()` restores p AND q simultaneously | PASS (demonstrates CH-2 simultaneity) |
| 3 | `test_s3_b2_sharedDeposit_pSpendsQsFunds` (N1) | p's op spends from the single shared deposit; q's funding is consumed | PASS (demonstrates N1 drain) |
| 4 | `test_s3_b2_sharedDefender_pTripHaltsQ` (N2) | p's spend trips the shared breaker; q's validation reverts | PASS (demonstrates N2 correlated halt) |
| 5 | `test_s3_b2_sharedReserver_markFailedKillsQ` (N3) | One reserver key `markFailed`s q's reservations | PASS (demonstrates N3) |
| 6 | `test_s3_b2_entitlementTokenSwap` (N5) | `setEntitlementToken` changes the gate for every token-gated policy at once | PASS (demonstrates N5) |
| 7 | `test_s3_b2_nftPauseBlocksAll` (N6) | `pause()` blocks mints + transfers for all tokenIds | PASS (demonstrates N6) |
| 8 | `test_s3_b2_directDepositToUnattributed` (N15) | Permissionless `depositTo` lands, unattributed, spendable | PASS (demonstrates N15) |
| 9 | `test_s3_b2_postOpSwallowDivergence` (N8) | A failed `recordSpend` inside `postOp` is swallowed; the global total understates spend | PASS (demonstrates the N8 interaction; trigger is a paymaster re-point while funded) |

**Controls re-run (existing repo tests, disposable copy):**

**Command:** `forge test --match-test "test_t4ext_streamCancelled(PostOpRevertsDirectly|SettlesBaseOnly)|test_t4_handleOpsExecutesOpWithinValidUntil|test_t4ext_streamCancelledBetweenSimulationAndInclusion"`

**Result: 4 passed, 0 failed.**

### 1.4 Re-audit probe re-run (O-E1 trigger class)

**Harness (durable):** `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol` (copied from ephemeral `/tmp/s854-reaudit/` by the re-audit; the only 8.5.5-adjacent harness preserved outside `/tmp`).

**Result: 2 passed, 0 failed** (Sergeant 1 re-ran it this phase; coordinator confirmed). Mid-flight stream cancellation → op2 `postOp` reverts `StreamDebitFailed`, deposit charged 418,674 wei == actualGasCost, zero `SpendSettled`, `PostOpRevertReason` emitted. Owner-gated (stream owner = deployer/admin EOA, cannot submit UserOps) — the reachability boundary is part of the result, not a footnote.

## 2. Tests NOT re-run in this phase (REPORTED, not 8.5.5 evidence)

| Suite | Last result | Why not re-run |
|---|---|---|
| 19B gas measurement (11 tests) | **11/11 PASS**, values exact — independently re-executed by re-audit S1 (REAUDIT §5) | The 8.5.5 harnesses are disposable copies focused on the three gaps; the 19B harness backup is at `~/workspace/853b-measure-backup/G8Test19B.t.sol`. Not re-executed here; cited as reported. No measurement is fabricated. |
| Full repo suite (`forge test`, 601 tests at 8.5.1) | 601/0 at commit `7305845` | No repo file was modified in 8.5.5, so no regression run is meaningful; the suite is unchanged. |
| SDK vitest (142 tests at 8.5.1) | 142/142 | Same — untouched. |
| Penalty-identity gap G (7 variants) | Closes exactly 0 on all 7 variants (8.5.4) | Cited as reported; the identity is arithmetic over measured values, not re-measured here. |

## 3. Regression / adversarial test plan for ALL THREE gaps (SPECIFIED)

This is the plan the task requires. Items marked RUN are covered in §1. Items marked SPECIFIED have a written plan and no test.

### 3.1 O-E1 — real EntryPoint `handleOps` integration

| # | Test | Status | Note |
|---|---|---|---|
| R-OE1-1 | Successful `postOp` (control) | RUN (S1-1) | — |
| R-OE1-2 | Deliberately reverting `postOp` (stream cancel) | RUN (S1-2/3, probe 2/2) | Owner-gated trigger class. |
| R-OE1-3 | Out-of-gas / bounded-gas failure | RUN (S1-6) | INNER_REVERT_LOW_PREFUND unreachable. |
| R-OE1-4 | Same-bundle multiple UserOperations | RUN (S1-7) | — |
| R-OE1-5 | Repeated failing operations | RUN (S1-8) | — |
| R-OE1-6 | Attacker-controlled call ordering | RUN (S1-9) | — |
| R-OE1-7 | Halt persistence after revert | RUN (S1-12) | Demonstrates the limitation. |
| R-OE1-8 | Halt recovery | RUN (S1-13) | Demonstrates the limitation. |
| R-OE1-9 | A1-reachable trigger hunt (classes T-12–T-15) | RUN (S1, all dead ends) | Further classes remain unhunted; the hunt is not exhaustive. |
| R-OE1-10 | B-DRAIN v2 §9b redesign engages in the real EntryPoint path | RUN (S1-10/11, disposable prototype) | Proves the redesign, not the delivered design. |
| R-OE1-11 | B-DRAIN v2 as delivered engages after a real trigger | SPECIFIED | **Cannot run** — no B code exists. This is the missing test that would close O-E1. |

### 3.2 U-7 — funding / withdrawal transitions

| # | Test | Status | Note |
|---|---|---|---|
| R-U7-1 | Every deposit-increase path exercised | RUN (S2-1/2/3) | — |
| R-U7-2 | Direct `depositTo` accounting | RUN (S2-2) | Demonstrates unattributed inflow. |
| R-U7-3 | Forced native transfer to the paymaster | RUN (S2-10) | Demonstrates unattributed inflow. |
| R-U7-4 | Every withdrawal / stake transition | RUN (S2-4) | — |
| R-U7-5 | Direct deposit inflates GATE-HOT allowance | RUN (S2-5) | Falsification — passes by demonstrating the violation. |
| R-U7-6 | Dust-splitting evasion | RUN (S2-6) | Falsification. |
| R-U7-7 | Masker recovery via arbitrary `to` | RUN (S2-7) | Falsification. |
| R-U7-8 | Shared-deposit double-count | RUN (S2-8) | Falsification. |
| R-U7-9 | Masking interleave bound | RUN (S2-9) | Proves the §7.3 bound. |
| F-U7-1 | Falsification: direct deposit + rebaseline inflates `C_p` | SPECIFIED | U7_CLOSURE.md §8. |
| F-U7-2 | Falsification: sub-threshold masking below any per-event rule | SPECIFIED | U7_CLOSURE.md §8. |
| F-U7-3 | Falsification: reconcile blocked forever via chained self-reservations | SPECIFIED | U7_CLOSURE.md §8. |
| F-U7-4 | Falsification: bundler-beneficiary recovery of masked funds | SPECIFIED | U7_CLOSURE.md §8. |
| F-U7-5 | Falsification: two-sided validation check rejects an over-claim | SPECIFIED | Tests the §7 treatment; cannot run until it is built. |
| F-U7-6 | Falsification: ledger-based `min` withdrawal gate binds | SPECIFIED | Tests the §7 treatment. |
| F-U7-7 | Falsification: 1:1 topology prevents cross-policy double-count | SPECIFIED | Tests the §7 treatment; needs the deployment procedure. |

### 3.3 B2-9 — cross-policy value flow, shared operator, shared stake

| # | Test | Status | Note |
|---|---|---|---|
| R-B29-1 | CH-1 global-cap cross-policy freeze | RUN (S3-1) | Demonstrates the channel. |
| R-B29-2 | CH-2 rollover simultaneity | RUN (S3-2) | Demonstrates the channel. |
| R-B29-3 | N1 shared-deposit drain | RUN (S3-3) | Demonstrates the channel. |
| R-B29-4 | N2 shared-breaker correlated halt | RUN (S3-4) | Demonstrates the channel. |
| R-B29-5 | N3 shared-reserver kill | RUN (S3-5) | Demonstrates the channel. |
| R-B29-6 | N5 entitlement-token swap | RUN (S3-6) | Demonstrates the channel. |
| R-B29-7 | N6 NFT global pause | RUN (S3-7) | Demonstrates the channel. |
| R-B29-8 | N15 direct-deposit inflow | RUN (S3-8) | Demonstrates the channel. |
| R-B29-9 | N8 `postOp` swallow → global-total divergence | RUN (S3-9) | Trigger: paymaster re-point while funded. |
| T-N10 | `withdrawStake` reentrancy (settles whether the missing `nonReentrant` is exploitable) | SPECIFIED | Cheapest next run; runnable against shipped code now. Needs a live EntryPoint fixture with a reentrant receiver. |
| T-N5b | `setTokenPolicy` is a no-op on-chain (proves CH-3 vacuous by execution, not just grep) | SPECIFIED | Runnable against shipped code now. |
| T-N1 | Per-policy deployment test (deploys two full Option B units, proves N1/N2 closures by execution) | SPECIFIED | Blocked on the deployment procedure, which does not exist. |
| R-B29-10 | Shared-operator adversarial test (operator pauses/cancels/re-points while funded) | SPECIFIED | A5 is excluded from the isolation claim; the test would demonstrate the *extent*, not refute the claim. Valuable for the custody analysis (§6.1 pause-drain). |
| R-B29-11 | Shared-stake adversarial test (stake moves vs `F_p` accounting) | SPECIFIED | Money isolation is PROVEN by keying; the test would cover liveness (unlock delay stranding). |
| R-B29-12 | Invariant + fuzz tests for the accounting properties (`F_p ≥ 0`, `F_p − R_p ≥ H_p`, cross-policy consistency) | SPECIFIED | Cannot run — no `F_p` ledger exists in shipped code. The properties are design obligations, not code properties. |

### 3.4 Gas measurement program (SPECIFIED, not run)

14B–22B on the shipping binary (O-E2), 15B/16B (`CALL_OVERHEAD`/`EP_OVERHEAD` on the B unit), 21B (heartbeat-mirror measurement). Re-audit closer 11. The 19B backup is at `~/workspace/853b-measure-backup/G8Test19B.t.sol`; rebuild from it if needed. **Do NOT fabricate missing measurements.**

## 4. What was actually run vs specified (summary)

| Category | Run | Specified (not run) |
|---|---|---|
| O-E1 | 13 (S1) + 2 (re-audit probe re-run) | R-OE1-11 (the closing test — cannot run, no B code) |
| U-7 | 10 (S2) | F-U7-1–F-U7-7 (7 falsification tests) |
| B2-9 | 9 (S3) + 4 controls | T-N10, T-N5b, T-N1, R-B29-10/11/12 |
| Gas | 0 in this phase (19B cited as reported) | 14B–22B, 15B/16B, 21B |
| **Total** | **38 test executions** (13+10+9+4+2) | **17 specified tests** |

## 5. Honest limitations of the runs in this phase

1. **Disposable harnesses.** All 8.5.5 tests run in `/tmp` copies, not in the repo. They are reproducible from the sergeant drafts (which record the harness layout), but the harnesses themselves are ephemeral and will not survive a `/tmp` clear — except the re-audit probe, which is preserved durably at `~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol`.
2. **No test closes a gap.** The tests that "pass" in the O-E1 and U-7 harnesses are in several cases falsification tests: they pass by demonstrating a violation (S2-5/6/7/8, S3-1–9). A passing test is NOT an integration proof, and a falsification test passing is evidence *against* the design.
3. **The closing tests cannot run.** R-OE1-11 needs B-DRAIN v2 code that does not exist. F-U7-5/6/7 need the §7 treatment built. T-N1 needs a deployment procedure that does not exist. R-B29-12 needs an `F_p` ledger that does not exist.
4. **19B not re-run.** The gas reproduction is cited from the re-audit (S1, 11/11 PASS), not re-executed in 8.5.5.
5. **N10 exploitability undecided.** The missing `nonReentrant` on `withdrawStake` is proven; whether it is exploitable needs T-N10 against a live EntryPoint fixture.
