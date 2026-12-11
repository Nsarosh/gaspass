# Security Report — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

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
**Auditors:** S1 (contracts/security — full report RECEIVED and incorporated),
S2 (UI/UX), S3 (integration — this report incorporates S1's findings and
S2's report).

> **STATUS — PROVISIONAL.** S1's report has been received and incorporated.
> S1's fixes are uncommitted and await coordinator review; the settled-tree
> full-suite re-run is still pending. Nothing here authorises submission or
> deployment.

## 1. Scope and method

- Contracts: all of `contracts/*.sol` (13,000 lines), with deep review of
  `QuotaEngine.sol`, `ScopedAuthorization.sol`, and their integration
  (defender consult, registry forward, lib stipends).
- Threat model: the established GasPass model (compromised/mistaken
  allowlisted sponsor — MED-1; burning-callee / stipend attacks — CH-48;
  reservation/escrow accounting; EntryPoint v0.7 semantics).
- Verification: code reading against the base commit, S1's diff, targeted
  Foundry re-runs (QE-1 repro 6/6, invariants, quota-proof 53/53),
  read-only live-state checks. No Nemotron output was used by S3 (engine
  unavailable — see FINAL_AUDIT_REPORT.md §1.2); S2's Nemotron consultation
  succeeded and is cited where it contributed.
- Static analysis (slither/solhint): NOT RUN — tools not installed. Recorded
  as a gap, not as a pass.

## 2. Findings

### 2.1 QE-1 — QuotaEngine cap-toggle desync (Medium) — FIXED, verified

**Location:** `contracts/QuotaEngine.sol`, `_commit` / `_uncommit` (base commit).

**Mechanism (verified against `git show 314d7b4:contracts/QuotaEngine.sol`):**
both functions gate on the CURRENT cap value with plain checked subtraction.
Toggling a cap between `reserve()` and `release()` / `consumeReservation()`
desyncs the committed counters:

- **QE-1A — cap set after reserve:** `_uncommit` subtracts from a zero
  counter → arithmetic panic (0x11). The reservation is stuck Active
  forever; `release`, `releaseExpired`, and `consumeReservation` all revert.
  Trigger is a routine sponsor admin act, not an attack.
- **QE-1B — cap unset after reserve:** `_uncommit` skips → committed
  headroom leaks permanently (fail-closed availability loss).
- **QE-1C — autoRelease interference:** a settlement auto-releases the
  shared pool; the second release panics (0.4 − 1 ether underflow).
- **QE-14:** `consumeReservation` above the reserved worst case had no
  explicit guard.
- **QE-5:** registry sponsor handover left engine governance with the old
  sponsor, with no resync path.

**Impact:** availability/integrity of the quota engine's reservation
accounting. Fail-closed (no fund loss: the panic reverts; no spend is
fabricated). But a sponsor setting a budget — the engine's core workflow —
could brick every pre-existing reservation on that sponsor. The engine is
NOT wired on the live deployment, so there is no live exposure; the defect
is in the Phase 1 feature code.

**Fix (S1, uncommitted in the worktree):** reservation-time cap-bitmap
snapshot (12 bits: sponsor/app/policy/user/user-daily/weekly/monthly/
sponsor-daily/weekly/monthly/target/selector); `_uncommit` and
`_spendBitmap` driven by the snapshot; saturating `_subCapped`;
`SettledExceedsReserved` guard; `resyncPolicySponsor` +
`PolicySponsorResynced` event.

**Verification:** S3 re-ran S1's repro suite on the settled tree —
**6/6 pass** (`forge_qe1a_rerun.log`); QuotaEngine invariants pass (all 4:
`invariant_committedMatchesGhost`, `invariant_spentMatchesGhostAndIsolated`,
`invariant_committedWithinCap`, `invariant_monthIndexMonotone`);
quota-proof suite **53/53** on the fixed engine. The two QE-1A failures seen
in S3's full-suite run were an artifact of compiling S1's transient
intermediate state (see TEST_EVIDENCE.md).
**Status: FIXED, pending coordinator review of the uncommitted diff.**

### 2.1a QE-5 — sponsor handover strands engine governance (Medium) — FIXED

**Location:** `contracts/QuotaEngine.sol` (new `resyncPolicySponsor`).

A registry sponsor handover left engine governance with the old sponsor,
with no resync path. Fix (S1, uncommitted): new admin-only
`resyncPolicySponsor(policyId)` + `PolicySponsorResynced` event.
**Residual:** historical counters stay with the old sponsor; the new
sponsor's usage starts at 0 (budget reset — accepted as documented).
**Status: FIXED, pending coordinator review.**

### 2.1b QE-14 — `consumeReservation` settled above reserved (Low) — FIXED

**Location:** `contracts/QuotaEngine.sol` (`consumeReservation`).

Settled spend above the reserved worst case had no explicit guard. Fix
(S1, uncommitted): new `SettledExceedsReserved` revert.
**Status: FIXED, pending coordinator review.**

### 2.1c QE-16 — dead `ENGINE_ADMIN_ROLE` (Low) — FIXED

**Location:** `contracts/QuotaEngine.sol`.

The role constant was declared and granted but never checked anywhere.
Fix (S1, uncommitted): constant and grant removed; grep-verified zero
references remain.
**Status: FIXED, pending coordinator review.**

**QE-1 fix gas impact (S1, post-fix):** `consume()` +903 gas first-write
fully-configured, +822 realistic; `check()` −88 gas. The full-op gas
benchmark is unchanged (the full-op path does not call the engine).

### 2.2 SA-5 — `GrantReplaced` event omitted the old grant (Low) — FIXED

**Location:** `contracts/ScopedAuthorization.sol`, `registerAuthorization`.

The replaced grant's nonce/expiry were not emitted, and the old grant's
audit trail could not be closed off-chain. Fix (S1, uncommitted): the event
now carries `oldNonce` and `oldExpiry`. No behavioural change to validation.
**Status: FIXED, pending coordinator review.**

### 2.3 ScopedAuthorization — reviewed, no new issue (S3)

OZ `EIP712` + `ECDSA` (malleability-safe); domain `"GasPass Scoped
Authorization"` v1; all ten struct fields bound; nonce marked used BEFORE
the external registry read; sponsor/paymaster/entryPoint binding; subset
rule (grants only narrow); maxCost ≤ policy maxSpendPerTx; revocation;
expiry returned for `validUntil` clamping (no `block.timestamp` on the
validation-path read). Registry wiring: admin-only setter, codeless address
reverts, 30,000-gas consult stipend, fail-closed on catch.
Known limitation (documented, 8.5.78): grant spend is shared, not per-grant.
**Status: NO NEW ISSUE.**

### 2.4 Defender `checkQuota` ordering — reviewed, correct (S3)

The engine consult runs FIRST, before the base/stream reads, so a
frozen/exhausted engine denies even when per-user quota is unlimited. A
codeless engine, a reverted read, or stipend exhaustion all deny. The
engine can only deny, never admit. **Status: NO ISSUE.**

### 2.5 8.5.1-MED-1 — DISPUTED (owner/coordinator decision required)

**S1's claim** (`S1_Contracts_Security_Report.md` §5): MED-1 is "FIXED as
recorded (capping, not escrow)", citing `docs/PHASE_8_5_11_D3_D6_ADOPTION.md`
§D-4, with the capping mechanisms verified in code (funding-gate zero-cap
check, validation check 8 `MaxSpendPerTxExceeded`, FG-1 procedure check,
D-7a/FG-7/CH-50 zeroing guards). `grep escrow contracts/` finds exactly one
hit (a comment) — no escrow ledger exists, by recorded decision.

**S3's verification of the citation:** S3 read the cited doc. The sentence
"the 8.5.1-MED-1 fix is recorded as capping, not escrow" appears in the
**NOT-feasible branch** of the D-4 decision (the B-PM fallback branch) —
and that branch was **deleted**: D-4 adopted FEASIBLE (B-1:1 per-policy
deployment). The doc says the fallback "would re-record" the fix as capping
only if the owner later judges per-policy deployment infeasible. **S1's
citation is therefore inverted.**

**Agreed facts:** under the adopted B-1:1 topology — which IS the live
deployment (singleton + one unit, each with its own EntryPoint deposit) — a
compromised sponsor can drain at most its own policy's deposit, not a shared
pool across policies. Within one policy the drain is bounded by
`maxSpendPerTx` per op, (N−1)×maxSpendPerTx concurrent, and defender caps
(which default OFF), with R-23 (pause-drain) still OPEN. The capping
mechanisms S1 verified exist and are tested. The remediation design (Option
A-P escrow) was REJECTED by the 8.5.1-D design audit; no per-policy escrow
exists in the contracts.

**Undecided:** whether B-1:1 + capping closes the user's order
("MED-1 MUST be fixed before the final submission", 2026-12-07). The
8.5.1-D audit recorded the remediation as open, and no explicit owner
sign-off that B-1:1+capping closes MED-1 has been found. **Status:
DISPUTED — owner/coordinator decision required.** It is not correct to
report MED-1 as unconditionally FIXED, nor as unfixed-by-escrow without
noting the B-1:1 bound.

### 2.6 Fully-configured QuotaEngine feed deadlock — OPEN (owner decision)

First-write `consume` = 243,164 gas (8.5.78) / **244,067 gas (S1 re-measured
post-fix, +903 from the QE-1 snapshot)** > the 150,000-gas registry forward
stipend (`QUOTA_ENGINE_CONSUME_CALL_GAS`); fully-configured `check` =
107,855 gas (8.5.78) / **107,767 gas (S1 re-measured post-fix, −88)** >
the 60,000-gas defender consult stipend (`QUOTA_ENGINE_CHECK_CALL_GAS`).
A fully-configured engine is never fed and denies every validation
(fail-closed). Pinned by test (`test_QP03_fullyConfiguredFeedDeadlock`).
Steady-state `consume` 124,367 gas and realistic first-write 88,832 gas fit
the 150k stipend, so realistic configurations work end to end. Fix needs
the owner gas-budget decision (postOp above 650k, or a stipend redesign).
Deliberately NOT forced by weakening tests or breaking CH-48 (raising the
defender stipend measured postOp 730,821 > 650,000). **New risk (S1): the
realistic `check()` margin is only 766 gas (59,234/60,000)** — a future
gas increase could push realistic configurations over the stipend.
**Status: OPEN.**

### 2.7 R-23 — OPEN (pre-existing, High)

Cancel/revoke halves mechanism-safe only; cumulative loss unbounded.
Unchanged by this phase. **Status: OPEN.**

### 2.8 D-9 — ACCEPTED (pre-existing)

0.0406286 ether residual per unit, no rescue/rollback. Accepted by the
owner. **Status: ACCEPTED.**

### 2.9 B2 / D-1 / D-2 — OPEN (pre-existing)

Production provenance not established; adoption decisions unmet as recorded.
Unchanged by this phase. **Status: OPEN.**

### 2.10 UI security findings (S2) — 0 critical, 0 high

- **N4 (Medium):** "PROTECTED" posture badge overclaims safety while R-23
  is OPEN and monitoring is a point-in-time snapshot. Fix specified
  (relabel `OPERATIONAL`), not applied.
- **N7 (Medium):** demo paymaster reports `isLive: true` — mixed signal in
  demo mode. Fix specified, not applied.
- **N2 (Medium):** Security Center activity rows are mouse-only (WCAG 2.1.1).
- No event is called malicious without evidence; no fake live data; demo/live
  never mixed. Full list in BUG_FIX_REPORT.md.
**Status: CONFIRMED, fixes specified, NOT applied (blocked on the notice
decision — see FINAL_AUDIT_REPORT.md §1.3).**

### 2.11 Nemotron verification ledger (S1)

S1 consulted Nemotron (chunked prompts; free-tier account) on QuotaEngine
accounting, ScopedAuthorization, and paymaster postOp. Every Nemotron claim
was independently verified; the ledger:

- **Confirmed as known (no action):** N-QE-5 `consume` spent-drift
  (documented); N-PO-1 postOp-revert mismatch (known O-E1/D-12 residual;
  Nemotron's proposed fix ineffective, not applied); N-PO-2 ledger drift
  (known, live residue inside the 0.001-ether delta); N-PO-5 gas griefing
  (mitigated by stipends); N-PO-7 (cosmetic).
- **Refuted by S1:** N-SA-2 nonce-burn on revert (false — an EVM revert
  rolls back the write); N-SA-4 `grantMaxCost` underflow (false — the
  registry uses saturating math); N-SA-1 downgraded to Info (per-field, not
  per-pair, allowlisting — a pre-existing property); N-PO-3, N-PO-6, N-PO-4
  refuted; N-SA-3 refuted (expired grants returning `granted=true` is by
  design — the paymaster clamps `validUntil` and the EntryPoint enforces
  AA32).
- Raw outputs: `s1/logs/nemotron_qe_acct.md`, `nemotron_scoped.md`,
  `nemotron_postop.md`.

### 2.12 D1–D10 proof-obligation verification (S1)

| ID | Status | Note |
|---|---|---|
| D-1 | C | Restated as a two-sided float bound |
| D-2 | P | — |
| D-3 | R as stated (D-3r conditional) | Gross ≤ 0.0603, net ≤ H carried from U-7 §7.3 test 9, not re-proven on shipped code |
| D-4 | C | B-1:1 feasible branch adopted |
| D-5 | C | **Timelock NOT YET DECIDED** — scripts built (8.5.65), no timelock deployed, no minDelay, roles not renounced |
| D-6 | NP | ADDON_GAS 90,600 provisional |
| D-7 | C | — |
| D-8 | C | — |
| D-9 | C | Residual 0.0406286 ether/unit accepted |
| D-10 | P | — |

Owner decisions D-1–D-4 adopted by delegated judgment; D-5 undecided;
D-6 fee ceiling 5 gwei set live.

### 2.13 Documentation gap — op1 AA95 fix not in any runbook (Low) — OPEN

The op1 AA95 fix (`forge -g 250`) is procedural and appears in NO repo
script or runbook (S1, grep-verified). Recommend adding it to the deployment
runbook before any further live operation.

## 3. Live deployment security posture (read-only verification)

- Singleton + unit paymasters both `isLive() = true`; deposits exactly as
  recorded (5 ether − 644,597 gwei; 2 ether − 677,057 gwei); singleton
  staked 1 ether / 86400 s; unit unstaked.
- Wallet A unchanged since live proof: 0.024613113963075105 PHRS, nonce 46.
- Deployed singleton paymaster bytecode matches the 314d7b4-tree build
  exactly modulo immutables, library linking (lib
  `0xdbd83852f3f4d5bd674655b4f93d8a638bb014f0`), and metadata.
  **Deployed size 23,520 B (margin 1,056 B) — the 24,562 B / 14 B-margin
  figure in prior records is corrected by this measurement.**
- Both live policies have empty allowlists and `requiresReservation == true`;
  both live UserOps were empty-batch no-ops. No real target call is proven.
- No `PostOpRevertReason` event exists in the GasPass contracts (only in the
  EntryPoint v0.7 interface); no live instance exists; loud failure events
  (`SpendRecordFailed` / `StreamDailySpendRecordFailed` /
  `ReservationSettleFailed`) fired 0 times.
- Monitor: HEALTHY at last run (8.5.76); no new monitor run in this phase.

## 4. Resolution status summary

| Severity | Found this phase | Fixed | Open |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 0 new (R-23 pre-existing) | 0 | 1 (R-23) |
| Medium | 2 contract (QE-1, QE-5) + 8 UI (N1–N8) + 1 pre-existing blocker (deadlock) | 2 contract (uncommitted, verified) | 8 UI + 1 deadlock |
| Medium (gate) | 1 (MED-1) | 0 | 1 (DISPUTED — owner decision) |
| Low | 3 contract (QE-14, QE-16, SA-5) + 12 UI (N9–N20) + 3 doc-drift/runbook items | 3 contract (uncommitted) | 12 UI + 3 doc |
| Info | 1 (N-SA-1 per-field allowlisting) + 1 size correction | 0 | 2 |

## 5. Remaining risks

- MED-1 DISPUTED, R-23, QuotaEngine deadlock, B2, D-1/D-2 (see §2).
- QE-1/QE-5/QE-14/QE-16/SA-5 fixes uncommitted and unreviewed; settled
  post-fix baseline is **1,437/56/2 (1,495)** with the failing set identical
  to baseline (log `s3/logs/forge_full_suite_settled.log`).
- Realistic `check()` margin only 766 gas (59,234/60,000) — future gas
  growth could push realistic configurations over the stipend.
- Plain `consume()` cap-toggle under-recording residual; QE-5 sponsor
  handover budget-reset residual; per-field (not per-pair) allowlisting
  (Info).
- Static analysis and detector Python tests not re-run (gaps).
- PostOp live decoding unproven; stream-settled I1 unproven; residue drift
  open (2 samples); competition link/deadline unverified.
- **Note:** S1's §8 repeats the stale live-paymaster figure (24,562 B,
  14 B margin). S1 did not re-probe on-chain; S3's live measurement
  (23,520 B, codehash-verified) supersedes it — the coordinator should
  correct S1's §8.
