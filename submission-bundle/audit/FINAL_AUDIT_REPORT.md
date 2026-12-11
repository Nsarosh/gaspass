# Final Audit Report — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

> **8.5.81 status update (2026-12-11):** this deliverable records
> the audit-time state and is preserved as history. Since the audit:
> MED-1 was **resolved by owner decision** (B-1:1 bound accepted,
> ~14:12 Dhaka) and the QuotaEngine fully-configured deadlock was
> **resolved as advisory-only** documented limitation (~14:16);
> QE-1/QE-5/QE-14/QE-16/SA-5 and the 24 UI fixes are applied and
> committed locally; app battery 235/235, WCAG 2.2 AA PASS;
> `proofEvidence` size corrected to 23,520 B; ship gates
> re-evaluated 5 PASS / 3 PARTIAL / 0 OPEN; detector Python tests
> re-run in 8.5.81 (377 detector + 38 monitor, all passing;
> adversarial suite 80/85 with 5 expected-fail findings remaining).
> R-23 remains OPEN and disclosed. Current status:
> `SUBMISSION_README.md` / `SUBMISSION_READINESS.md`. Any
> MED-1/QuotaEngine improvement evaluated in 8.5.81 is pending
> coordinator final integration and is not claimed here.


**Date:** 2026-12-11 (Asia/Dhaka) · **Worktree:** `~/workspace/8577-nemotron-audit/worktree`
**Branch:** `phase-8577-nemotron-audit` · **Base commit:** `314d7b4`
(Phase 8.5.79 UI/UX tip, which includes Phase 1 feature expansion, 8.5.78)
**Scope:** contracts + Phase 1 expansion + UI/UX, including UI/UX bug fixing
and testing and checking the new expansion.
**Auditors:** S1 (contracts/security), S2 (UI/UX), S3 (integration, regression,
gas, deliverables). Coordinator review pending.

> **STATUS — PROVISIONAL.** S1's full report has been received and
> incorporated. The settled-tree full-suite re-run is COMPLETE:
> 1,437/56/2 (1,495), failing set identical to baseline (§4). S2 stopped
> execution on a fresh execution-risk notice (fixes specified, not applied).
> S3's Nemotron access failed (see §1.3). Nothing in this report authorises
> submission, deployment, or spending.

## 1. Method and engines

### 1.1 What was audited

- All production contracts (`contracts/*.sol`, 13,000 lines), with focus on
  the Phase 1 additions: `QuotaEngine.sol` (1,336 lines),
  `ScopedAuthorization.sol` (365 lines), and their integration points
  (defender `checkQuota` consult, registry `recordSpend` forward, lib
  stipend constants).
- The full Foundry suite (1,488 baseline tests; 1,495 with S1's 7 new
  tests), fuzz/invariant suites, quota-proof suite (53), SDK vitest (155),
  app node tests (232), typecheck, build.
- The live Atlantic deployment (read-only): singleton + unit paymasters,
  registry, defender, reservation, NFT, wallet A.
- The frontend (16 brief sections, 8.5.79) — by S2, code-read + screenshot
  review + WCAG recomputation.
- Gas benchmarks and contract sizes, reproduced from the worktree.

### 1.2 Nemotron

- **Model:** `nvidia/nemotron-3-ultra-550b-a55b` via OpenRouter
  (the bare `nvidia/nemotron-3-ultra` ID is invalid, HTTP 400).
- **S1: PARTIALLY AVAILABLE** — the key was retrieved transiently; the
  account is free-tier (`is_free_tier: true`, ~$0.04 used); full-file calls
  fail HTTP 402 `in_flight_budget_exhausted`; **3 small chunked calls
  succeeded** (~$0.006–0.007 each) on QuotaEngine accounting,
  ScopedAuthorization, and paymaster postOp. **Two Nemotron findings were
  REFUTED by S1** (nonce-burn-on-revert; `grantMaxCost` underflow) — the
  reason independent verification is mandatory. Raw outputs:
  `s1/logs/nemotron_qe_acct.md`, `nemotron_scoped.md`, `nemotron_postop.md`.
