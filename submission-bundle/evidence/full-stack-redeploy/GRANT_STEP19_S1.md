# GasPass full-stack unit — step 19 grant registration (S1) + live enforcement

Date: 2026-12-12 ~01:26 Asia/Dhaka. HEAD `a7abd85`, worktree
`~/workspace/8577-nemotron-audit/worktree`. Owner authorization
2026-12-12 ~01:24 Dhaka: grant registration + handleOps proof
(shared additional-cost cap ≤ 0.003 PHRS). This file = S1 only:
step-19 grant + read-only enforcement checks. **No `handleOps`, no
reservation tx, no commit/push** (S2/S3/coordinator own those).

## Grant parameters (verified before signing)

Mirroring the proof-unit grant (`evidence/scoped-authorization-deploy/`,
maxCost 0.005 / nonce 1 / expiry +30 d), bound to this unit:

| Field | Value |
|---|---|
| sponsor | wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` |
| user | LiveAccount `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa` |
| policyId | `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3` |
| target | ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` |
| selector | `run(uint256)` = `0xa444f5e9` |
| maxCost | 5,000,000,000,000,000 wei (0.005 PHRS; ≤ policy maxSpendPerTx 0.01) |
| nonce | 1 (verified unused on this SA; no existing grant for the pair) |
| expiry | 1,799,609,177 = signing-block timestamp 1,797,017,177 + 30 days (2027-01-11 01:26:17 Asia/Dhaka) |
| entryPoint | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` |
| paymaster | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` |
| registering contract | ScopedAuthorization `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1` |

Pre-signing re-verification (block 34,439,881): chain 688689, base fee
1 gwei, wallet A 16,758,002,919,685,943 wei / nonce 92 (exact RESULT.md
end state), `usedNonces(A,1)=false`, `getGrant(policy,user)` empty,
policy ACTIVE, full-stack deposit 0.1 PHRS, singleton/unit/proof
deposits at recorded values. EIP-712 digest cross-checked on-chain
before signing: local `structHash`
`b78419ae35e450a75cfe685095e1dbbf9ab3fcbd4a154164b1b8dd3b9e4a344f` ==
`SA.structHash(grant)`; local domain separator
`a053caf8caa33725b278beaca9ed2436bf127eb5497c9bbd6489fa9b7fd3d655` ==
`SA.domainSeparator()` (name "GasPass Scoped Authorization", version
"1", chain 688689, verifyingContract = SA).

Signing: sponsor EIP-712 signature by wallet A, key read in-memory only
from the existing cohort_50 pack location (derived address verified ==
A before signing; key never printed/logged/committed; signature not
reproduced here — it is in the tx calldata on-chain). One local
recovery-id bug was caught by the pre-send `eth_call` simulation
(`InvalidSignature` revert) **before any tx was sent** — nonce/balance
unchanged; fixed, re-simulated clean (`eth_call` success,
estimateGas 320,802), then sent exactly once. No retry of a sent tx.

## Registration transaction

| Item | Value |
|---|---|
| Tx | `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` |
| Block | 34,439,906 |
| Status | **1** |
| Nonce (wallet A) | 92 |
| gasUsed | 256,873 |
| Effective gas price | 1,000,000,001 wei (type-2, maxFee 2 gwei, priority 1 wei) |
| Cost | 256,873,000,256,873 wei = **0.000256873 PHRS** (≤ shared 0.003 cap; ~0.002743 PHRS of cap remains for S2) |
| Event | `GrantRegistered(policyId, user, sponsor, ReferenceApp, 0xa444f5e9, maxCost 0.005, nonce 1, expiry 1799609177)` from SA |

Wallet A after: **16,501,129,919,429,070 wei (0.016501130 PHRS),
nonce 93** — delta == tx cost wei-exactly.

## Live enforcement checks (read-only, after registration)

