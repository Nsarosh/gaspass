# Phase 8.5.11 — Test Results (Verification Sergeant, landed tree)

**HEAD:** `fefda22` (Phase 8.5.10) + 6 untracked files from Sergeants 1–2
(no commit yet; coordinator commits once at the end). **NOT committed.**
Local only: no deployment, no live tx, no Mainnet, no PHRS, no keys, no
paid services, $0.

**Toolchain:** Foundry 1.10.1 (`~/.foundry/bin`), solc 0.8.24, optimizer
200 runs, Cancun. Node for SDK/dashboard (vitest 3.2.7, TypeScript 5.7.0).

**What this phase added (all untracked, no tracked file modified —
`git diff` empty; `git status` shows only the 6 files below):**

| File | Sergeant | Content |
|---|---|---|
| `docs/F_S1_1_ACCEPTANCE.md` | 1 | F-S1-1 option (a) acceptance record |
| `docs/F_S1_1_REDEPLOY_RECOVERY.md` | 1 | Redeploy recovery runbook |
| `scripts/DetectBrickedPaymaster.s.sol` | 1 | Off-chain brick detector (script + `BrickDetector` library) |
| `tests/regression/Phase8511BrickDetector.t.sol` | 1 | Detector tests |
| `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` | 2 | D-3–D-6 adoption record |
| `tests/regression/Phase8511D3D6Adoption.t.sol` | 2 | D-3 single-`E_p` pins |

No contract, SDK, dashboard, script (other than the new detector), or
config file was changed. No security property was weakened; no floor or
limit was adjusted.

## 1. Headline results

| Suite | Result |
|---|---|
| Foundry full suite | **769 passed / 0 failed / 2 skipped (771 total), 49 suites, ~132 s** (8.5.10 baseline: 761/0/2, 763 total, 47 suites — delta is exactly the 8 new tests in 2 new suites) |
| SDK vitest | **142 passed / 0 failed, 11 files** (unchanged) |
| SDK typecheck (`tsc --noEmit`) | **clean** |
| Dashboard (`app/`) typecheck (`tsc --noEmit`) | **clean** |

Full-suite log: `/tmp/8511-full-suite.log` (49/49 suites `ok`, zero
`[FAIL]` lines). The 2 skipped tests are in the same suite as the
8.5.10 baseline. A separate pre-landing baseline run on `fefda22`
reproduced 761/0/2 exactly before the new files landed.

## 2. Foundry — new tests this phase (run independently, not copied)

| File | Tests | Result |
|---|---|---|
| `tests/regression/Phase8511BrickDetector.t.sol` (S1, F-S1-1 monitor) | 6 | **6/6 pass** |
| `tests/regression/Phase8511D3D6Adoption.t.sol` (S2, D-3 pins) | 2 | **2/2 pass** |
| `tests/regression/Phase859SizeLimit.t.sol` (EIP-170 + init-code + codehash, unchanged) | 4 | **4/4 pass** |
| **Total, new 8.5.11 tests** | **8** | **8/8 pass** |

### 2.1 BrickDetector tests — what each proves

- `test_detector_healthyUnitNotFlagged` — clean mediated-only unit:
  `Healthy`, `SHORT_obs == 0`, `E_p == D_live == 10 ether`, δ/H_halt
  read from the paymaster (0.001 / 0.06 ether).
- `test_detector_brickedAboveDeltaDetected` — 0.002 ether direct
  deposit: `BrickedSurplus`, `SHORT_obs == -0.002 ether`, and the brick
  is cross-checked, not just detector opinion — paused
  `rebaselineDeposit()` reverts `UnaccountedSurplus(-0.002 ether, δ)`.
- `test_detector_inBandGapNotFlagged` — 0.0005 ether direct deposit:
  `Healthy` (in-band gap tolerated, as validation tolerates it).
- `test_detector_boundaryExactlyDeltaIsHealthy` — exactly δ: `Healthy`
  (`SHORT_obs == -δ` is inside the band).
