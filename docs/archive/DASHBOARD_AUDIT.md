# GasPass Dashboard — Phase 7.1 Verification & Integration Audit

**Date:** 2026-12-07 · **Scope:** dashboard (`app/`, Vite + React + TypeScript),
contracts (`contracts/`, Foundry), SDK (`sdk/`, vitest) — verification only.
**No deployment. No new features. No redesign. No security test weakened or removed.**

**Auditors:** Sergeant 1 (UI/UX, live-browser runs), Sergeant 2 (ABI / accounting /
rejection reconciliation), Sergeant 3 (security scenarios, test runs, fixes, this report).

**Verdict:** the dashboard is **fit for local development use in demo mode**.
All 9 routes render, all security scenarios fail closed at the contract level,
and every defect found in this audit that is fixable in the dashboard has been
fixed and re-verified. Two items remain open and are **not dashboard-fixable**:
the SDK's stale hand-written `SpendSettled` fragment (which keeps the vitest
suite at 54/55) and the SDK decoder gaps — both are SDK-owner follow-ups
(§9). No live chain data is claimed anywhere: there is no deployment, no
bundler, and no indexer (§7).

---

## 1. Test results (exact commands and outputs)

All commands run 2026-12-07 from `~/workspace/pharos-gaspass/`
unless noted. Exit codes are the command's own (not a pipeline's).

| # | Command | Result |
|---|---|---|
| T1 | `npm run build` in `app/` (after all fixes) | **PASS, exit 0** — `tsc` clean + vite built in 4.09 s, 489 modules. One advisory warning only: main chunk 716.82 kB (> 500 kB chunk-size warning; see §6). |
| T2 | `npm run typecheck` in `app/` | **PASS, exit 0** — `tsc -p tsconfig.json --noEmit`, no errors. |
| T3 | `npx tsc -p tsconfig.json --noEmit` in `sdk/` | **PASS, exit 0**. |
| T4 | `npx vitest run` in `sdk/` | **54 passed / 1 FAILED (55 total)** — see §1.1. |
| T5 | `forge test` (Foundry 1.10.1) | **PASS — 297 passed, 0 failed, 0 skipped**, 15 suites, ~66–76 s. Run after the Sergeant 1 fixes (before the final two CSS-only overflow fixes, which cannot affect Foundry tests). |
| T6 | `forge test --fuzz-runs 1000` | **PASS — 297 passed, 0 failed, 0 skipped**, 54.40 s. Invariants 9/9, Attack Arena 10/10, adversarial 17/17 (included in the 297). |

### 1.1 The one failing test (T4) — standing, reproduced 3×

`test/sponsored-call.test.ts` → "foo() executes, settles, and debits exactly
the charged cost", line 141:

```
AssertionError: expected false to be true
expect(status.settlementFound).toBe(true);
```

Reproduced in the full suite and in two isolated re-runs (exit 1 each time),
and it **persists after regenerating the SDK ABIs**. Root cause (proven):
the contract's `SpendSettled` event has 8 fields since the Finding 1 fix
(`postOpGasReserveCost` added), but the hand-written fragment in
`sdk/src/status.ts:56-58` lists 7 — topic0 `0x2424b296…` vs the contract's
`0xda666127…`, so `getLogs` matches nothing and no settlement is ever found.
The identical drift existed in the dashboard (`liveAdapter.ts:86-88`) and
has been fixed there (§5.1); the SDK copy is out of scope for this audit
(§9.1).

---

## 2. Failed checks found by this audit

### 2.1 Sergeant 2 — ABI / accounting (FAIL A4, A5, A6, B2; B5 note)

- **FAIL A4 — stale hand-written `SpendSettled` fragment (dashboard).**
  `app/src/adapters/liveAdapter.ts:86-88` had 7 fields, missing
  `postOpGasReserveCost`; topic0 stale `0x2424b296…` vs actual
  `0xda666127…`. `getLogs` in `getTransactionByHash` (liveAdapter.ts:725)
  could never match a real log → `settlementFound` always false in live
  mode. Same stale fragment in `sdk/src/status.ts:56-58` (proven by the
  failing vitest, §1.1). These two `parseAbiItem` fragments are the ONLY
  hand-written ABI definitions in the dashboard. The `USER_OPERATION_EVENT`
  fragment is correct. **Fixed in the dashboard (§5.1); SDK copy open (§9.1).**
