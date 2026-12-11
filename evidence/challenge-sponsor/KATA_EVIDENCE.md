# Kata-Format Evidence Pack — ChallengeSponsor Boundary Cases

Phase 8.5.97 (docs only). This file re-presents the already-executed
ChallengeSponsor boundary evidence in a fixed per-case format —
**boundary → prediction → receipt → `remainingBudgetWei` before/after +
block height → verdict** — so an evaluator can check each case in
isolation without reading the full session records. All wording here is
original; every number is taken from the evidence files beside this one
(`RESULTS.md`, `STEP0_GATE.md`, `TX_PLAN.md`, `results.json`,
`step0-results.json`, `verification.json`,
`boundary1-a-run0.json`, `control-b-run1.json`) and was cross-checked
against them when this pack was written. No new transaction, signing, or
spending was involved in producing this document.

## Setting (common to all cases)

- Chain: Pharos Atlantic testnet, chain ID **688689**.
- `ChallengeSponsor` `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`
  (the challenge's contract, **not** a GasPass contract — this evidence
  is about sponsorship boundary behaviour an evaluator can re-check).
- `ReferenceApp` `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`;
  `run(uint256)` selector `0xa444f5e9`; `run(0)` reverts `ZeroInput`,
  `run(1)` returns 1.
- Config read on-chain at block **34,405,378**: `paused=false`,
  `allowedTarget=ReferenceApp`, `allowedSelector=0xa444f5e9`,
  `maxGasLimitPerTx=300,000`, sponsor vault locked
  409,995,752,502,000,000,000 wei (409.995752502 PROS), vault
  max-gas-price cap 20 gwei.
- Wallets and starting quota (`remainingBudgetWei`) at block 34,405,378:

  | Wallet | Address | `remainingBudgetWei` | Granted |
  |---|---|---:|---|
  | A | `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` | 20,000,000,000,000,000 (0.02 PROS) | true |
  | B | `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF` | 10,000,000,000,000,000 (0.01 PROS) | true |
  | C | `0x2562062283089520b89c9D62401B26e9D5C4E375` | 0 | false |

- Reserve rule used throughout: `reserve = gasLimit × maxFeePerGas`.
  The broadcast shape was a native sponsored transaction (type `0x53`,
  payer = ChallengeSponsor, `payerData 0x`, value 0, gasLimit 150,000,
  maxFeePerGas 1 gwei = 1,000,000,000 wei, maxPriorityFeePerGas 0), so
  reserve = 150,000 × 1,000,000,000 = **150,000,000,000,000 wei**
  (0.00015 PROS) per broadcast.
- Predictions below are the ones written down **before** execution in
  `TX_PLAN.md` (steps 1–3); receipts and state were verified
  independently by direct RPC (`scripts/verify-receipts.mjs` →
  `verification.json`). Explorer base for cross-checking hashes:
  https://atlantic.pharosscan.xyz

Two case classes, labelled in every heading:

- **Broadcast** — a real transaction was sent and a receipt exists
  (Cases 1–2; exactly 2 broadcasts total, wallet C never broadcast).
- **Zero-spend `checkPayment`** — a read-only call at block 34,405,378;
  nothing was sent, no quota was consumed, and there is no receipt
  (Cases 3–6). For these, "receipt" means the recorded call outcome and
  `remainingBudgetWei` before/after is the unchanged snapshot value.

## Summary

| # | Case | Class | Boundary | Prediction | Outcome | Verdict |
|---|---|---|---|---|---|---|
| 1 | A `run(0)` | Broadcast | Approved call whose target reverts | Status 0, `QuotaReserved` present, quota −reserve, sender delta 0 | Exactly that, block 34,405,531 | **PASS** |
| 2 | B `run(1)` | Broadcast | Clean control (no boundary crossed) | Status 1, `QuotaReserved`, quota −reserve, sender delta 0 | Exactly that, block 34,405,552 | **PASS** |
| 3 | A exact edge | Zero-spend | Reserve == remaining quota, to the wei | Decision 0 Approved | Decision 0, block 34,405,378 | **PASS** |
| 4 | A over edge | Zero-spend | Reserve exceeds quota by the smallest fee step | Decision 9 InsufficientBudget | Decision 9, shortfall 100,000 wei | **PASS** |
| 5 | A gas bound | Zero-spend | `gasLimit` one above the 300,000 cap | Decision 8 GasLimitTooHigh | Decision 8 | **PASS** |
| 6 | C zero quota | Zero-spend | No quota and not granted | Decision 9 InsufficientBudget | Decision 9 | **PASS** |

