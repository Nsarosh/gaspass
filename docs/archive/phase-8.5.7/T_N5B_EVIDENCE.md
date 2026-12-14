# T-N5b — `setTokenPolicy` is a no-op on-chain — Evidence Report (Phase 8.5.7)

- **Repo:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (Phase 8.5.5, verdict DESIGN FAIL).
- **Mode:** read-only inspection + local tests only. No deployment, no transactions, no Mainnet, no PHRS, no keys/secrets. Budget $0.
- **Harness:** `/tmp/857-tn5b/` — rsync copy of the ephemeral 8.5.5 S3 fixture `/tmp/855-s3-work/repo/` (verified `diff -r` identical to repo `contracts/` and `tests/helpers/GasPassHarness.sol` at HEAD). Test file: `/tmp/857-tn5b/tests/regression/TN5b.t.sol` (contract `TN5bTest`).
- **Toolchain:** Foundry 1.10.1.
- **Result: T-N5b PASS (4/4). The no-op claim is PROVEN BY EXECUTION. CH-3 is vacuous — proven by execution, not just by grep. No new channel discovered; the threat model is unchanged.**

## 1. Spec reference (exact)

- `PHASE_8_5_5_REGRESSION_TESTS.md:156` (§3.3, row T-N5b): "`setTokenPolicy` is a no-op on-chain (proves CH-3 vacuous by execution, not just grep)" — status SPECIFIED, "Runnable against shipped code now."
- `PHASE_8_5_5_CHANNEL_INVENTORY.md:158` (finding F-B29-05): "CH-3 vacuous: `policyOf` has no on-chain readers | Entitlement check reads `balanceOf` + `tokenExpiry`, never `policyOf` | REFUTED (as stated) | `setTokenPolicy` is a no-op on-chain (T-N5b to prove)".
- `PHASE_8_5_5_PROOF_LEDGER.md:55` and `:206` (obligation N-B29-2): "T-N5b (`setTokenPolicy` is a no-op on-chain) run | SPECIFIED".
- `PHASE_8_5_5_REGRESSION_TESTS.md:172` / §4: B2-9 specified-but-not-run set is T-N10, T-N5b, T-N1 (+ R-B29-10/11/12).

## 2. CH-3 — the original claim being tested

