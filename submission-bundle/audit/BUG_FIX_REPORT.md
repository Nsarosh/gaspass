# Bug Fix Report — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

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

> **STATUS — PROVISIONAL.** Contract fixes by S1 are IN THE WORKTREE but
> UNCOMMITTED (pending coordinator review). UI fixes by S2 are SPECIFIED but
> NOT APPLIED (blocked on the execution-risk notice decision). S1's full
> report has been received and incorporated.

## 1. Contract fixes — APPLIED in the worktree (S1, uncommitted, verified by S3)

### QE-1 — QuotaEngine cap-toggle desync (Medium) — FIXED

**Finding:** `_commit` / `_uncommit` gated on the CURRENT cap value with plain
checked subtraction, so toggling a cap between `reserve()` and `release()` /
`consumeReservation()` desynced the committed counters. Cap set after reserve
→ release panics (arithmetic underflow 0x11) and the reservation is stuck
Active forever. Cap unset after reserve → committed headroom leaks permanently.
Auto-release interference → second release panics. Verified by S3 against the
base-commit source.

**Fix (S1, `contracts/QuotaEngine.sol`):**
- Reservation-time cap-bitmap snapshot (12 bits: sponsor/app/policy/user/
  user-daily/weekly/monthly/sponsor-daily/weekly/monthly/target/selector)
  stored on the reservation at `reserve()` time.
- `_uncommit` and `_spendBitmap` driven by the snapshot, not current caps.
- Saturating `_subCapped` (min(committed, amount)) on every uncommit path.
- `SettledExceedsReserved` guard on `consumeReservation` (QE-14).
- `resyncPolicySponsor` + `PolicySponsorResynced` event (QE-5: registry
  sponsor handover now resyncable by an admin).

**Tests added (S1, `tests/regression/S1Phase8577QuotaEngine.t.sol`, 6 tests):**
QE-1A release-after-cap-set, QE-1A consume-after-cap-set, QE-1B
release-after-cap-unset, QE-1C autoRelease interference, QE-14
consume-above-reserved reverts, QE-5 sponsor-handover resync.

**Verification (S3, targeted re-run on the settled tree):** 6/6 pass;
QuotaEngine invariants pass (all 4: committedMatchesGhost,
spentMatchesGhostAndIsolated, committedWithinCap, monthIndexMonotone);
quota-proof suite 53/53 on the fixed engine.
**Size impact:** QuotaEngine 22,872 → 23,499 B (+627 B, margin 1,077 B).
**Gas impact:** full-op `gasleft()` deltas unchanged (1,118,202 total);
reserve first-write unchanged at 354,810 on the fixed engine; engine
`consume()` +903 first-write fully-configured / +822 realistic, `check()`
−88 (S1, post-fix).

### QE-5 — sponsor handover strands engine governance (Medium) — FIXED

**Finding:** a registry sponsor handover left engine governance with the old
sponsor, with no resync path.
**Fix (S1, `contracts/QuotaEngine.sol`):** new admin-only
`resyncPolicySponsor(policyId)` + `PolicySponsorResynced` event.
**Residual:** historical counters stay with the old sponsor; the new
sponsor's usage starts at 0 (budget reset — documented).
**Test:** QE-5 sponsor-handover resync in the new regression file.

### QE-14 — `consumeReservation` settled above reserved (Low) — FIXED

**Finding:** settled spend above the reserved worst case had no explicit
guard.
**Fix (S1, `contracts/QuotaEngine.sol`):** new `SettledExceedsReserved`
revert.
**Test:** QE-14 consume-above-reserved reverts in the new regression file.

### QE-16 — dead `ENGINE_ADMIN_ROLE` (Low) — FIXED

**Finding:** the role constant was declared and granted but never checked
anywhere.
**Fix (S1, `contracts/QuotaEngine.sol`):** constant and grant removed;
grep-verified zero references remain.

### SA-5 — `GrantReplaced` event omitted the old grant (Low) — FIXED