| Check | Result | Expected |
|---|---|---|
| `registry.getAuthorizationForCalls` in-scope [ReferenceApp]/[`run`] | `(true, 1799609177)` | `(true, expiry)` ✓ |
| `registry.getAuthorizationForCalls` out-target [0x…dEaD]/[`run`] | `(false, 0)` | `(false, 0)` ✓ |
| `registry.getAuthorizationForCalls` out-selector [ReferenceApp]/[`0x12345678`] | `(false, 0)` | `(false, 0)` ✓ |
| `registry.getAuthorizationForCalls` mixed [RefApp, dEaD] | `(false, 0)` | `(false, 0)` ✓ |
| `registry.getAuthorizationForCalls` empty | `(false, 0)` | `(false, 0)` ✓ |
| `SA.isAuthorizedScopedForCalls` in-scope | `(true, 1799609177)` | ✓ |
| `SA.isAuthorizedScopedForCalls` out-selector | `(false, 0)` | ✓ |
| `SA.isAuthorizedScoped` | `(true, 1799609177)` | ✓ |
| `SA.grantMaxCost` | `(true, 5000000000000000, 1799609177)` | ✓ |
| `SA.usedNonces(A, 1)` | `true` | ✓ |
| `SA.getGrant` stored | sponsor A, target ReferenceApp, selector `0xa444f5e9`, maxCost 0.005, nonce 1, expiry 1799609177, revoked=false, exists=true | ✓ |
| `pm.evaluateSponsorship` in-scope | eligible=true, maxGasLimitAllowed 500,000 | ✓ |
| `pm.evaluateSponsorship` out-target | eligible=false | ✓ |
| `pm.evaluateSponsorship` out-selector | eligible=false | ✓ |
| `pm.validatePaymasterUserOp` (from EntryPoint) out-target | reverts `UserNotAuthorized(policyId, user)` `0xb61b3834…` exact args | ✓ |
| `pm.validatePaymasterUserOp` (from EntryPoint) out-selector | reverts `UserNotAuthorized(policyId, user)` `0xb61b3834…` exact args | ✓ |
| `pm.validatePaymasterUserOp` (from EntryPoint) in-scope | see deviation note below | — |

### Deviation note — in-scope `validatePaymasterUserOp` does not return SUCCESS in S1 scope (expected, by design)

With the verifier's original declared gas (pmVerification 150,000 /
pmPostOp 50,000) the in-scope op reverts
`PmVerificationGasTooLow(150000, 300000)` (`0x2cb37b37`) — i.e. it
already passes authorization (checks 3–6) where out-of-scope ops die
with `UserNotAuthorized`. Re-run read-only with floor-satisfying
declared gas (pmVerification 300,000 = `VALIDATION_GAS_FLOOR`,
pmPostOp 650,000 = `POST_OP_GAS_FLOOR`, account verification/call
200,000/100,000, preVerification 50,000, maxFee 1 gwei, maxCost
0.001 PHRS): in-scope now passes authorization, allowlist, gas bound,
funding ledger and spending checks, and stops at check 10b with
`ReservationRequired(policyId, userOpHash)` (`0x97687dce…`, exact
policy/userOpHash args). That is correct behaviour for this policy
(`requiresReservation=true`) with no reservation created — creating
the reservation + `handleOps` is S2's authorized step, outside S1's
grant-only scope, so no reservation tx was sent here. A bare
"validate SUCCESS" claim for this unit therefore requires S2's
reservation; S1 proves scope discrimination on the real validation
path up to the mandatory-reservation gate. (The proof unit could
return bare SUCCESS only because its policy had
`requiresReservation=false`.)

## Untouched units

Singleton deposit 4,999,355,403,000,000,000 wei, unit
1,998,788,892,000,000,000 wei, proof 45,000,000,000,000,000 wei,
full-stack paymaster 100,000,000,000,000,000 wei — all unchanged
before/after. Streams remain OFF; R-23 remains OPEN. The user holds
no registry `authorizeUser` — the scoped grant is the only
authorization source, so the scope discrimination above is not
voided by OR semantics.

## For S2 (handleOps)

Grant is live: LiveAccount → ReferenceApp/`run(uint256)` only,
maxCost 0.005 PHRS total settled-spend bound, expiry 1799609177.
Declared-gas floors for a validating op: pmVerification ≥ 300,000,
pmPostOp ≥ 650,000, call+verification+preVerification ≤ 500,000
(policy maxGasPerTx). Remaining shared cap after S1:
0.003 − 0.000256873 ≈ 0.002743127 PHRS. Wallet A: nonce 93,
0.016501130 PHRS.