- **S2: SUCCEEDED** — 2 calls, ~$0.0085, all claims independently verified
  (6 of 10 additional claims held, 4 rejected; severity corrected down in
  3 cases). Log: `s2/nemotron-log.md`.
- **S3: UNAVAILABLE** — the OpenRouter API probe returned only
  `IncompleteRead` and the call triggered a system execution-risk notice;
  per the task instruction that step was stopped with no retry or workaround.
  S3's audit reasoning is agent reasoning, verified against code and tests.
  The key was retrieved transiently from the main chat (seq 66889) and never
  written anywhere.
- **Phase-level verdict: Nemotron was partially usable, not a full audit
  engine.** Further Nemotron coverage would need chunked prompts (S1's
  method) or a funded key (user top-up — not requested).

### 1.3 Execution-risk notices (honest record)

- **06:50 Dhaka (pre-phase):** worktree content flagged; user asked in plain
  words and approved resumption at ~11:30 Dhaka ("হ্যাঁ, Nemotron audit চালাও").
- **S2 (this phase):** notice re-appeared on a worktree directory listing.
  S2 stopped ALL execution (no fixes applied, no tests re-run) and asks the
  coordinator whether a fresh user decision is needed.
- **S3 (this phase):** notice appeared on the OpenRouter API-call result
  (not on worktree content). S3 stopped only that step and continued the
  battery under the resumed-phase approval.
- **Coordinator decision required:** which reading governs, and whether
  S3's executed test evidence stands. If S2's reading is adopted, §§3–4
  executed results are provisional pending a fresh user approval; the
  read-only and code-reading evidence stands either way.

## 2. Headline verdict

- **No critical vulnerabilities found. No high-severity vulnerabilities
  found in the audited code as it stands.**
- **One new Medium finding (QE-1, QuotaEngine cap-toggle desync) —
  FOUND BY S1 AND FIXED IN THE WORKTREE** (uncommitted). Fix verified by
  S3's targeted re-run: 6/6 repro tests pass, invariants pass, quota-proof
  53/53 passes on the fixed engine. S1 also fixed QE-5 (sponsor-handover
  governance), QE-14 (`consumeReservation` over-settle guard), QE-16 (dead
  admin role removed), and SA-5 (GrantReplaced event).
- **8.5.1-MED-1 is DISPUTED, not settled:** S1 claims FIXED-as-capping, but
  S3 verified the cited decision-doc sentence belongs to the deleted
  NOT-feasible branch. The substantive position: B-1:1 per-policy deployment
  (live) bounds a compromised sponsor to its own policy's deposit, with
  R-23 still open. Owner/coordinator decision required on whether that
  closes the user's order.
- **One pre-existing submission blocker remains OPEN:** the fully-configured
  QuotaEngine feed deadlock (owner gas-budget decision).
- **One measurement correction:** the live paymaster is **23,520 B, not
  24,562 B** — the EIP-170 margin is 1,056 B, not 14 B. Deployed bytecode
  verified to match the 314d7b4-tree build modulo immutables, library
  linking, and metadata.