- **FAIL A5 — Finding 1 errors unmapped in the SDK decoder (SDK source).**
  `sdk/src/errors.ts` `ERROR_MAP` has no `PmPostOpGasTooLow` /
  `PmVerificationGasTooLow` (they fall through to generic `UNKNOWN_ERROR`).
  Decoder arg-index bug in the `InvalidStatusTransition` factory: the
  contract declares `(bytes32 policyId, PolicyStatus from, string action)`
  (3 args) but the factory reads `a[2]` as "from" and `a[3]` (undefined)
  as "action"; correct is `a[1]`/`a[2]`. **Not fixed — SDK source, out of
  scope (§9.2).**
- **A6 — rejection reconciliation counts stale.** `rejections-reconciliation.ts`
  claimed 80 error declarations; the actual source count is **82**
  (re-counted in this audit: NFT 4, paymaster 36, registry 13, stream 11,
  defender 11, policy lib 7; entry-point interfaces 0). Its "Unmapped"
  note omitted the 2 Finding 1 errors. **Fixed (§5.4).**
- **FAIL B2 — postOp gas excluded from sponsor-cost reporting (dashboard).**
  `getTransactionByHash` set `totalCostWei` from
  `UserOperationEvent.actualGasCost` only; the reserve-inclusive settled
  cost (`actualGasCost + postOpGasReserveCost`, GasPassPaymaster.sol:1117-1118)
  was never read; `postOpGasReserveCost` / floors / new errors appeared
  nowhere in `app/src/` outside `abis.generated.ts`; `TransactionRecord`
  had no reserve field. **Fixed (§5.2).**
- **B5 note — defender-halted label inconsistency (minor, left as-is).**
  Overview shows `UNKNOWN`, Security Center shows `PAUSED` when the
  defender is halted. Both fail closed; only the label differs. Not
  redesigned, per coordinator decision; recorded here as a known
  inconsistency (§6).

### 2.2 Sergeant 1 — UI/UX (6 distinct bugs; 132 checks run 1 + 49 run 2)

Zero uncaught JS exceptions across both runs. Evidence:
`/tmp/gaspass-audit/shots/`, `/tmp/gaspass-audit/report.json`,
`/tmp/gaspass-audit/report2.json`.

1. **CRITICAL — Mobile hamburger did nothing.** At 375px on all routes,
   clicking the hamburger left `sidebar.open=false`, no scrim; mobile
   users could not navigate except by editing the URL hash. Cause:
   `Layout.tsx` wired the hamburger to `onClick={onCloseMobile}` — there
   was no opener. **Fixed (§5.5).**
2. **HIGH — Horizontal page overflow on all 9 routes at 375px and 761–~880px.**
   375px: `scrollWidth` 450–542 vs 375 on every route (worst: Transactions
   542). 768px: 880; 820px: 880; fits again at 900px. Cause: topnav
   intrinsic min-width ~632px (nowrap title, nowrap subtitle with no
   `min-width:0` on its wrapper, nowrap status item, Refresh button, theme
   toggle) never shrank. **Fixed (§5.6).** During re-verification two
   further overflow mechanisms were found in the same band and fixed in
   the same change: a hidden-but-laid-out tooltip bubble (§5.6b) and
   `.kv` rows in squeezed 2-column cards (§5.6c).
3. **HIGH — Policies "Apply changes" enabled but did nothing (decorative
   control).** After editing a draft field the button became enabled
   (`disabled:false`) but had NO `onClick` handler (`Policies.tsx:184`).
   Click produced no toast, no state change, draft unchanged. The
   disabled state itself was correctly explained by tooltip + muted note;
   only the enabled-but-dead state was defective. **Fixed (§5.7).**
4. **MEDIUM-HIGH — Analytics overflowed at 1440px; stat values showed raw
   float noise.** `scrollWidth` 1493 vs 1440; horizontal scrollbar
   visible. Root cause: stat values rendered unformatted —
   "145.20000000000000384 PHRS" and "10.371428571428571702 PHRS" — unbroken
   330px strings inside 238px grid cells (`.grid.cols-4` scrollWidth 1225
   vs 1152). Both a layout bug and a number-formatting defect (`formatWei`
   output not rounded, despite its doc comment claiming 4 decimals).
   **Fixed (§5.8).**
5. **MEDIUM — Light-theme muted text failed WCAG AA.** `--text-muted`
   `#8a93a3` on light backgrounds: `.topnav-sub` 2.89:1, `.muted` 3.1:1,
   `.card-sub` 3.1:1, `.stat-label` 3.1:1 — all below 4.5:1 for 12–12.5px
   text. Dark theme passed everywhere; light body/secondary/nav/banner
   passed. **Fixed (§5.9).**
6. **LOW — `favicon.ico` 404** (the only failed network request across both
   runs). Cosmetic; no favicon served. **Fixed (§5.10).**

