# R-23 / Streams Hardening — Gap 2 (2026-12-12)

> **Update (2026-12-12): R-23 is CLOSED on the R-23 closure unit
> only** (latch on, streams ON there only; OPEN-but-unarmed on old
> units, residual on legacy/unlatched units — see §7 and
> `evidence/r23-closure/RESULT.md`). The pre-closure record below is
> kept as historical evidence: at that time R-23 remained OPEN
> (High) and streams remained OFF on the live Atlantic deployment.
> Nothing here enables streams, deploys anything, or changes the live
> configuration. Code-fixed ≠ live-deployed: even a future code fix
> closes R-23 only after an owner-approved redeploy, re-enumeration,
> and fresh evidence (see `docs/THREAT_MODEL.md`).

## 1. What R-23 is (unchanged)

The pause/cancel/revoke stream-settlement fallback is mechanism-safe:
every episode settles base-only, is recorded (`SpendSettled`), and
leaves `SHORT_obs` in band — there is no unrecorded drain. But each
episode consumes **zero stream quota** and repeats without limit, so
cumulative sponsor loss relative to stream accrual is unbounded
(pinned: 6 post-cancel ops at 100 gwei charged 0.285 ether against
0.1 ether of forfeited accrual). The only bounds are policy caps
(`maxSpendPerTx` / `perUserCap` / `sponsorBudget`), the EntryPoint
deposit, and the defender `globalSpendCap` **when configured**
(default OFF).

## 2. New local evidence (this change)

All in `tests/regression/Phase8518R23PauseFix.t.sol` (etched real
EntryPoint v0.7.0, local Foundry rig, no network):

| Test | Proves |
|---|---|
| `test_Gap2_streamSettled_I1_weiExact_local` | Stream-settled I1 locally, wei-exact: `streamPortion + basePortion == actualGasCost + postOpGasReserveCost`; accrual covers the op so `streamPortion == settled`, `basePortion == 0`; checkpointed quota falls by exactly `streamPortion`; registry records base only; deposit falls by exactly the UserOperationEvent cost; `settledSpent` delta (chargeTrue) tracks the deposit delta within the SHORT band. Measured: actual 306,893 gwei, reserve 650,000 gwei, stream portion 956,893 gwei at 1 gwei. **This is a local proof only** — the stream-settled I1 variant remains unproven live (LIMITATIONS item 5), because streams are OFF live. |
| `testFuzz_Gap2_exposureBound_formula` (256 runs) | Exposure-bound formula over 1–12 post-cancel episodes at 1–100 gwei: cumulative settled ≤ episodes × 1,170,000 worst-case gas × fee and ≤ episodes × `maxSpendPerTx`; every settled wei appears in the registry ledger; deposit delta == cumulative charged. And the OPEN pin: at 100 gwei, ≥3 episodes already exceed the 0.1 ether accrual. |
| `test_Gap2_pauseRevokeCancel_cycle_allRecorded` | Adversarial lifecycle cycle: pause episode (settles, quota untouched) → unpause → spender-revoke **before validation rejects fail-closed and charges nothing** (only an in-bundle revoke reaches the postOp fallback) → re-authorize → cancel → 3 fallback episodes. All settled episodes recorded, deposit delta == sum, SHORT in band, accrual forfeited untouched. |
| `test_Gap2_defenderCap_noSelfRecovery_ownerRaiseReenables` | The defender cap is a **config** bound, not a code bound: once it stops repetition every later episode keeps rejecting (no self-recovery), and only an owner cap raise re-enables settlement. Default OFF therefore leaves R-23 open. |

## 3. Production controller pin recompute procedure

The S3F1 pin constants (`S3F1_PINNED_STREAM_CONTROLLER_CODEHASH` in
`contracts/GasPassPaymaster.sol`, `S3F1_PINNED_CONTROLLER_CODEHASH`
in `contracts/GasPassPaymasterLib.sol`) are per-deployment and
per-exact-build: `GasStreamController` embeds its immutable
`registry` address in its runtime code. The in-tree value
(see §6 for the current rehearsal value) is a rehearsal pin and must never be reused for
a production deployment against a different registry or build.