- `test_detector_boundaryDeltaPlusOneWeiIsBricked` — δ + 1 wei:
  `BrickedSurplus` (boundary pinned to a single wei).
- `test_detector_shortfallSideBoundaries` — pure `classify`:
  `H_halt` healthy, `H_halt + 1 wei` → `HaltedShortfall` (distinct
  from the F-S1-1 brick), both lower edges agree.

### 2.2 D-3 adoption tests — what each proves

- `test_d3_singleEpIdentityAcrossTransitions` — the identity
  `expectedDeposit() == fundedTotal + ledgerAdjustment − settledSpent
  − withdrawnTotal` (and the library pure form agrees) at baseline and
  across a mediated funding (+2 ether), a gated withdrawal (−1 ether),
  and a settlement; `shortObserved() == 0` after a clean settle.
- `test_d3_epIsNotTheEscrowSetAside` — `E_p == 10 ether` after funding
  10 ether; it equals neither the holdback `H_p` nor the float target
  `H = 0.0406286 ether`.

### 2.3 Mutation checks — independently reproduced (not copied)

Both sergeants claimed mutation checks; the Verification Sergeant
re-ran each one and reproduced the claimed failure, then restored the
tree (verified by diff — no mutation remains):

- **S1:** flipping `<` to `<=` in `BrickDetector.classify`
  (`scripts/DetectBrickedPaymaster.s.sol:126`) fails exactly the 2
  boundary tests S1 named (`test_detector_boundaryExactlyDeltaIsHealthy`,
  `test_detector_shortfallSideBoundaries`); the other 4 pass.
  Restored from backup; `diff` empty.
- **S2:** dropping `- int256(settledSpent)` from `expectedDeposit()`
  (`contracts/GasPassPaymaster.sol:1861`) fails
  `test_d3_singleEpIdentityAcrossTransitions` with the exact values S2
  quoted (`11000000000000000000 != 10989618722000000000` after the
  settle); the other test passes. Restored with `git checkout`;
  `git diff` empty.

### 2.4 Detector script — smoke test (no live network, $0)

`forge script scripts/DetectBrickedPaymaster.s.sol` with no env var
reverts `MissingPaymasterAddress()`; with
`GASPASS_PAYMASTER_ADDRESS=0x...0001` (codeless) reverts
`PaymasterHasNoCode(...)`. The script entry point executes and its
guard rails work. A live run against a real paymaster was NOT possible
(no deployment exists) and is not claimed here — the library's
classification is covered by the 6 tests above.

### 2.5 Detector / on-chain mirror — verified at the code level

The detector reads the exact validation quantity: `shortObserved()`
(`GasPassPaymaster.sol:1868`, `E_p − D_live`) and
`shortObservedAtValidation(prefund) = shortObserved() − prefund`
(`:2042`); `_checkFundingLedger` (`:2055-2062`) reverts on strict
`shortObs < -δ` / `shortObs > H_halt` — exactly `BrickDetector.classify`.
At prefund 0 the detector cannot disagree with validation about
whether an op would halt. δ / H_halt are read from the paymaster
(`FUNDING_DELTA = 0.001 ether`, `:608`; `FUNDING_HALT_BOUND = 0.06
ether`, `:619`), never hard-coded in the detector.

## 3. Contract sizes (`forge build --sizes`, landed tree)

| Contract | Runtime (B) | Init (B) | Runtime margin (B) | Init margin (B) |
|---|---|---|---|---|
| GasPassPaymaster | **24,490** | 25,893 | **86** (limit 24,576, EIP-170) | 23,259 (limit 49,152, EIP-3860) |
| GasPassPaymasterLib | 20,467 | 20,520 | 4,109 | 28,632 |
| GasPassRegistry | 19,976 | 20,198 | 4,600 | 28,954 |
| SelfDefendingController | 10,893 | 11,521 | 13,683 | 37,631 |
| SponsorshipReservation | 11,154 | 11,804 | 13,422 | 37,348 |
| GasStreamController | 5,694 | 6,176 | 18,882 | 42,976 |
| GasPassNFT | 7,716 | 8,745 | 16,860 | 40,407 |

