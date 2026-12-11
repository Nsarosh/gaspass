# GasPass Dashboard Guide — Sponsor Intelligence (Feature 4)

Phase 8.5.78. The **Sponsor Intelligence** screen (`#/intelligence`) is
the aggregated read-only sponsor view for one policy + one user: total
budget, used / reserved / remaining budget, per-policy and per-user
utilization, sponsorship history, rejected attempts, quota violations,
D2 fallback events, detector alerts, stream status, and I1 accounting
status. It extends the existing repo-dashboard (same adapter seam,
same screens, same honesty rules) — it is not a second dashboard.

## 1. Views on the screen

| Panel | What it shows |
|---|---|
| Budget hero | Available to the queried user = total − spent − reserved-for-queried-user, with a utilization bar (spent / total). |
| Stat row | Total budget, spent (this policy), spent (queried user, with tx count), rejected attempts in the available window. |
| I1 accounting status | `expectedDeposit()` vs the EntryPoint deposit, the residue E_p − D_live, its direction, and a healthy / attention / halt verdict. |
| Stream status | The linked stream's mode (disabled / accruing / paused / ended / cancelled / not-started), accrued quota, the user's daily spend and remaining quota. |
| Defender | Halted / circuit-breaker / spend-rate threshold / total spent; "No defender configured" when the paymaster has none. |
| Sponsorship history | UserOperations sponsored under this policy (up to 5 shown), with sponsor cost and rejection info. |
| Rejected sponsorship attempts | The rejected subset of the history — refused preflight (sponsor charged 0) vs reverted on-chain (sponsor charged gas up to the revert). |
| Quota violation events | The quota/budget-code subset of the security events. |
| D2 fallback events | Episodes where a stream fell back to base quota. |
| Detector alerts | `gaspass_monitor` verdicts and storm alerts. |

## 2. Data sources and derivation

Everything on the screen comes through the single adapter seam
(`src/adapter.ts`, `getSponsorIntelligence`); screens never touch
viem or an RPC directly. The method composes the existing reads:

