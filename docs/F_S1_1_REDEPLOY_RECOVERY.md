# F-S1-1 Redeploy Recovery Runbook

**Phase:** 8.5.11, Sergeant 1 · **Applies to:** a per-policy unit bricked by
F-S1-1 (direct EntryPoint deposit above δ = 0.001 ether)
**Companion:** `docs/F_S1_1_ACCEPTANCE.md` (why the brick is permanent),
`scripts/DetectBrickedPaymaster.s.sol` (the detector used in Step 0/5)

**Golden rule — ordering:** the new unit is deployed, funded, and VERIFIED
**before** the old policy is revoked. Revocation is terminal and the 1:1
binding is never released (a revoked policy's paymaster can never host a
replacement policy), so there is no going back once Step 6 runs. If any
verification in Step 5 fails, abandon the NEW unit and keep the old policy
(halted, but still the policy of record) while you diagnose.

**What recovery does NOT do:** it never repairs the bricked unit in place.
Do NOT attempt `rebaselineDeposit()` on a bricked unit — it reverts
`UnaccountedSurplus` by design. Do NOT implement an owner override to
un-brick it (see the acceptance record §4: that is option (b) and needs a
fresh security review + closer 12 re-run). The surplus (`D_live − E_p`,
> δ) stays locked in the bricked unit's EntryPoint deposit and is written
off with the unit.

**Tags used below:** `[READ-ONLY]` — no transaction, safe any time.
`[DEPLOYMENT-TIME]` — needs a live Atlantic connection and a broadcast
with the operator (testnet-only) key. Nothing in this runbook runs on
mainnet: the network safety gate rejects mainnet and unknown networks.

## Prerequisites

- Operator holds: registry admin (`DEFAULT_ADMIN_ROLE`), owner of the
  bricked unit and of the new unit, defender admin for the new unit.
  (In the current deployment that is one address — the CH-9 key collapse,
  stated not hidden.)
- The shared registry + NFT addresses, the canonical EntryPoint address,
  and the new policy's sponsor, `maxSpendPerTx`, and fee ceiling.
  Full env list: `scripts/DeployPerPolicyUnit.s.sol` header.
- A funded operator key for Atlantic gas. Testnet-only key; never a
  mainnet key, never a funded mainnet seed.

## Step 0 — Confirm the brick [READ-ONLY]

```
GASPASS_PAYMASTER_ADDRESS=<bricked-paymaster> \
  forge script scripts/DetectBrickedPaymaster.s.sol --rpc-url pharos_atlantic
```

- Expect `VERDICT: BRICKED (F-S1-1)` with `SHORT_obs` negative and
  `|SHORT_obs| > δ`. Record: paymaster address, `boundPolicyId`,
  `E_p`, `D_live`, `SHORT_obs`, and the implied locked surplus
  `D_live − E_p`.
- If the verdict is `HALTED (shortfall)` instead, STOP: that is
  unaccounted outflow, not the F-S1-1 donation brick — investigate the
  outflow before any recovery.
- If the verdict is `HEALTHY`, there is no brick to recover from; do
  not proceed (a transient `Deposited` event with no `FundingLedgerUpdated`
  is the tripwire that should have triggered this check — if the detector
  says healthy, the gap is in-band and the unit is fine).

## Step 1 — Pause the bricked paymaster [DEPLOYMENT-TIME]

- Call `pause()` on the bricked paymaster (owner or guardian).
  Validations already revert, but pause is the documented halted state
  and it is a precondition for the (doomed) rebaseline path, so it also
  proves the unit is in the expected state.
- Verify: `paused()` returns true; `isLive()` returns false.

## Step 2 — Drain the attributed float to the sponsor [DEPLOYMENT-TIME]

- Read `withdrawalAllowance()` on the bricked paymaster: it returns
  `(allowLedger, allowLive)`; the withdrawable amount is the `min` of
  the two. This is the attributed float (`E_p − R − H`) — the direct
  deposit can never inflate it, because it raises only the live
  allowance.
- Call `withdrawFromEntryPoint(amount)` with `amount <= min(allowLedger,
  allowLive)` (owner only). The recipient is the custody recipient by
  construction — the bound policy's sponsor, read live from the
  registry. There is no `to` parameter; funds cannot be sent elsewhere.
- Verify after each withdrawal: `DepositWithdrawn` / `WithdrawalRecorded`
  events, `D_live` fell by exactly `amount`, `SHORT_obs` is UNCHANGED
  (the withdrawal debits `E_p` and `D_live` equally — if `SHORT_obs`
  moved, stop and investigate).
