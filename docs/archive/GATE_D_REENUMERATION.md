# Gate D — Independent Re-enumeration of the Channel Inventory (FINAL)

**Coordinator:** Gate D coordinator (coordinator + 3 sergeants, per the user's standing rule).
**Date:** 2026-12-08.
**Tree:** HEAD `f553e4a` (Phase 8.5.9), working tree clean before and after this audit except this report.
**Mode:** READ-ONLY AUDIT. No contract, test, SDK, script, or deployment file was modified. No deployment, no live transactions, no Mainnet, no PHRS, no private keys, no paid services, $0 spent.
**Toolchain:** Foundry at `~/.foundry/bin/`, solc 0.8.24, optimizer 200, Cancun.

## Verdict: GATE D FAIL

The channel inventory is **still not complete**, and not all 8.5.9 closure claims are confirmed. This re-enumeration found **6 new channels (CH-42–CH-47)**, none of which appear in CH-1–CH-41 — including two proven by execution on the real contracts (CH-42 cross-policy defender trip; CH-47 wrong-code library skipping checks 8–10c). Several 8.5.9 closure claims are **PARTIAL**, not CONFIRMED. The pattern of the last three phases repeats: each re-enumeration finds channels the previous one missed, which is itself evidence the method (greps + hand review) cannot prove completeness.

**B2-9r stays NOT PROVEN. The project verdict stays FAIL until closer 12 passes. Nothing here authorises deployment or submission. Gate D passing would only have meant the inventory is complete — it does not close F-S1-1 or authorise deployment.**

What Gate D establishes, positively: the 8.5.6 inventory (CH-1–CH-41) is now substantially closed on the 8.5.9 tree — 14 closures verified (CH-1 registry leg, CH-7, CH-20 security leg, CH-25, CH-26, CH-27 transfer half, CH-29 zero-case, CH-34 second-swap, CH-36, CH-37 under B-1:1, CH-41 guard, plus CH-3 deleted-as-vacuous and CH-5/CH-6 unchanged-closed) and 2 partials (CH-28, CH-32/CH-38). The ledger is essentially clean (one editorial defect, §5). All measurements re-run exactly (§6).

## 1. Channel inventory status, CH-1–CH-41 (re-verified on the 8.5.9 tree)

Status key: **CLOSED** (verified in code) · **PARTIAL** · **OPEN** (by design / unfixed) · **ACK** (acknowledged) · **EXCL** (excluded by class) · **DORMANT** · **DELETED** (vacuous). Evidence cites are Sergeant 1's (S1) unless noted.

| # | Channel | Status on 8.5.9 tree | Evidence |
|---|---|---|---|
| CH-1 | Registry global total (read) | **CLOSED** (registry leg) | `SelfDefendingController.sol:515-519` — `checkGlobalCaps` reads `registry.getPolicySpent(policyId)` (immutable `policyId`). No security reader of `getTotalSpent()` remains on-chain. |
| CH-2 | Rollover, global day | **ACK** (unchanged) | `GasPassRegistry.sol:685` permissionless `rollover()`; window/hour variants. |
| CH-3 | NFT re-binding | **DELETED** (vacuous, unchanged) | `setTokenPolicy` absent from `GasPassNFT.sol`; `policyOf` has zero on-chain readers. |
| CH-4 | NFT transfer | **ACK** (by design) | `GasPassNFT.sol:230` `gift` → `_safeTransferFrom`. |
| CH-5 | EntryPoint `msg.sender` keying | **CLOSED** (unchanged) | Canonical `StakeManager` keying; no code change in 8.5.9. |
| CH-6 | Shared EntryPoint code | **EXCL** (A4, unchanged) | — |
| CH-7 | Stream `setRegistry` | **CLOSED** | `setRegistry` deleted from `GasStreamController.sol`; `registry` immutable, constructor zero-check. |
| CH-8 | One-bundle delay | **ACK** (rejection + re-bundle; unchanged) | No code change. |
| CH-9 | Shared roles | **EXCL** by class, but key-collapse still true | `scripts/DeployGasPass.s.sol:202-203` — `params.owner` defaults to `params.admin`; one address controls the whole unit; deployer never revoked. |
| CH-10 | Gas price / `maxSpendPerTx==0` = unlimited | **OPEN** (unchanged) | `GasPassPaymasterLib.sol:873+` — check 8 still skipped when `caps.maxSpendPerTx == 0`. Funding gate FG-1 blocks it at funding, but a pre-funded/bootstrap unit binding a zero-cap policy is not re-gated. (Connects to S2's CH-29 DRAFT hole — same funding-gate-bypass class; see §4.) |
| CH-11 | `checkpointStream` | **ACK** (unchanged) | `GasStreamController.sol:348` permissionless; bound exactly 0. |
| CH-12 | Paymaster native store `B_p` | **OPEN** (unchanged) | `GasPassPaymaster.sol:1238` `receive()`; `:1663-1670` `withdrawNative` (raw `.call{value:}` — the repo's only raw value call); direct `depositTo` still trips `UnaccountedSurplus` = F-S1-1 (owner decision pending). |
| CH-13 | Stake lifecycle | **OPEN** (unchanged in substance) | `:1614-1658` stake functions; `withdrawStake` now `nonReentrant` (`:1645`) — the CH-41 guard gap is closed. |
| CH-14 | Recording failure (best-effort) | **OPEN** (unchanged, moved to lib) | `GasPassPaymasterLib.sol:699-803` — every `postOp` recording call still try/catch + event only. |
| CH-15 | Settle failure in `postOp` | **OPEN** (unchanged) | `GasPassPaymasterLib.sol:684-850` — settle revert → event only, `R_p` not decremented. |
| CH-16 | Low-prefund charge path | **OPEN** (unchanged) | Canonical EntryPoint semantics; no code change. |
| CH-17 | Shared reserver / relayer | **OPEN** (unchanged) | `SponsorshipReservation.sol:444` `setReserver`; reserve/markValidated/release/markFailed gated by `reservers[]`. One reserver key spans all policies/units sharing the reservation. |
| CH-18 | NFT channels beyond transfer | **OPEN** (unchanged except CH-3 deletion) | `GasPassNFT.sol:113-145` setTokenExpiry/setTokenTransferable/setBaseURI/pauseToken; `:188-230` mint/burn/gift. |
| CH-19 | Rollover epochs (3 fns) | **ACK** (unchanged) | `GasPassRegistry.sol:685-730`. |
| CH-20 | Registry spend-ledger writes | **CLOSED as a security channel; OPEN as a monitoring divergence** | `GasPassRegistry.sol:907-920` `recordSpend` still writes shared `_totalSpent`, but no security reader remains. A fabricated write now corrupts only monitoring/SDK reads, not validation. |
| CH-21 | EntryPoint `_compensate` + nonce | **ACK** (unchanged) | Canonical semantics. |
| CH-22 | Timelock operations | **OPEN** (uninstantiated, unchanged) | Zero `Timelock` contract in `contracts/` (only comments). D-5 pending. |
| CH-23 | Deployer-retained admin | **OPEN** (unchanged) | `scripts/DeployGasPass.s.sol:333-347` grants admin to `params.admin` but never revokes the deployer's `DEFAULT_ADMIN_ROLE`. |
| CH-24 | Dormant TrustRegistry | **DORMANT** (unchanged; now default-off) | Zero references in `contracts/` outside `TrustRegistry.sol`; `GASPASS_DEPLOY_TRUST` default 0 (Change 20) — still deployable via env flag, still unwired. |
| CH-25 | Direct `spendFromStream` by non-paymaster | **CLOSED** | `GasStreamController.sol:175-196` `onlyPolicyPaymaster` — caller must be the policy's paymaster per live registry read AND `authorizedSpenders` on; registry can never debit. |
| CH-26 | Policy → paymaster re-binding | **CLOSED** | `GasPassRegistry.sol:529+` `updatePolicy` reverts `PaymasterRepointForbidden` on any paymaster change, any status. |
| CH-27 | Reservation pointer re-points | **CLOSED (transfer half); OPEN (shared-deployment residual)** | `setRegistry`/`setStreamController`/`setPaymaster` deleted from `SponsorshipReservation.sol`; pointers immutable. Residual: one reservation can still serve two units, and the stored paymaster can settle policy B's reservation (S2) — fix is per-unit reservations (procedural). |
| CH-28 | Paymaster control-plane pointer re-points | **PARTIAL — 4 of 9 setters frozen; see CH-44** | Frozen: `setRegistry`/`setDefender`/`setStreamController`/`setReservation` (`GasPassPaymaster.sol:1243-1300`, `_requirePointersNotFrozen` `:1304-1320`). NOT frozen: `setGuardian`, `setStream`, `clearStream`, `setLegacyPaymasterDataAllowed`, `setFeeCeiling` (CH-44, TESTED). |
| CH-29 | Defender pointer + parameter re-points | **PARTIAL — 0-means-disabled case closed; DRAFT hole + tightening residual open** | `setRegistry` deleted, `registry` immutable; all four parameter setters gain `_requireCapRemovalAllowed` reverting `CapRemovalWhilePolicyLive` on nonzero→0 while ACTIVE/PAUSED. Residuals: (a) DRAFT hole — caps zeroed in DRAFT, activation imposes no defender-param check, and the legacy funding path skips the gate (S2, TESTED); (b) nonzero→small-nonzero tightening while live is still allowed (e.g. cap → 1 wei halts the policy immediately) — admin-only, availability effect (S1, SOURCE). |
| CH-30 | Shared halt channels | **OPEN by design** (unchanged) | `SelfDefendingController.sol:538-620` pauseAll/trip/reset/evaluateAndTrip (permissionless); paymaster guardian-pause / owner-only-unpause asymmetry; NFT pause. |
| CH-31 | `markUsed` replay-map, no reader | **DORMANT** (unchanged) | `SelfDefendingController.sol:474-495`; `GasPassPaymaster.sol:96` confirms replay marking is a NO-OP by decision; no paymaster reader. |
| CH-32 | Unbounded ledger-write → global halt | **CLOSED (registry leg); SURVIVES as CH-42 (defender-rate leg)** | Registry leg closed (CH-1 read side retired). Defender leg: `recordSpend` still writes unkeyed `_spendPerMinute`/`_totalSpent` and `evaluateAndTrip` still trips on it — TESTED (CH-42). Blast radius shrunk from system-wide to one defender/policy. |
| CH-33 | Sponsor lifecycle + authorization | **OPEN by design** (unchanged) | `GasPassRegistry.sol:471-616` activate/pause/revoke/authorize, sponsor-or-admin. |
| CH-34 | Global entitlement-token re-point | **PARTIAL — second swap closed; first set unconstrained** | `GasPassRegistry.sol:980-1000` `setEntitlementToken` one-time (reverts `EntitlementTokenAlreadySet` unless first set or same-value no-op). Residual: the first set is unconstrained — any address, even an EOA with no code (no code check), and there is no setter recovery, not even unwiring to `address(0)` (S2, TESTED). A bad first set to an attacker ERC-1155 controls legacy policies' gates; recovery is per-policy `updatePolicy` escape only. The ledger's "legacy half closed" holds against a second swap, not a bad first set. |
| CH-35 | Stream-controller owner lifecycle | **OPEN** (unchanged) | `GasStreamController.sol:281-383` create/pause/cancel (owner-only, no freeze); cancel remains the R-1 trigger class. |
| CH-36 | Stream `setSpender` arbitrary authorization | **CLOSED** | `GasStreamController.sol:227-236` `setSpender` is now a harmless on/off switch — `spendFromStream` additionally requires the caller to be the policy paymaster (CH-25). |
| CH-37 | Shared EntryPoint deposit | **CLOSED under B-1:1 deployment** (local-Foundry only) | `GasPassRegistry.sol:423-458` `createPolicy` enforces `PaymasterAlreadyBound`; 1:1 binding via `setPolicyAllowed`; per-policy units via `scripts/DeployPerPolicyUnit.s.sol` + SDK helpers (own defender/paymaster/reservation per unit; registry/stream/NFT still shared). |
| CH-38 | Shared defender breaker + spend buckets | **NARROWED to per-policy; residual CH-42** | Defender is now one instance per policy (immutable `policyId`); a trip halts only its own policy. Cross-policy trip via a foreign paymaster's `recordSpend` survives (CH-42). |
| CH-39 | Shared block clock | **ACK** (unchanged) | `block.timestamp` reads unchanged. |
| CH-40 | ERC-1155 receiver callback | **ACK, bounded** (unchanged) | `GasPassNFT.sol:230` `gift` → `_safeTransferFrom` invokes `onERC1155Received`; callback surface not exhaustively modelled. |
| CH-41 | `withdrawStake` without `nonReentrant` | **CLOSED as a deviation** | `GasPassPaymaster.sol:1645` `withdrawStake` is now `external nonReentrant onlyOwner`. T-N10's "not exploitable by non-owner" result stands; the guard gap itself is gone. |

## 2. New channels found by this re-enumeration (CH-42–CH-47)

Same record format as the 8.5.6 inventory. All six are absent from CH-1–CH-41.

### CH-42 — Defender spend-rate ledger is not policy-scoped (cross-policy trip via foreign paymaster) — TESTED, OPEN
- **Source/destination:** any policy's paymaster → victim defender's `recordSpend` → `_spendPerMinute` / `_totalSpent` → `getSpendRate` → permissionless `evaluateAndTrip` → victim breaker.
- **Asset/state:** victim defender's spend-rate buckets and halt flag (`SelfDefendingController.sol:245,250,527-531,610-618`). `_spendPerMinute` is keyed by minute-bucket only — not by policyId; `_totalSpent` likewise unkeyed.
- **Caller authority:** `recordSpend`/`recordAttempt`/`recordFailure` take an arbitrary `policyId` and gate only on "caller is the paymaster bound to *that arg* policy (or admin)" (`:361-389,527`, `_requirePolicyPaymasterOrAdmin` `:787-796`). They never check `policyId == this.policyId` (the immutable bound id). A compromised paymaster Q may therefore write into defender P under Q's own id.
- **Policy scope:** one victim defender = one policy (blast radius shrunk from system-wide, but still cross-policy).
- **Cross-policy impact:** yes — Q's paymaster halts P's sponsorship without touching P's registry total or P's deposit.
- **Attack scenario:** compromised Q-paymaster calls `defenderP.recordSpend(policyQ, user, 100 ether)`; anyone then calls `defenderP.evaluateAndTrip()`; P's validation fails `DefenderHalted` at check 1. No funds move; availability only.
- **Mitigation:** bind the write gate to the defender's immutable `policyId` (`require(policyId == this.policyId)` in `recordSpend`/`recordAttempt`/`recordFailure`), or key `_spendPerMinute`/`_totalSpent` by policyId. Neither ships.
- **Evidence:** TESTED by both S1 and S2 independently — S1 `test_CH42_crossPolicyDefenderRecordSpendTripsVictim` (Q-paymaster write succeeds; `getSpendRate(60)` exceeds threshold; `evaluateAndTrip()` returns true; `isHalted()` true; P validation reverts `DefenderHalted`; P's `checkGlobalCaps` still true, proving the surviving leg is the defender's own ledger); S2 `test_GD_CH32_crossDefenderTrip` (same demonstration, A halts while B keeps validating and A's own policy ledger is untouched). Control (S1): Q-paymaster's `registry.recordSpend(policyP,…)` reverts, and registry inflation of Q halts only Q — the asymmetry is exactly the missing `policyId == this.policyId` check.
- **Relation to 8.5.9 claim:** the CH-32 closure claim is PARTIAL, not CONFIRMED — the registry leg is closed but the defender-rate leg survives. This is the single most material refutation in Gate D.

### CH-43 — Pre-binding pointer choice is unaudited and, post-freeze, permanent — SOURCE, OPEN
- **Source/destination:** deployer/owner wiring → paymaster `registry`/`defender`/`streamController`/`reservation` (constructor + pre-binding setters) → all validation/postOp reads.
- **Asset/state:** the four policy/halt/stream/reservation sources for the unit's whole lifetime.
- **Caller authority:** deployer (constructor) / paymaster owner (pre-binding setters). Constructor zero-checks only `entryPoint_`/`registry_`/`owner_` (`GasPassPaymaster.sol:1207-1228`); `defender_`/`streamController_` accept any address including 0, EOA, or an arbitrary contract — no code check, no interface check, no codehash attestation. The setters likewise (only `setRegistry` zero-checks).
- **Policy scope:** one unit (one policy).
- **Cross-policy impact:** none directly; indirect via shared registry/stream/reservation if the chosen pointers are shared units.
- **Attack scenario / failure mode:** a wrong pre-binding choice (malicious/stale/buggy registry, defender, stream controller, or reservation) passes no on-chain check; once the policy is bound and funded the Change 8 freeze locks it in — the only recovery is abandoning the unit (same recovery as F-S1-1). The freeze converts a recoverable misconfiguration into a permanent brick. A malicious pre-bound defender can also burn validation gas (see CH-46) or return crafted cap/threshold values that satisfy the funding gate.
- **Mitigation:** codehash-pinned wiring (constructor/first-set attestation against audited bytecodes, or an explicit `confirmWiring` attestation step) + a deploy-time verification script. None ships. SDK `linkLibrary` checks only that link offsets are placeholders (`sdk/examples/local-deploy.ts:117-165`), not that any pointer is the audited contract.
- **Evidence:** SOURCE — cited lines above; no test needed (the absence of a check is the fact). S1 checked the freeze's codeless-skip branch (`GasPassPaymaster.sol:1304-1320`: leg skipped when reservation/registry has no code) and found it is NOT a live bypass: contracts cannot lose code post-deployment and the setters are frozen once bound, so the skip is reachable only pre-binding, where no live reservations exist.
- **Relation to 8.5.9 claim:** the Change 8 deviation justification ("no funds committed before binding") is unsound as stated — see §3, Change 8. The freeze closes the post-binding funded vector but creates this deploy-time permanence.

### CH-44 — Change 8 freeze leaves five control-plane setters unfrozen while bound + funded — TESTED, OPEN
- **Source/destination:** paymaster owner → `setGuardian` / `setStream` / `clearStream` / `setLegacyPaymasterDataAllowed` / `setFeeCeiling` → guardian pause power, per-(policy,user) stream binding, legacy-format path, funding-gate sizing.
- **Asset/state:** (i) guardian (can pause the paymaster, `GasPassPaymaster.sol:1393`); (ii) `streamOf` mapping (quota source for the *next* validation; in-flight ops stay pinned, R-1); (iii) legacy 84-byte `paymasterData` path (re-opens the TIMESTAMP validation path, `:1337-1341`); (iv) `feeCeiling` (re-sizes the next funding/rebaseline gate, `:1417-1421` — not read in validation itself, confirmed by grep).
- **Caller authority:** paymaster `onlyOwner`, with no `_requirePointersNotFrozen()` call on any of the five (`:1337-1421` vs `:1243-1300`).
- **Policy scope:** one unit (one policy).
- **Cross-policy impact:** none directly (per-unit state), except a guardian/stream/controller shared across units is re-pointed per unit.
- **Attack scenario:** compromised owner swaps in an attacker guardian (pause power over a funded unit), rebinds a user's stream to a stream the attacker controls quota on (admission expansion / quota denial for the next validation), or re-enables the legacy format. All while bound + funded, all invisible to the freeze.
- **Mitigation:** extend the freeze to these five setters (with the same bound+funded condition; `setStream`/`clearStream` need a direction split — unlinking after `cancelStream` is a legitimate recovery action). None ships. CH-28's "FIXED" claim covers only the four pointer setters.
- **Evidence:** TESTED — S1 `test_CH44_unfrozenControlPlaneSettersWhileBoundAndFunded`: control `setRegistry` reverts `PointersFrozenWhileFunded(policyId, 10 ether)`; all five setters succeed while bound + funded (guardian becomes attacker address; stream linked then cleared; legacy flag set true; `feeCeiling` set to 1).
- **Relation to 8.5.9 claim:** the CH-28 closure claim is PARTIAL, not CONFIRMED — 4 of 9 setters frozen.

### CH-45 — Deleted `controllerRemoved` test leaves the postOp controller-removal guard untested and unreachable — SOURCE (test gap), OPEN as a regression risk
- **Source/destination:** `setStreamController` (now frozen) → `postOp` stream-debit guard.
- **Asset/state:** the `StreamControllerNotConfigured` guard in `GasPassPaymasterLib.sol:608-615` (`debitStream` reverts if the controller is 0/codeless at settlement) and the validation wiring check (`:1051-1061`).
- **Caller authority:** n/a (guard code, no caller).
- **Policy scope:** one unit.
- **Cross-policy impact:** none.
- **Scenario:** Phase 8.5.9 deleted the `controllerRemoved` test as "unimplementable by construction" (fix report §1.4). The guard remains in code, but no test in the 718-suite exercises it, and no setter path can reach it while bound + funded — so a future change that weakens the freeze (or the guard) would go red nowhere. The guard is also unreachable in every funded flow: validation's wiring check rejects a codeless controller first, and a controller contract cannot lose code.
- **Mitigation:** keep a direct unit test of `debitStream`'s codeless-controller revert (callable without the setter path), or document the guard as defence-in-depth with an explicit test waiver. Neither exists.
- **Evidence:** SOURCE — guard present at cited lines; `grep controllerRemoved` in repo tests returns only the fix-report mention; suite has no test referencing `StreamControllerNotConfigured` on the postOp path. (Not TESTED: no executable path exists by construction — that is the finding.)
- **Relation to S2:** S2 confirmed the deletion rationale as stated (guard present, unreachable via setter, no other reachability path found). The two findings are compatible: the rationale is correct, and the guard is now untested — a regression risk, not a live channel.

### CH-46 — Validation-gas inflation via unbounded external calls (floor breach as availability) — SOURCE, OPEN
- **Source/destination:** defender / registry / reservation / stream-controller reads inside `validatePaymasterUserOp` → validation gas → 300k floor.
- **Asset/state:** honest ops' validation gas (measured worst-case 296,146 vs 300k floor = 1.28% headroom, fix report §3) — measured only against honest contracts.
- **Caller authority:** whoever controls the wired defender/registry/reservation/stream controller (owner/pre-binding choice, CH-43; or a compromised pointer).
- **Policy scope:** one unit's ops.
- **Cross-policy impact:** none (per-unit pointers).
- **Attack scenario:** a malicious or slow defender/registry burns gas in a validation read — defender calls are try/catch but never gas-capped (`GasPassPaymasterLib.sol:903-945`, `_withinRateLimits` `:1027-1050`); registry reads are plain calls with no try/catch at all (`:931`, `:1013-1025`). An op declaring the 300k floor then runs out of gas in validation and is rejected (fail-closed, no funds move). Availability only, bounded by `pmVerificationGasLimit` and by the EntryPoint's verification-gas accounting (bundler bears the cost of a failed validation).
- **Mitigation:** gas-cap the external validation reads (e.g. fixed stipends with fail-closed on exhaustion) and/or re-measure the floor against adversarial (gas-burning) pointers. Neither ships.
- **Evidence:** SOURCE — cited call sites; no test executes a gas-burning defender/registry in validation.

### CH-47 — Library link-time integrity: wrong-code library silently skips void `checkSpending`; no codehash pin — TESTED, OPEN
- **Source/destination:** deploy-time library link (`GasPassPaymasterLib` address baked into paymaster bytecode) → every `DELEGATECALL` in validation / postOp / funding (`GasPassPaymaster.sol:1324,1452,1514,1954,2517,2699,2755,2796` — 17 link references in the artifact).
- **Asset/state:** checks 8/9/10/10c (quota, budget, rate limits, attributable-float cap) live only in the void-returning `GasPassPaymasterLib.checkSpending` (`GasPassPaymasterLib.sol:873-980`, no return value). The library has no storage of its own (structs/constants only; writes go through paymaster-passed storage refs — `allowedPolicies` slot 10, `streamOf` slot 7 — and the paymaster's own `settledSpent` write at slot 13, verified via `forge inspect storage-layout`: `settledSpent` = slot 13, unchanged). The two `OE1_POST_OP_TAIL_GAS` copies match (16,800 in both files).
- **Caller authority:** deployer/linker (SDK `linkLibrary` / Foundry auto-link). No on-chain actor can change the link post-deploy (it is baked into bytecode — no setter exists), so this is a deploy-time integrity channel, not a runtime attacker channel.
- **Policy scope:** one paymaster unit (all its ops); a shared library address (`d.paymasterLibAddress`, reused by `deploySecondPaymasterUnit`/`deployBarePaymasterUnit`) means one bad link poisons every unit linked to it.
- **Cross-policy impact:** yes, across all units sharing the linked library.
- **Attack scenario:** paymaster linked against a wrong/stale/malicious library whose `checkSpending` selector is a no-op (e.g. a fallback-only contract). Validation then passes checks 1–7 and 2b inline, silently skips 8/9/10/10c, and returns success; the op executes sponsored; `postOp` reverts at `decodeContext` (returning lib call, empty-returndata decode fails) — so the charge lands on the deposit with no settlement (opReverted charge, CH-14/16 class), and quota/budget/float caps were never enforced for that op.
- **Mitigation:** pin the library codehash at deploy (constructor/attestation check, or an SDK check that `d.paymasterLibAddress` codehash equals the artifact's), and add a deploy-time smoke test that a quota-violating op is rejected. None ships: SDK `linkLibrary` verifies only that link offsets are placeholders; `DeployGasPass.s.sol`/`DeployPerPolicyUnit.s.sol` rely on Foundry auto-linking; `Phase859SizeLimit.t.sol` asserts runtime size only (see note below).
- **Evidence:** TESTED — S1 `test_CH47_wrongCodeLibrarySkipsCheckSpending`: control op (per-user cap 0.0001 ether vs worst-case ~0.00117 ether) reverts `InsufficientQuota` with the real library; after `vm.etch`-ing fallback-only code over the linked library address (extracted from paymaster runtime at solc deployed link offsets 3814/4182, cross-checked equal), the same op validates (context + validationData returned) and `postOp` reverts. Companion negative result `test_CH47_codelessLibraryFailsClosed`: a codeless library is fail-closed — solc's extcodesize check on the high-level library call reverts validation ("call to non-contract address"). The dangerous case is wrong *code*, not no code.
- **Size-test note (guard gap, part of CH-47/F-858-1):** `Phase859SizeLimit.t.sol` measures deployed runtime only. It does not assert init/creation code (EIP-3860 limit 49,152; currently paymaster init 25,511 B, lib init 19,560 B — comfortable but unguarded), does not assert combined paymaster+library size (44,017 B runtime — no combined limit applies, but nothing pins it), and does not assert the deployed paymaster is linked to the audited library (no codehash assertion). The 66 B margin means any +67 B growth re-opens F-858-1; the test fails only after the growth lands.

## 3. Closure-claim verification (Sergeant 2, independent)

One verdict per 8.5.9 claim. CONFIRMED only if both code and a behavioural test support it.

| Claim | Verdict | Evidence |
|---|---|---|
| CH-1/CH-20/CH-32 (M-A rewire) | **PARTIAL** | Registry side CONFIRMED (no validation path reads `getTotalSpent()`; control test passes). Defender-side blast-radius claim REFUTED by demonstration: S2 `test_GD_CH32_crossDefenderTrip` passes — a compromised paymaster of policy B calls victim defender A's `recordSpend(idB, 100 ether)`, inflates A's shared buckets, and anyone trips A via permissionless `evaluateAndTrip`; A halts while B keeps validating and A's own policy ledger is untouched. S2's flipped test only covers same-defender fabrication, so it misses this. Same effect as CH-32 survives via the rate buckets (see CH-42). |
| CH-26 (paymaster re-point) | **CONFIRMED** | `updatePolicy` reverts `PaymasterRepointForbidden` on any paymaster change; ACTIVE → loosening gate first, DRAFT/PAUSED → re-point error, REVOKED refuses all updates. No other writer of a stored policy's paymaster exists. Control test passes. |
| CH-27 (transfer half) | **CONFIRMED, residual correctly scoped** | Setters gone from `SponsorshipReservation.sol`; pointers immutable. Residual demonstrated and correctly scoped — and narrowed further by S2: `settle()` accepts the live policy paymaster OR the immutable stored paymaster (`:671-682`); S2 `test_GD_CH27_sharedReservationSettleByStoredPaymaster` passes — the stored paymaster settled policy B's reservation. Shared deployment means cross-policy *settle*, not just shared quota accounting. Fix (per-unit reservations) is procedural, as documented. |
| CH-29 (defender re-points / cap removal) | **PARTIAL** | Guard confirmed on all four setters (reverts while ACTIVE/PAUSED; S2's matrix passes). **DRAFT hole demonstrated:** caps zeroed in DRAFT succeed, and activation + allowlisting impose no defender-param check (`activatePolicy` has none). S2 `test_GD_CH29_draftZeroingThenActivate` passes: DRAFT policy with a live 10 ether deposit activates with cap 0 = unlimited and trip off. S2 `test_GD_CH29_draftZeroingThenLegacyFund` passes: after DRAFT zeroing, `depositToEntryPoint` funds ungated (the legacy path skips the gate unless cap/threshold/window are *all* nonzero, `GasPassPaymaster.sol:1560-1575`) — while the gated `fundPolicy` would have reverted (`defender-window-zero`). The guard comment's rationale ("funding gate enforces nonzero at funding time") is false on the legacy path. REVOKED zeroing is harmless (terminal). `setPaymasterCaller` is not a live vector (`markUsed`/`isReplayed` is a documented no-op; no on-chain reader). |
| CH-34 (entitlement token one-time) | **PARTIAL** | One-time-ness confirmed (reverts `EntitlementTokenAlreadySet` on any different second value; only writer of the global). Residual: first set unconstrained — see §1 CH-34. |
| CH-25/CH-36 (stream debits) | **CONFIRMED** | `setRegistry` deleted, registry immutable with constructor zero-check; no auto-authorisation remains; `onlyPolicyPaymaster` requires `msg.sender ==` the policy's live paymaster AND `authorizedSpenders[msg.sender]`. `stream.spent` is written only in `spendFromStream`, whose only caller is postOp `debitStream`. Control test passes all four cases; no remaining non-paymaster debit path. |
| Change 20 (TrustRegistry default off) | **PARTIAL** | Code-confirmed: `_envBoolOr(DEPLOY_TRUST_ENV, false)` (`scripts/DeployGasPass.s.sol:210`); deployment gated on `params.deployTrust`; `DeployPerPolicyUnit` never deploys trust; no contract reads `TrustRegistry`. **No behavioural test was possible:** `forge script` requires the live Atlantic gate, and a fork fails — the Atlantic RPC rejects the block parameter (`PARAM_VERIFY_ERROR`), consistent with the known public-RPC limits. The ledger's CHG-20 SPECIFIED (no test evidence) stands. Minor staleness: `scripts/README.md:98` still says "trust optional, default on". |
| Change 8 (pointer freeze) | **PARTIAL** | Bound+funded freeze confirmed (all four setters revert `PointersFrozenWhileFunded`; control + S2's CH-28 test pass). **The documented deviation's justification is unsound as stated.** "No funds committed before binding" is false for the sanctioned pre-funded flow: `depositToEntryPoint` is ungated before binding (`GasPassPaymaster.sol:1560-1575`), and the S2 harness itself funds in `setUp` before any policy exists. Demonstrated: (a) S2 `test_GD_Change8_fundedUnboundRepointSucceeds` — a funded (10 ether) but unbound paymaster re-points all four pointers; (b) S2 `test_GD_Change8_boundUnfundedRepointThenFrozen` — a bound-but-unfunded unit is re-pointed at a fresh registry that knows nothing of the policy, then funded (the `boundLivePolicy` try/catch returns 0, so the gate is skipped), after which the freeze locks the breakage in — repair reverts. The residual is therefore broader than the report's "broken pointer → abandon unit": a unit can be *driven* into the broken state through the pre-funding window and then frozen there. The freeze closes the post-binding funded vector (the main one); it is sound only under the explicit trust assumption "owner trusted until bound+funded", not under the stated "no funds" rationale. |

### Untested paths (Sergeant 2)
- **CHG-13 allowlist freeze-split — reachable but untested (ledger CONDITIONAL confirmed).** Reachable exactly when: `allowed=true`, policy exists and is bound to this paymaster, `boundPolicyId != 0`, deposit > 0 → `PolicyAllowlistFrozenWhileFunded` (`GasPassPaymasterLib.sol:1102-1124`; `WrongPaymasterBound` is checked first). S2 `test_GD_CHG13_freezeSplitReachable` is the first execution of this path (in the /tmp copy only): disallow succeeds (one-way cutoff while funded), re-enable reverts with the exact error. Boundaries verified: unfunded disallow/re-allow round-trips fine; a foreign policy hits `WrongPaymasterBound` before the freeze. No repo test executes it.
- **Deleted `controllerRemoved` / postOp guard — CONFIRMED as stated.** Guard present in code (`StreamControllerNotConfigured` in postOp `debitStream`, `GasPassPaymasterLib.sol:614`, and in validation `_requireStreamWiring`, `:1060`). Unreachable via the setter (bound+funded removal reverts — control passes), and no other reachability path found: the only writers of the paymaster's `streamController` storage are the constructor (`GasPassPaymaster.sol:1223`) and `setStreamController` (`:1271`); the pointer cannot change mid-`handleOps`; `debitStream` is called only from postOp with the live pointer, returns early for `streamId == 0`, and validation already reverts for a linked stream with no controller. Dead-code defence-in-depth, correctly described. (The remaining issue is the test gap — CH-45.)

## 4. Conflicts resolved (coordinator)

| Conflict | Resolution |
|---|---|
| CH-34: S1 "CLOSED" vs S2 "PARTIAL" | Both true at different scopes. The second-swap vector is closed (confirmed by both). The first set is unconstrained and unrecoverable (S2 demonstrated). Recorded as **PARTIAL** — the claim "closes the N5 legacy half" is overstated; it holds against a second swap, not a bad first set. |
| CH-29: S1 "CLOSED for the 0-means-disabled case" vs S2 "PARTIAL (DRAFT hole)" | Complementary, not conflicting. The ACTIVE/PAUSED guard works (both agree). The DRAFT hole (S2) and the nonzero→1-wei tightening residual (S1) are distinct gaps. Recorded as **PARTIAL**. |
| CH-45 vs S2 "CONFIRMED as stated" (controllerRemoved) | Compatible. The deletion rationale is correct (guard present, unreachable via setter, no other path). The guard is now untested — a regression risk (CH-45), not a live channel. |
| CH-10 (S1) vs CH-29 DRAFT hole (S2) | Same funding-gate-bypass class: a pre-funded/bootstrap unit binding a zero-cap policy is not re-gated (CH-10), and DRAFT zeroing + legacy funding bypasses the gate (CH-29). Both point at the same missing re-check at binding/activation. Listed once in §7 (item 4) with both citations. |
| CH-32: S1 "CLOSED (registry leg); SURVIVES as CH-42" vs S2 "PARTIAL" | Identical finding, different labels. S1's CH-42 and S2's cross-defender trip are the same demonstrated attack (both sergeants proved it independently with separate harnesses). Recorded as CH-42, claim PARTIAL. |
| Ledger: S3 "essentially clean" vs S1/S2 | No dispute. S1/S2 did not re-add the ledger; S3's re-add stands (§5). B2-9r NOT PROVEN is consistent with S1's "still not complete" verdict. |
| Measurements: S3 exact-match vs S1 size-test note | No dispute. S3 confirms the size test enforces the runtime limit; S1's note is that it does *not* enforce init code, combined size, or the linked library codehash — recorded as part of CH-47. |

## 5. Ledger verification (Sergeant 3)

**Verdict: ESSENTIALLY CLEAN — one minor presentation defect, no count or status error.** Re-added both ledgers with a script (`recount2.py`, leading-status-token rule, ranges expanded literally) instead of trusting the files' sums. Logs under `/tmp/gate-d-s3/`.

- **8.5.6 extended ledger reproduces EXACTLY:** baseline 89 (P29/C33/NP15/R8/S4), Annex A 34 (P1/C0/NP4/R6/S21/D2), Annex B 7 (P2/C1/NP1/R0/S3/D0) → **130 rows: 32/34/20/14/28/2** ✓
- **8.5.9 final ledger reproduces at 160 rows** in every class except one row-notation defect (below): Annex A 34 (P7/C5/NP2/R6/S6/D8) ✓, Annex B 7 (P4/C2/NP1) ✓, Annex C 30 — CHG 22 (P16/C3/S3) ✓ + C.2 8 (P1/C4/NP2/D1) ✓. Stage B→Stage C net arithmetic also checks: +4 P, −1 NP, −9 S, +6 D (F-858-1 P→D; CHG-8 S→C; CHG-16/17/22 S→P; N-U7×5 S→D; N-B29-5 C→P; B2-7 NP→P — sums match exactly).
- **No duplicate or missing IDs** across the §4 tables; every §3.1/§3.2 move appears in §4 with the stated status.
- **The one discrepancy — §4.1, row "S-1…S-6 | C":** expanded literally, the range includes S-3 as CONDITIONAL, while a separate row lists S-3 as PROVEN. A strict literal re-add therefore gives baseline P28/C37 (grand total P56/C51), one off in each class from the headline P57/C50. The intended reading — S-3 excepted from the range, as in the 8.5.6 ledger where S-1,2,4,5,6 are C and S-3 is P — restores the headline exactly. **Fix (editorial only, no count/status change): rewrite the row as "S-1, S-2, S-4, S-5, S-6".** This is the only ledger defect found; the 39/36/9/7/8 headline is correctly never quoted.

Key-row status confirmations (evidence cited by S3): O-E1 (D-12/G-10) CONDITIONAL ✓ (A1 trigger still NOT PROVEN; CONDITIONAL rests on closer (b)); U-7 CONDITIONAL ✓ (§7 treatment implemented/tested, U7FundingLedger 22/22; full closure still NOT PROVEN — R-23, F-S1-1 open); B2-9 REFUTED as stated; B2-9r NOT PROVEN ✓; B-CONFIGURE (C-3/C-6) CONDITIONAL ✓ (funding gate + feeCeiling storage exist and are tested, ConfigGate 34/34; ADDON_GAS provisional, D-6 sizing pending); F-S1-1 PROVEN, flagged OPEN ✓ (sticky-halt test exists and passes; owner decision pending); F-858-1 DISCHARGED ✓ (24,510 B measured, size test 2/2, SDK 142/142); N-U7-5/6 SPECIFIED ✓ (zero `DepositRebaselined` references in tests; no test rebaselines with incoherent defender params; zero "interleav" matches anywhere in tests; 0.0603 bound asserted only as a constants check); H-HALT-DEV NOT PROVEN ✓ (`FUNDING_HALT_BOUND = 0.06 ether` in both paymaster `:592` and library `:203`; `0.03941` appears nowhere in code or tests, only in the ledger doc); CHG-13 CONDITIONAL ✓ (`PolicyAllowlistFrozenWhileFunded` exists in code only; zero test references).

J-adjudication spot-checks (all hold): J18 ✓ (F-U7 mapping exists; all 13 named tests exist and PASS; 5 discharged, 2 stay SPECIFIED); J22 ✓ (CH-28 freeze test uses the different `PointersFrozenWhileFunded` error); J23 ✓ (`_requirePointersNotFrozen()` `:1304`, called at the top of all four setters; CH-28 test passes); J25 ✓ (`setEntitlementToken` one-time revert `:984`; all four cited tests pass); J26 ✓ (`checkGlobalCaps` reads `registry.getPolicySpent(policyId)` `:519`; `getTotalSpent()` monitoring-only; all four cited tests pass). Also J1/J2 ✓ (3.64% and 1.28% both < the claimed ≥10%) and J3 ✓ (`withdrawStake` is `nonReentrant`, custody-derived recipient, no `to` parameter, `:1645`).

## 6. Measurement verification (Sergeant 3, re-run on the landed tree)

All reported numbers match exactly. Logs under `/tmp/gate-d-s3/`.

| Check | Reported | Re-measured | Verdict |
|---|---|---|---|
| Paymaster runtime | 24,510 B (margin 66) | **24,510 B** | ✓ exact |
| GasPassPaymasterLib | 19,507 B | **19,507 B** | ✓ exact |
| Other six contracts | 19,311 / 7,716 / 11,154 / 5,694 / 10,594 / 6,253 | identical, all eight | ✓ exact |
| Validate worst-case | 296,146 vs 300k | **296,146** — headroom 3,854 = **1.28%** | ✓ exact, thin — FLAG stands |
| PostOp worst-case opReverted | 626,371 vs 650k | **626,371** — headroom 23,629 = **3.64%** | ✓ exact |
| PostOp revoke-tripwire | 604,219 | **604,219** | ✓ exact |
| 700k floor | retained (10.52%) | 626,371 < 700k, headroom 73,629 = **10.52%** | ✓ holds |
| Size regression test | 2/2 pass, enforces limit | **2/2 pass**; asserts deployed `code.length ≤ 24,576` for both contracts, so it would fail if either grew past the limit | ✓ real enforcement (runtime only — see CH-47) |
| Forge full suite | 718/0/2, 44 suites | **718 passed / 0 failed / 2 skipped (720), 44 suites, exit 0, 134.91 s** | ✓ exact |
| SDK vitest | 142/142, 11 files | **142 passed (142), exit 0, 14.25 s** | ✓ exact (ran it — cheap) |
| R-23 (landed tree) | victim 398,685; bundle 538,489; net −139,804 gwei | **398,685 / 538,489 / −139,804** (targeted `-vv` run) | ✓ exact; grief still net-negative |

The 2 skipped forge tests are the live-gate skips in `NetworkSafetyGateRpc.t.sol` (correctly skipped; live tests prohibited).

## 7. What must be fixed before closer 12

Numbered, in priority order. Each item names the channel/claim it closes and the evidence that would prove it closed.

1. **CH-42 — scope the defender spend-rate ledger to the bound policy.** Bind `recordSpend`/`recordAttempt`/`recordFailure` to the defender's immutable `policyId` (`require(policyId == this.policyId)`), or key `_spendPerMinute`/`_totalSpent` by policyId. Evidence: S1's and S2's cross-defender trip tests must FAIL (victim defender un-trippable from a foreign paymaster) while the same-defender fabrication test still trips only its own policy.
2. **CH-44 — extend the Change 8 freeze to the five unfrozen setters.** `setGuardian`, `setStream`, `clearStream`, `setLegacyPaymasterDataAllowed`, `setFeeCeiling` must revert under the same bound+funded condition. `setStream`/`clearStream` need a direction split — unlinking after `cancelStream` is a legitimate recovery action. Evidence: S1's CH-44 test must flip (all five setters revert while bound + funded).
3. **CH-43 + Change 8 deviation — close the pre-binding window and fix the rationale.** Either (a) close the funded-unbound re-point window (e.g. freeze engages on deposit > 0 regardless of binding, or the funding gate refuses deposits on unbound units), or (b) restate the trust assumption explicitly as "owner trusted until bound+funded" and add codehash-pinned wiring (constructor/first-set attestation against audited bytecodes) + a deploy-time verification script so a wrong pre-binding choice cannot be silently locked in. Evidence: S2's funded-unbound re-point test and bound-unfunded re-point-then-freeze test must fail (or the attestation must reject the bad wiring).
4. **CH-29 DRAFT hole + CH-10 re-gating — enforce defender params at activation/binding and close the legacy funding bypass.** Activation must check defender params are nonzero (or an explicit deployment decision recorded), and `depositToEntryPoint` (legacy path) must not fund a unit whose defender params are zero — the gated `fundPolicy` and the legacy path must agree. Also re-gate a pre-funded/bootstrap unit binding a zero-cap policy (CH-10). Evidence: S2's DRAFT-zeroing-then-activate and DRAFT-zeroing-then-legacy-fund tests must fail (revert).
5. **CH-34 first set — constrain or recover.** Either code-check the first `setEntitlementToken` (nonzero code + interface check), timelock it, or provide a recovery path (unwire to `address(0)` or a one-time correction). Evidence: S2's first-set-to-EOA test must fail (revert) or the recovery must be demonstrated.
6. **CH-47 — pin the library codehash at deploy.** Constructor/attestation check or an SDK check that the linked library codehash equals the artifact's, plus a deploy-time smoke test that a quota-violating op is rejected. Extend the size test to assert init/creation code (EIP-3860) and/or the linked library codehash. Evidence: S1's wrong-code-library test must fail at deploy/link time (not at validation), and the size test must assert more than runtime length.
7. **CH-46 — cap validation-path external-call gas and/or re-measure adversarially.** Gas-cap the defender/registry/reservation/stream-controller reads inside validation (fixed stipends, fail-closed on exhaustion) and re-measure the 300k floor against gas-burning pointers. Evidence: a gas-burning defender/registry test must not push validation over the floor.
8. **CH-45 — test the postOp controller-removal guard directly, or waive it explicitly.** A direct unit test of `debitStream`'s codeless-controller revert (callable without the setter path), or a documented test waiver stating it is defence-in-depth. Evidence: a named test or an explicit waiver in the test file.
9. **CHG-13 — execute the allowlist freeze-split path in the repo suite.** Port S2's `test_GD_CHG13_freezeSplitReachable` (disallow succeeds, re-enable reverts `PolicyAllowlistFrozenWhileFunded`, boundaries verified) into the repo test suite. Evidence: the test passes in the full suite; CHG-13 moves CONDITIONAL → PROVEN (or NOT PROVEN if it fails).
10. **Ledger editorial fix — §4.1 row "S-1…S-6 | C".** Rewrite as "S-1, S-2, S-4, S-5, S-6" (S-3 is PROVEN, listed separately). No count/status change.
11. **Change 20 staleness — `scripts/README.md:98`.** Update "trust optional, default on" to reflect the default-off deployment (Change 20).
12. **CH-29 tightening residual (S1) — decide or gate.** Nonzero→1-wei tightening while live halts the policy immediately (admin-only, availability effect, same class as CH-30). Either gate it like the zero-removal case or document it as accepted (same acceptance class as CH-30/CH-33 by design).
13. **CH-27 residual — per-unit reservations.** One reservation serving two units (including cross-policy settle by the stored paymaster) is fixed only by per-unit reservations (procedural, as documented). Record the procedure in the deployment runbook or accept it as a documented residual.
14. **F-S1-1 and D-3–D-6 — owner decisions still pending.** Not Gate D's to decide, and not closable by code in this phase. Closer 12 cannot pass while F-S1-1 is open: any permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy. Flagged, not decided.

## 8. Completeness verdict — STILL NOT COMPLETE

The 8.5.6 gap classes, and whether 8.5.9 changed them (S1):

| Gap class | Changed by 8.5.9? | Status |
|---|---|---|
| Manual method (greps + hand review, ~9,385 lines of contracts) | No — same method, same limitation | Still NOT PROVEN; no formal method applied ($0 budget) |
| Dynamic-call paths | **Worsened (new instance)** — the library extraction adds 17 DELEGATECALL sites; CH-47 is a new dynamic-call channel. The only raw value call remains `withdrawNative`; still no `delegatecall` keyword in source (library calls compile to it), no `selfdestruct`/`create`/`assembly` anywhere in `contracts/` | Still open |
| ERC-1155 callbacks | No change (CH-40) | Still bounded-acknowledged, not exhaustively modelled |
| Off-chain actors (SDK/relayer/bundler/monitor keys, deploy-time linker) | **Worsened (new instance)** — SDK now also links the library and runs the mediated funding + second/bare-unit helpers; CH-43/CH-47 are deploy-time trust channels. No new SDK admission path found: SDK has no direct `depositTo` call outside generated ABIs (mediated `depositToEntryPoint` only); second/bare-unit helpers deploy own defender/paymaster/reservation per unit and link the same library | Still out of scope / unenumerated |
| EntryPoint trust | No change | Still canonical-v0.7.0 assumption; deployed EntryPoint address is a constructor arg, unverified on-chain here |
| Future wiring | **Narrowed but not closed** — TrustRegistry still dormant (default-off), `markUsed` still unwired, timelock still nonexistent; but the freeze now makes pre-binding wiring choices permanent (CH-43), so future-wiring risk concentrates at deploy time | Still open |

## 9. Still open / pending (not decided here)

- **F-S1-1 (HIGH, PROVEN by test) — OWNER DECISION STILL PENDING.** Any permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy. Options: (a) accept fail-closed + monitoring + redeploy recovery, or (b) owner override. Asked 2026-12-08 ~05:56 Dhaka; unanswered. Not decided here.
- **D-3–D-6 — PENDING** on the 8.5.6 recommended defaults. Not decided here.
- **R-23 pause-drain (Critical) — OPEN.** No on-chain fix; griefing still loses money (victim 398,685 gas, operator net −139,804 gwei at 1 gwei).
- **CH-30 / CH-33 — OPEN by design.** CH-27 residual, CHG-13 CONDITIONAL, N-U7-5/6 SPECIFIED, H-HALT-DEV NOT PROVEN, thin margins (66 B size, 1.28% validate headroom). Closer 9 stays PARTIALLY DONE.
- **Verdict stays FAIL until closer 12 passes.** Gate D is a prerequisite for closer 12, not a substitute for it. Nothing here authorises deployment or submission.

## 10. Method and artefacts

- **Sergeant 1 (re-enumeration):** `/tmp/gate-d-s1/test/GateDS1.t.sol` — 5 tests, 5 passed, 0 failed (Foundry 1.10.1, solc 0.8.24). Repo working tree clean and unmodified.
- **Sergeant 2 (closure claims):** `/tmp/gate-d-s2/work/tests/regression/GateD_S2.t.sol` — 15 tests, 15/15 pass; controls re-run in the copy: S2 + Channels + TN1 suites 33/33 pass. Repo verified untouched (HEAD `f553e4a`, working tree clean).
- **Sergeant 3 (ledger + measurement):** logs under `/tmp/gate-d-s3/` (`forge-full.log`, `sizes.log`, `gas-phase84.log`, `sdk-vitest.log`, `r23.log`, `recount2.py`). HEAD `f553e4a`, working tree clean before and after (0 modified files).
- **Coordinator:** read the 8.5.9 fix report, the 8.5.6 channel inventory (CH-1–CH-41), the 8.5.9 test results, and the proof ledger headline + key rows before delegating; resolved the conflicts in §4; wrote this report; committed it locally (one commit, no push — no remote exists).
