# ChallengeSponsor Evidence — Requirements Map (Phase 8.5.86 Session 1)

Regenerated 2026-12-11 by coordinator after S2's original evidence dir was
accidentally deleted during S1 artifact cleanup; content restored from
S2_Compliance_Setup_Report.md. **Nothing broadcast/signed/spent. No secrets.**

## Official requirements (guide + announcement)
- Atlantic Testnet chain 688689; 1,500 PROS top 5; activate-once-then-gasless;
  native sponsored tx type `0x53`, 8-field PaymentContext.
- Fee rules: approved → sponsor covers; application revert still consumes quota
  and charges payer; rejected-but-included may charge sender.
- Reviewers reproduce with fresh accounts, verify boundary evidence + B control.
- Mandatory: ≥2 quota-boundary checks (≥1 on-chain: receipt or before/after
  `remainingBudgetWei` at stated blocks; other may be reproducible preflight
  decision) + B clean control transaction (not a boundary) + confirmed receipts
  + Git repo/README/verification scripts/tx hashes via submission form.
- Exercises: 01 identity/call isolation, 02 revert & ledger forensics,
  03 bonus concurrency race (optional).
- Deadlines (brief; guide discrepancy noted): email requests Dec 16 21:59 Dhaka;
  final submission Dec 19 21:59 Dhaka. Guide fetched text ends at section 2 and
  shows campaign 07–17 Dec — re-confirm live guide before submit.

## Contracts (plain-viewed starter-kit sources; live state unverified)
- ChallengeSponsor `0xfa219F1493D5ee63cEbC266327E40F0A299D431B`
- ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` (`run(n>0)` ok, `run(0)` reverts)
- SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`
- Deployment record 2026-12-09: selector `0xa444f5e9`, maxGasLimitPerTx 300,000,
  vault locked 410 PROS, vault cap 20 gwei, unpaused then.
- Policy: single call, ReferenceApp only, value 0, `run(uint256)` only,
  gasLimit ≤300,000, reserve = `gasLimit * maxFeePerGas` deducted upfront on
  approval, kept even if target reverts; decline rolls back, no `QuotaReserved`.
- Read-only `checkPayment` Decision: 0 Approved … 8 GasLimitTooHigh,
  9 InsufficientBudget.
- Never fall back to TargetedSponsor for A/B/C (it would sponsor C).

## Wallet / quota mapping (addresses only)
- A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` — 0.02 PROS, probes/boundary
- B `0xEf2a814B2e8Ac9343A641f81C66622C826a256eF` — 0.01 PROS, control only
- C `0x2562062283089520b89c9D62401B26e9D5C4E375` — 0 PROS, rejection checks

## Preflight verdict: WITHHELD
Starter-kit clone content failed execution-risk checks; no kit code run/installed.
Running `./lab preflight` needs user's plain-words approval to process kit code,
or (recommended) Step 0 via direct read-only RPC — no keys needed. See TX_PLAN.md.

## Execution evidence (Phase 8.5.87 Session 2, S1 — 2026-12-11)
Gate PASS at Step 0 (block 34,405,378); exactly 2 broadcasts, C excluded,
no starter-kit code run, no retry. See `RESULTS.md` for full expected-vs-actual.
- `STEP0_GATE.md` + `step0-results.json` — read-only state, quotas A 0.02 /
  B 0.01 / C 0 PROS, checkPayment boundaries (C→9, exact-edge→0 Approved vs
  over-edge→9, gasLimit 300,001→8), gate decision.
- Boundary 1 A run(0): tx `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
  block 34,405,531, status 0, QuotaReserved, A quota 0.02→0.01985 PROS,
  sender delta 0 (`boundary1-a-run0.json`).
- Control B run(1): tx `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
  block 34,405,552, status 1, QuotaReserved, B quota 0.01→0.00985 PROS,
  sender delta 0 (`control-b-run1.json`).
- `verification.json` — independent RPC receipt/state re-verification
  (vault locked delta = −fee exactly on both txs).
- `results.json` — machine-readable summary. `scripts/` — own reproducible
  scripts (step0-readonly, execute-sponsored, verify-receipts); keys are read
  from a local file at signing moment only and never stored here.