Identical to 8.5.10 to the byte (no contract code changed this phase).
**FLAG (unchanged):** paymaster margin is 86 B — thin; the size test
(4/4) is the guard. The detector is a script, not deployed bytecode;
it does not affect these sizes.

## 4. Gas measurements — validate

Measured in `GasProfilesPhase84Test` (13 tests, 13/13 pass), landed
tree. Values are IDENTICAL to 8.5.10 (no validation-path code changed).

### 4.1 Worst case: Method M2 (landed) vs Method A (transparency)

| Measurement | Value (gas) | vs 300,000 floor |
|---|---|---|
| **M2 (landed)** — pre-encoded raw staticcall, mimicking the EntryPoint's call | **297,329** | **passes, headroom 2,671 gas = 0.89% — FLAG critically thin** |
| Method A — direct pranked Solidity call (same tree, same setup) | **300,710** | **BREACHES the floor by 710 gas** |

Method A re-measured this phase with a temporary probe
(`tests/gas/Probe8511MethodA.t.sol`, inheriting the gas test's fixture
and replicating test (9)'s setup with `_measureValidateOn`): **300,710**,
exactly the 8.5.10 value. The probe was **deleted** after the run; the
tree is back to the 6 files above. The M2 pass still depends entirely
on the J27 methodology (confirmed in 8.5.10); if M2 were rejected, the
4 worst-case tests stay red under Method A.

### 4.2 All validate paths (`GasProfilesPhase84Test`, Method A except worst case)

| Path | Gas |
|---|---|
| Normal (base-only) | 269,916 |
| Stream (1 h accrued) | 273,537 |
| NFT entitlement | 241,230 |
| Reservation (base-only) | 231,638 |
| Reservation (with-stream) | 276,382 |
| Revoked policy (gas-to-revert) | 36,507 |
| Expired entitlement | 241,246 |
| **Worst-case valid path (M2)** | **297,329** |

All non-worst-case validate paths pass the 300k floor under Method A.
The validate frame is unchanged from 8.5.10 (291,752) by construction:
no contract code changed and the M2 value reads identically.

## 5. Gas measurements — postOp (Method A throughout)

Measured in `GasProfilesPhase84Test`; ctx from a real validate on the
same setup; worst-case setup = entitlement + stream split +
reservation + 2-call batch, per-policy unit defender (true path, J28).

| Path | Gas | vs 650,000 floor |
|---|---|---|
| Success (base-only) | 426,255 | passes |
| Revert, cancelled stream (opSucceeded) | 107,094 | passes |
| Revert, cancelled stream (postOpReverted retry) | 100,592 | passes |
| Worst-case valid path (opSucceeded) | 596,858 | passes |
| **Worst-case (opReverted) — binding worst case** | **626,456** | **passes, headroom 23,544 gas = 3.62%** |
| Worst-case, revoke tripwire (opReverted) | 604,306 | passes |
| Worst-case, settle revert (opSucceeded) | 516,755 | passes |

Identical to 8.5.10 to the gas. The 700k floor is retained (626,456
vs 700,000: headroom 73,544 gas = 10.5%). The retired 524,070 figure
stays retired (J29).

## 6. S1/S2 code citations — spot-checked by grep (not taken on trust)

- **D-5:** no timelock exists. `TimelockController` appears only in the
  vendored OpenZeppelin library (never imported by project code) and in
  comments (`contracts/GasPassPaymaster.sol:476, 1728-1731, 1789-1793`;
  `scripts/DeployPerPolicyUnit.s.sol:59`). No contract reads a timelock
  address; no deploy script deploys one. CH-9 key collapse stands.
- **D-3:** single-`E_p` header (`GasPassPaymaster.sol:862-867`),
  `expectedDeposit()` (`:1860-1862`), library pure form
  (`GasPassPaymasterLib.sol:544-551`) — all as cited.
- **D-4:** `0.00403` occurs only in the comment at
  `GasPassPaymaster.sol:450-451` ("must NOT be used"); live float
  target `FUNDING_FLOAT_TARGET = 0.0406286 ether` (`:627`, lib `:213`).
  No B-PM path exists in code.
- **D-6:** `feeCeiling` storage (`GasPassPaymaster.sol:813`, default 0);
  `"feeCeiling-unset"` (`GasPassPaymasterLib.sol:1511-1512`) and
  `"basefee-above-feeCeiling"` (`:1519-1520`); deploy script documents
  `GASPASS_UNIT_FEE_CEILING_WEI` as deployment-wide (`:90-92`), reads it
  once (`:469`), aborts on 0 with `ProcedureRequiresFeeCeiling`
  (`:231`); `setFeeCeiling` is owner-only and frozen while live (CH-44,
  `:1573-1578`).
- **Runbook Step 2:** `receive()` exists (`GasPassPaymaster.sol:1327`);
  `withdrawFromEntryPoint` (`:1733`) is owner-only, takes the `min` of
  the two allowances, reverts `WithdrawalExceedsAttributableFloat`,
  pays the custody recipient (`withdrawTo`), and debits
  `withdrawnTotal` — so `SHORT_obs` is invariant under withdrawal, as
  the runbook claims.

## 7. What was NOT verified here (honest boundary)

- The detector was not run against a live paymaster (no deployment
  exists); its live behaviour is covered only by the 6 tests + the
  code-level mirror check (§2.5) + the error-path smoke test (§2.4).
- The runbook's deployment-time steps (Steps 1–7) were not executed
  live and cannot be locally — their code claims were spot-checked
  (§6) but the procedure itself is unexecuted.
- The acceptance record's prose rationale (§3, option (a) over (b))
  and the adoption record's §5/§10 quotations were read and checked
  against the cited code, not re-derived from first principles; the
  D-3 re-derivation (D-1, GATE-HOT, D-13 bound) is explicitly closer
  12's job, not claimed here.
- **Documentation gap (flagged, not fixed — not my deliverable):**
  `docs/PHASE_8_5_11_D3_D6_ADOPTION.md` still contains the unfilled
  placeholder `{FULL_SUITE_COUNTS}` in its "Test evidence" section.
  The verified numbers are in §1 above (769/0/2, 49 suites); the
  coordinator should have Sergeant 2 fill it in.

## 8. Still open / flags (not hidden)

- **Validation headroom 0.89% (M2)** — critically thin; Method A
  breaches by 710 gas. Any validation-path addition re-opens the floor.
- **PostOp headroom 3.62%** — thin.
- **Paymaster size margin 86 B** — thin; the size test is the guard.
- **F-S1-1 decision provenance — read this.** The acceptance record
  (§4) states the user was asked twice, then directed "Sob pass kor"
  without picking an option; option (a) was taken as the **fail-closed
  default under a general directive**, NOT as an explicit owner choice
  of (a) over (b), and is recorded as revisitable. The ledger update
  carries this provenance; closer 12 / the owner may revisit it.
- **D-5 not instantiated** (no timelock, no multisig address); **D-6
  value unset**; **D-4 live PHRS cost unmeasured**; **D-3 re-derivation
  not claimed** — all recorded as deployment-time inputs / closer-12
  work in the adoption record and the ledger update.
- **B2-9r (NP)** — enumeration completeness not proven.
- **Verdict stays FAIL until closer 12 passes.** Nothing here
  authorises deployment or submission. No deployment, no live tx, no
  Mainnet, no PHRS, no keys, no paid services, $0 spent. External
  blockers unchanged (competition link, testnet-only deployer wallet,
  PHRS funding, alternate Atlantic RPC / Debug-API key, git remote URL).