**Finding:** on grant replacement, only the new nonce/expiry were emitted;
the old grant's audit trail could not be closed off-chain.
**Fix (S1, `contracts/ScopedAuthorization.sol`):** the event now carries
`oldNonce` and `oldExpiry`. No validation-behaviour change.
**Size impact:** ScopedAuthorization 7,716 → 7,834 B (+118 B).

## 2. UI fixes — SPECIFIED, NOT APPLIED (S2, blocked)

All items below are CONFIRMED in code by S2 with exact fix specifications in
`~/workspace/8577-nemotron-audit/s2/S2_UIUX_Audit_Fix_Report.md` (§3–§4).
None was applied: S2 stopped execution on a fresh execution-risk notice.
Apply mechanically from S2's specs once execution is approved, then run S2's
§6 re-test battery (typecheck, build, 232 node tests, screenshot probe,
interaction re-probe, keyboard walk, contrast recomputation).

### 2.1 Known minor issues (from 8.5.79) — all 4 CONFIRMED

| ID | Issue | Fix (summary) |
|---|---|---|
| K1 | Network-diagram label crowding (`visualizations.tsx`) | Enlarge viewBox to 680×280, spread nodes, halo on edge labels, shorten streams sub-label, raise label offset, re-screenshot at 1440/390 px |
| K2 | SpendBars aspect distortion (`charts.tsx`); CountBars has the identical defect (`overviewCharts.tsx`) | Remove `preserveAspectRatio="none"` from both; add `height: auto`; add the empty guard SpendBars lacks |
| K3 | 964 kB single chunk (`vite.config.ts` has no `build` section; 16 screens statically imported) | Lazy-load 15 non-default screens (keep Overview eager), `manualChunks` vendor split (react/react-dom/viem), measure before/after |
| K4 | No skip link (no `skip` string in Layout/App/index.css; `<main>` has no `id`) | Add `.skip-link` + `#main-content` with `tabIndex={-1}`; verify first Tab stop |

### 2.2 New findings — 8 Medium

| ID | Issue | Fix (summary) |
|---|---|---|
| N1 | **Wrong fact:** demo I1 residue +2,517 gwei labelled as the *singleton* residue; it is the *unit* residue (singleton +807) (`demoAdapter.ts`, `Accounting.tsx`) | Change "singleton" → "unit" in both places; pin per-op residues in `liveEvidence.test.ts` |
| N2 | Security Center activity rows are mouse-only (no `tabIndex`/`onKeyDown`/Details button) — WCAG 2.1.1 | Copy the TransactionExplorer row pattern verbatim |
| N3 | Empty query renders as an error card on first paint (live mode) | `NO_QUERY` sentinel + `needsQuery` EmptyState branch in Overview/Streams/SecurityCenter/Accounting |
| N4 | "PROTECTED" posture overclaims safety while R-23 is OPEN and monitoring is a snapshot | Relabel `OPERATIONAL` with an honest note, in SecurityCenter + Overview |
| N5 | Draft validation accepts negative spend caps (`parseEther('-1')` succeeds) | Require `>= 0n` after each `parseEther` in `Policies.tsx` |
| N6 | Policies lifecycle dialog is hand-rolled, misses Escape/focus | Replace with shared `ConfirmDialog` (add `confirmDisabled` prop) |
| N7 | Demo paymaster reports `isLive: true` | Return `isLive: false` from the demo adapter |
| N8 | op1 counted as "Rejected / reverted on-chain" (it was a bundle revert, AA95 — no UserOperationEvent exists) | Split into `failed: 1` ("Failed (bundle reverted)"), `rejectedOnchain: 0` |

### 2.3 New findings — 12 Low