- `PHASE_8_5_4_ARCHITECTURE_AND_THREAT_MODEL.md:206` (CH-3, "NFT re-binding"): "`setTokenPolicy(tokenId, otherPolicy)` moves an entitlement between policies" — CONDITIONAL, "closes only on the P-FREEZE-B freeze (reverts while either policy funded)".
- `PHASE_8_5_4_TRANSITION_TABLE.md:136` (T-70): "Anyone → `setTokenPolicy(tokenId, otherPolicy)` while funded | Either policy funded | REVERTS | P-FREEZE-B NFT re-binding freeze (CH-3) | PASS (conditional)".
- `PHASE_8_5_4_TEST_MATRIX.md:108` (T-B2-7): "CH-3 NFT: while funded, attempt `setTokenPolicy(tokenId, otherPolicy)` → reverts after the freeze ships; succeeds before it (pre-fix gap demonstration)".
- The freeze (P-FREEZE-B) does not exist in shipped code, and the 8.5.5 inventory (CHANNEL_INVENTORY.md:68, §1.1 #6) already refuted CH-3 as stated by grep + read. T-N5b is the execution proof of that refutation.

## 3. Implementation inspected

### 3.1 `setTokenPolicy` and the `tokenPolicy` storage

File `contracts/GasPassNFT.sol` (all line numbers from HEAD):

| Item | Location | Detail |
|---|---|---|
| Storage `mapping(uint256 => bytes32) public tokenPolicy` | `:51` | Doc: "tokenId => policyId it is associated with (informational only)" |
| `setTokenPolicy(uint256 tokenId, bytes32 policyId) external onlyRole(DEFAULT_ADMIN_ROLE)` | `:106–109` | Body: `tokenPolicy[tokenId] = policyId; emit TokenPolicySet(tokenId, policyId);` — writes the mapping and emits an event, nothing else |
| Getter `policyOf(uint256 tokenId) external view returns (bytes32)` | `:173–175` | `return tokenPolicy[tokenId];` |
| Contract header doc | `:20–22` | "`tokenPolicy`: informational association of a token ID with a policy ID. The registry is the source of truth; this mapping is for the dashboard/SDK and is never read for authorization." |

Access control: `DEFAULT_ADMIN_ROLE` only (OpenZeppelin `AccessControl`). Callers: no contract in the repo calls it; only an admin EOA/script could. No other function in `GasPassNFT.sol` branches on `tokenPolicy` (`_update` at `:263` branches only on `paused()`, `isTransferable`, `isExpired`).

### 3.2 Every reader of `tokenPolicy` / `policyOf` found

Exhaustive grep over the repo (excluding `lib/`, `out/`, `cache/`, `node_modules/`, generated bundles):

| Reader | File:line | Class |
|---|---|---|
| `tokenPolicy` declaration | `contracts/GasPassNFT.sol:51` | storage (definition) |
| `tokenPolicy[tokenId] = policyId` (the write) | `contracts/GasPassNFT.sol:107` | writer (`setTokenPolicy`) |
| `return tokenPolicy[tokenId]` (the getter body) | `contracts/GasPassNFT.sol:174` | **on-chain read — but only inside the `policyOf` view getter itself** |
| `policyOf` getter declaration | `contracts/GasPassNFT.sol:173` | view entry point, no internal caller |
| Test assertion `nft.policyOf(TOKEN)` | `tests/unit/GasPassNFT.t.sol:175` | **test-only** reader |
| Test setup `nft.setTokenPolicy(TOKEN, policyId)` | `tests/unit/GasPassNFT.t.sol:174,190` | **test-only** writer |
| ABI JSON entries `policyOf` / `setTokenPolicy` | `sdk/src/inspection-abis.generated.ts:2984,3154`; `sdk/dist/inspection-abis.generated.js:2389,2559` + `.d.ts:1841,1973`; `app/src/abis.generated.ts` | **generated ABI surface only** — no call site |
| — | `app/src`, `sdk/src` (hand-written), `scripts/` | **zero call sites**: `grep -rn "policyOf(" app/src sdk/src` (excl. generated) and `grep -rn "setTokenPolicy\|policyOf" scripts/ app/src sdk/src` (excl. generated) both return empty |

**Result: zero on-chain readers outside the getter itself, zero off-chain readers in hand-written code.** The only consumers of the value are the `policyOf` view function (callable by anyone off-chain, reads nothing on-chain) and the repo's own unit test. The `TokenPolicySet` event is an off-chain log only. `setTokenPolicy` therefore cannot change any on-chain state that any other contract, the paymaster, the registry, the SDK, the dashboard, or any script branches on.

### 3.3 Entitlement-check read set (end to end)

The validation path for a token-gated policy is:

1. `GasPassPaymaster.validatePaymasterUserOp` (`contracts/GasPassPaymaster.sol:1261`) → check 5, `_checkEntitlement` (`:1490` region) → `registry.checkEntitlementWithExpiry(policyId, user)` (`:1519–1520`). (The advisory `evaluateSponsorship` at `:1143–1152` uses the same call.)
2. `GasPassRegistry.checkEntitlementWithExpiry` (`contracts/GasPassRegistry.sol:687–693`) → `_entitlementStatus` (`:705–740`), the single source of truth (also behind `checkEntitlement`, `:677–679`).

`_entitlementStatus` reads, in order, and nothing else:

- `isPolicyActiveStored(policyId)` — policy lifecycle (`:708`);
- `_authorizations[policyId][user].granted` (`:709`);
- `_policies[policyId].entitlementTokenId` (`:710`) — the token ID is stored **on the policy**, not looked up via `policyOf`;
- `entitlementToken` pointer (`:711–714`) — the single NFT contract address (set by `setEntitlementToken`, `:811`; this is the N5 channel, a different mechanism from CH-3);
- `IERC1155(token).balanceOf(user, policy.entitlementTokenId)` (`:720`);
- `IGasPassEntitlementToken(token).tokenExpiry(policy.entitlementTokenId)` (`:731`).

`policyOf` appears **nowhere** in `GasPassRegistry.sol` or `GasPassPaymaster.sol` (grep: zero hits in either file), and nowhere else in `contracts/` outside `GasPassNFT.sol` itself. `postOp` / `recordSpend` (`GasPassRegistry.sol:744+`) read only spend counters and the policy's paymaster binding — no token state at all. **Confirmed read set of the entitlement decision: (`isPolicyActiveStored`, authorization granted, `entitlementTokenId` from the policy struct, `balanceOf`, `tokenExpiry`). `policyOf` is not in it.**

## 4. Test executed

### Exact command

```bash
cd /tmp/857-tn5b && export PATH="$HOME/.foundry/bin:$PATH" && forge test --match-contract TN5bTest
```

### Setup (shared by all 4 tests)

`deploySystem()` (harness `tests/helpers/GasPassHarness.sol`); two ACTIVE token-gated policies on the same paymaster/NFT: `policyA` (`entitlementTokenId = 1`, `user` authorized) and `policyB` (`entitlementTokenId = 2`, `user2` authorized); 1 unit of token 1 minted to `user`, 1 unit of token 2 minted to `user2`. The "validation outcome" asserted is the REAL paymaster validation (`validatePaymasterUserOp` called as the EntryPoint via the harness `validateAsEntryPoint` helper): full `validationData` (validUntil / validAfter / aggregator) and full `context` bytes, compared bit-for-bit before/after each `setTokenPolicy` call.

### Tests

| # | Test | What it proves |
|---|---|---|
| 1 | `test_setTokenPolicy_noop_tokenA` | Rebind token 1 → `policyB` (different live policy), back → `policyA`, → `bytes32(0)`, → garbage `keccak256("no-such-policy")`: `checkEntitlement`, `checkEntitlementWithExpiry`, `validationData` and `context` bit-identical at every step, while `policyOf` is asserted to actually change each time (the write lands; nothing reads it) |
| 2 | `test_setTokenPolicy_noop_tokenB` | Same proof for token 2 / `user2` / `policyB`, both directions, plus a cross-check that a token-B rebind does not leak into token-A validation |
| 3 | `test_controls_balanceAndExpiryDoMoveValidation` | **Sensitivity control (anti-vacuity):** burning the token (`balanceOf` → 0) flips `checkEntitlement` to false and validation to `EntitlementInvalid` revert; re-mint restores it; setting `tokenExpiry = now + 100` clamps `validUntil` down to it; `setTokenPolicy` after that moves neither the returned expiry nor the clamp; clearing the expiry restores `validUntil = now + 900` |
| 4 | `test_setTokenPolicy_adminOnly` | Non-admin rebind reverts; `policyOf` stays `bytes32(0)`; entitlement unchanged |

### Full test output (decisive excerpt)

```text
Ran 4 tests for tests/regression/TN5b.t.sol:TN5bTest
[PASS] test_controls_balanceAndExpiryDoMoveValidation() (gas: 1618750)
[PASS] test_setTokenPolicy_adminOnly() (gas: 113646)
[PASS] test_setTokenPolicy_noop_tokenA() (gas: 1656425)
[PASS] test_setTokenPolicy_noop_tokenB() (gas: 1272197)
Suite result: ok. 4 passed; 0 failed; 0 skipped; finished in 35.88ms (53.64ms CPU time)

Ran 1 test suite in 36.50ms (35.88ms CPU time): 4 passed; 0 failed; 0 skipped (4 total tests)
```

Note on the run: the first attempt at the sensitivity control used `tokenExpiry = now + 5000`, which failed with `validUntil 901 != 5001` because the clamp is `min(now + 900, expiry)` — the expiry was farther than the default window, so no clamp was visible. The control was corrected to `now + 100`, after which it passes and genuinely demonstrates the clamp. This is recorded, not hidden: the failing iteration was a test-design error (expiry outside the clamp range), not a code finding.

### Invariant asserted (explicitly, in code)

> The paymaster validation outcome (`validationData` + `context`) and the registry entitlement outcome (`checkEntitlement`, `checkEntitlementWithExpiry`) are a function of (`balanceOf`, `tokenExpiry`) — plus policy-active status and authorization, which `setTokenPolicy` cannot touch — and are **independent of `policyOf`** for every value `setTokenPolicy` can write (another live policy, the original policy, zero, garbage).

The invariant is asserted by bit-equality of the full validation outputs, not by absence of a revert, and the sensitivity control proves the assertions would fail if the validation actually depended on the changed inputs.

## 5. Verdict

**T-N5b: PASS. The no-op claim is PROVEN BY EXECUTION.**

- `setTokenPolicy` writes a mapping (`tokenPolicy`) that has **zero on-chain readers** outside its own getter, zero off-chain readers in hand-written code, and is absent from the entire validation/postOp path. Changing it to any value — a different live policy, the original policy, zero, or a nonexistent policy id — leaves the real paymaster validation outcome bit-identical.
- **CH-3 is vacuous, proven by execution, not just by grep.** F-B29-05's status moves from **REFUTED (as stated)** to **PROVEN-vacuous-by-execution** (T-N5b run). No finding against the no-op claim was produced; no new channel was discovered.
- The P-FREEZE-B freeze that T-70 / T-B2-7 assumed would close CH-3 is unnecessary for CH-3: there is nothing to freeze, because the transition it guards (`setTokenPolicy` moving an entitlement) has no on-chain effect to guard against. (The freeze question for the *real* re-binding mechanism — the `entitlementToken` pointer, N5 / F-B29-04 — is untouched by this test and remains FAIL.)

## 6. Inventory-update recommendation

> **CH-3 — DELETE (vacuous, proven by execution).** Evidence: T-N5b (`/tmp/857-tn5b/tests/regression/TN5b.t.sol`, 4/4 PASS, Foundry 1.10.1, repo HEAD `7275456`): `GasPassNFT.setTokenPolicy` (`contracts/GasPassNFT.sol:106`) writes `tokenPolicy` (`:51`), whose only on-chain reader is the `policyOf` getter itself (`:173–175`); exhaustive grep finds no other on-chain reader and no off-chain call site in hand-written SDK/app/scripts code (only generated ABI entries). The entitlement decision (`GasPassRegistry._entitlementStatus`, `:705–740`) reads `balanceOf` (`:720`) + `tokenExpiry` (`:731`) only; the full paymaster validation outcome (`validationData` + `context`) is bit-identical across rebinds to a different live policy, back, to zero, and to a garbage id, for two tokenIds/policies, while sensitivity controls prove burning (balance) and expiry changes DO move validation. **F-B29-05: REFUTED (as stated) → PROVEN-vacuous-by-execution. Obligation N-B29-2: SPECIFIED → DISCHARGED (T-N5b run).** Consequential edits: remove CH-3 from the CH-1–CH-11 table and from the B2-9 scorecard's "false as stated" row (it is now a deleted row, not a false row); T-70 and T-B2-7 (transition table / test matrix) are moot for CH-3 — the P-FREEZE-B freeze is not required to close CH-3 (it may still be required for N5, which is a separate channel); Theorem B-2′ clause (a) no longer needs a CH-3 exception. No other inventory row changes: N5 (global `entitlementToken` pointer) is a different mechanism and is unaffected by this result.

## 7. Threat-model impact

- **No change to the live threat model, and no new channel.** CH-3 contributed nothing to the attacker surface — it was already carried as REFUTED-as-stated; T-N5b converts that into an executed proof and removes it from the inventory. The three FAIL channels that matter (N3 shared reserver, N5 global entitlement-token swap, N6 NFT global pause) are unaffected: in particular, the REAL entitlement re-binding vector is `GasPassRegistry.setEntitlementToken` (`:811`) swapping the single `entitlementToken` pointer read by `_entitlementStatus` — that is N5/F-B29-04, not CH-3, and this test does not touch it.
- One clarification for the model: `setTokenPolicy` remains an admin-only write to an informational mapping plus an event. Its only conceivable effect is off-chain confusion (a dashboard/SDK that *displayed* `policyOf` as if it meant something could mislead an operator). No hand-written SDK/app code reads it today, so even that is hypothetical; if a future dashboard ever reads `policyOf`, it must be labelled informational, never authoritative.
- The 8.5.5 headline is unchanged: the three stop-condition gaps (O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED) are unaffected by discharging N-B29-2. T-N5b closes a specified test, not a gap.

## 8. Cross-check: parallel 8.5.6 team's own T-N5b assertion

The parallel 8.5.6 team asserts the same T-N5b outcome in its drafts (`PHASE_8_5_6_CHANNEL_INVENTORY.md:57,104,371`, `PHASE_8_5_6_THEOREM_B2.md:91,146`) — "T-N5b proves by execution that `setTokenPolicy` is a no-op on-chain". That converges with the 4/4 execution recorded above. The authoritative 8.5.7 evidence is the run in §4. Note: 8.5.6's own `PHASE_8_5_6_PROOF_LEDGER.md:313` still lists N-B29-2 as SPECIFIED "not yet run" — internally inconsistent with its CHANNEL_INVENTORY/THEOREM claims; flagged for the 8.5.6 coordinator to reconcile, not adopted here.

## 9. Repo state / compliance

- No repo file modified; `git status` before/after shows only the parallel 8.5.6 team's untracked files (a fourth, `PHASE_8_5_6_VALUE_OUT.md`, appeared during the run — theirs, untouched). All work in `/tmp/857-tn5b/` + draft `/tmp/857-drafts/S2_TN5B.md`.
- No deployment, transaction, Mainnet, PHRS, paid service, key, or secret involved. $0.