Procedure (owner-gated; no step here was executed live):

1. Freeze the exact production build (commit, compiler settings,
   remappings) and run `forge build`.
2. Deploy `GasStreamController` against the production registry
   (owner-authorized deployment only).
3. Read the deployed pin: `cast codehash <controller> --rpc-url <rpc>`
   (read-only).
4. Cross-check offline before touching source:
   `node scripts/recompute-controller-pin.mjs --registry <registry> --expected <extcodehash>`
   — the script substitutes the registry at the artifact's
   immutable-reference offsets and keccak256s the runtime code; it
   must MATCH the on-chain extcodehash. A mismatch means the build
   artifact is not what was deployed: stop, do not update constants.
5. Update **both** pin constants in one reviewed change, re-run the
   full Foundry suite + judge repro, redeploy paymaster+lib as a
   unit, re-enumerate the stream paths, and only then consider
   enabling streams — with the defender `globalSpendCap` configured
   (or an R-23 code fix shipped) as the cumulative bound.

Dry-run performed locally for this change (no RPC, no tx): see §4.

## 4. Dry-run record

Filled in from the local run of `scripts/recompute-controller-pin.mjs`
plus a local Anvil deployment cross-check (computed pin vs actual
`extcodehash`). Local only; the registry used is a throwaway Anvil
address, so the recomputed pin legitimately differs from the in-tree
rehearsal pin.

Local Anvil cross-check, 2026-12-12 (throwaway local chain, no live
RPC, no live tx): deployed `GasPassRegistry` at
`0x5FbDB2315678afecb367f032d93F642f64180aa3` and
`GasStreamController` at `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`
on local Anvil; on-chain `cast codehash` =
`0xb85c21fdca344335dec9582375db559c2b3f595b8cb4caa45cb9b94f2a6bb25f`.
`node scripts/recompute-controller-pin.mjs --registry
0x5FbDB2315678afecb367f032d93F642f64180aa3 --expected
0xb85c21fdca344335dec9582375db559c2b3f595b8cb4caa45cb9b94f2a6bb25f`
recomputed the identical pin offline (runtime 5,947 B, immutable
offsets 478/3372/3429/3533) and reported MATCH, exit 0. Both in-tree
constants (then `0x919f0c6c…d01fc`, pre-F-C build) correctly reported as differing —
rehearsal pin vs this throwaway registry, exactly the
per-deployment behaviour §3 exists for.

## 5. Remaining owner-gated steps to actually close R-23

1. Owner decision: ship a code-level cumulative bound for the
   fallback path (e.g. fallback episodes consume stream quota or a
   dedicated fallback budget), **or** accept the defender-cap config
   bound as the mitigation and configure it before enabling streams.
2. Production pin recompute (§3) for the exact deployment.
3. Redeploy + re-enumeration + fresh live evidence with streams
   enabled under a spend cap.
4. Only then update LIMITATIONS/THREAT_MODEL from OPEN to closed.

Until all four happen: **R-23 OPEN, streams OFF.** (All four happened 2026-12-12 — see §7; this section is the pre-closure record.)

## 6. Code fix (branch `r23-fix-s1`, 2026-12-12) — as written pre-deploy; deployed per §7

Owner approved the fix + redeploy (cap 0.15 PHRS); this section
records the contract change. **R-23 stays OPEN until the redeploy
with streams enabled under the bound is live-verified** (§5 steps
2–4). Nothing here was deployed or broadcast.

- **F-A mandatory bound at stream-enable.** New irreversible latch
  `GasPassPaymaster.enableStreamBounds()` / `streamBoundsEnforced`.
  Enabling reverts (`StreamBoundsNotMet(policyId, reason)`) unless
  the defender is wired with `globalSpendCap != 0` and, once a
  policy is bound, the reservation + controller are wired and the
  policy `requiresReservation` with finite `maxSpendPerTx` /
  `perUserCap` / `sponsorBudget`. After the latch, `setDefender` /
  `setStreamController` (nonzero) / `setPolicyAllowed` / `setStream`
  re-prove the bound, `setReservation(0)` reverts, and validation
  re-checks the load-bearing legs for stream-linked ops. The latch
  is opt-in per unit (additive ABI; legacy units keep exact prior
  semantics and the documented residual) because a constructor-time
  gate cannot see the policy (bound after construction) and would
  break every existing deployment/test flow; the production
  sequence MUST call `enableStreamBounds()` before linking streams
  and VerifyDeployment must assert the latch. There is no disable.