### 2.3 Sergeant 3 — security scenarios (dashboard live path)

Twelve scenarios were tested against BOTH the dashboard and the contracts
(§4). Eleven pass on both sides. One failed on the dashboard live path
only: **postOp accounting failure** — the contract side passes
(`RemediationPostOpGas` suite), but the dashboard's live settlement lookup
could never succeed because of the drifted `SpendSettled` fragment (same
root cause as FAIL A4). **Fixed dashboard-side (§5.1, §5.2).**

---

## 3. Passed checks

### 3.1 Sergeant 1 — UI/UX (headline passes)

All 9 routes render at 1440px dark with correct titles, active nav, no
error panel, DEMO banner. Security Center all 4 tabs work (including Attack
Replay 12 scenario runners; reference search 32→5 for "gas"). Policies
draft edit / change summary / inline error / reset work. Transactions
filter 6→3, row expand, demo-hash lookup, pagination. Sponsorship write
actions disabled with tooltip reasons. Settings theme radio, invalid RPC URL
rejected with error toast, Reset dialog Esc/Cancel. Live-mode disconnected
states verified (RPC-disconnected danger banner, inline Required errors,
ErrorCard with Retry). Query-bar validation, Refresh toast, sidebar collapse.
Dark-theme contrast 5.7–15.7:1 (AA pass). Keyboard focus outlines present.

### 3.2 Sergeant 2 — ABI / accounting / reconciliation

- **Dashboard generated ABIs: CURRENT** — regenerated byte-identical; all 6
  match `forge build` output exactly (registry 70, paymaster 94, stream 39,
  NFT 65, defender 80, entrypoint 6); Finding 1 additions present.
- **B1 — budget arithmetic PASS, with a definition question** (resolved by
  coordinator decision): the dashboard defined `available = total − spent`
  (762.5 displayed); the audit requirement is the conservative
  `available = total − spent − reserved` (718.75 with demo reserved 43.75).
  Overview shows all three numbers side by side. **Definition changed
  (§5.3).**
- **B3 stream states PASS; B4 entitlements PASS; B6 attack-replay separation
  PASS; B7 DEMO labeling / empty states PASS.**
- **C BigInt/decimal conversions PASS** — PHRS fix holds; no other
  decimal-string conversions found (§5.11).

### 3.3 Sergeant 3 — security scenarios (dashboard + contract)

Every contract test cited below passed in both `forge test` and
`forge test --fuzz-runs 1000` (297/297 each). Dashboard behavior was verified
by code inspection against `adapter.ts`, both adapters, and all screens.