- Repeat until the allowance is 0. The amount recovered here is the
  attributed float, NOT the full deposit: the locked surplus
  (`D_live − E_p`) remains. Record both numbers in the incident log
  (Step 8).
- Do NOT withdraw more than the allowance: it reverts
  `WithdrawalExceedsAttributableFloat`, and that revert is the gate
  working, not a problem to work around.

## Step 3 — Recover the stake (optional, if the unit is staked) [DEPLOYMENT-TIME]

- Stake is outside the funding ledger (`E_p`): a stake move never
  touches the float, and the brick does not lock it — but it is gated
  by the EntryPoint's own unstake delay, not by any paymaster function.
- Call `unlockStake()` (owner only), wait the full unstake delay
  (read `getDepositInfo()` for `withdrawTime`; the runbook recommends
  ≥ 24 h delay at deploy time — the actual delay is whatever was set),
  then call `withdrawStake()` (owner only). The recipient is again the
  custody recipient (sponsor).
- Verify: `getDepositInfo()` shows the stake withdrawn; record the
  amount. If the unit was never staked, skip this step.

## Step 4 — Deploy a fresh per-policy unit [DEPLOYMENT-TIME]

Use `scripts/DeployPerPolicyUnit.s.sol` — the same procedure as a normal
per-policy deployment. It is a TWO-invocation flow live:

1. **Deploy-only run** (funding amount 0):
   ```
   GASPASS_ENTRYPOINT=<entrypoint> GASPASS_ADMIN=<admin> \
   GASPASS_REGISTRY_ADDRESS=<registry> GASPASS_NFT_ADDRESS=<nft> \
   GASPASS_UNIT_SPONSOR=<sponsor> \
   GASPASS_UNIT_MAX_SPEND_PER_TX_WEI=<maxSpendPerTx> \
   GASPASS_UNIT_FEE_CEILING_WEI=<feeCeiling> \
   GASPASS_UNIT_FUND_AMOUNT_WEI=0 \
     forge script scripts/DeployPerPolicyUnit.s.sol --rpc-url pharos_atlantic \
     --broadcast --account <testnet-only-account> --sender <operator>
   ```
   This deploys a fresh defender, stream controller, paymaster, and
   reservation; creates a NEW policy bound to the new paymaster
   (new `policyId` — the old policy's users are NOT carried over);
   configures the defender from the funding derivation; allowlists the
   policy; authorises the configured user. It does NOT fund or activate.
   Record the four new addresses + the new `policyId` from the output.
   Dry-run first without `--broadcast` (required order: dry run, then
   broadcast).
2. **Fund the new paymaster** with plain PHRS to its address (its
   `receive()`), in the amount the funding gate will use — the float
   recovered in Step 2 can fund it. The amount must be in the paymaster
   before the funding step.
3. **Funding run** — re-run the same script with the unit addresses in
   `GASPASS_UNIT_DEFENDER_ADDRESS` / `GASPASS_UNIT_STREAM_ADDRESS` /
   `GASPASS_UNIT_RESERVATION_ADDRESS` / `GASPASS_UNIT_PAYMASTER_ADDRESS`
   (reuse) and `GASPASS_UNIT_FUND_AMOUNT_WEI` set. This re-runs the
   funding gate (FG-1–FG-11), funds via `fundPolicy`, and activates the
   policy. The script reverts (STOP, never warn-and-continue) on any
   read-back mismatch or gate failure — a mis-wired unit is abandoned,
   never repaired in place.

Notes: the new unit's policy needs its users re-authorised
(`authorizeUser`) and its reserver re-authorised if it uses
reservation-gated ops; the old unit's authorisations do not transfer.
The fee ceiling is deployment-wide — use the same live Atlantic base
fee + safety multiple as the original unit.

## Step 5 — Verify the new unit BEFORE switching [READ-ONLY, plus one live smoke op]

Run every check; ALL must pass before Step 6. Any failure → abandon the
new unit (it holds a deposit only if the funding run succeeded — if it
did, drain it with the Step 2 procedure and abandon it) and diagnose
with the old policy still in place.

1. **Wiring attestation** — `scripts/VerifyWiring.s.sol` with
   `GASPASS_PAYMASTER=<new-paymaster>`:
   every pointer has code; defender/stream/reservation read the same
   registry as the paymaster; the bound policy is the new one.
2. **Library link** — `scripts/VerifyLibraryLink.s.sol` with
   `GASPASS_PAYMASTER`, `GASPASS_LIBRARY`, `GASPASS_LIB_CODEHASH`
   (the artifact's normalised codehash): the paymaster's linked library
   is the expected one.
3. **Deployment verification** — `scripts/VerifyDeployment.s.sol`
   (network safety gate + deployment record checks).
4. **Funding gate** — `checkFundingGate(newPolicyId, fundingAmount)`
   must pass; `getDeposit()` on the new paymaster must equal the
   funding amount; `fundingSnapshot(newPolicyId)` must equal it.
5. **Brick detector on the NEW unit** — Step 0's command with the new
   paymaster address. Expect `HEALTHY` with `SHORT_obs == 0`. A new
   unit that is already bricked means the funding itself went wrong
   (or a direct deposit landed during deployment) — do not switch to it.
6. **Smoke sponsored op [DEPLOYMENT-TIME]** — one sponsored UserOp
   through the bundler / EntryPoint `handleOps` against the new unit,
   exercising the new policy end-to-end (validation → execution →
   settlement). Confirm it executes AND the next-op validation still
   passes (`SHORT_obs` stays inside `[-δ, H_halt]` after settlement —
   the postOp reserve over-record drift is bounded and non-positive).
   If no bundler is available on Atlantic at recovery time, run the
   equivalent inclusion path in the local suite
   (`tests/integration/U7RealEntryPoint.t.sol` pattern) against the new
   unit's parameters and record that the live-bundler smoke is still
   outstanding — do not claim the unit is smoke-tested live until it is.

## Step 6 — Revoke the old policy [DEPLOYMENT-TIME]

- Only after Step 5 passes in full: call `revokePolicy(oldPolicyId)` on
  the registry (sponsor or admin).
- Verify: the old policy's status is `REVOKED`; `isPolicyActive` is
  false. **This is terminal: a revoked policy can never be re-activated,
  and revocation does NOT release the 1:1 binding** — the bricked
  paymaster is bound to that policy forever and can never host a
  replacement. That is expected: the replacement is the new unit.
- If Step 6 is reached and the new unit later fails in production, the
  recovery is another fresh unit (repeat Steps 4–5), never un-revoking
  the old policy.

## Step 7 — Switch traffic to the new unit [DEPLOYMENT-TIME]

- Point the SDK / dashboard / bundler configuration at the NEW
  paymaster address and the NEW `policyId`. Authorise the policy's
  users on the new policy if that was not done in Step 4.
- Confirm end-to-end: a real sponsored op through the new unit in
  production, and the detector reporting the new unit `HEALTHY`
  afterwards.
- Confirm the old unit is dark: old policy `REVOKED`, old paymaster
  `paused()`, no traffic routed to it.

## Step 8 — Retire the bricked unit and record the incident

- The bricked unit stays where it is: paused, policy revoked, deposit
  holding only the locked surplus. Do NOT send it funds. Do NOT call
  `rebaselineDeposit()` on it. Do NOT delete the record — the locked
  surplus is only explainable from the incident log.
- File an incident record with, at minimum:
  - bricked paymaster address, old `policyId`, new paymaster address,
    new `policyId`;
  - detector output at detection (`E_p`, `D_live`, `SHORT_obs`,
    timestamp/block);
  - the direct deposit(s) that caused it, if attributable (EntryPoint
    `Deposited` events for the paymaster with no accompanying
    `FundingLedgerUpdated` — note the attacker is generally NOT
    identifiable: `depositTo` carries no sender tag);
  - attributed float recovered (Step 2) + stake recovered (Step 3);
  - locked surplus written off (`D_live − E_p` at retirement);
  - new-unit verification evidence (Step 5 outputs) and the smoke-op
    transaction hash.
- Add the new paymaster to the monitoring schedule (Step 0's command,
  before every funding/top-up and on a short interval while live).

## What NOT to do

- Do not `rebaselineDeposit()` a bricked unit (reverts; the surplus cap
  is the property, not a bug).
- Do not withdraw above the `min` allowance, or to any address but the
  custody recipient (the contract does not allow it — do not work around it).
- Do not reuse the bricked paymaster, its defender, stream, or
  reservation in a new unit — deploy fresh (Step 4).
- Do not revoke the old policy before the new unit is verified (Step 5).
- Do not implement an owner override to un-brick a live unit — that is
  option (b); see `docs/F_S1_1_ACCEPTANCE.md` §4.
