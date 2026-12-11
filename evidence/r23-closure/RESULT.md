# R-23 closure — RESULT (live, 2026-12-12)

Owner approval 2026-12-12 ~03:08 Asia/Dhaka: R-23 code fix + redeploy,
cap **0.15 PHRS**. Executed on Pharos Atlantic (688689) from wallet A
`0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` (nonce 95 → 126).
Machine-readable: `results-live.json`, `results-dry.json`.
Deployment record: `deployments/atlantic-r23-unit.json`.

## Fix (F-A / F-B / F-C)

- **F-A stream-bound latch** — `GasPassPaymaster.enableStreamBounds()`
  (irreversible, `streamBoundsEnforced`) requires defender wired with
  `globalSpendCap != 0`, reservation + stream controller wired, policy
  `requiresReservation == true`, finite nonzero
  `maxSpendPerTx`/`perUserCap`/`sponsorBudget`. Re-proved on
  `setDefender`, `setStreamController`, `setPolicyAllowed(true)`,
  `setStream(nonzero)`, and at validation for stream-linked ops;
  `setReservation(0)` blocked on latched units. Honest scope: the latch
  is opt-in per unit — legacy/unlatched units retain the R-23 residual
  and must not enable streams. Old live units have streams OFF
  (OPEN-but-unarmed there).
- **F-B bundle-proof defender cap** — validation checks
  `checkGlobalCaps(worstCaseCost + reservedByPolicyExcluding(policyId,
  user, userOpHash))`; policy-wide committed reservations count, the
  caller's own active reservation bound to exact `(policyId, user)` is
  excluded, expired/squatter reservations still count (fail-closed,
  stipend-capped read). No reservation layer ⇒ pre-F-B behaviour; a
  pre-F-B reservation contract fails closed when a defender is set.
- **F-C fallback consumes quota** — `GasStreamController.debitFallback`
  (only the paymaster bound to the stream's own policy; ignores
  pause/cancel/kill-switch; debits `min(amount, checkpoint - spent)`,
  checkpointed accrual only, `spent` monotone ≤ checkpoint). Library
  calls it on pause/cancel/revoke fallback branches (48,000 gas
  stipend, catch-all, `FallbackDebitFailed` on failure, postOp never
  reverts). Inactive linked stream IDs are pinned at validation so
  pause-before-validation also consumes quota. Pin-mismatch branch
  deliberately does not call the unpinned controller (bounded by F-A/F-B).

Local proof: `tests/regression/R23FixS1.t.sol` 18/18;
`tests/regression/R23ProofS2.t.sol` 50/50 (22 S2 proof tests incl.
POSTFIX bundle-cannot-overshoot + 28 inherited Phase8518). CH-48
pause-fallback postOp 562,914 gas honest / 597,641 burning defender vs
650,000 floor — no floor raise.

## Deployed unit (streams ON, latch ON)

| Contract | Address |
|---|---|
| GasPassPaymasterLib (CREATE2) | `0xe6Ea73D5DC8E2283e46201572D63ca8c188eD62E` |
| GasPassRegistry | `0x987077e9e05A2fE30a296c9BCEb2Bc2d81Efc254` |
| ScopedAuthorization | `0xBc06d09C49e5110407e0a462A2F9a4bE9189d729` |
| GasStreamController | `0xC4BEA0629FE24b7d04C597F978745420d0801043` |
| SelfDefendingController | `0xFabb7570c2C88fa5d21Adf34823DE4BaC3b293Bf` |
| GasPassPaymaster | `0x810E992D7ED36b8F39C9e1896259A7fBe792454b` |
| SponsorshipReservation | `0x75d8644dFCb641071Cfa3CB0A36Ed19E94CC940b` |