| # | Scenario | Dashboard behavior | Contract tests (all PASS) | Verdict |
|---|---|---|---|---|
| S1 | Cancelled stream fallback | Streams shows `CANCELLED` + red "Cancelled — terminal. Accrued quota is forfeited (available reads 0)" banner; quota "(cancelled — contributes 0)"; Overview active streams 0. Live adapter reads `accruedQuota` + `isStreamCancelled` together (R-1). | `test_r1_streamCancelledBeforeValidation`, `test_r1_streamCancelledAfterValidationBeforeInclusion`, `test_r1_streamCancelledImmediatelyBeforeExecution`, `test_r1_baseFallbackAttemptAfterCancellation`, `test_r1_repeatedCancellationAndReplay`, `test_cancelStream_forfeitsRemainder`, `test_cancelStream_isTerminal`, `test_adv_stream_cancelledMidFlightPostOpReverts` | PASS |
| S2 | Disconnected stream | Streams "Connection health" shows RPC `DISCONNECTED` + red banner "Stream state is UNKNOWN — the last known values are not shown as current"; Overview/Security posture fall to `UNKNOWN`, never "Protected". | `test_regression_stream_unwiredValidationReverts`, `test_regression_stream_unwiredEvaluateIneligible`, `test_adv_stream_unwiredRepeatedOpsNeverSpend`, `test_stream_unwiredPaymasterNeverDebitsStream_FINDING` | PASS |
| S3 | Missing stream configuration | Live mode throws `UNCONFIGURED` until all four contract addresses are set (none are — no deployment exists); Streams shows "Not wired"; `streamId: null` → "No stream is linked for this policy and user." | `test_regression_stream_zeroControllerValidationReverts`, `test_checkEntitlement_failsClosedWhenTokenUnwired` | PASS |
| S4 | Invalid stream configuration | `INVALID_INPUT` for malformed 32-byte ids / addresses (query validation + adapter asserts); verification reports `NO_CODE` for addresses without code. | `test_regression_stream_eoaControllerValidationReverts`, `test_regression_stream_wrongContractControllerValidationReverts`, `test_regression_stream_nonexistentStreamValidationReverts`, `test_adv_stream_lyingControllerPostOpReverts`, `test_unknownStreamReverts` | PASS |
| S5 | Expired entitlement | Entitlements shows danger banner "Entitlement expired", `INVALID` badge, `NOT ELIGIBLE`; eligibility derives from registry `checkEntitlement` (authoritative), never balance alone. | `test_attack6_expiredEntitlement`, `test_regression_defect4_expiredEntitlementReturnsFalse`, `test_regression_defect4_paymasterRejectsExpiredEntitlement`, `test_regression_defect4_transferredThenExpiredReturnsFalse`, `test_regression_defect4_boundaryAtExpiryStillValid`, `test_adv_expiry_*` | PASS |
| S6 | Wrong token | "Unsupported — no token wired" banner when `tokenAddress` is null; `checkEntitlement: invalid`. | `test_regression_defect3_wrongTokenIdReturnsFalse`, `test_regression_defect3_eoaTokenReturnsFalse`, `test_regression_defect3_nonERC1155ContractReturnsFalse`, `test_regression_defect3_balanceOfOnlyTokenReturnsFalse`, `test_regression_defect3_unauthorizedHolderReturnsFalse`, `test_checkEntitlement_returnsFalseOnNonContractToken`, `test_adv_entitlement_paymasterAsTokenReturnsFalse` | PASS |
| S7 | Quota exhaustion | Remaining quota renders 0 (never negative); `QUOTA_EXCEEDED` / `SPONSOR_BUDGET_EXHAUSTED` documented in the Security Center reference. | `test_attack1_quotaExhaustion`, `test_attack8_sponsorBudgetExhaustion`, `test_validate_insufficientQuotaReverts`, `test_validate_quotaDrainsAfterSpends`, `test_validate_insufficientBudgetReverts`, `test_validate_insufficientDailySpendReverts` | PASS |
| S8 | PostOp accounting failure | Contract PASS (see §3.3 note). Dashboard live path FAILED before this audit's fixes (FAIL A4/B2); fixed (§5.1, §5.2). Demo rows carry labelled DEMO values; live gas cells show "Not available" rather than estimates. | `RemediationPostOpGas` suite (`test_f1_settledSpendIncludesPostOpReserve`, `test_f1_revertedPostOpLeavesNoPartialSettlement`, `test_f1_streamSplitIncludesReserve`, `test_f1_contextPinsDeclaredReserve`, …), `test_postOp_recordsSpendAndCounts`, `test_postOp_revertedUserOpStillCharged`, `test_adv_stream_splitAccountingExact`, `test_adv_stream_postOpRetryDoesNotDoubleCount` | Contract PASS / dashboard live FIXED |
| S9 | RPC failure | `getConnection()` returns `disconnected`/`error`; App shows a red "RPC disconnected" banner stating panels show UNKNOWN/error rather than stale data; reads throw `AdapterError` `RPC_UNREACHABLE`, rendered by `ErrorCard` with retry. | **No contract test covers this** — RPC failure is off-chain by nature; stated explicitly, not a gap in the suite. | PASS (dashboard) / N/A (contract) |
| S10 | Stale cached contract state | **No contract-data caching exists anywhere** — `useLoad` refetches on every `refreshTick`, clears data to `null` on error, and shows skeletons (never old numbers) while loading; StatusBar shows "Updated \<time\>" only after a manual refresh; only theme/data-source/RPC-override are persisted, never chain data. | N/A | PASS |
| S11 | Duplicate UserOperation display | Table rows keyed by `userOpHash`; live history lists are unavailable without an indexer (explicit empty state, never invented rows); point lookup returns a single record (`logs[0]`). No dedup code exists and none is needed given single-source lists; demo rows have unique hashes. | `test_attack5_replayAttempt`, `test_replay_markUsedAndIsReplayed`, `test_replay_onlyAllowlistedPaymasterOrAdmin`, `invariant_replayNeverDoubleCounts` | PASS (with the no-dedup-code note) |
| S12 | Unauthorized write attempts | **No write path exists at all** — Sponsorship "Pause paymaster" / "Top up EntryPoint deposit" / "Revoke policy" buttons are disabled with read-only tooltips; Policies "Apply changes" is disabled (§5.7); no wallet is connected. | `test_attack4_unauthorizedWallet`, `test_config_settersOnlyOwner`, `test_adminConfig_onlyAdmin`, `test_setRegistry_onlyOwnerAndNonzero`, `test_setEntitlementToken_onlyAdmin`, `test_tokenConfig_adminOnlyAndEvents` | PASS |