| ID | Issue | Fix (summary) |
|---|---|---|
| N9 | Hardcoded JSX literals duplicating evidence-module data (settledSpent, residues, storm breakdown, NFT address) | Derive each from `liveEvidence.ts` / `MONITOR_SNAPSHOT` / `LIVE_ADDRESSES` |
| N10 | Stale comments/copy batch (31 vs 35 rejection reasons; "no deployment exists yet"; "indigo brand"; "Gas Streams" vs "Stream Monitor"; breadcrumb claim; focus-trap claim) | Correct each string in place |
| N11 | `useLoad` keeps stale data during reload | `setData(null)` at load start, or document the contract |
| N12 | Dead code: `useTheme()` called outside the provider in `App.tsx` | Delete the call + comment |
| N13 | `SpendBars` has no empty guard | Return `<ChartEmpty>` when `points.length === 0` |
| N14 | `settled[0]` / `settled[1]` direct indexing in Streams OFF panel | Map over `settled` |
| N15 | Global search unavailable below 880 px | Add a topnav search icon button opening the same overlay, or record as a known limitation |
| N16 | Demo verification message contradicts the settings precedence (localStorage wins over `VITE_DATA_SOURCE`) | Reword the message |
| N17 | `label.slice(5)` assumes ISO dates | Named `shortDateLabel` helper in `format.ts` |
| N18 | Streams countdown goes stale between refreshes | 30 s interval recompute, or drop live countdown wording |
| N19 | Breadcrumbs hidden below 760 px | Record as a deliberate responsive trade-off, not a defect |
| N20 | `ConfirmDialog` has no focus trap or focus return | Store + restore previously-focused element; add Tab trap or document as non-trapping |

## 3. Not fixed in this phase (open, with reason)

| Item | Reason |
|---|---|
| 8.5.1-MED-1 (no per-policy escrow) | DISPUTED — S1 claims FIXED-as-capping; S3 verified the cited decision-doc sentence belongs to the deleted NOT-feasible branch; the live B-1:1 topology bounds a compromised sponsor to its own policy's deposit (R-23 still OPEN). Owner/coordinator decision required on whether that closes the user order. |
| Fully-configured QuotaEngine deadlock | Needs the owner gas-budget decision (postOp above 650k or stipend redesign). Pinned by test. S1 re-measured post-fix: consume 244,067 / check 107,767 — unchanged conclusion. |
| R-23 (unbounded cumulative loss) | Pre-existing, OPEN. |
| D-9 residual | Accepted by the owner. |
| B2 / D-1 / D-2 | Pre-existing, OPEN. |
| D-5 timelock | NOT YET DECIDED — scripts built, no timelock deployed, no minDelay, roles not renounced. |
| Op1 AA95 runbook gap | The `forge -g 250` fix is procedural and appears in NO repo script or runbook (S1). Doc fix recommended. |
| Proof-evidence stale size figure (24,562 B) | Found by S3 this phase; one-constant correction + test re-point; not applied (no UI edits made in this phase). |
| Registry "250k stipend" comment drift | Comment-only fix; not applied (no contract edits by S3). |
| Static-analysis / detector-pytest gaps | Tools not installed; not re-run. |

## 4. Regression assurance for the applied fixes

- Full Foundry suite on the clean pre-edit tree: 1,430/56/2 (exact baseline).
- Full Foundry suite on the tree with S1's in-progress fix: 1,432/58/2 — the
  delta is exactly S1's 4 new repro tests (2 pass, 2 fail on a transient
  intermediate state, since re-verified passing).
- Targeted re-runs on the settled tree: QE-1 repro 6/6, invariants PASS,
  quota-proof 53/53 — all exit 0.
- Settled-tree full-suite re-run: **COMPLETE — 1,437 passed / 56 failed /
  2 skipped (1,495 total), 102 suites, 181.60 s** (log
  `s3/logs/forge_full_suite_settled.log`). All 7 new tests pass; the 56
  failing test names were mechanically diffed against S1's clean-baseline
  log — **identical sets, 56/56**. S1's expected 1,436/56/2 (1,494) was off
  by one; the correct post-fix baseline is 1,437/56/2 (1,495).
- SDK vitest 155/155; app node tests 232/232; typecheck 0; build 0.
- No test was weakened or deleted in this phase.
