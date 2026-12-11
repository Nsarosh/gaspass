# Architecture Review — GasPass Phase 8.5.77 (Nemotron Audit, Phase 2)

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

> **STATUS — PROVISIONAL.** S1's full report has been received and
> incorporated. This review covers the architecture as it stands at
> 314d7b4 plus S1's uncommitted QuotaEngine/ScopedAuthorization changes
> and S2's frontend evaluation.

## 1. System overview (unchanged architecture, verified)

GasPass is an ERC-4337 v0.7 paymaster system on Pharos Atlantic testnet
(chain 688689): `GasPassPaymaster` (singleton + per-policy units) +
`GasPassPaymasterLib` (validation/postOp logic) + `GasPassRegistry`
(policies, authorizations, spend ledgers) + `SelfDefendingController`
(defender: rate limits, quotas, halt) + `SponsorshipReservation`
(reservations) + `GasStreamController` (streams — OFF, no controller, no
pin) + `GasPassNFT` + `TrustRegistry`. EntryPoint v0.7 canonical
(`0x0000000071727de22e5e9d8baf0edac6f37da032`).

Phase 1 (8.5.78) added, without touching the paymaster (0 bytes):
`QuotaEngine` (hierarchical quotas, opt-in), `ScopedAuthorization`
(EIP-712 scoped grants, opt-in), SDK activation platform, Sponsor
Intelligence dashboard. Phase 8.5.79 added the world-class dashboard shell.
This phase (8.5.77) changed no architecture except S1's QuotaEngine
internals (§3) and ScopedAuthorization event (§4).

## 2. Architectural strengths (verified this phase)

- **Paymaster untouched by Phase 1.** The 0-byte paymaster diff is the
  strongest integration fact: all new features are opt-in peripherals
  consulted through bounded stipends. Live paymaster (23,520 B) matches the
  local build byte-for-byte modulo immutables/linking/metadata.
- **Fail-closed stipend design.** Every external call on the validation and
  postOp paths carries an explicit gas stipend with a `try/catch` that
  denies or degrades safely. The CH-48 burning-defender bound (650k postOp)
  is the load-bearing constraint — and it is what blocks the naive
  QuotaEngine fixes, correctly (raising the defender stipend measured
  postOp 730,821 > 650,000).
- **Reservation-first accounting.** `requiresReservation=true` policies
  bound concurrent spend to (N−1)×maxSpendPerTx; the live deployment uses
  it on both policies. The reservation contract is the one component whose
  accounting the live proof verified wei-exact (I1, both ops).
- **Adapter seam (frontend).** One interface (`adapter.ts`); screens never
  touch viem/RPC; demo vs live is a single switch; failures are typed
  `AdapterError`s rendered explicitly. This held up across all 16 screens.
- **Pure evidence modules (frontend).** `liveEvidence.ts` (I1 computed via
  bigint, `verifyLiveEvidence()` re-checks every invariant) and
  `proofEvidence.ts` are why the dashboard can honestly claim "computed,
  never hardcoded".
- **Per-screen `ErrorBoundary`.** A render failure blanks one screen only.
- **EIP-712 scoped authorization.** Cleanly layered: the registry ORs the
  scoped grant with its own authorization; grants only narrow; expiry is
  enforced by the EntryPoint via `validUntil` clamping, not by wall-clock
  reads on the validation path.

## 3. QuotaEngine — design review (S3, incl. S1's fix)

**Design (8.5.78):** hierarchical caps (sponsor-global → app → policy →
user → max-spend/op → daily/weekly/monthly windows → concurrency →
per-target/selector → freeze), registry-derived + engine-owned accounting,
reservations with committed counters, strict isolation (invariants 4/4,
adversarial 16/16).

**QE-1 design flaw (found by S1, fixed in the worktree):** the committed
counters were driven by CURRENT cap values at both commit and uncommit time,
so any cap toggle between reserve and release desynced them (panic /
leak). The fix — a reservation-time cap-bitmap snapshot — is the right
shape: the reservation now carries the exact set of caps it committed
against, and release/settlement are driven by that snapshot. Saturating
subtraction removes the panic class entirely. The fix is local to the
engine (no paymaster/lib/registry changes), costs +627 B (23,499 B, margin
1,077 B), and leaves all gas benchmarks unchanged. S1 also added
`resyncPolicySponsor` (QE-5, sponsor handover), the `SettledExceedsReserved`
guard (QE-14), and removed the dead `ENGINE_ADMIN_ROLE` (QE-16) — all local
to the engine, all verified by S3's targeted re-runs.