- **Test baselines reproduced exactly:** Foundry 1,430/56/2 (S1's clean run);
  settled post-fix run **1,437/56/2 (1,495)** — all 7 new tests pass, failing
  set identical to baseline; SDK vitest 155/155; app node tests 232/232;
  typecheck 0; build 0. Gas benchmarks reproduced exactly (full op 1,118,202).
- **Deployment verified live:** singleton + unit both `isLive() = true`;
  deposits exactly 5 ether − 644,597 gwei and 2 ether − 677,057 gwei;
  wallet A 0.024613113963075105 PHRS, nonce 46 — unchanged since 8.5.76.

## 3. Findings register

| ID | Severity | Title | Status |
|---|---|---|---|
| QE-1 (QE-1A/B/C, QE-14, QE-5) | Medium | QuotaEngine cap-toggle desyncs committed counters; reservations can brick (panic) | **FIXED in worktree (uncommitted); verified 6/6 + invariants + 53/53** |
| QE-16 | Low | Dead `ENGINE_ADMIN_ROLE` declared + granted but never checked | **FIXED in worktree (uncommitted)** |
| SA-5 | Low | `GrantReplaced` event omitted old grant's nonce/expiry | **FIXED in worktree (uncommitted)** |
| 8.5.1-MED-1 | Medium (gate item) | No per-policy escrow; a compromised allowlisted sponsor can drain a policy's deposit (defender caps default OFF); B-1:1 bounds blast radius to one policy | **DISPUTED — S1 claims FIXED-as-capping; S3 finds the citation inverted; owner/coordinator decision required** |
| QuotaEngine deadlock | Medium (blocker) | Fully-configured engine never fed / never passes validation (consume 244,067 > 150k stipend; check 107,767 > 60k stipend, S1 re-measured post-fix) | **OPEN — owner gas-budget decision; pinned by test** |
| D-6 ADDON_GAS | Info | ADDON_GAS 90,600 provisional, NOT PROVEN; funding-gate sizing depends on it | **OPEN (pre-existing)** |
| D-5 timelock | Medium | No timelock deployed; deployer roles not renounced; minDelay unset | **OPEN (pre-existing, owner decision)** |
| Runbook `-g 250` gap | Low | The op1 AA95 fix (`forge -g 250`) is procedural and appears in NO repo script or runbook | **OPEN — doc fix recommended** |
| PAYMASTER-SIZE | Info (correction) | Live paymaster 23,520 B, not 24,562 B; margin 1,056 B, not 14 B | **CORRECTED by measurement; records must be updated** |
| PROOF-SIZE-DRIFT | Low | `proofEvidence.test.ts` asserts the stale 24,562 B figure and passes | **OPEN — test must be corrected** |
| REG-COMMENT-DRIFT | Low | Registry comment cites a "250k registry stipend"; the lib constant is 400k | **OPEN — comment fix** |
| K1–K4 (UI) | Low | Network-diagram crowding; SpendBars/CountBars distortion; 964 kB chunk; no skip link | **CONFIRMED, fix specified, NOT applied** |
| N1–N8 (UI) | Medium | Wrong I1 residue attribution; keyboard-only rows; empty-as-error; PROTECTED overclaim; negative caps; dialog focus; demo isLive; op1 labelling | **CONFIRMED, fix specified, NOT applied** |
| N9–N20 (UI) | Low | Hardcoded literals; stale copy; stale-data window; dead code; etc. | **CONFIRMED, fix specified, NOT applied** |
| R-23 | High (known) | Cancel/revoke halves mechanism-safe only; cumulative loss unbounded | **OPEN (pre-existing)** |
| D-9 | Medium (known) | 0.0406286 ether residual per unit, no rescue/rollback | **ACCEPTED (pre-existing, owner)** |
| B2 | Open | Production provenance not established (P1 owner pick; P3/P4 manifest) | **OPEN (pre-existing)** |
| D-1/D-2 | Open | Adoption decisions (0/7 adoptable as recorded) | **OPEN (pre-existing)** |

S1's further findings are incorporated above (QE-5, QE-14, QE-16, SA-5,
Nemotron refutations N-SA-2/N-SA-4, D1–D10 table — see SECURITY_REPORT.md).

## 4. Verification summary (actual results)