---

## Case 1 — Boundary A `run(0)`: approved, then the target reverts (broadcast)

- **Boundary.** Sponsorship is approved and quota is reserved, but the
  sponsored call itself reverts (`run(0)` → `ZeroInput`). The question
  the case answers: is the reserve kept (sponsor paid, spend recorded)
  or silently refunded, and does the sender end up paying anything?
- **Prediction** (pre-registered, `TX_PLAN.md` step 2): approved-then-
  revert; receipt status 0; `QuotaReserved` log present; A's budget
  drops by the reserve; sender balance delta 0.
- **Receipt.** Tx
  `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
  block **34,405,531**, type `0x53`, nonce 46, sender A, payer
  ChallengeSponsor, to ReferenceApp, input `run(0)`. Receipt status
  **0**. `QuotaReserved` log present (topic
  `0x4efe7c07b1c032b2c32c584cfba83ea44201aebdfc312825258a9961cceba599`,
  sender A, nonce 46, reserved 150,000,000,000,000 wei, remaining
  19,850,000,000,000,000 wei). gasUsed 34,233, effectiveGasPrice
  1,000,000,000 wei, fee 34,233,000,000,000 wei (0.000034233 PROS);
  sponsor vault locked balance fell by exactly the fee
  (409,995,752,502,000,000,000 → 409,995,718,269,000,000,000 wei).
  Sender balance 24,613,113,963,075,105 wei before and after — delta
  **0**.
- **`remainingBudgetWei` before/after.** 20,000,000,000,000,000 wei
  (0.02 PROS, at block 34,405,530) → **19,850,000,000,000,000 wei**
  (0.01985 PROS, at block 34,405,531). Delta = 150,000,000,000,000 wei
  = the reserve exactly, kept despite the revert.
- **Verdict: PASS.** Every predicted element matched; no retry.
  Records: `boundary1-a-run0.json`, `verification.json` case
  `boundary1-A-run0`, `RESULTS.md` §Boundary 1. Offline re-check:
  `reconcileReceipt` over this evidence returns `reconciled`,
  23 pass / 0 fail / 0 unknown (`docs/QUICKSTART.md` step 3).

## Case 2 — Control B `run(1)`: clean sponsored success (broadcast)

- **Boundary.** None crossed — this is the control that shows the same
  sponsored shape succeeding when the target does not revert, so Case 1
  cannot be explained away as a broken sponsorship path.
- **Prediction** (pre-registered, `TX_PLAN.md` step 3): status 1,
  `QuotaReserved` present, sender delta 0.
- **Receipt.** Tx
  `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
  block **34,405,552**, type `0x53`, nonce 2, sender B, payer
  ChallengeSponsor, to ReferenceApp, input `run(1)`. Receipt status
  **1**. `QuotaReserved` log present (sender B, nonce 2, reserved
  150,000,000,000,000 wei, remaining 9,850,000,000,000,000 wei).
  gasUsed 34,266, effectiveGasPrice 1,000,000,000 wei, fee
  34,266,000,000,000 wei (0.000034266 PROS); sponsor vault locked
  balance fell by exactly the fee (409,995,718,269,000,000,000 →
  409,995,684,003,000,000,000 wei). Sender balance
  57,999,999,979,000 wei before and after — delta **0**.
- **`remainingBudgetWei` before/after.** 10,000,000,000,000,000 wei
  (0.01 PROS, at block 34,405,551) → **9,850,000,000,000,000 wei**
  (0.00985 PROS, at block 34,405,552). Delta = the reserve exactly.
- **Verdict: PASS.** Records: `control-b-run1.json`,
  `verification.json` case `control-B-run1`, `RESULTS.md` §Control.
  Offline re-check: `reconcileReceipt` returns `reconciled`,
  21 pass / 0 fail / 0 unknown (`docs/QUICKSTART.md` step 4). Mutating
  any recorded quota figure by 1 wei flips the verdict to `mismatch`
  (quickstart step 5) — the reconciliation has no tolerances.