- **F-B bundle-proof cap.** Validation's defender check is now
  `checkGlobalCaps(worstCaseCost + reservedByPolicyExcluding(policyId, user, userOpHash))`
  (new reservation getter; stipend-capped, fail-closed). With F-A's
  mandatory reservations ≥ worst case, a bundle's aggregate
  in-flight worst case is counted once, so total charged ≤ cap.
  Worst-case accounting is conservative: a bundle whose worst-case
  sum exceeds the cap rejects even if actuals would fit — bundlers
  simulate and drop ops. A pre-F-B reservation contract without the
  getter fails closed when a defender is configured (redeploy the
  reservation layer with the unit).
- **F-C fallback consumes quota.** New
  `GasStreamController.debitFallback(streamId, amount)` (only the
  policy-bound paymaster; ignores paused/cancelled/spender-switch)
  increments `spent` by `min(amount, accruedCheckpoint - spent)`.
  The library calls it on every pause/cancel/revoke fallback branch,
  stipend-capped (48k) with catch-all: failure emits
  `FallbackDebitFailed` and base settlement still records (reverting
  postOp would resurrect the unrecorded drain; F-B still caps the
  total). The pin-mismatch branch deliberately does NOT call the
  unpinned controller (pin-first invariant); that episode is bounded
  by F-A/F-B. Inactive-at-validation episodes are admitted base-only
  (D1) but `_boundStreamId` now pins the linked id (superseding the
  D1 pin-0 rule), so `postOp` still runs the fallback branch and
  consumes quota — pause-before-validation leaves no double
  exposure either (S2 proof suite).
- **CH-48 measurement.** Pause-fallback + `debitFallback` postOp
  (opReverted, direct rig): 562,914 gas honest, 597,641 with a
  burning defender — both inside the 650k floor (margin ≥52k), so
  no floor raise. See `tests/regression/R23FixS1.t.sol`.
- **Pin.** `debitFallback` changes the controller codehash. The
  rehearsal pin for the forge-rig registry
  (`0x5615dEB798BB3E4dFa0139dFa1b3D433Cc23b72f`) was recomputed with
  `scripts/recompute-controller-pin.mjs` and both constants updated
  in one change. The production pin MUST still be recomputed for
  the exact production registry/build per §3 — never reuse the
  rehearsal value.
- **Sizes (EIP-170).** Paymaster and library are close to the limit
  after F-A/F-B/F-C; see the S1 report for exact margins. Any
  further paymaster/lib addition needs a size budget first.

## 7. Live closure (2026-12-12) — R-23 CLOSED on the closure unit

F-A/F-B/F-C deployed on Pharos Atlantic as a fresh unit (paymaster
`0x810E992D7ED36b8F39C9e1896259A7fBe792454b`, controller
`0xC4BEA0629FE24b7d04C597F978745420d0801043`, pin
`0x58d3481583d8967ff24eddb142e1fea94a51c9fcffe14fbd2a4cb591a2231e27`
verified on-chain before paymaster deploy, `streamBoundsEnforced=true`,
streams ON for the linked policy/user). Proof via direct
`EntryPoint.handleOps` (bundler unproven): op1 stream-settled I1
wei-exact (983,326 = 333,326 + 650,000 gwei); op2 pause-fallback
`StreamFallbackDebited` debited exactly the settled 971,119 gwei;
cap-stop boundary sim discriminates at cap−spent / +1 wei. Net outlay
0.126337 PHRS vs 0.15 owner cap, wei-exact vs wallet balance delta.
Old units unchanged, streams OFF (OPEN-but-unarmed); legacy/unlatched
units retain the residual and must not enable streams. Full record:
`evidence/r23-closure/RESULT.md`, `deployments/atlantic-r23-unit.json`.
