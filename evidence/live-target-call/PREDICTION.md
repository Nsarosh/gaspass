# Option A live target-call proof — prediction (frozen before execution)

Date: 2026-12-11 evening Dhaka. Owner approval: combined A then B, cap 0.0070 PHRS;
Option A hard cap 0.0010 PHRS net all-in; wallet A floor 0.012 PHRS.
Plan: docs/submission/LIVE_PROOF_PLAN.md §2 + §4.

## Boundary
Unit policy `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e`
on unit paymaster `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` has empty
allowedTargets/allowedSelectors. Loosening to exactly one target
(ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`) and one selector
(`0xa444f5e9` = run(uint256)) is allowed only while PAUSED. One sponsored
UserOp then executes `execute(ReferenceApp, 0, run(1))` from LiveAccount
`0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa` via direct EntryPoint
`0x0000000071727De22E5E9d8BAf0edAc6f37da032` handleOps (no bundler).

## Predicted numbers (from plan §2)
- 5 txs, all status 1: pausePolicy (~42,709 gas), updatePolicy (~115k-130k),
  activatePolicy (~42,700), reserve (~336,727), handleOps (gasUsed ~655k-680k).
- Every tx gas price pinned 1 gwei; forge -g 250; handleOps tx gas limit > 1,170,000.
- UserOp: nonce 2, call 100k / verification 100k / preVerification 20k /
  pmVerification 300k / pmPostOp 650k, maxFee 1 gwei, priority 0,
  validUntil = build time + 900 s; reserve 0.00117 ether, expiry +1800 s.
- UserOperationEvent success=true, sender=LiveAccount, paymaster=unit, nonce=2.
- SpendSettled mode 0, streamPortion 0; no SpendRecordFailed /
  ReservationSettleFailed / PostOpRevertReason.
- actualGasCost ~0.00069-0.00071 PHRS from deposit, refunded to beneficiary
  wallet A; whole-sequence net from wallet A ~0.0005 PHRS (hard cap 0.0010).
- I1 exact: settledCost = basePortion + streamPortion;
  settledCost == SpendSettled.actualGasCost + 650,000 x actualUserOpFeePerGas;
  realised (UOE.actualGasCost) + unspentReserve == settledCost;
  EP deposit delta == realised; registry userSpent delta == basePortion;
  settledSpent residue reported exactly as observed.
- Policy ends ACTIVE with exactly [ReferenceApp] / [0xa444f5e9];
  evaluateSponsorship eligible=true after re-activation (false before).
- Wallet A nonce 47 -> 52; balance stays >= 0.012 PHRS floor.

## Abort rules
BaseFee > 1 gwei, balance < 0.0230, nonce materially != 47, policy not ACTIVE
empty-allowlist, deposit < 1.99, account EP nonce != 2, fork dry-run failure,
or any failed/unexpected tx: stop, no retry/second UserOp/top-up; if paused,
re-activate immediately (never leave PAUSED).