| Metric | Source (live mode) | Derivation |
|---|---|---|
| Total / spent / reserved / available | `getBudget` (registry `sponsorBudget`, `getPolicySpent`, `getRemainingQuota`) | Available = total − spent − reserved-for-queried-user (conservative, Phase 7.1 audit). Utilization = spent / total (null when unlimited). Pure function `computeBudgetUtilization` (`src/sponsorIntelligence.ts`). |
| Per-user spent / tx count / daily spend | `getQuota` (registry `getUserSpent`, `getUserTxCount`, `getDailySpent`, `getDailyTxCount`) | Read directly; no derivation. |
| Stream status | `getQuota` stream linkage (`streamOf` + `accruedQuota` + `isStreamCancelled`) + `getStream` lifecycle when a stream is linked | `summarizeStreamStatus`: no linked stream → **disabled** (streams are OFF on the live deployment — this is the honest live state, not a missing feature). Lifecycle wins over flags; without a readable controller the flags decide. |
| I1 accounting | Paymaster `expectedDeposit()` (int256, explicit `parseAbiItem` fragment — it is **not** in the generated ABI) vs `getDeposit()` | Residue = E_p − D_live = `shortObserved` (8.5.5 §7.1). Positive = unaccounted outflow (ledger over-states the deposit); negative = unattributed surplus (a direct deposit bypassed the mediated ledger). Status: healthy if \|residue\| ≤ 0.001 ether (FUNDING_DELTA), attention if ≤ 0.06 ether (FUNDING_HALT_BOUND), halt beyond. Pure function `computeI1Status`. Live proof (8.5.76) measured +807 / +2,517 gwei — healthy, ~4 orders of magnitude inside the halt bound. |
| Defender | Paymaster `defender` + SelfDefendingController reads (`isHalted`, `isCircuitBreakerTripped`, `spendRateThreshold`, `getTotalSpent`, …) | Read directly; null when no defender is configured. |
| Sponsorship history | `listTransactions` | Reused as-is. |
| Rejected attempts | `listTransactions` filtered by status `rejected-preflight` / `rejected-onchain` / `reverted` | Pure function `isRejectedAttempt`. |
| Quota violations | `listSecurityEvents` filtered by rejection code | Codes: `QUOTA_EXCEEDED`, `DAILY_SPEND_EXCEEDED`, `RATE_LIMITED`, `MAX_SPEND_PER_TX_EXCEEDED`, `SPONSOR_BUDGET_EXHAUSTED`, `PAYMASTER_DEPOSIT_TOO_LOW` (the Security Center's quota + budget categories, `src/rejections.ts`). Pure function `isQuotaViolationCode`. |
| D2 fallback events | **No live source** | There is no dedicated fallback event in the contracts — the detector infers fallback episodes from SpendSettled settlements — and no detector feed is wired into the adapter. Live mode returns `unavailableReason`; run `detector/monitor/gaspass_monitor.py` for the live picture. |
| Detector alerts | **No live source** | Same: no detector feed is wired into the adapter. Live mode returns `unavailableReason`. |

### Demo mode

The demo adapter returns labelled DEMO data for every section, reusing
the demo budget/quota/stream/defender values so the panels agree with
the other screens (total 1,000 PHRS, spent 237.5, user spent 7.5 over
31 txs). The demo I1 residue mirrors the live proof's singleton
residue (+2,517 gwei, healthy). The demo fallback episodes and
detector alerts (a FALLBACK_STORM warning + a HEALTHY verdict) are
invented rows that exist only to exercise the UI — the demo dataset
has no quota-violation events, so that section is honestly empty in
demo. Every demo value is labelled DEMO by the app banner.

## 3. Failure modes

| Failure | What the screen shows |
|---|---|
| Policy ID or user address missing/invalid | "Enter a valid policy ID and user address above." — no read is attempted. |
| RPC unreachable / chain mismatch / unconfigured addresses | `AdapterError` rendered as an error card with retry; never a blank or zeros. |
| `expectedDeposit()` read fails | `READ_FAILED` error card — the whole intelligence load fails rather than showing a partial I1 panel. |
| Stream controller unreadable while a stream is linked | Stream mode falls back to the quota flags (cancelled / paused / accruing). |
| No indexer (live mode) | History, rejected attempts, security events, and quota violations render their `unavailableReason` as an explicit empty state. |
| No detector feed (live mode) | D2 fallback events and detector alerts render their `unavailableReason` as an explicit empty state. |
| No defender configured | "No defender configured" empty state. |
| No stream linked | Stream panel reports **disabled** with the note that streams are OFF. |
| I1 residue beyond the halt bound | Status badge **HALT** with the reconciliation note. The dashboard is read-only: a halt status here never blocks anything on-chain, and a dashboard failure never compromises on-chain security. |

## 4. Transaction evidence

Every history row is a UserOperation the dashboard can look up by
hash in the Transaction Explorer (`getTransactionByHash`): the
EntryPoint `UserOperationEvent` (success, actualGasCost) plus the
paymaster `SpendSettled` log (settlement mode, stream/base portions,
postOp gas reserve). The sponsor cost shown is the reserve-inclusive
settled cost (actualGasCost + postOpGasReserveCost, Finding 1). The
validation/postOp gas split is **not** observable from the logs and
is shown as null — never invented.

## 5. Tests

- `npm run test:intelligence` — `src/sponsorIntelligence.test.ts`
  (49 checks, node-runnable, no framework): I1 status boundaries
  against the paymaster constants (including the live-proof residues
  and both sign directions), budget utilization (exact arithmetic,
  unlimited / zero-total / overspent clamping), stream summary
  (disabled, lifecycle mapping, flag fallback), the quota-violation
  code set, and rejected-attempt classification.
- `npm run typecheck` / `npm run build` — the screen, both adapters,
  and the seam typecheck and build with the rest of the app.
- `npm run test:optimizer` / `npm run test:rejections` — the existing
  dashboard tests, unchanged, still passing.
