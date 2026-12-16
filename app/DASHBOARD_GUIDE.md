# GasPass Dashboard Guide — Sponsor Intelligence (Feature 4)

> **Historical snapshot — not the current dashboard record.**
> This guide describes the Phase 8.5.78/8.5.79 dashboard era and is
> kept as history. Its era details below (for example the
> op1–op3 proof scope, the Foundry 1,527 / SDK 155 test counts, and
> the "no detector feed wired" statements) are **not current
> claims** and must not be read as the present state. Superseded
> since: a bounded browser-local detector feed is wired into the
> Sponsor Intelligence screen (`app/src/detectorFeed.ts`, UNKNOWN
> on failure or an empty window — never invented rows), and the
> native Track 1 proof stands at 21 sponsored transactions with
> 8 decline broadcasts. For current counts and proof scope use the
> root `README.md` and the dashboard Proof & Verification screen.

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
| Detector alerts | **No live source** | Same: no detector feed is wired into the adapter. Live mode returns `unavailableReason`. *(Superseded — see the historical-snapshot banner at the top: a bounded browser-local detector feed is now wired into this screen.)* |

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

---

# Phase 8.5.79 additions (Sergeant 3)

Two new screens, interaction/engineering fixes across the app, and
demo-mode separation. The rest of this guide covers them; the
Sponsor Intelligence sections above are unchanged.

## 6. Developer Hub (`#/developer`)

A premium, read-only developer portal. It **documents** the SDK — it
never executes SDK calls, never touches a wallet, and never sends a
transaction. All content is copied from the real SDK
(`sdk/src/activation.ts`, the policy templates, the Phase 1 gasless
DApp) — no API surface is invented. Source data:
`src/data/sdkReference.ts`.

| Tab | What it shows |
|---|---|
| Quick start | The sponsor → developer → user workflow (`activateSponsorshipOnce` → `GasPass.init` + `register` → `gasPass.execute`), "what each side pays" (activation gas ~0.00133 ETH in the local fixture, reserver gas ~0.00104 ETH for three reserves, user pays 0 gas), install snippet. |
| API reference | `activateSponsorshipOnce`, `buildPolicyFromTemplate`, `registerApplication`, `discoverEligiblePolicies`, `requestSponsorship`, `listPolicyIds`, `GasPass.init` / `activate` / `execute`, `GasPassInspector.evaluateSponsorship` — with real signatures and the fail-closed / idempotency notes. |
| Policy templates | demo / conservative / daily-allowance caps verbatim from `sdk/src/activation.ts` (`POLICY_TEMPLATES`). |
| Example DApp | The 5-step gasless-DApp flow, the measured local results (activation ~0.00133 ETH, 2 ETH funded, 3× `foo()` with `value() = 3`, quota ~0.00328 ETH, user paid 0 gas), and what it does NOT prove (no public bundler for Pharos Atlantic; local Anvil fixture, not Atlantic). |
| Error reference | Search + category filter over the 35 real rejection reasons + 1 fallback `UNKNOWN_ERROR` (`src/rejections.ts`) and the SDK error-code enum (47 codes). |
| Network & eligibility | Chain 688689, RPC `https://atlantic.dplabs-internal.com`, explorer `https://atlantic.pharosscan.xyz`, eligibility rules, "no public bundler" note. |

Code blocks are copyable (`CodeBlock` + `CopyButton`, toast
confirmation). The screen takes no adapter props — it shows the same
content in demo and live mode, and the demo banner is suppressed
here (its "every value is sample data" text would be false).

## 7. Proof & Verification (`#/proof`)

A judge-friendly evidence explorer. **Every claim links to its actual
evidence** (repo file, deployment record, live tx hash, explorer
link). Nothing here is demo data — the values are the verified live
record, copied from the cited reports; the screen says so in its own
banner, and the demo banner is suppressed here for the same reason
as on the Developer Hub. Source data: `src/data/proofEvidence.ts`
(76 checks) and `src/data/liveEvidence.ts` (84 checks, S2).