---

## 4. Fixed defects

### 5.1 FAIL A4 — dashboard `SpendSettled` fragment (critical)

`app/src/adapters/liveAdapter.ts:86-88`: fragment now lists all 8 fields,
adding `uint256 postOpGasReserveCost`, matching the generated ABI exactly.
**Re-verified:** the fixed fragment's topic0 computes to
`0xda666127…` (was `0x2424b296…`); a log encoded with the contract's 8-field
event (from the generated ABI) decodes cleanly through the fixed fragment,
with `postOpGasReserveCost` reading correctly. No other hand-written ABI
fragment exists in the dashboard besides this one and the (correct)
`USER_OPERATION_EVENT` fragment.

### 5.2 FAIL B2 — reserve-inclusive sponsor cost (high)

- `liveAdapter.getTransactionByHash` decodes `postOpGasReserveCost` from the
  `SpendSettled` log and reports `totalCostWei = settlement.actualGasCost +
  postOpGasReserveCost` when a settlement is found (falling back to the
  `UserOperationEvent` total when none is found).
- `TransactionRecord` gained optional `postOpGasReserveCost?: bigint`
  (`adapter.ts`), with doc comments on both the reserve field and the
  reserve-inclusive `totalCostWei` definition.
- Transaction Explorer detail view shows a "postOp gas reserve" row and an
  updated "Total sponsor cost" tooltip explaining the reserve-inclusive
  definition. Demo rows show "—" (no reserve recorded for invented rows).
- **Re-verified:** decode round-trip confirms
  `actualGasCost + postOpGasReserveCost == streamPortion + basePortion`
  (test vector 1,000,000 + 50,000 = 1,050,000). A live-chain run was not
  possible (no deployment exists); fragment, decoder, and formula are
  verified, the RPC leg is not.

### 5.3 B1 — budget `available` definition (high)

Conservative definition `available = total − spent − reserved` implemented
in `liveAdapter.getBudget` (saturating at 0; an unlimited reserved quota
commits the whole remaining budget, so available is 0) and in
`demoAdapter.getBudget` (now computed, not hardcoded). `Budget.available`
doc comment updated in `adapter.ts`. The Overview hero sub documents the
definition next to the value: "available = total − spent − reserved".
**Demo hero changes 762.5 → 718.75 PHRS** (1000 − 237.5 − 43.75) — the
corrected figure, not a regression. Verified in exact BigInt arithmetic.
Note: the demo `sponsorBudgetRemaining` (762.5) is a different field
(registry `total − spent`) and is not rendered by any screen; left untouched.

### 5.4 A6 — reconciliation count + doc nits (minor)

- `app/src/rejections-reconciliation.ts`: error-declaration count corrected
  80 → **82** (re-counted from source in this audit), and a new "Unmapped:
  paymaster Finding 1 gas-floor errors (2)" note lists `PmPostOpGasTooLow`
  / `PmVerificationGasTooLow` (SDK decoder surfaces them as
  `UNKNOWN_ERROR`; SDK-owner follow-up, §9.2).
- `app/scripts/generate-abis.mjs`: header corrected — `entryPointV07Abi`
  is the 6 functions actually in `IEntryPointV07.sol` (`addStake`,
  `balanceOf`, `depositTo`, `unlockStake`, `withdrawStake`, `withdrawTo`);
  it contains neither `getDepositInfo` nor `validatePaymasterUserOp` /
  `postOp`. (Minor nit from Sergeant 2: `entryPointV07Abi` is generated but
  imported by nothing — left as-is; it is part of the generated seam.)

### 5.5 Sergeant 1 fix 1 — mobile hamburger (critical)

`Layout.tsx`: the hamburger now calls a new `onOpenMobile` prop
(`App.tsx` passes `() => setMobileOpen(true)`), mirroring the existing
close path; previously it called `onCloseMobile`. **Re-verified live in
headless Chromium at 375px:** before click `sidebar.open=false`, no scrim;
after click `open=true`, scrim present and visible; clicking "Analytics"
in the drawer navigates (`#/analytics`) and closes the drawer.
Screenshot: `/tmp/gaspass-audit/s3-shots/mobile-375-drawer-open.png`.

### 5.6 Sergeant 1 fix 2 — topnav / page overflow (high)

- `.topnav-titles` wrapper gained `min-width: 0` (plus `overflow: hidden`
  as a guard) so the subtitle ellipsis-truncates instead of forcing page
  overflow.
- At `≤880px` the topnav status item and subtitle are hidden (covers the
  761–880px band where the 248px sidebar leaves ~520px, and the ≤760px
  drawer mode).
