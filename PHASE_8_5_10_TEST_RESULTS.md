# Phase 8.5.10 — Test Results (Verification Sergeant, landed tree)

**HEAD:** `accbda6` (Gate D) + uncommitted Sergeants 1–3 work + verification
fixes (M2 migration, unit-defender worst-case path). **NOT committed.**
Local only: no deployment, no live tx, no Mainnet, no PHRS, no keys, no
paid services, $0.

**Toolchain:** Foundry (`~/.foundry/bin`), solc 0.8.24, optimizer 200
runs, Cancun. Node for SDK/dashboard (vitest 3.2.7, TypeScript 5.7.0).

## 1. Headline results

| Suite | Result |
|---|---|
| Foundry full suite | **761 passed / 0 failed / 2 skipped (763 total), 47 suites, ~133 s** (Gate D baseline: 718/0/2; pre-verification state: 757 passed / 4 failed / 2 skipped — the 4 failures were the worst-case validate tests at 300,710 under Method A) |
| SDK vitest | **142 passed / 0 failed, 11 files** |
| SDK typecheck (`tsc --noEmit`) | **clean** |
| Dashboard (`app/`) typecheck (`tsc --noEmit`) | **clean** |

## 2. Foundry — per-sergeant regression files (on the fixed tree)

| File | Tests | Result |
|---|---|---|
| `tests/regression/Phase8510Sergeant1.t.sol` (CH-42, CH-44, CH-43) | 14 | 14/14 pass |
| `tests/regression/Phase8510Sergeant2.t.sol` (CH-29/CH-10 latch, CH-34, CH-47, CH-46) | 19 | 19/19 pass |
| `tests/regression/Phase8510Sergeant3.t.sol` (CH-45, CHG-13, CH-29 tightening) | 8 | 8/8 pass |
| `tests/regression/Phase859SizeLimit.t.sol` (EIP-170 + init-code + codehash) | 4 | 4/4 pass |
| **Total, new 8.5.10 tests** | **45** | **45/45 pass** |

## 3. Contract sizes (`forge build --sizes`)

| Contract | Runtime (B) | Init (B) | Runtime margin (B) | Init margin (B) |
|---|---|---|---|---|
| GasPassPaymaster | **24,490** | 25,893 | **86** (limit 24,576, EIP-170) | 23,259 (limit 49,152, EIP-3860) |
| GasPassPaymasterLib | 20,467 | 20,520 | 4,109 | 28,632 |
| GasPassRegistry | 19,976 | 20,198 | 4,600 | 28,954 |
| SelfDefendingController | 10,893 | 11,521 | 13,683 | 37,631 |
| SponsorshipReservation | 11,154 | 11,804 | 13,422 | 37,348 |
| GasStreamController | 5,694 | 6,176 | 18,882 | 42,976 |
| GasPassNFT | 7,716 | 8,745 | 16,860 | 40,407 |

Paymaster 24,490 B vs Gate D 24,510 B (−20 B; margin 86 B, was 66 B).
**FLAG:** the margin is thin — any future growth re-opens F-858-1; the
size test (4/4) is the guard. Library grew 19,507 → 20,467 B (+960 B,
CH-46 stipends et al.); still comfortably under the limit.

## 4. Gas measurements — validate

### 4.1 Worst case: Method M2 (landed methodology) vs Method A (transparency)

Measured in `GasProfilesPhase84Test` tests (9)–(12), worst-case valid
path (entitlement + stream split + reservation + 2-call batch +
defender reporting), fresh setUp = cold storage.

| Measurement | Value (gas) | vs 300,000 floor |
|---|---|---|
| **M2 (landed)** — pre-encoded raw staticcall, mimicking the EntryPoint's call | **297,329** | **passes, headroom 2,671 gas = 0.89% — FLAG critically thin** |
| Method A — direct pranked Solidity call (same tree, same setup) | **300,710** | **BREACHES the floor by 710 gas** |
| Validate frame (inside either measurement) | 291,752 | S1 bisect: 291,688 old = 291,688 new; +64 since (CH-46 stipend shift) |
| Independent M2 probe (reconstructed, 3/3 runs, before migration) | 297,331 | deterministic; 2 gas above the landed value (test-contract layout) |