Totals across both broadcasts: quota reserve consumed
300,000,000,000,000 wei (0.0003 PROS); actual sponsor fee paid from the
vault 68,499,000,000,000 wei (0.000068499 PROS); sender funds spent 0.

## Case 3 — Exact edge: reserve == remaining quota (zero-spend `checkPayment`)

- **Boundary.** The largest reserve wallet A's quota can exactly cover:
  gasLimit 100,000 × maxFeePerGas 200 gwei (200,000,000,000 wei) =
  **20,000,000,000,000,000 wei** (0.02 PROS), equal to A's
  `remainingBudgetWei` to the wei. Equality is the boundary: approve or
  reject?
- **Prediction** (pre-registered, `TX_PLAN.md` step 1): Decision **0
  Approved** — reserve equal to remaining quota is affordable.
- **Outcome (no receipt — read-only call).** `checkPayment` at block
  **34,405,378** returned Decision **0**. Nothing was broadcast and no
  quota was consumed.
- **`remainingBudgetWei` before/after.** 20,000,000,000,000,000 wei
  before and after (unchanged; the call is read-only). Had it been
  broadcast and approved, the reserve would have left exactly 0.
- **Verdict: PASS.** Records: `STEP0_GATE.md` boundary table,
  `results.json` case `boundary-A-exact-edge`, raw calldata/response in
  `step0-results.json`. The SDK simulator reproduces this row offline
  (`sdk/SIMULATION.md`; quickstart step 1: accept, Decision 0,
  quotaAfter 0 wei).

## Case 4 — Over edge: one wei of fee past the exact edge (zero-spend `checkPayment`)

- **Boundary.** Case 3 with maxFeePerGas raised by exactly **1 wei**
  (200,000,000,001 wei): reserve = 100,000 × 200,000,000,001 =
  **20,000,000,000,100,000 wei**, exceeding A's quota by
  **100,000 wei**. The smallest fee step crosses the boundary.
- **Prediction** (pre-registered, `TX_PLAN.md` step 1): Decision **9
  InsufficientBudget**.
- **Outcome (no receipt — read-only call).** `checkPayment` at block
  **34,405,378** returned Decision **9**. Nothing was broadcast.
- **`remainingBudgetWei` before/after.** 20,000,000,000,000,000 wei
  before and after (unchanged). Shortfall against the requested
  reserve: 100,000 wei; the maximum affordable fee at gasLimit 100,000
  is exactly 200,000,000,000 wei (Case 3).
- **Verdict: PASS.** Records: `STEP0_GATE.md` boundary table,
  `results.json` case `boundary-A-over-edge-plus1wei-fee`,
  `step0-results.json`. Simulator parity: quickstart step 2 (reject,
  Decision 9, quotaAfter −100,000 wei, with remediation).

## Case 5 — Gas bound: `gasLimit` 300,001 (zero-spend `checkPayment`)

- **Boundary.** The per-transaction gas cap read on-chain is
  `maxGasLimitPerTx = 300,000`. This case declares gasLimit
  **300,001** — one unit above the cap — at maxFeePerGas 1 gwei, a
  reserve of 300,001,000,000,000 wei that A's quota could easily cover,
  isolating the gas bound from the budget check.
- **Prediction** (pre-registered, `TX_PLAN.md` step 1): Decision **8
  GasLimitTooHigh**.
- **Outcome (no receipt — read-only call).** `checkPayment` at block
  **34,405,378** returned Decision **8**. Nothing was broadcast.
- **`remainingBudgetWei` before/after.** 20,000,000,000,000,000 wei
  before and after (unchanged).
- **Verdict: PASS.** Records: `STEP0_GATE.md` boundary table,
  `results.json` case `boundary-gaslimit-300001-A`,
  `step0-results.json`. Note on the complementary side of the bound:
  gasLimit exactly 300,000 passing is pinned in the SDK simulator and
  explainability tests (`sdk/SIMULATION.md`, `sdk/EXPLAINABILITY.md`),
  and the cap value 300,000 itself was read from the contract on-chain;
  no separate on-chain `checkPayment` call at exactly 300,000 was
  recorded, and none is claimed here.

## Case 6 — Zero quota: wallet C (zero-spend `checkPayment`)