- At `≤480px` the Refresh button becomes icon-only (label wrapped in
  `span.btn-label`, hidden by CSS) so the title still fits at 375px.
- **(b) Tooltip bubble:** the hidden tooltip bubble (`.tooltip .tip`) was
  `opacity: 0` but still laid out, so its 260px width extended the page's
  scrollable overflow area wherever a tooltip sits near the right edge
  (the 768px Sponsorship offender). It is now `display: none` until
  `:hover` / `:focus-within`. Verified the tooltip still appears on both
  hover and keyboard focus (bubble inside the viewport at 1440px).
- **(c) Squeezed `.kv` rows:** at 768–820px the 2-column card grid left
  ~232px cards, and a nowrap badge inside a `.kv` `dd` (grid item,
  `min-width: auto`) forced its track wider than the page (the Streams /
  Entitlements offenders). `.grid.cols-2` now collapses to one column at
  `≤880px`, matching the existing `≤760px` rule.
- **Re-verified live (headless Chromium, all 9 routes × 375/768/820/1440px,
  36 combinations): 0 overflows** (was 5/36 after the topnav-only fix:
  768px sponsorship 804, streams 809, entitlements 813; 820px streams
  835, entitlements 839). Topnav title confirmed unclipped at 768px
  ("Transaction Explorer", scrollWidth == clientWidth == 153px).

### 5.7 Sergeant 1 fix 3 — Policies "Apply changes" (high)

The button is now **unconditionally disabled** (`disabled`, no enabling
expression, no handler added — no fake handler, per coordinator decision),
consistent with the Sponsorship write actions; the existing tooltip and
muted-note explanation are unchanged. **Re-verified live at 1440px:**
disabled before editing and disabled after editing `maxGasPerTx` to
2,500,000 (draft change summary still appears); `hasOnClick: false`.

### 5.8 Sergeant 1 fix 4 — Analytics float noise + overflow (medium-high)

`formatWei` (format.ts) now rounds half-up to **4 decimal places in exact
BigInt arithmetic** (1 unit of the 4th decimal = 10¹⁴ wei; `formatEther`
then prints at most 4 decimals), matching its long-standing doc comment.
The noise originated in demo data generation (float → BigInt) and is now
rounded at the display layer, not by editing demo data. `.stat-value`
also gained `overflow-wrap: anywhere` as a guard. **Re-verified live at
1440px:** stat values read "145.2 PHRS", "607", "18", "10.3714 PHRS" (no
value matches `\d+\.\d{5,}`); `scrollWidth` 1425 ≤ 1440 (was 1493).

### 5.9 Sergeant 1 fix 5 — light-theme muted contrast (medium)

Light `--text-muted` darkened `#8a93a3` → **`#5f6b7a`** (still visibly
lighter than `--text-secondary` `#5b6472`, preserving the hierarchy).
Contrast ratios computed in Node and spot-checked live in the browser
(computed color `rgb(95, 107, 122)`): **5.43:1 on #ffffff, 5.06:1 on
# f6f7f9, 4.75:1 on #eef0f3** — all ≥ 4.5:1 (was 2.89–3.1:1). Dark theme
untouched (`#9299a8`: 6.50:1 / 5.70:1, still passing).

### 5.10 Sergeant 1 fix 6 — favicon (low)

Inline SVG data-URI favicon added to `app/index.html` (indigo rounded
square with the "G" brand mark, matching the sidebar). **Re-verified
live:** `link[rel="icon"]` present with a `data:` href; **zero failed
requests** across the full verification run (was the only 404).

### 5.11 PHRS decimal BigInt fix — verified holding

The demo adapter's `PHRS` helper parses decimals as strings into BigInt
(no floats). Re-verified against viem's `formatEther`:
`PHRS('42.5')` = exactly `42500000000000000000` wei, `formatWei` →
`"42.5 PHRS"`; combined `43.75`, available `718.75` (after §5.3), spent
`237.5` all exact. The built bundle contains the demo literals
(`42.5`, `43.75`, `762.5`, `237.5`), and `vite preview` serves the
production build HTTP 200. Precision note: the literal `42.5 PHRS`
renders on the **Streams** screen ("Base remaining"); the Overview hero
renders 718.75 available / 1000 total / 237.5 spent and "reserved for the
queried user" 43.75 PHRS (42.5 base + 1.25 stream).

---

## 6. Remaining limitations