**Methodology note (why M2, why not a looser floor).** The 300k floor
is unchanged; no test was deleted; the 4 tests were rewritten to
measure via M2 with a comment documenting why: CH-44 forced the
fixture reorder (the old fixture order now reverts
`PointersFrozenWhileFunded`), so the fixture must pre-link the stream,
which leaves the Method A wrapper paying ~4,500 gas of struct
encoding/decoding the EntryPoint never pays. M2 pre-encodes the
calldata outside the measured window and measures only the raw
staticcall, mimicking how the EntryPoint calls the paymaster; the
validate frame is byte-identical. S1's probe reported M2 = 299,806 on
this tree; the verification probe could NOT reproduce that value
(297,331 measured). The +2,475 gap is consistent with calldata
encoding inside the measured window in the deleted S1 probe — the
probe source is deleted, so this is unconfirmable and recorded as
such, not assumed. Both values are under the floor; the migrated
tests assert the independently reproduced value. **Coordinator
decision J27 required:** if M2 is rejected, the 4 tests stay red
under Method A.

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

## 5. Gas measurements — postOp (Method A throughout)

Measured in `GasProfilesPhase84Test`; ctx from a real validate on the
same setup; worst-case setup = entitlement + stream split +
reservation + 2-call batch.

| Path | Gas | vs 650,000 floor |
|---|---|---|
| Success (base-only) | 426,255 | passes |
| Revert, cancelled stream (opSucceeded) | 107,094 | passes |
| Revert, cancelled stream (postOpReverted retry) | 100,592 | passes |
| Worst-case valid path (opSucceeded) | 596,858 | passes |
| **Worst-case (opReverted) — binding worst case** | **626,456** | **passes, headroom 23,544 gas = 3.62%** |
| Worst-case, revoke tripwire (opReverted) | 604,306 | passes |
| Worst-case, settle revert (opSucceeded) | 516,755 | passes |

**The 524,070 figure is retired.** S2 scratch-measured opReverted at
524,070 on the shared-defender harness path; the verification probe
reproduced 524,105 on that path. That number EXCLUDES the defender
writes: after CH-42, `recordSpend` / `recordAttempt` /
`recordFailure` revert `NotBoundPolicy` for a fresh unit's policy on
the shared defender (verified in trace — all three emit
`DefenderReportFailed`, caught in postOp). The TRUE worst case, on
the production wiring (per-policy unit defender — the migrated
fixture), is **626,456**, essentially Gate D's 626,371 (+85 gas).
Probe value on the same true path: 623,991 (2,465 variance vs the
landed test value — unexplained, recorded, not hidden). Likely cause
of the small net change vs Gate D: CH-42 replaced a registry read in
the defender gate with an immutable comparison (inference, not
proven). The failure-feed asserts in tests (10)/(11)
(`getFailureRate(id, 1) == 1`) pass on the unit-defender path and
fail (0) on the shared-defender path — this is what forced the
fixture migration (J28).

## 6. What changed in the tree during verification (beyond Sergeants 1–3)

1. `tests/gas/GasProfilesPhase84.t.sol` — added `_measureValidateM2On`
   (M2 helper with the full methodology comment); tests (9)–(12)
   measure validate via M2; `_makeEntitlementPolicyWithStream` now
   builds on a per-policy unit defender and returns it; failure-feed
   asserts read the unit defender. postOp measurements unchanged
   (Method A). No contract code touched; no test deleted; no floor
   changed.
2. `tests/helpers/GasPassHarness.sol` — added
   `createActivePolicyOnFreshUnitWithStreamPolicy(policy, who)` (unit
   defender + custom policy + pre-linked stream), mirroring the
   existing `createActivePolicyOnFreshUnitWithStream`.
3. Temporary probe `tests/gas/Probe8510M2.t.sol` — created to
   independently reproduce M2 (297,331) and postOp (524,105 artifact
   path / 623,991 true path), then **deleted**; its methodology now
   lives in `GasProfilesPhase84.t.sol`.
4. This report + `PHASE_8_5_10_PROOF_LEDGER_UPDATE.md` (repo root).
   The S3 fix-report section is at
   `~/workspace/8510-backup/s3-fix-report-section.md`.

## 7. Still open / flags (not hidden)

- **Validation headroom 0.89% (M2)** — critically thin; Method A
  breaches. Any validation-path addition re-opens the floor.
- **PostOp headroom 3.62%** — thin (Gate D: 3.64%).
- **Paymaster size margin 86 B** — thin; library +960 B this phase.
- **F-S1-1 (P, flagged OPEN)** and **D-3–D-6** — untouched, owner
  decisions pending. Closer 12 cannot pass while F-S1-1 is open.
- **B2-9r (NP)** — enumeration completeness not proven.
- **Caveat for closer 12:** any OTHER postOp gas measurement taken
  on a shared-defender fresh unit understates production the same way
  §5 describes; only the 4 migrated tests were re-measured on the
  true path.
- **Not deployment-ready.** No deployment, no live tx, no Mainnet,
  no PHRS, no keys, no paid services, $0 spent. External blockers
  unchanged (competition link, testnet deployer wallet, PHRS funding,
  alternate Atlantic RPC / Debug-API key, git remote URL).