| Battery | Command | Result | Baseline | Verdict |
|---|---|---|---|---|
| Foundry full suite (S1, clean pre-edit tree) | `forge test --no-match-test "NetworkSafetyGateRpc"` | **1,430 / 56 / 2** (1,488) | 1,430/56/2 | ✓ REPRODUCED EXACTLY |
| Foundry full suite (S3, tree incl. S1's in-progress fix) | `RAYON_NUM_THREADS=1 forge test` | 1,432 / 58 / 2 (1,492) | — | Explained: +4 S1 repro tests (2 pass, 2 fail on transient intermediate state) |
| Foundry full suite (S3, settled tree incl. S1's fixes) | `RAYON_NUM_THREADS=1 forge test` | **1,437 / 56 / 2 (1,495), 102 suites, 181.60 s** — all 7 new tests pass (1,430 + 7); failing set mechanically diffed against S1's clean-baseline log: **identical, 56/56** | 1,430/56/2 | ✓ POST-FIX BASELINE |
| QE-1 repro suite (settled tree) | `forge test --match-path tests/regression/S1Phase8577QuotaEngine.t.sol -vv` | **6 / 0 / 0** | — | ✓ FIX VERIFIED |
| QuotaEngine invariants | `forge test --match-path tests/invariants/QuotaEngineInvariants.t.sol` | **1 test, 4 invariants PASS** | — | ✓ PASS |
| Quota-proof | `forge test --match-path "tests/quota-proof/*"` | **53 / 0 / 0** | 53/53 | ✓ MATCH |
| SDK vitest | `npm test --prefix sdk` | **155 / 155** (13 files) | 155/155 | ✓ MATCH |
| SDK typecheck / build | `npm run typecheck/build --prefix sdk` | exit 0 / exit 0 | exit 0 | ✓ MATCH |
| SDK typecheck:examples | `npm run typecheck:examples --prefix sdk` | exit 2, exactly 30 errors | 30 pre-existing | ✓ MATCH |
| App typecheck / build | `npm run typecheck/build --prefix app` | exit 0 / exit 0 | exit 0 | ✓ MATCH |
| App node tests | 5 scripts | **232 / 232** | 232/232 | ✓ MATCH |
| Gas: full op | QuotaProofGas `-vv` gasleft deltas | **1,118,202** (354,810 + 226,866 + 536,526) | 1,118,202 | ✓ REPRODUCED EXACTLY |
| Deployment (read-only) | `cast` vs public Atlantic RPC, block 34,386,267 | isLive true ×2; deposits exact; wallet A 0.024613 PHRS, nonce 46 | 8.5.76 state | ✓ MATCH |
| Static analysis | — | NOT RUN (slither/solhint not installed) | — | GAP, recorded |
| Detector Python tests | — | NOT RE-RUN (pytest not installed in system Python) | 376–377 | GAP, recorded |

Failing-test inventory: the 56 failures in the clean run are byte-identical
as a set to the 8.5.78 final baseline (verified by mechanical diff; the
8.5.78 `failing_now.txt` snapshot lists 57 because it predates the
coordinator's QP03 rewire — `test_QP03_applicationQuotaExceeded` passes in
both 8.5.77 runs). No test was weakened or deleted. No unexplained failures.

## 5. Changed-file inventory (worktree, vs base 314d7b4)

**Worktree HEAD:** `314d7b4` (no new commit in this phase; S1's changes are
uncommitted — the coordinator must decide on committing).

Uncommitted changes at time of writing (S1's edits settled ~05:53 UTC;
`git diff --stat --ignore-submodules=all`: 7 files, +459/−79, plus 1 new
test file):

| File | Change |
|---|---|
| `contracts/QuotaEngine.sol` | Modified: cap-bitmap snapshot, `_spendBitmap`, saturating `_subCapped`, `SettledExceedsReserved`, `resyncPolicySponsor`; ENGINE_ADMIN_ROLE removed |
| `contracts/ScopedAuthorization.sol` | Modified: SA-5 `GrantReplaced` carries old nonce/expiry |
| `contracts/QUOTA_ENGINE_SPEC.md` | Modified: §9 re-measurement, §10 items 9–12 |
| `contracts/AUTHORIZATION_SPEC.md` | Modified: §3.2, §3.7, §3 |
| `tests/invariants/QuotaEngineInvariants.t.sol` | Modified: ghost model uses saturating release subtraction |
| `tests/unit/ScopedAuthorization.t.sol` | Modified: +1 test (`test_replace_emitsOldNonceAndExpiry`, 30 → 31 tests) |
| `tests/regression/S1Phase8577QuotaEngine.t.sol` | NEW (6 repro tests: QE-1A ×2, QE-1B, QE-1C, QE-14, QE-5) |
| `FINAL_AUDIT_REPORT.md`, `SECURITY_REPORT.md`, `BUG_FIX_REPORT.md`, `ARCHITECTURE_REVIEW.md`, `TEST_EVIDENCE.md`, `GAS_BENCHMARK_REPORT.md`, `SUBMISSION_READINESS.md`, `CHANGELOG.md` | NEW/UPDATED — the 8 final deliverables (this phase, S3) |

No other worktree files changed. Main repo HEAD untouched (`91998ce`).
Live deployment untouched (read-only verification only). No funds moved.
No Simular Box touch. No keep-alive change.

## 6. Remaining risks and limitations

- 8.5.1-MED-1 DISPUTED (owner/coordinator decision required; see §3).
- Fully-configured QuotaEngine deadlock OPEN (owner gas-budget decision).
- QE-1/QE-5/QE-14/QE-16/SA-5 fixes uncommitted and unreviewed by the
  coordinator; settled post-fix baseline is **1,437/56/2 (1,495)** (§4).
- S2's 24 UI fixes specified but not applied (blocked on the notice decision).
- D2/detector unavailable live; streams OFF; PostOp live decoding unproven;
  live-adapter unexercised; no screen-reader session; no bundler locally.
- PostOpRevertReason: no live instance; no such event in the GasPass contracts.
- Live UserOps are empty-batch no-ops (empty allowlists); no real target call.
- Residue drift (+807 / +2,517 gwei) open — 2 samples only.
- Competition link / deadline / submission route UNVERIFIED after 6+ searches.
- Static analysis and detector Python tests not re-run in this phase (gaps).
- R-23 OPEN; D-9 accepted; B2 OPEN; D-1/D-2 OPEN (pre-existing).

## 7. Acceptance criteria (brief §10)

| Criterion | Verdict |
|---|---|
| No known unresolved critical/high security vulnerabilities | **FAIL** — R-23 (High, known) remains OPEN; MED-1 is DISPUTED and unresolved. QE-1/QE-5/QE-14/QE-16/SA-5 fixed but uncommitted/unreviewed. |
| No unexplained test failures | **PASS** — all 56 baseline failures inventoried and identical to baseline; the 2 extra failures fully explained (transient state, since re-verified passing). |
| No broken existing functionality | **PASS** — baselines reproduced exactly; QE-1 fix verified by targeted re-runs. |
| No fabricated verification results | **PASS** — every number cites its log/command; gaps (static analysis, detector pytest, Nemotron-S3) are stated, not papered over. |
| No leaked secrets | **PASS** — no keys in any file/report/log written by the sergeants (the runtime's own tool-output capture of the key message is flagged for purge, §1.3). |
| No undocumented architectural changes | **PASS with note** — S1's QuotaEngine changes are documented here and in the diff; they are uncommitted and must be reviewed before they count as adopted. |
| Reproducible builds and tests | **PASS with note** — full suite reproduced exactly by two independent runs plus a settled post-fix run (1,437/56/2); `npm ci` reproduced both node trees; forge submodule fetch required (lib/ was empty in the fresh worktree). |
| Verified deployment evidence | **PASS** — live reads match the 8.5.76 baseline exactly; deployed bytecode verified against the local build. |
| Complete technical documentation | **PASS with note** — 8 deliverables assembled; S1's and S2's reports incorporated; S1's §8 repeats the stale 24,562 B live-paymaster figure (superseded by S3's measurement — coordinator to correct). |
| Clean and reviewable Git history | **PENDING** — no commit made in this phase; S1's changes uncommitted; coordinator to decide. |
| Professional international submission materials | **PARTIAL** — deliverables assembled; UI fixes unapplied; competition link/deadline unverified. |

## 8. Submission readiness

**NOT READY.** See `SUBMISSION_READINESS.md` for the blocker list and the
exact decisions needed from the owner.