- **Boundary.** Wallet C has `remainingBudgetWei = 0` and
  `granted = false`. The planned sponsored shape (gasLimit 150,000 ×
  1 gwei = 150,000,000,000,000 wei reserve) is presented for a sender
  with no quota at all.
- **Prediction** (pre-registered, `TX_PLAN.md` step 1): Decision **9
  InsufficientBudget**.
- **Outcome (no receipt — read-only call).** `checkPayment` at block
  **34,405,378** returned Decision **9**. Wallet C was **not**
  broadcast (a declined broadcast could charge the sender, so it was
  excluded by the authorization and would need separate approval —
  `TX_PLAN.md` step 4).
- **`remainingBudgetWei` before/after.** 0 before and after
  (unchanged). Shortfall = the full 150,000,000,000,000 wei reserve.
- **Verdict: PASS.** Records: `STEP0_GATE.md` boundary table,
  `results.json` case `boundary-C-run1-150k-1gwei`,
  `step0-results.json`.

## How to re-check this pack

1. **Offline, one command** (Node ≥ 20; install once, then no network,
   wallet, signing, or transaction):
   `npm --prefix sdk install && npm --prefix sdk run example:quickstart`
   — reproduces Cases 3–4 in the simulator, reconciles Cases 1–2
   wei-exactly (23/0/0 and 21/0/0), and shows a 1-wei tamper flipping
   the verdict to `mismatch`. Expected output: `docs/QUICKSTART.md`.
2. **On-chain, independently:** fetch either broadcast hash from any
   Atlantic RPC/explorer (`eth_getTransactionReceipt`), confirm status
   and the `QuotaReserved` log, and read `remainingBudgetWei` and the
   sender balance at block−1 vs the receipt block; the figures above
   must match to the wei.
3. **Source records:** `RESULTS.md` (narrative), `STEP0_GATE.md`
   (snapshot + zero-spend table), `TX_PLAN.md` (pre-registered
   predictions), `results.json` / `step0-results.json` /
   `verification.json` / `boundary1-a-run0.json` /
   `control-b-run1.json` (raw records), `scripts/` (the read-only and
   verification scripts used).

What this pack does **not** claim: the ChallengeSponsor is the
challenge's contract, not GasPass's; these cases prove boundary
behaviour and that GasPass's simulator/explainability/reconciliation
layers reproduce and verify it exactly. GasPass's own live proof and
its limits are stated separately (`README.md` "Deployment and live
proof", `docs/LIMITATIONS.md`).

## Addendum (2026-12-11 evening) — GasPass's own live proof, kept separate

The six cases above remain ChallengeSponsor evidence and are unchanged.
Separately, GasPass's own contracts now have two kata-format records,
not to be conflated with the cases above:

- **Option A — real target call** (`evidence/live-target-call/`):
  prediction frozen before execution; ReferenceApp `run(1)` through the
  unit paymaster via direct `EntryPoint.handleOps`, handleOps tx
  `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`,
  block 34,421,761, `success=true`, actualGasCost 534,051 gwei, I1
  wei-exact (settled 912,122 = 262,122 + 650,000; realised 534,051 +
  unspent 378,071 = 912,122 gwei), policy ACTIVE with the single
  allowlist ReferenceApp / `0xa444f5e9`, net spend 0.000598683 PHRS
  (cap 0.0010). No bundler claim. Deviation disclosed: handleOps
  gasLimit 1,104,170 below the declared 1,170,000 plan check
  (succeeded; process miss in the record).
- **Option B — willPay policy ledger** (`evidence/native-willpay-adapter/`):
  `GasPassWillPayPolicy` deployed at
  `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` (tx
  `0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`,
  block 34,422,035, code 6,438 B) as an own-funded, self-administered
  policy ledger — holds no funds, pays no gas, Decision 0/8/9 parity
  only, NOT live native type-0x53 sponsorship, organizer-gated funding
  not performed, ABI differs from ChallengeSponsor's. Boundary checks
  6/6; consume remaining 0.02 -> 0.01985, settle(false) no refund.
  Deviation disclosed: first run stopped after deploy (estimate cap),
  resumed once with adjusted limit, no tx failed/resent.

Combined A+B spend 0.002769227 PHRS vs 0.0070 cap; wallet A final
0.021843886959771827 PHRS, nonce 62, floor 0.012 respected.
