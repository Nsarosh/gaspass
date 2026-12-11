# GasPass full-stack unit — grant + handleOps proof (S2)

Date: 2026-12-12 ~01:24–01:40 Asia/Dhaka. Owner authorized grant register
(S1) + handleOps proof (S2), total additional cap 0.003 PHRS. Direct
EntryPoint.handleOps — **bundler unproven / not claimed**.
Paymaster 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7, Registry
0x229470a14bb09BBc1f8830D8F1a1E5713fF47878, SA
0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1, Reservation
0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6, policy
0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3,
user LiveAccount 0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa,
target ReferenceApp 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 run(1)
(0xa444f5e9), streams OFF, policy ACTIVE before and after.

## Grant gate (waited for S1)
Initial polls: getAuthorizationForCalls in-scope (false,0), A nonce 92.
After S1: in-scope (true, expiry 1799609177), out-target (false,0),
out-selector (false,0), isAuthorized=1, A nonce 93, balance
16,501,129,919,429,070 wei. Grant cost by balance delta
256,873,000,256,873 wei. evaluateSponsorship eligible=true,
maxGasLimitAllowed 500,000 (context = 32-byte policyId).

## Fork dry-run (before any live S2 broadcast)
Anvil fork of Atlantic (`--fork-state-by-number --timeout 120000`,
fork block 34,440,201; plain fork fails PARAM_VERIFY_ERROR, this flag
avoids block-hash objects). First dry-run attempt FAILED AA23
"LiveAccount: bad signer" — signature was eth-signed-message prefixed;
prior live op (0x78f75f25…) input decoded on-chain proves LiveAccount
expects raw userOpHash signing. Fixed, fresh fork re-run PASS:
reserve status 1 (359,159 gas), handleOps status 1 (647,644 gas,
8 logs, UOE success=true), EP nonce 3→4, deposit delta
521,003,849,575,975 wei (anvil base-fee decay, not live pricing).
No live tx was sent before this PASS.

## Live execution (ONE UserOp, no retries)
UserOp: nonce 3, execute(ReferenceApp,0,run(1)), call 100k /
verification 100k / preVerification 20k / pmVerification 300k /
pmPostOp 650k, maxFee 1 gwei, priority 0, validUntil 1797018531,
userOpHash 0xea3feca5449914527d8d3979d90153a56d5059939c8427996cf5232a15d0f3e8
(EP getUserOpHash cross-checked equal). Reserve 0.00117 PHRS,
expiry 1797019431. Outer txs type-2 maxFee 2 gwei / priority 1 wei,
gas limits = estimate ×2.5 (forge -g 250 lesson); handleOps limit
1,663,142 > declared 1,170,000 enforced.

| Step | Tx | Block | Status | gasUsed | gasLimit | Cost wei |
|---|---|---:|---:|---:|---:|---:|
| reserve | 0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f | 34440315 | 1 | 359,159 | 1,136,005 | 359,159,000,359,159 |
| handleOps | 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1 | 34440348 | 1 | 647,644 | 1,663,142 | 647,644,000,647,644 |

Effective gas price 1,000,000,001 wei both. Pre-handle eth_call sim
and estimate both clean after reserve mined.

## Events
UserOperationEvent: sender LiveAccount, paymaster full-stack,
nonce 3, **success=true**, actualGasCost 680,425,000,000,000 wei
(680,425 gwei), actualGasUsed 680,425.
SpendSettled: mode 0, actualGasCost 273,845 gwei, streamPortion 0,
basePortion 923,845 gwei, postOpGasReserveCost 650,000 gwei.
No SpendRecordFailed / ReservationSettleFailed / PostOpRevertReason
in the 8 logs.

## I1 reconciliation (wei-exact, block 34,440,347 → 34,440,348)
- settledCost = basePortion + streamPortion = 923,845 + 0 = 923,845 gwei
- settledCost == SpendSettled.actualGasCost + 650,000 × 1 gwei
  = 273,845 + 650,000 = 923,845 gwei ✓
- EP postOp share = 680,425 − 273,845 = 406,580 gwei;
  unspentReserve = 650,000 − 406,580 = 243,420 gwei;
  realised + unspentReserve = 680,425 + 243,420 = 923,845 = settledCost ✓
- EP deposit 100,000,000,000,000,000 → 99,319,575,000,000,000 wei,
  delta 680,425 gwei = realised ✓
- Registry userSpent 0 → 923,845,000,000,000 wei, delta = basePortion ✓
- settledSpent 0 → 679,547,000,000,000 wei; residue vs realised
  −878,000,000,000 wei (−878 gwei), reported as observed.

## Cost / final state
Wallet A 16,501,129,919,429,070 → 16,174,751,918,422,267 wei
(0.016174752 PHRS), nonce 93 → 95. S2 net = reserve + handle gas −
beneficiary refund (680,425 gwei) = 326,378,001,006,803 wei.
Total additional net incl. grant = 583,251,001,263,676 wei
(0.000583251 PHRS); gross grant+reserve+handle gas =
1,263,676,001,263,676 wei — both ≤ 0.003 PHRS cap ✓.
EP nonce 3 → 4. Policy ends ACTIVE, isLive=true, not paused.
Singleton (4,999,355,403,000,000,000), unit
(1,998,788,892,000,000,000) and proof (45,000,000,000,000,000)
deposits unchanged, all isLive — untouched.

## Deviations
- First fork dry-run failed AA23 bad signer (signature prefix);
  caught on fork, zero live cost, fixed from prior live op evidence.
- Live reserve/handle gasUsed identical to fork (359,159 / 647,644).
- Transport is direct handleOps by wallet A; no bundler claim.