Policy `0x0be1a073f6e04b35fb0f5f35aae78cf855504355fa6e720d7f958bb60201bbd0`
(maxSpendPerTx 0.01, perUserCap 0.05, sponsorBudget 1 PHRS,
requiresReservation true, allowlist ReferenceApp `run(uint256)` only,
feeCeiling 5 gwei). Defender cap 29,247,000,000,000,000 wei, threshold
6,499,333,333,333 wei, window 3600 s. Stream
`0x0873e9828abd901d7d526f7dbc12c92bae0634f942554c0ffc94f0e141fa1621`
cap 0.005 PHRS, start backdated 1 h from creation (disclosed; checkpoint
accrued the full 0.005 PHRS before funding). Funding 0.1 PHRS
(D-9 locked residual applies). Grant registered: sponsor A → user
`0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`, ReferenceApp/`run(uint256)`
only, maxCost 0.005 PHRS; live discrimination in-scope authorized,
out-of-scope denied.

Pin gate: controller codehash
`0x58d3481583d8967ff24eddb142e1fea94a51c9fcffe14fbd2a4cb591a2231e27`
verified on-chain after step 5, before paymaster deploy. Deployed
bytecode was built with that production pin in the two paymaster/lib
constants; main keeps the rehearsal-rig pin so pin tests stay
meaningful — the two constants are the only source difference for the
deployed contracts.

25 deploy txs (nonces 95–119), all status success, sequential and
receipt-checked; hashes in `results-live.json` / deployment record.
Dry-run first: anvil (688689) with etched Atlantic
EntryPoint/SenderCreator/ReferenceApp/LiveAccount/CREATE2 runtime,
identical payloads, deploy gas 25,467,945, projected outlay
0.127744 PHRS @1 gwei / 0.141616 @1.5 gwei (base-fee gate ≤1.5 gwei;
live base fee 1 gwei throughout).

## Proof ops (direct `EntryPoint.handleOps` — bundler unproven)

- **Op1 stream-settled** (EP nonce 4, userOpHash
  `0x52b6657bfa4213059b47e98607c31e79909353b8775753f7dbee0e4d3c2e0eba`,
  reserve `0xcd97b88e4dcd80326aadd0ecd73247067482a909f466c24bcaacacaebdf1f021`,
  handleOps `0xcd87494d29ff5b6a8408e3c33d7681022bd69abfeec0373bd08a2467d768961f`):
  `success=true`, actualGasCost 723,865 gwei, settled streamPortion
  983,326 = actual 333,326 + postOp reserve 650,000; I1 wei-exact
  (realised 723,865 + unspent 259,461 = 983,326). Stream spent
  0 → 983,326,000,000,000 wei; policy spent unchanged (stream-funded).
  No `PostOpRevertReason`/`SpendRecordFailed`/`ReservationSettleFailed`/
  `FallbackDebitFailed`.
- Stream paused (`0xd15432133ec73d91eb02800af816c0eb5f26b96c1aabdf24a5b93dff4683e523`).
- **Op2 pause-fallback** (EP nonce 5, userOpHash
  `0xa6d731f31b5188a38eead8a440bfd4326260ff9f91521ba38d18347181f44198`,
  reserve `0x1a0abc6f2ce548037cdf0fd9ce9e7fc75c4ec78a229a639c786f5f69d5448c37`,
  handleOps `0x9096390ac1b6df4553234288c96a048873ebb2e53760c5dbd5eb22c667675d5f`):
  `success=true`, actualGasCost 663,160 gwei, basePortion settled
  971,119 gwei, **`StreamFallbackDebited` requested = debited =
  971,119,000,000,000 wei** (F-C live), stream spent
  983,326,000,000,000 → 1,954,445,000,000,000 wei, policy spent
  0 → 971,119,000,000,000 wei. No failure events.
- Unpaused (`0x958cf326a02f23d15078d02e886a485188a85e5ba4420bd7c37d0acfa35035a6`);
  final stream spent 1,954,445,000,000,000 of 5,000,000,000,000,000
  checkpoint, accrued quota remaining 3,045,555,000,000,000 wei.
