# Option B — Prediction (frozen before broadcast)

**Frozen:** 2026-12-11 evening Dhaka, before any Option B broadcast.
**Plan:** `docs/submission/LIVE_PROOF_PLAN.md` §3 + §4 guardrails.
**Approval:** combined A then B, combined cap 0.0070 PHRS, wallet A floor 0.012 PHRS.
Option A already succeeded and reconciled: 5 tx status 1, `success=true`, I1 wei-exact,
net 0.000598683 PHRS, wallet A 0.024014430961942371 PHRS, nonce 52
(`evidence/live-target-call/`). Option B budget: hard cap **0.0060 PHRS** (binds before
the combined remainder 0.006401317 PHRS), maxFee ≤ 2 gwei every tx, abort if
baseFee > 2 gwei, one attempt per tx, no retry/redeploy/top-up, any failed or
unexpected tx stops everything.

## Pre-state (read-only verified immediately before execution)

- Chain 688689, block 34,421,929, baseFee 1 gwei (`eth_gasPrice` suggests 10 gwei — pinned, never accepted).
- Wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`: 24014430961942371 wei
  (0.024014430961942371 PHRS), nonce 52 — exactly the post-Option-A state.
- Wallet B `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF` (guardian + budget grantee; never signs).
- Wallet C `0x2562062283089520b89c9D62401B26e9D5C4E375` (deliberately ungranted).
- ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, selector `0xa444f5e9` (`run(uint256)`).

## Deployment prediction

- `GasPassWillPayPolicy` creation bytecode 6,698 B, runtime **6,438 B**
  (recompiled from source in a scratch out-dir; byte-identical to the worktree artifact).
- Constructor: sponsor = wallet A, initialGlobalBudget = 0.02 ether (ledger units,
  unbacked — contract holds no funds), initialPerTxReserveCap = 0.06 ether.
- Predicted address (wallet A, nonce 52): `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`.
  Deployed code size must be exactly 6,438 B and code hash must equal the artifact
  runtime hash, else stop before any config tx.
- Tx shape: type-2, maxFeePerGas 2 gwei, maxPriorityFeePerGas 1 wei (same shape as the
  proven Option A txs; effective price ≈ baseFee + 1 wei). Tight gas limits:
  deploy 2,100,000; each later tx limit = ceil(estimate × 1.25), capped at
  ceil(planned × 1.25) from the plan table; estimate above that cap aborts.
  Worst case if every limit burned fully at 2 gwei: ≈ 0.00572 PHRS < 0.0060 cap,
  wallet A stays above 0.018 PHRS > 0.012 floor. Expected actual ≈ 0.0027 PHRS at 1 gwei.

## Config prediction (plan table order, signer wallet A)

1. deploy — limit 2,100,000 (Atlantic estimate in planning 1,905,389)
2. `setOperator(A, true)` — planned 47,930
3. `setGuardian(B, true)` — planned 47,942
4. `setTargetAllowlistEnabled(true)` — planned 27,863
5. `setTargetAllowed(ReferenceApp, true)` — planned 47,886
6. `setSelectorCap(0xa444f5e9, 0.06 ether)` — planned 69,835
7. `grantUserBudget(A, 0.02 ether)` — planned 70,548
8. `grantUserBudget(B, 0.01 ether)` — planned 70,548 (C ungranted)

Post-config state must read: owner = A, operator(A) = true, guardian(B) = true,
allowlist enabled, targetAllowed(ReferenceApp) = true, selectorCap = 0.06 ether,
remaining A = 0.02, B = 0.01, C = 0, globalRemaining = 0.02, perTxReserveCap = 0.06,
frozen = false. (Grants total 0.03 > global 0.02 by design, mirroring ChallengeSponsor
A/B/C quotas; the binding budget is min(user, global).)

## Boundary-check prediction (read-only `eth_call`, zero spend)

| Case | Call | Expected Decision |
|---|---|---|
| Exact edge | A, ReferenceApp, sel, 100,000 × 200 gwei (reserve = remaining 0.02) | **0 Approved**, shortfall 0 |
| Over edge | A, ReferenceApp, sel, 100,000 × (200 gwei + 1 wei) | **9 InsufficientBudget**, shortfall exactly 100,000 wei |
| Gas bound | A, ReferenceApp, sel, 300,001 × 1 gwei | **8 GasLimitTooHigh** |
| Gas bound pass | A, ReferenceApp, sel, 300,000 × 1 gwei | **0 Approved**, reserve 0.0003 ether |
| Zero budget | C, ReferenceApp, sel, 150,000 × 1 gwei | **9**, shortfall = full reserve 0.00015 ether |
| Planned shape | A, ReferenceApp, sel, 150,000 × 1 gwei | **0**, reserve 0.00015 ether |

Any Decision ≠ prediction stops before consume.

## Consume / settle prediction

9. `consumeReserve(A, ReferenceApp, 0xa444f5e9, 150000, 1 gwei)` — planned 150,480.
   Reservation id 1; A remaining 0.02 → **0.01985**, globalRemaining 0.02 → 0.01985.
10. `settleReservation(1, false)` — planned 75,155. No refund: A remaining stays
    **0.01985**; `consumedOnRevertTotal` = 0.00015 ether (reserve-kept-on-revert parity).

Final wallet A nonce predicted 62 (52 + 10 txs), balance ≈ 0.024014 − ≈0.0027 ≈ 0.0213 PHRS.

## Honest labelling (binding)

Policy-ledger parity only. This deployment does **not** claim live native type-0x53
sponsorship: the contract holds no funds and pays no gas; its budgets are owner-granted
accounting units. Our `checkPayment(address,address,bytes4,uint256,uint256) → Decision`
ABI differs from ChallengeSponsor's `checkPayment(PaymentContext) → (uint8,uint256,uint256)`;
payer registration / locked-balance funding in SponsorRegistry is organizer-gated
(~200 PROS water level) and was not performed. No 0x53 tx is broadcast in Option B.