| Tab | What it shows |
|---|---|
| Deployment | Network (Pharos Atlantic Testnet, chain 688689), commit `91998ce` (deployed) / `a0837db` (Phase 1 worktree) / `phase-8579-ui-ux` (this phase), `verified: true`, singleton + unit deposits, streams OFF, contract-address table with explorer links + copy buttons, system-topology diagram (S2). |
| Live UserOps | op1 (failed, block 34,355,831, `AA95 out of gas`), op2 (unit, block 34,356,572, tx `0xa201…8084`, 677,057 gwei), op3 (singleton, block 34,356,647, tx `0xe929…f195`, 644,597 gwei). Reconciliation badges are **computed** from `opAccounting()` / `accountingTotals()`, not hardcoded: pre + reserve = base, realised + unspent = settled. |
| Verification | VerifyDeployment 24/0/0 (both RPCs), B2 P3 PASS / P4 9/9 MATCH, D1–D10 with statuses (D-3 REFUTED as stated, restated D-3r; D-6 NOT PROVEN, ADDON_GAS 90,600 provisional; D-9 accepted residual 0.0406286 ether/unit; D-10 formula proven, coefficients conditional), proof-ledger headline (169 ids, P61/C50/NP14/R17/S13/D14, verdict FAIL until a closer passes). |
| Tests & gas | Foundry 1,527 passed / 0 failed / 0 skipped (1,527 total, fully green since Phase 8.5.96; this guide's other figures are the Phase 1 snapshot), quota-proof 53/53, scenarios 16/16, SDK vitest 155/155, app typecheck/build exit 0; gas benchmarks (full op 1,118,202; release 76,050; releaseAll(10) 419,036; engine `check()` fully-configured 107,855 vs the 60k stipend; `consume()` first-write 243,164 vs the 150k stipend); contract sizes (live paymaster 23,520 B — 1,056 B under the EIP-170 limit, verified by eth_getCode; the earlier 24,562 B figure was stale and is retired). |
| Open limitations | The honest list: QuotaEngine advisory-only by owner decision, fully-configured engine never fed / never passes validation; MED-1 accepted bound (B-1:1); R-23 CLOSED on the closure unit only (dashboard-read old units OPEN-but-unarmed, streams OFF); D2 fallback events + detector alerts UNAVAILABLE live; PostOpRevertReason live decoding NOT proven; no bundler locally; no indexer; live reads are read-only RPC (hosted build defaults to live; stream/trust UNCONFIGURED, RPC failure NOT CONNECTED/UNKNOWN); worktree `deployments/atlantic-testnet.json` still the unfilled template (the filled live record is in the main repo). |

## 8. Demo / live separation (all screens)

The mode is unmistakable in four places at once: the topnav mode
pill (`DEMO DATA` amber/dashed, `LIVE DATA` green), the StatusStrip,
the demo banner on adapter-driven screens, and a `SourceBadge`
(`demo` / `onchain` / `record` / `estimate` / `unavailable`) on
every metric card. Demo data is never mixed with live contract data
and no live transaction hash is ever fabricated — the only live
hashes shown are op1/op2/op3 and their reserve transactions (see §7).
Settings (`#/settings`) now carries a "Live deployment (verified
record)" card (registry, singleton paymaster, NFT, EntryPoint with
explorer links + copy) and the "no deployment exists yet" wording was
corrected. The live adapter's UNCONFIGURED message and the
address-policy comment in `src/config.ts` were corrected the same
way (a deployment exists; the stream controller has no live value).

## 9. Interaction quality (this phase)

- **Search / filter / sort / pagination:** global search in the
  topnav (screens + actions), Developer Hub error-reference search +
  category filter, Transaction Explorer hash lookup.
- **Date range:** Analytics has a 7/14-day `SegmentedControl`; the
  totals, chart, sparkline, and table all follow the range. It never
  fetches more history — there is no indexer.
- **Copy + explorer:** every address and tx hash on the Proof screen
  and in Settings has a copy button (toast confirmation) and an
  explorer link.
- **Detailed views:** Transaction Explorer and Security Center rows
  expand on click and have a real Details View/Hide button per row
  (the keyboard/screen-reader path — no duplicate tab stop).
- **Toasts:** copy, refresh, and action feedback go through the
  toast system; failures surface as error toasts, never silently.
- **Dialogs:** Settings reset uses an accessible dialog
  (`role="alertdialog"`, focus trap, Escape closes).
- **Error recovery:** every screen is wrapped in its own
  `ErrorBoundary` — one screen crashing shows its name and a reload
  button; the rest of the app keeps working. Adapter failures render
  error cards with retry, never blank screens or zeros.
- **No inert controls:** every button in the app was audited; each
  one either works or is honestly disabled with a reason (see
  `UI_TEST_REPORT.md`).

## 10. Where to read more

- `UI_DESIGN_SYSTEM.md` — tokens, primitives, layout, mode pill.
- `FRONTEND_ARCHITECTURE.md` — stack, routing, adapter seam, data
  modules, honest limitations, bundle note.
- `COMPONENT_INVENTORY.md` — every screen/component/data module
  with owners and line counts.
- `ACCESSIBILITY_REPORT.md` — WCAG 2.2 AA audit (contrast table,
  keyboard, ARIA, charts, responsive), findings fixed and open.
- `UI_TEST_REPORT.md` — full test/build battery with exact commands
  and outputs, screenshot and interaction probes.
- `FRONTEND_CHANGELOG.md` — what changed in this phase, by area.
- Screenshots: `app/docs/screenshots/` (21 PNGs: all 16 screens
  desktop dark, Overview + Proof light, Overview + Proof mobile,
  404) with `screenshot-report.json`.

## 11. Phase 8.5.81 final A-Z pass (S2)

Every route (16 screens + unknown-route 404) was probed rendered in
Chromium at 1440/768/390/320px in dark and light themes: zero
horizontal overflow, zero console errors, one h1 per screen, no
heading-level skips. Fixes included: skip link no longer navigates
(hash-routing collision), honest 404 screen, per-route document
title + focus/scroll management, WAI-ARIA tabs (roving tabindex,
arrow/Home/End, tabpanel pairing), Escape-closes-menu/mobile-nav
with focus return, closed mobile nav removed from the tab order,
search ranking + empty state + `/` shortcut, input boundaries at
WCAG 1.4.11 contrast, ≥24px targets, React 19 `<title>` hoisting
removed from charts (it broke `document.title`), topology diagram
nodes resized to their labels, stale "owner decision pending" copy
replaced with the resolved decisions (MED-1 accepted bound B-1:1;
QuotaEngine advisory-only; F-S1-1 fail-closed accepted), Settings
reset applies immediately, RPC URL validated inline. App battery
235/235, typecheck exit 0, build exit 0. No real screen-reader
session was run; ARIA semantics were verified in the rendered DOM
and by keyboard probes only.