- **No deployment, no live data.** There is no GasPass deployment on
  Atlantic; live mode refuses to read until four contract addresses are
  configured. Everything labelled live is read-only code, not a verified
  chain state. Atlantic compatibility itself is **unverified** (PUSH0 /
  Cancun-target risk documented in `foundry.toml`; chain-ID discrepancy
  688689 vs 688688 in Pharos docs).
- **No bundler.** No public ERC-4337 bundler exists for Pharos Atlantic
  (docs/BUNDLER.md); the dashboard never needs one (reads only) and never
  claims one exists. A self-hosted bundler would additionally need a
  Debug-API RPC (the public RPC lacks `debug_traceCall`).
- **No indexer.** Transaction history, security events, policy history,
  and utilization series have no on-chain source in live mode; the adapter
  returns explicit "unavailable" empty states, never invented rows.
- **SDK vitest stands at 54/55** (§1.1, §9.1) until the SDK owner fixes
  the fragment.
- **B5 label inconsistency** (§2.1): defender halted renders `UNKNOWN` on
  Overview vs `PAUSED` in the Security Center. Both fail closed; left
  as-is by decision.
- **Tooltip bubble while hovered on narrow screens:** the bubble is now
  `display: none` when hidden (so it no longer affects `scrollWidth`),
  but while hovered it is centered on its trigger and can extend past the
  viewport edge on narrow screens until the pointer leaves. Transient and
  cosmetic; document `scrollWidth` is unaffected when hidden.
- **Build advisory:** main chunk 716.82 kB (gzip 204.61 kB) exceeds Vite's
  500 kB chunk-size warning; code-splitting is a future optimization, not
  a defect.
- **Demo data is invented.** All demo values (budgets, quotas, events,
  utilization) are fixed sample data for UI development, labelled DEMO on
  every screen; demo transaction gas figures are illustrative, not measured.
- **Live settlement path verified statically, not on-chain** (§5.1, §5.2):
  fragment topic0, decoder round-trip, and the reserve formula are proven;
  the RPC leg cannot be exercised without a deployment.

---

## 7. Live vs demo data inventory

