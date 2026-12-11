# Exact Transaction Plan — AWAITING USER AUTHORIZATION (not executed)

Order (each broadcast step individually authorized; C broadcast separately):
0. Read-only live verification via direct RPC (no keys): budgets/granted/nonce/
   paused/vault at a stated block. Abort on mismatch vs expected quotas
   (A 0.02 / B 0.01 / C 0 PROS).
1. Read-only boundaries (zero spend): C zero-quota → Decision 9
   InsufficientBudget; A exact-edge reserve==remaining → Approved vs over-edge →
   Decision 9; gasLimit 300,001 → Decision 8 GasLimitTooHigh. Record
   checkPayment inputs/outputs at stated block.
2. Boundary 1 on-chain: A → ReferenceApp `run(0)` sponsored. Expected:
   approved-then-revert, receipt status 0, `QuotaReserved` log, A budget drops
   by reserve, sender balance delta 0.
3. Control: B → ReferenceApp `run(1)` sponsored, once. Expected: status 1,
   `QuotaReserved`, sender delta 0. (Clean control, not a boundary.)
4. Optional, separate approval only: C `run(1)` broadcast. Decline expected;
   if included, sender may be charged — hence separate gate.

Sizing: gasLimit = min(300,000, ceil(estimate×1.2)); lowest acceptable maxFee
(~1 gwei preferred). Reserve ≈0.00015 PROS/tx at 150k×1gwei; total ≤3 txs;
no exhaustion risk. HARD STOP if reserve/tx > 0.001 PROS.

Receipt verification per tx: type/status/nonce, `QuotaReserved` discriminator,
fee = gasUsed × effectiveGasPrice, sender balance delta, before/after
remainingBudgetWei at stated blocks, explorer cross-check. Timeout or RPC
rejection = inconclusive; no retry without re-approval. Never trust SDK success
alone — verify receipt + state.
