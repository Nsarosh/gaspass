# R-23 / Streams Hardening — Gap 2 (2026-12-12)

> **R-23 remains OPEN (High). Streams remain OFF on the live Atlantic
> deployment.** This document records local hardening evidence only.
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
(`0x919f0c6c…d01fc`) is a rehearsal pin and must never be reused for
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
constants (`0x919f0c6c…d01fc`) correctly reported as differing —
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

Until all four happen: **R-23 OPEN, streams OFF.**
