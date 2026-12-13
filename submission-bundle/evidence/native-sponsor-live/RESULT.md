# GasPassNativeSponsor — live native (type 0x53) boundary + control proof (2026-12-13)

Organizer funding arrived: Code Cao locked **205 PROS** in SponsorRegistry
for sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`
(lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`,
block 34,574,573, status 1, value 205 PROS, registry cap 10 gwei).
On the owner's start-immediately order, S1 executed the live native
sponsored boundary + control proof mirroring the previously authorized
ChallengeSponsor plan (≤3 broadcasts, reserve ≤0.001 PROS/tx, no wallet C,
no retry/rebroadcast). **All verdict checks PASS; sender balance delta 0
on both sponsored txs.**

## Setup (1 owner config tx)

Budgets were zero (fail-closed), so one owner tx granted exact-edge
budgets: `grantSenderBudgets([A,B],[reserve,reserve])` where
reserve = 150,000 gas × 1 gwei = 150,000,000,000,000 wei (0.00015 PROS).

- Grant tx `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`,
  block 34,575,484, status 1, gasUsed 119,233, cost 119,233,000,119,233 wei
  (0.000119233 PROS, paid by wallet A as normal owner config gas).
- No allowlist/cap/freeze changes; after consumption both budgets are 0,
  so no residual sponsored-spend exposure was left open.

## Read-only boundaries (zero spend, `checkPayment` previews)

| Case | Decision | Reserve (wei) | Remaining (wei) |
|---|---:|---:|---:|
| Pre-grant zero budget A `run(0)` / B `run(1)` | 9 InsufficientBudget | 150,000,000,000,000 | 0 |
| Gas limit 300,001 | 8 GasLimitTooHigh | 300,001,000,000,000 | — |
| Exact edge A/B (reserve == remaining) | 0 Approved | 150,000,000,000,000 | 150,000,000,000,000 |
| Over edge A/B (maxFee +1 wei) | 9 InsufficientBudget, shortfall 150,000 wei | 150,000,000,150,000 | 150,000,000,000,000 |
| Post: replay consumed nonce A170/B3 | 7 NonceAlreadyConsumed (local code) | 150,000,000,000,000 | 0 |
| Post: next nonce A171/B4 | 9 InsufficientBudget | 150,000,000,000,000 | 0 |

## Broadcasts (type 0x53, payer = GasPassNativeSponsor, target ReferenceApp)

| | Boundary | Control |
|---|---|---|
| Sender | A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` | B `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF` |
| Call | `run(0)` | `run(1)` |
| Tx | `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992` | `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af` |
| Block / nonce | 34,575,495 / 170 | 34,575,506 / 3 |
| Receipt status | **0** (approved-then-revert, expected) | **1** (success) |
| gasLimit × maxFee | 150,000 × 1 gwei, tip 0 | 150,000 × 1 gwei, tip 0 |
| gasUsed / fee | 113,693 / 113,693,000,000,000 wei | 113,726 / 113,726,000,000,000 wei |
| **Sender balance delta** | **0 wei** | **0 wei** |
| Budget | 0.00015 → 0 PROS (exact reserve kept on revert) | 0.00015 → 0 PROS |
| Locked balance delta | −113,693,000,000,000 wei (= −fee, exact) | −113,726,000,000,000 wei (= −fee, exact) |
| Sponsor log | 1 × `WillPayApproved` | 1 × `WillPayApproved` |

Final state (block 34,575,515): locked balance
204,999,772,581,000,000,000 wei (**204.999772581 PROS** =
205 − 0.000227419 total sponsored fees), registry cap still 10 gwei,
budgets A/B = 0, nonces A 171 / B 4.

Totals: sponsored fees paid from locked balance was zero.000227419 PROS;
sender funds spent on sponsored txs **0 PROS**; owner grant-config gas
0.000119233 PROS (separate, normal type-2 tx).

## Method / safety

- Preflight gates before any broadcast: chainId 688689, lock tx status 1,
  locked ≥200 PROS, cap == 10 gwei, owner == wallet A, not frozen,
  `senderCallerAllowed = true`, budgets exactly 0, baseFee 1 gwei.
- Keys read only in-memory at signing from the cohort env file (chmodded
  to mode 600 before use; executor aborts unless mode is 600), derived
  address verified against expected wallet, never printed/logged/written.
- Own code only; no starter-kit code run. Exactly 3 broadcasts total
  (1 grant + boundary + control); no retries, no rebroadcast, no wallet C.
- Independent read-only re-verification (`verify-receipts.mjs`, fresh RPC
  fetches): type/payer/status/sender-delta all PASS (`verification.json`).

## Files

- `execute-native-live.mjs` — gated executor (preflight → previews → grant → boundary → control)
- `results.json` — full stage evidence (previews, snapshots, receipts, tx objects, verdict)
- `verify-receipts.mjs` / `verification.json` — independent re-verification

## Not done

- No docs/claims/bundle sync, commit, push, email, or form submission
  (parent integration). No allowlist/per-tx-cap policy changes, no
  further budget grants, no settle() recording.
