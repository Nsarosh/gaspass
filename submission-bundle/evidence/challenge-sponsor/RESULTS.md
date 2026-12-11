# ChallengeSponsor Boundary + Control Results (Phase 8.5.87 Session 2, S1)

Executed 2026-12-11 ~16:21–16:24 Dhaka under user authorization. Exactly
**2 broadcasts** (≤3 limit), wallet C **not** broadcast, reserve 0.00015 PROS/tx
(≤0.001 hard stop), no starter-kit code run, no retry. All receipts/state
verified independently via direct RPC (`scripts/verify-receipts.mjs` →
`verification.json`); raw execution records in `boundary1-a-run0.json` /
`control-b-run1.json`; Step 0 + gate in `STEP0_GATE.md` / `step0-results.json`.

Common tx shape: type `0x53`, payer = ChallengeSponsor
`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`, payerData `0x`, to =
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, value 0,
gasLimit 150,000, maxFeePerGas 1 gwei, maxPriorityFeePerGas 0,
reserve = 150,000 × 1 gwei = 0.00015 PROS. Explorer base:
https://atlantic.pharosscan.xyz (cross-check hashes there).

## Boundary 1 (on-chain): A run(0) — approved-then-revert ✅ as expected
- Tx `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
  block 34,405,531, nonce 46, sender A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`,
  input `run(0)` (`0xa444f5e9…0000`).
- Receipt status **0** (target reverted ZeroInput) yet `QuotaReserved` log
  present (topic `0x4efe7c07…a599`, sender A, nonce 46, reserved
  150,000,000,000,000 wei, remaining 19,850,000,000,000,000 wei).
- Quota A: 0.02 PROS (block 34,405,530) → 0.01985 PROS (block 34,405,531);
  delta = reserve exactly, kept despite revert.
- Sender balance delta **0** (24,613,113,963,075,105 wei before and after).
- gasUsed 34,233, effectiveGasPrice 1 gwei, fee 34,233,000,000,000 wei
  (0.000034233 PROS); sponsor vault locked delta = −fee exactly
  (409.995752502 → 409.995718269 PROS). Sponsor paid; sender paid nothing.

## Control: B run(1) — clean success ✅ as expected
- Tx `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
  block 34,405,552, nonce 2, sender B `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF`,
  input `run(1)` (`0xa444f5e9…0001`).
- Receipt status **1**, `QuotaReserved` log (sender B, nonce 2, reserved
  150,000,000,000,000 wei, remaining 9,850,000,000,000,000 wei).
- Quota B: 0.01 PROS (block 34,405,551) → 0.00985 PROS (block 34,405,552);
  delta = reserve exactly.
- Sender balance delta **0** (57,999,999,979,000 wei before and after).
- gasUsed 34,266, effectiveGasPrice 1 gwei, fee 34,266,000,000,000 wei
  (0.000034266 PROS); vault locked delta = −fee exactly
  (409.995718269 → 409.995684003 PROS).

## Read-only boundaries (zero spend, block 34,405,378 — see STEP0_GATE.md)
- C `0x2562062283089520b89c9D62401B26e9D5C4E375` (quota 0, granted=false):
  checkPayment → Decision **9 InsufficientBudget**.
- A exact edge reserve == remaining (100,000 × 200 gwei = 0.02 PROS) →
  Decision **0 Approved**; over edge (+1 wei fee) → Decision **9**.
- A gasLimit 300,001 → Decision **8 GasLimitTooHigh**.

## Expected vs actual
Every step matched the Session 1 plan exactly; no failures, no retries, no
improvised txs. Total quota consumed: A 0.00015 + B 0.00015 = 0.0003 PROS
reserve; total actual sponsor fee paid from vault: 0.000068499 PROS.
Sender funds spent: 0. Optional C broadcast: NOT done (excluded by
authorization; would need separate approval).