- Cap-stop read-only sim: `checkGlobalCaps(cap - policySpent) = true`,
  `checkGlobalCaps(cap - policySpent + 1) = false` (cap
  29,247,000,000,000,000, policySpent 971,119,000,000,000). The bundle
  overshoot itself is local F-B evidence, not a live bundle attempt.

Process note, disclosed: the live driver process hit its 115 s shell
timeout after op1 + pause (all sent txs already receipt-successful);
op2/unpause/verification completed via the driver's `live-resume` mode
after re-verifying nonce 123, paused stream, EP nonce 5 and latch. No
transaction was retried or resent.

## Cost vs cap (wei-exact)

Total gas 27,723,971; gas cost at 1,000,000,001 wei/gas
27,723,998,723,971 wei; funding 100,000,000,000,000,000; beneficiary
refunds 1,387,025,000,000,000; **net outlay
126,336,946,027,723,971 wei = 0.126337 PHRS ≤ 0.15 cap**. Wallet A
balance delta equals net outlay exactly
(2,016,174,751,918,422,267 → 1,889,837,805,890,698,296 wei).

## Old units unchanged

Singleton `0x1CD0503bacfa3De01239C38987308c718A67e50E` deposit
4,999,355,403,000,000,000; unit `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
1,998,788,892,000,000,000; proof `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`
45,000,000,000,000,000; full-stack `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`
99,319,575,000,000,000 — all `isLive=true`, streamController zero,
identical before/after. R-23 remains OPEN-but-unarmed on those units.

## Status claim (scoped)

**R-23 CLOSED on the R-23 closure unit** (latch on, pin verified,
stream-settled op1 + fallback-debit op2 live). Not closed on
legacy/unlatched units, which must not enable streams. Bundler
transport remains unproven; proof used direct `handleOps`.

## Independent re-verification (2026-12-12, read-only, pre-merge)

Re-checked against Atlantic RPC (`atlantic.dplabs-internal.com`, chain
688689, block 34,448,801) without trusting this file:

- All 7 unit contracts have code; sizes match the deployment record
  (lib 24,498; registry 18,267; scopedAuth 9,503; controller 6,487;
  defender 11,365; paymaster 24,281; reservation 10,424).
- Controller `extcodehash` =
  `0x58d3481583d8967ff24eddb142e1fea94a51c9fcffe14fbd2a4cb591a2231e27`
  = the production pin in the deploy build (`r23-closure-deploy`
  `febc7e9`, the only source difference from this branch being the two
  pin constants).
- Bytecode provenance: rebuilt `febc7e9` with forge 1.10.1; deployed
  runtime of all 7 contracts matches the artifacts byte-for-byte after
  masking immutable/link-reference slots (lib: only its own CREATE2
  address at bytes 1–20, as expected).
- `streamBoundsEnforced()` = `true`; `enableStreamBounds()`
  (selector `0xe39ef6fe`) was called in tx
  `0x565b99e0594037959265fcd84013a1f618f0ddfe0bc8bc37b46b43e295d06ca1`
  (wallet A nonce 112, status success). Paymaster pointers:
  streamController/defender/reservation = the unit addresses above;
  owner = wallet A.
- All 25 deploy txs (nonces 95–119) + 6 proof txs (120–125) have
  status success; total gas cost 27,723,971,027,723,971 wei,
  consistent with net outlay 0.126337 PHRS ≤ 0.15 cap. Wallet A nonce
  126, balance 1,889,837,805,890,698,296 wei — unchanged since proof.
- Divergence note: branch `r23-s1-contracts` (`3a679cd`, paymaster
  24,481 B) adds an F-B getter probe at the F-A gate and degrades
  `_capExposure` instead of failing closed; it was NOT deployed and is
  NOT merged, because main must match the deployed provenance above.
  Adopting it requires a fresh redeploy to claim live.
- Foundry on this branch: 1,830 passed / 0 failed / 0 skipped
  (113 suites).