| Item | Demo (default) | Live (`VITE_DATA_SOURCE=live`) |
|---|---|---|
| Source | Fixed invented data in `demoAdapter.ts`; never touches the network | Read-only viem calls via `liveAdapter.ts` against the generated ABIs |
| Connection | Reports "disconnected (demo)" | `getChainId` + `getBlockNumber`; chain mismatch → `error` state |
| Verification | Always unverified | `verified` only when every configured address carries code AND chain id matches |
| Budget / policy / quota / stream / entitlement / paymaster | Invented values (policy `0x1111…`, user `0x1111…`, stream `0x2222…`) | Registry / paymaster / stream-controller / NFT reads; `NOT_FOUND` / `READ_FAILED` as `AdapterError`, never zero-filled |
| Transactions, security events, policy history, utilization | Invented sample rows (labelled DEMO) | **Unavailable** — explicit empty state with reason (no indexer) |
| Single-UserOp lookup | Demo list lookup | EntryPoint `UserOperationEvent` + paymaster `SpendSettled` log scan (bounded point lookup, not a history scan) |
| Defender / spend & failure rates | Invented values | Defender reads; `null` / `UNCONFIGURED` when no defender is wired |
| Security posture | Always `UNKNOWN` | `PROTECTED` only when live + verified + paymaster live + no critical recent events; otherwise `UNKNOWN` / `PAUSED` / `AT RISK` |
| Writes | None — no wallet, no transactions | None — same; all write buttons disabled |
| Contract addresses | Obviously fake `0x1111…`–`0x8888…` | None configured (no deployment exists); required via `.env`, never hardcoded |
| Network facts used | Chain 688689, RPC `https://atlantic.dplabs-internal.com`, EntryPoint v0.7.0 `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | Same verified facts (docs/PHAROS_COMPATIBILITY.md) |

---

## 8. ABI verification status

- **Dashboard `app/src/abis.generated.ts`: CURRENT.** Regenerated via
  `npm run generate:abis` — diff 0 lines, byte-identical. All 6 ABIs match
  `forge build` output exactly: registry 70, paymaster 94, stream 39, NFT
  65, defender 80, entrypoint 6. Finding 1 additions present
  (`postOpGasReserveCost` in `SpendSettled`, `POST_OP_GAS_FLOOR`,
  `VALIDATION_GAS_FLOOR`, `PmPostOpGasTooLow`, `PmVerificationGasTooLow`).
- **SDK generated ABIs:** regenerated during this audit (allowed: generated
  files only). Sergeant 2 re-verified with a Node loader +
  regenerate-and-diff and reports them **CURRENT (not stale)** — the
  earlier regeneration was a no-op. The SDK's stale piece is only the
  hand-written fragment (§9.1) and the decoder gaps (§9.2).
- **Hand-written ABI fragments:** exactly two `parseAbiItem` fragments
  exist in the dashboard — `USER_OPERATION_EVENT` (correct) and
  `SPEND_SETTLED_EVENT` (was stale, fixed §5.1, topic0 now matches the
  contract). The same stale fragment exists in the SDK (§9.1).
- **Generator doc nit fixed:** `generate-abis.mjs` header no longer claims
  `getDepositInfo` exists in `IEntryPointV07.sol` (§5.4).

---

## 9. Security issues requiring contract / SDK changes

These are **not fixed in this audit** (SDK source is out of scope; no
contract change was required). They are recorded here as owner follow-ups
with file/line evidence.

### 9.1 SDK stale `SpendSettled` fragment — blocks the vitest suite

`sdk/src/status.ts:56-58` — the `SPEND_SETTLED_EVENT` fragment lists 7
fields; the contract event (`GasPassPaymaster.sol:347`) has 8
(`postOpGasReserveCost`). Topic0 mismatch (`0x2424b296…` vs `0xda666127…`)
means `getSpendSettlement` / `waitForUserOperation` never find a
settlement. **Fix:** add `uint256 postOpGasReserveCost` to the fragment
(the dashboard's identical fix, §5.1, is the reference). Until fixed, the
SDK suite stands at **54/55** (§1.1) and any SDK consumer relying on
settlement lookup silently reports "not settled". Note the SDK's own
comment in `status.ts` claims the vitest suite would catch drift — it did
catch it (the test fails); the fix was not in this audit's scope.

### 9.2 SDK decoder gaps — `sdk/src/errors.ts`

- `ERROR_MAP` has no `PmPostOpGasTooLow` / `PmVerificationGasTooLow`
  (declared at `GasPassPaymaster.sol:401,406`). A UserOp rejected for
  declaring paymaster gas below the Finding 1 floors decodes to generic
  `UNKNOWN_ERROR` instead of a specific code. **Fix:** map both errors to
  dedicated codes (or to `GAS_BOUND_EXCEEDED` if no new codes are wanted).
- `InvalidStatusTransition` factory arg-index bug: the contract declares
  `(bytes32 policyId, PolicyStatus from, string action)` (3 args) but the
  factory reads `a[2]` as "from" and `a[3]` (undefined) as "action".
  Correct indices are `a[1]` / `a[2]`. **Fix:** correct the indices; add
  a decoder unit test for this error.

### 9.3 No contract changes required

No finding in this audit requires a contract change. The contract suite
(297/297, fuzz 1000) passes, including the Finding 1 postOp-accounting fix
and the R-1 stream-cancellation fix. The two gas floors
(`VALIDATION_GAS_FLOOR` / `POST_OP_GAS_FLOOR`, 300k/500k) are enforced at
validation; the dashboard surfaces their errors only via the SDK decoder
gap in §9.2.

---

## 10. Evidence

- This report: `~/workspace/pharos-gaspass/DASHBOARD_AUDIT.md`
- Sergeant 1 raw evidence: `/tmp/gaspass-audit/shots/`,
  `/tmp/gaspass-audit/report.json`, `/tmp/gaspass-audit/report2.json`
- Sergeant 3 re-verification (headless Chromium via CDP, production
  build served by `vite preview`): `/tmp/gaspass-audit/s3-report.json`
  (36-combination overflow sweep, hamburger, Policies, Analytics, light
  theme, favicon), screenshots `/tmp/gaspass-audit/s3-shots/`
  (`mobile-375-drawer-open.png`, `desktop-1440-analytics.png`)
- Fragment / decode / arithmetic checks: `/tmp/verify-fixes.cjs`
  (topic0 match, decode round-trip, reserve formula, 718.75 PHRS)
- Files changed by this audit (dashboard only): `app/src/adapters/
  liveAdapter.ts`, `app/src/adapters/demoAdapter.ts`, `app/src/adapter.ts`,
  `app/src/screens/Overview.tsx`, `app/src/screens/Policies.tsx`,
  `app/src/screens/TransactionExplorer.tsx`, `app/src/components/Layout.tsx`,
  `app/src/App.tsx`, `app/src/format.ts`, `app/src/index.css`,
  `app/src/rejections-reconciliation.ts`, `app/scripts/generate-abis.mjs`,
  `app/index.html`; generated files regenerated: `sdk/src/
  inspection-abis.generated.ts`, `sdk/src/abis.generated.ts`
  (regeneration only, no SDK source touched).
