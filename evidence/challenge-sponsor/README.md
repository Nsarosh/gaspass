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