**Remaining design limitations (unchanged):**
- Fully-configured engine is never fed / never passes validation (stipend
  deadlock — see SECURITY_REPORT.md §2.6). This is the engine's top
  architectural debt: the design assumes a feed the stipends cannot carry.
  Any future redesign must start from the stipend budget, not from the
  feature list.
- Per-target/selector caps are reservation-path only; base portion only in
  the settlement feed; windows need rollovers; (N−1)×maxSpendPerOp
  concurrent bound on opt-in policies; grant spend shared, not per-grant.
- The engine is NOT wired on-chain (owner/admin action). Until wired, it is
  an audited-but-undeployed component.

## 4. ScopedAuthorization — design review (S3)

Sound as designed and as implemented (§2 of SECURITY_REPORT.md). One
event-shape fix (SA-5) in this phase. No architectural change recommended.

## 5. Frontend architecture (S2's evaluation, incorporated)

- **Strengths:** adapter seam, pure evidence modules, per-screen error
  boundaries (see §2).
- **Debts:**
  1. **Single 964 kB chunk** (viem + all 16 screens in one module). Fix
     design: route-level `React.lazy` (Overview eager) + vendor
     `manualChunks`. Not implemented (blocked).
  2. **Three parallel chart implementations** (`charts.tsx`,
     `overviewCharts.tsx`, `visualizations.tsx`) — the K2 duplication (two
     `preserveAspectRatio="none"` sites) is a direct consequence. Recommend
     unifying the bar-chart primitive in a future pass; do not rewrite now.
  3. **`useLoad` stale-data window** — data is not cleared on reload;
     secondary reads can show previous-refresh values for one round-trip.
     One-line fix (clear on load start) or document the contract.
  4. **Probe scripts live outside the repo** (`/tmp/shot/` scripts) — the
     screenshot + interaction probes are the only rendered checks, and they
     depend on one agent's `/tmp`. Recommend checking them into the
     worktree (`app/scripts/`) so the battery is reproducible.
- **No redesign recommended; no new dependencies.**

## 6. Integration points — re-verified this phase

| Point | Mechanism | Verdict |
|---|---|---|
| Defender → engine (`checkQuota`) | 60k stipend, fail-closed, consult FIRST | Correct; can only deny |
| Registry → engine (`recordSpend`) | 150k forward stipend, best-effort, `QuotaEngineConsumeFailed` on failure | Correct; deadlocks only when fully configured (§3) |
| Registry → scoped auth | 30k stipend, OR with own authorization, fail-closed | Correct |
| Lib stipends (postOp) | Registry record 400k, defender record 60k, etc. | Correct; CH-48 bound respected |
| Paymaster ↔ EntryPoint v0.7 | `validatePaymasterUserOp` / `postOp` | Proven live (2 sponsored UserOps) |
| Dashboard ↔ chain (live adapter) | On-chain reads via viem | NOT exercised against Atlantic (limitation) |
| Detector ↔ chain | Monitor (public RPC) + Alchemy (10-block `eth_getLogs` cap) | Monitor HEALTHY at last run; Alchemy cap fails closed |

## 7. Undocumented architectural changes

None adopted. S1's QuotaEngine/ScopedAuthorization changes are documented
in FINAL_AUDIT_REPORT.md §5, SECURITY_REPORT.md §2.1–2.2, and
BUG_FIX_REPORT.md §1; they are uncommitted and pending coordinator review.
No other architectural change was made in this phase.

## 8. Recommendations (ordered)

1. **Owner/coordinator decision on MED-1 — DISPUTED, not settled** (S1
   claims FIXED-as-capping; S3 verified the citation is inverted; the live
   B-1:1 topology bounds a compromised sponsor to its own policy's deposit
   with R-23 still OPEN). Decide whether that closes the user order.
2. **Owner gas-budget decision for the QuotaEngine deadlock** (postOp above
   650k or stipend redesign) — the engine's architecture cannot be called
   complete until its feed fits its stipends.
3. **Coordinator review + commit decision for S1's QE-1/QE-5/QE-14/QE-16/SA-5
   diff**, then a final full-suite re-run on the settled tree (running at
   report time; fill in from `s3/logs/forge_full_suite_settled.log`).
4. **Apply S2's 24 UI fixes** (once execution is approved) — all specified,
   none architectural except the K3 chunk split.
5. **Check the probe scripts into the worktree** (reproducibility).
6. **Correct the 24,562 B figure everywhere** (records, UI copy,
   `proofEvidence.test.ts`) to the measured 23,520 B.
7. **Wire the QuotaEngine + ScopedAuthorization on-chain** (owner/admin
   action) or record explicitly that they remain undeployed features.
