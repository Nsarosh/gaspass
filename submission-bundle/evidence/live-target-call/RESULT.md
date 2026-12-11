# Option A live target-call proof — result (kata)

Prediction: `PREDICTION.md` (frozen before execution). Machine-readable: `results.json`.
Plan: `docs/submission/LIVE_PROOF_PLAN.md` §2 + §4. Executed 2026-12-11 evening Dhaka
under owner combined A-then-B approval (Option A hard cap 0.0010 PHRS net,
wallet A floor 0.012 PHRS). Direct `EntryPoint.handleOps`, no bundler.

## Boundary
Unit policy `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e`
(unit paymaster `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`) had empty
allowedTargets/allowedSelectors; loosening to exactly ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` + selector `0xa444f5e9` (run(uint256))
required PAUSED first. One sponsored UserOp executed
`execute(ReferenceApp, 0, run(1))` from LiveAccount
`0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`.

## Pre-state (re-checked immediately before broadcast)
Chain 688689, block 34,421,591, baseFee 1 gwei; wallet A
`0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` balance 24,613,113,963,075,105 wei
(0.024613 PHRS), nonce 47; unit paymaster isLive=true, paused=false; unit
defender not halted/paused/tripped; policy ACTIVE, empty allowlist,
requiresReservation=true, maxGasPerTx 500,000, maxSpendPerTx 0.1 ether;
EP deposit 1,999,322,943,000,000,000 wei; LiveAccount EP nonce 2;
evaluateSponsorship eligible=false (empty allowlist), maxGasLimitAllowed 500,000.
Signer key derived address verified == wallet A before any broadcast.

## Fork dry-runs (before broadcast)
Full sequence on fork (pause→update→activate→reserve→handleOps): PASS,
eligible=true, EP nonce 2→3, depositDelta 534,051 gwei, userSpentDelta
912,122 gwei. Exact live op on fork after activation (validUntil 1796999823,
reserve expiry 1797000723, userOpHash
`0xee3f8ebe54c70c02de79a19dcd7683f204690ccde9659f18eb9c5bc6f26a8426`): PASS,
same deltas.

## Receipts (5 txs, all status 1, effectiveGasPrice 1,000,000,001 wei)
| Step | Tx hash | Block | Status | gasUsed | gasLimit | Cost PHRS |
|---|---|---:|---:|---:|---:|---:|
| pause | `0x021ac05769ce6cc2737fe56f3507cbadcb756e1a239b4e9008f00a401ec39601` | 34421641 | 1 | 32,744 | 86,975 | 0.000032744 |
| update | `0x603d1a939e21bd391d31ee0614b5be7d46b6ce78825d24791ac078f0a6513edf` | 34421654 | 1 | 174,868 | 464,492 | 0.000174868 |
| activate | `0x68091f51743e7a2774a5a8279bee59da296f20cac0c80de11c5edcd2982c231a` | 34421678 | 1 | 96,468 | 256,242 | 0.000096468 |
| reserve | `0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d` | 34421726 | 1 | 342,358 | 909,387 | 0.000342358 |
| handle | `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168` | 34421761 | 1 | 486,296 | 1,104,170 | 0.000486296 |

Policy decoded after update: only allowedTargets/allowedSelectors changed
(status PAUSED at that point); every other field identical to pre-state.
After activate: isPolicyActive=true, evaluateSponsorship eligible=true.

## UserOperationEvent + SpendSettled (handleOps receipt, 8 logs)
- UOE: userOpHash `0xee3f8ebe…a8426`, sender LiveAccount, paymaster unit,
  nonce 2, **success=true**, actualGasCost 534,051,000,000,000 wei
  (534,051 gwei), actualGasUsed 534,051.
- SpendSettled: policy unit, user LiveAccount, mode 0, actualGasCost
  262,122 gwei, streamPortion 0, basePortion 912,122 gwei,
  postOpGasReserveCost 650,000 gwei.
- No SpendRecordFailed / ReservationSettleFailed / PostOpRevertReason logs.

## I1 reconciliation (block 34,421,760 → 34,421,761, wei-exact)
- settledCost = basePortion + streamPortion = 912,122 + 0 = **912,122 gwei**
- settledCost == SpendSettled.actualGasCost + 650,000 × actualUserOpFeePerGas
  = 262,122 + 650,000 × 1 gwei = **912,122 gwei** ✓
- EP postOp share = realised − pre = 534,051 − 262,122 = 271,929 gwei;
  unspentReserve = 650,000 − 271,929 = 378,071 gwei;
  realised + unspentReserve = 534,051 + 378,071 = **912,122 gwei = settledCost** ✓
- EP deposit delta = 1,999,322,943 − 1,998,788,892 = **534,051 gwei = realised** ✓
- Registry userSpent (LiveAccount) delta = 1,830,363 − 918,241
  = **912,122 gwei = basePortion** ✓
- settledSpent delta = 1,207,765 − 674,540 = 533,225 gwei;
  residue vs realised = **−826 gwei** (reported as observed; prior samples
  +2,517 / +807 gwei).

## Before / after
Wallet A 0.024613113963075105 → 0.024014430961942371 PHRS, nonce 47 → 52;
**net spend 598,683,001,132,734 wei = 0.000598683 PHRS ≤ 0.0010 cap**,
floor 0.012 respected. LiveAccount EP nonce 2 → 3. Policy ends ACTIVE with
exactly [ReferenceApp] / [0xa444f5e9]; evaluateSponsorship eligible=true.

## Deviations (honest record)
- handleOps tx gasLimit was 1,104,170 (forge `-g 250` on its estimate),
  below the declared UserOp total 1,170,000 that the plan said the limit
  must exceed; tx succeeded anyway (gasUsed 486,296, no AA95). The
  pre-broadcast limit check was not enforced — process miss, no harm.
- effectiveGasPrice 1,000,000,001 wei on all txs despite the 1 gwei pin.
- updatePolicy (174,868) and activatePolicy (96,468) gasUsed exceeded plan
  estimates; handleOps gasUsed (486,296) and actualGasCost (534,051 gwei)
  were below predictions. Net spend remained within cap.

## Verdict
**SUCCESS.** A real target call (`run(1)` on the challenge ReferenceApp) is
now proven live under the unit paymaster with the allowlist path exercised,
settlement accounting I1 exact to the wei, policy ACTIVE with the single
allowlist, net spend 0.000598683 PHRS within the 0.0010 PHRS cap.
Transport was direct handleOps — no bundler claim.
