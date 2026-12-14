# Phase 8.5.16 — Sergeant 3 Report (Closer 14: Fresh Independent Adversarial Re-Audit)

**Sergeant:** S3 (Closer 14).
**Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (Phase 8.5.15 fix phase, HEAD).
**Date:** 2026-12-08.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in the repo was
modified by this audit. No harness was placed in `tests/` (none was needed), so no
cleanup was required. Nothing committed. Local only, $0 spent, no deployment,
transactions, PHRS, Mainnet, private keys, or paid services.
**Working tree at audit start:** clean (`git status --short` empty, HEAD as above).
**Working tree at audit end:** two untracked files NOT mine —
`tests/regression/Phase8516Sergeant1.t.sol` (created 2026-12-08 11:13:58 UTC) and
`tests/regression/Phase8516Sergeant2CH50.t.sol` (created after my forge run
finished), both placed by sibling sergeants while my audit was running. Neither
appears anywhere in my forge log (my run compiled before they existed), so none
of my counts include them. I did not touch or delete either. The deliverable
file itself (`PHASE_8_5_16_S3_REPORT.md`, this file) is the only other untracked
file.

## Verdict summary

| Question | Answer |
|---|---|
| B2-9r re-enumeration | **CLEAN — count 1 of 2.** No new channel found (no CH-52). A second consecutive clean re-enumeration (Closer 15) is still required; this result is necessary but NOT sufficient for B2-9r. |
| Proof ledger recount (fresh script) | **169 ids — P57 / C50 / NP14 / R17 / S13 / D18. EXACT match** with the claimed 8.5.15 headline. No double-count, no missing id, no status mismatch. Every section subtotal (89/34/7/30) and every intermediate headline reproduces. |
| Forge full suite (my run) | **816 passed / 0 failed / 2 skipped (818 total), 59 suites, exit 0. EXACT match.** |
| SDK vitest (my run) | **142 passed / 0 failed, 11 files. EXACT match.** |
| Contract sizes (my `forge build --sizes`) | **Paymaster 24,562 B (14 B margin) — EXACT match. Registry 16,937 B — EXACT match. Lib 20,846 B — EXACT match.** All 8 contracts re-measured (see §5). |
| R-23 pause-drain | **OPEN (Critical). NOT closed.** No on-chain fix exists. Bounded-residual framing is **sound only in its per-episode form** (drain per halt-episode ≤ H_halt + one op charge); the absolute claim "griefing loses money" is **fee-conditional, not a sound unconditional bound** — see §6 for the fresh measurement and the fee-divergence analysis. |
| F-S1-1 | Acceptance/monitoring code adds **no new channel** (detector is view-only; see §7). Brick condition and detector unchanged. Not re-audited in depth (out of scope). |
| 8.5.15 fixes CH-49 / CH-50 / CH-51 | **All three verified present in shipped code** by reading the `a6f0741..9bc8e97` contract diff (§3.4), and all 8.5.15 regression tests pass in my forge run (§5.2). |

**Overall:** this closer passes its own scope (clean enumeration, exact recount,
exact test/size reproduction), but the verdict stays FAIL until Closer 15 also
passes: B2-9r needs a second consecutive clean count, R-23 remains OPEN, D-13 stays
C and N-CFG-3 stays NP (carried, not re-derived here — see §4.3).

## 1. B2-9r statement (explicit, as required)

**This audit is a CLEAN re-enumeration: count 1 of 2 consecutive clean
re-enumerations required for B2-9r.**

- Method: fresh enumeration built from the shipped source itself (§3), not from
  prior reports. Every external/public function in `contracts/`, every setter and
  role change, every value-moving primitive, every external call on the validation
  and postOp hot paths (with its gas stipend checked), the registry / NFT /
  shared-operator channels, shared stake and deposit channels, pause / revoke /
  migration paths, reservation and entitlement channels, the deployment scripts,
  and the actual per-policy topology were enumerated and compared against
  CH-1–CH-51 and N1–N15.
- Result: **no CH-52 found, no missing channel, no duplicate channel, no vacuous
  claim, no assumption mistakenly classified as closed** (the near-misses I
  examined and rejected are listed in §3.5 with reasons).
- Consequence: the count advances to **1 of 2**. It **resets to 0** if Closer 15
  finds any new channel or any incompleteness. B2-9r remains NOT PROVEN until a
  second consecutive clean audit (Closer 15) confirms this enumeration.

## 2. Method and evidence discipline

- Prior reports (Gate D, 8.5.6 inventory, Closer 13 S3 report, 8.5.15 fix report)
  were treated as CLAIMS, not proof. The channel list in §3.3 is the prior
  inventory as a comparison target; every disposition in §3 was re-derived from
  the code at HEAD.
- Enumeration tool: my own script `enumerate.py` (saved to
  `~/workspace/8516-backup/s3/`), which extracts every external/public function,
  constructor, `receive`/`fallback`, and every value-moving primitive
  (`payable`, `.call{`, `delegatecall`, `transfer`/`send`, `depositTo`/`withdraw*`,
  `mint`/`burn`, `selfdestruct`) from `contracts/*.sol`. Raw output:
  `~/workspace/8516-backup/s3/enumeration_raw.txt`. Interface declaration blocks
  inside the implementation files (e.g. `GasPassPaymaster.sol:31-62`,
  `GasPassPaymasterLib.sol:1975-2015`) were identified as call-target interfaces,
  not entry points, and are excluded from the implementation counts below.
- Hot-path external-call sweep: every `try` and every direct external call
  reachable from `validatePaymasterUserOp` and from `postOp` was listed and its
  gas stipend checked (§3.2).
- Ledger recount: my own script `recount.py` (saved to `~/workspace/8516-backup/s3/`),
  written from scratch; it parses `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4
  directly and applies deltas I verified by reading each phase's own ledger file.
  It does NOT read `scripts/recount_ledger.py` or any prior recount script (§4).
- Test/size runs: `forge test` (full suite, default config) and `npx vitest run`
  in `sdk/`, plus `forge build --sizes`, all run by me on this tree (§5).
  Raw logs saved to `~/workspace/8516-backup/s3/` (`s3_forge.log`, `s3_sdk.log`,
  `s3_sizes.log`).
- R-23: the measurement test was re-run standalone by me (§6).
- Caveat on concurrency: seven `forge` processes (siblings' runs plus mine) were
  active during my forge run on a 1.5-CPU VM; the run still completed with exact
  counts (393.48 s wall). The sizes build ran after my forge run finished.

## 3. (a) B2-9r fresh re-enumeration — CH-1–CH-51 + N1–N15 vs shipped code

### 3.1 Entry-point inventory (from source, implementation functions only)

Counts below are implementation `external`/`public` functions per contract file
(interface stubs excluded). Every function listed was read for its caller gate and
its value effect; the disposition column maps it to the channel inventory in §3.3.

**GasPassPaymaster.sol (36 external/public + `receive()` + constructor).**
State-changing / authorization-changing: `setRegistry`, `setDefender`,
`setStreamController`, `setReservation` (all `onlyOwner` + `_requirePointersNotFrozen`
+ `_requireHasCode`, CH-28/CH-43/CH-44); `setPolicyAllowed` (onlyOwner, CH-10/CH-29
binding gates — §3.4); `setLegacyPaymasterDataAllowed` (onlyOwner + freeze, CH-44);
`setGuardian` (onlyOwner + freeze, CH-44); `setStream` / `clearStream` (onlyOwner,
R-1 class); `pause` (onlyOwnerOrGuardian) / `unpause` (onlyOwner) (CH-30);
`setFeeCeiling` (onlyOwner + freeze, C12-01); `fundPolicy` (onlyOwner + funding
gate, CH-50 leg via `_derive`); `depositToEntryPoint` (onlyOwner, Lib leg (b));
`withdrawFromEntryPoint` (onlyOwner, `amount ≤ allowance`, recipient
`custodyRecipient()` — no `to` param); `addStake` (payable, onlyOwner,
`MIN_STAKE_WEI`); `unlockStake` (onlyOwner); `withdrawStake` (onlyOwner,
`nonReentrant`, recipient `custodyRecipient()`); `withdrawNative` (onlyOwner,
`nonReentrant`, low-level call to `custodyRecipient()` only);
`rebaselineDeposit` (onlyOwner, Lib leg (c)). EntryPoint-gated:
`validatePaymasterUserOp` (view; `msg.sender == entryPoint`, 11 checks),
`postOp` (`msg.sender == entryPoint`, `nonReentrant`). Views: `fundingDerivation`,
`checkFundingGate`, `getDeposit`, `getDepositInfo`, `expectedDeposit`,
`shortObserved`, `reservedTotalForBoundPolicy`, `attributableFloat`,
`withdrawalAllowance`, `custodyRecipient`, `shortObservedAtValidation`,
`mechanismId`, `isLive`, `evaluateSponsorship`. Pure-reverting: `sponsor`
(reverts `DirectSponsorshipNotSupported`). `receive() external payable` (CH-12 /
F-S1-1 — permissionless native inflow, brick condition intact). Inherited OZ:
`Ownable2Step` (`transferOwnership`, `acceptOwnership`, `renounceOwnership`,
`owner`, `pendingOwner`), `Pausable` (`paused`), `ReentrancyGuard` (internal).
`renounceOwnership` is live (OZ `Ownable.sol:76`, not overridden by `Ownable2Step`)
— owner-only self-harm, CH-9 class, not a new channel (§3.5).

**GasPassRegistry.sol (41 external/public + constructor).** Lifecycle (all
sponsor-or-admin via `_requireSponsorOrAdmin`, creation admin-only):
`createPolicy` (admin-only, forces DRAFT), `activatePolicy` (sponsor-or-admin +
`_requireDefenderParamsNotRemoved`, CH-29 latch), `pausePolicy`,
`revokePolicy`, `updatePolicy` (sponsor-or-admin; sponsor change admin-only;
loosening requires PAUSED/DRAFT; FG-7 + CH-50 DRAFT leg — §3.4). Authorization:
`authorizeUser`, `revokeAuthorization` (sponsor-or-admin). Writes gated to the
bound paymaster: `recordSpend`, `recordStreamDailySpend` (both
`msg.sender == policy.paymaster`, CH-32). Permissionless, monotone-forward-only
epoch moves: `rollover`, `rolloverHour`, `rolloverWindow` (CH-2/CH-19).
Admin-only: `setEntitlementToken` (one-time, CH-34). Views: `isAuthorized`,
`getPolicy`, `isPolicyActive`, `isPolicyActiveStored`, `getRemainingQuota`,
`getRemainingBudget`, `checkEntitlement`, `checkEntitlementWithExpiry`,
`currentDay`, `currentHour`, `currentWindowEpoch`, `policyExists`,
`getPolicyPaymaster`, `paymasterPolicy`, `getPolicyOfPaymaster`,
`previewNextPolicyId`, `getUserSpent`, `getPolicySpent`, `getTotalSpent`
(no security reader — CH-1/CH-20), `getUserTxCount`, `getDailySpent`,
`getDailyTxCount`, `getWindowTxCount`, `getRemainingDailySpend`,
`getRemainingDailyTx`, `getRemainingWindowTx`, `getAuthorization`,
`tokenExpiry`. Inherited `AccessControl` (`grantRole`/`revokeRole`/`renounceRole`/
`hasRole`/`getRoleAdmin` — CH-9 class).

**SelfDefendingController.sol (29 external/public + constructor).** Gated writes:
`recordSpend`, `recordAttempt`, `recordFailure` (all `_requirePolicyPaymasterOrAdmin`,
CH-42); `markUsed` (authorized paymaster caller or admin). Pause/breaker:
`pauseAll` (guardian-or-admin), `unpauseAll` (admin-only), `tripCircuitBreaker`
(guardian-or-admin), `resetCircuitBreaker` (admin-only),
`evaluateAndTrip` (permissionless auto-trip, fail-closed, CH-30). Admin-only
setters with CH-29 nonzero→0 guards: `setPaymasterCaller`,
`setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow`,
`setMaxAttemptsPerWindow`. Views: `checkRateLimit`, `checkQuota`,
`checkGlobalCaps` (reads `registry.getPolicySpent(policyId)` — M-A rewire, CH-1/
CH-20/CH-32), `isReplayed` (no on-chain reader — CH-31 DORMANT),
`isCircuitBreakerTripped`, `isPaused`, `isHalted`, `getSpendRate`,
`getFailureRate`, `paramsRemovedAfterConfiguration`,
`getTotalSpent`, `getAttempts`, `getCircuitBreakerReason`,
`getCircuitBreakerTrippedAt`, `streamOf`, `streamController`, `accruedQuota`.
Inherited `AccessControl` + `Pausable` (CH-9 class).

**GasStreamController.sol (11 external/public + constructor).** Owner-only:
`setSpender`, `createStream` (validates nonzero user/cap/rate/time window),
`pauseStream`, `unpauseStream`, `cancelStream` (terminal; R-1 trigger class,
CH-35). Permissionless: `checkpointStream` (CH-11, bound exactly 0 — advances
only its own stream's checkpoint, no-op when cancelled/missing). Gated spend:
`spendFromStream` (`nonReentrant` + `onlyPolicyPaymaster` — msg.sender must be
the policy's paymaster per the live registry binding AND an authorized spender,
CH-25/CH-36). Views: `getStream`, `accruedQuota`, `isStreamCancelled`,
`streamEndTime`. Inherited `Ownable2Step` (incl. live `renounceOwnership`,
CH-9 class). `setRegistry` DELETED (CH-7/CH-17); `registry` immutable.

**SponsorshipReservation.sol (17 external/public + constructor).** Owner-only:
`setReserver`. Reserver-or-self: `reserve` (checks policy active, amount ≤
`maxSpendPerTx`, stream ownership via `_checkStreamOwnership`, available quota,
budget/daily, live-count cap — CH-17 family). Reserver-only: `markValidated`,
`markFailed`. Reserver-or-own-user: `release`, `releaseAll` (fail-closed
per-hash). Permissionless, expiry-gated: `releaseExpired` (reverts before
expiry; CH-17 family — frees only expired reservations). Paymaster-only
(two-leg: registry-bound paymaster OR stored paymaster — CH-27 residual, shared
deployment only): `settle` (reverts on terminal status, cancelled stream,
unknown hash). Views: `getReservation`, `reservedFor`, `reservedByPolicy`,
`liveReservationCount`, `reservedForExcluding`, `isActive`, `hasReservation`,
`reservationExpiry`, `hasValidReservation`. Constructor fixes
`registry`/`streamController`/`paymaster` immutably (`setPaymaster` DELETED,
CH-27 transfer half CLOSED). Inherited `Ownable2Step` (CH-9 class).

**GasPassNFT.sol (13 external/public + constructor).** Admin-only:
`setTokenExpiry`, `setTokenTransferable`, `setBaseURI`, `pauseToken`,
`unpauseToken`. Minter-only: `mintEntitlement` (`MINTER_ROLE`). Holder-or-admin:
`burnEntitlement`. Holder-only transfer: `gift` (`_safeTransferFrom`, subject
to `_update` transfer restrictions — CH-4 bearer by design). Views:
`entitlementOf`, `isExpired`, `isTransferable`, `isTransferFlagSet`,
`supportsInterface`. Inherited ERC-1155 (`safeTransferFrom`,
`safeBatchTransferFrom`, `balanceOf`, `balanceOfBatch`, `setApprovalForAll`,
`isApprovedForAll` — holder/approved-only by OZ) + `AccessControl` (CH-9 class).

**TrustRegistry.sol (13 external/public + constructor).** Admin-only:
`setTrustRules`, `setAllowlisted`, `setDenylisted` (`_checkRole(DEFAULT_ADMIN_ROLE)`).
Recorder-or-admin: `recordOutcome`, `recordViolation` (`_requireRecorder()`).
Views: `explainTrust`, `evaluateTrust`, `getTrustRules`, `isAllowlisted`,
`isDenylisted`, `getTargetStats`, `getTargets`, `getSpendThisHour`,
`getFailuresThisHour`, `getQuotaExhaustionsToday`. **DORMANT (CH-24):** zero
references in `contracts/` outside its own file; only `scripts/ConfigureGasPass.s.sol`
references it; default-off in `DeployGasPass` (Change 20). Inherited
`AccessControl` (CH-9 class).

**GasPassPaymasterLib.sol (library, external functions — DELEGATECALL context).**
Value-touching: `depositToEntryPoint` (`entryPoint.depositTo{value: amount}(paymaster)`),
`settlePostOpLedgers` (calls registry/defender/reservation/stream, all
gas-stipended — §3.2), `recordFundingLedger` (view), `checkSpending` (view),
`setPolicyAllowed` (binding gates), `evaluateSponsorship` (view, advisory),
`deriveFunding` / `fundingGateReason` / `deriveFundingChecked`,
`defenderCapAndThreshold` / `defenderParams`, `boundLivePolicy`,
`expectedDepositValue`, `checkFundingLedgerValue`, `attributableFloatValue`,
`custodyRecipient`, `reservedTotalForBoundPolicy`, `defenderHalted`,
`rebaselinePrechecks` (CH-50 leg (c)), `rebaselineAdjustment`,
`decodeContext`. Direct-call analysis: a direct (non-DELEGATECALL) call executes
in the library's own context with the caller's `msg.value`/`msg.sender`; it
cannot move paymaster funds or write paymaster storage, and `settle`'s
paymaster gate rejects the library address — direct calls are inert for value
movement (CH-47 domain, no new channel — §3.5). `SponsorshipPolicyLib` is
internal-only (`validate`, `isLoosening`, `isActive`, `isExpired`,
`effectiveCap`, `_isSubset`).

**Interfaces (call targets, not entry points):** `IEntryPointV07` (canonical
EntryPoint — trusted infrastructure, CH-5/CH-6 EXCL; `handleOps`,
`depositTo`, `withdrawTo`, `addStake`, `unlockStake`, `withdrawStake`,
`balanceOf`, `getDepositInfo`); `ISponsorshipAdapter` (implemented by the
paymaster); plus the minimal per-file interfaces (`IGasStreamControllerMinimal`,
`ISelfDefendingControllerExtended`, `IDefenderParams`, `IPaymasterDepositView`,
`IPaymasterDefenderView`, `IDefenderLatchView`, `IGasPassRegistry`,
`IGasPassEntitlementToken`, `IRegistryPolicyPaymaster`,
`IPaymasterStreamLink`, `IStreamAccruedQuota`, `ISelfDefendingController`,
`IReservationStreamController`, `ISponsorshipReservation`,
`IGasStreamControllerLib`, `ISelfDefendingControllerLib`, `IEntryPointBalanceLib`,
`IEntryPointDepositLib`, `ISponsorshipReservationLib`).

**Deployment / ops scripts (entry points).** `DeployGasPass.s.sol::run` (singleton
deploy; deployer retains `DEFAULT_ADMIN_ROLE` — CH-23; `VerifyWiring` NOT called
on this path — CH-43 singleton residual); `DeployPerPolicyUnit.s.sol::run` /
`deployUnit` (`VerifyWiringLib.verify` enforced after step-5 wiring and after
step-8 binding — CH-43 per-policy path CLOSED); `ConfigureGasPass.s.sol::run`
(incl. TrustRegistry wiring, default-off); `FundPaymaster.s.sol::run` (runs the
`NetworkSafetyGate` first, requires caller == paymaster owner, sends PHRS to the
paymaster then calls `paymaster.depositToEntryPoint` — no gate bypass: the
on-chain gate still runs inside `depositToEntryPoint`);
`DetectBrickedPaymaster.s.sol::run` (view-only detector — §7);
`NetworkSafetyGate.s.sol::run` / `runFullGate`; `VerifyDeployment.s.sol::run`;
`VerifyWiring.s.sol::run` (view); `VerifyLibraryLink.s.sol::run` (view).
Per-policy topology as deployed by `deployUnit`: one registry, one defender,
one stream controller, one NFT, one paymaster, one reservation per unit; the
singleton topology survives only via `DeployGasPass`/`ConfigureGasPass`
(CH-27 shared-reservation residual, CH-43 singleton residual — both already
recorded, procedure-gated, no new channel).

### 3.2 Hot-path external-call sweep (validation + postOp)

Every external call reachable from `validatePaymasterUserOp` (checks 1–11) and
from `postOp` was listed and its gas stipend checked. Result: **all hot-path
external calls are gas-stipended** (CH-46 complete for validation, CH-48 closed
for postOp). Inventory:

- Validation: defender halt reads `isPaused` / `isCircuitBreakerTripped`
  (`VALIDATION_DEFENDER_HALT_CALL_GAS`); EntryPoint deposit read
  `balanceOf` (`VALIDATION_ENTRYPOINT_CALL_GAS`, in `shortObserved`, check 2b);
  registry reads `isPolicyActiveStored` / `getPolicy` / `getAuthorization` /
  `checkEntitlementWithExpiry` (`VALIDATION_REGISTRY_CALL_GAS`); defender quota
  `checkQuota` (`VALIDATION_DEFENDER_CALL_GAS`, inside `checkSpending`); stream
  reads `isStreamCancelled` / `accruedQuota` (`VALIDATION_STREAM_CALL_GAS`,
  incl. the CH-49 fix in `_boundStreamId`); reservation
  `hasValidReservation` (`VALIDATION_RESERVATION_CALL_GAS`); tail reads
  `streamEndTime` / `reservationExpiry` (`VALIDATION_TAIL_CALL_GAS`).
  `checkSpending` itself makes no direct external call — it receives
  `SpendCaps`/`FundingLedger`/`EvalAddrs` as memory and calls only the stipended
  defender `checkQuota`.
- PostOp: 13 `POSTOP_*_CALL_GAS` stipends (stream `isStreamCancelled` 28,000 /
  `accruedQuota` 6,000 / `spendFromStream` 48,000; registry `isPolicyActiveStored`
  / `getAuthorization` / `checkEntitlement` / `recordSpend` /
  `recordStreamDailySpend`; reservation `hasReservation` / `settle`; defender
  `recordSpend` / `recordAttempt`), sum 565,500 (Closer 13's count, unchanged —
  no stipend constant changed in 8.5.15).
- Off-hot-path unstipended reads (checked, NOT channels): `isLive()`'s
  `entryPoint.balanceOf` (view, SDK-facing, never called by validation —
  validation does its own stipended check-1/2b reads); `Lib.evaluateSponsorship`'s
  unstipended `isPaused` / `getPolicy` / `spendRateWindow` reads (advisory view
  only — `validatePaymasterUserOp` calls `checkSpending` directly, never
  `evaluateSponsorship`); `Lib._defenderHalted`'s unstipended `isPaused` /
  `isCircuitBreakerTripped` (used by `isLive()` and owner-only `rebaselinePrechecks`;
  fail-closed try/catch; gas inflation there costs the caller, not the 300k
  validation budget). A burning dependency on any of these paths fails closed
  (revert / `false`) without touching the validation floor.

### 3.3 Channel disposition vs CH-1–CH-51 and N1–N15

Prior status is Closer 13's inventory as amended by the 8.5.15 ledger update
(CH-10/CH-46 CLOSED, CH-48 stands CLOSED). I re-verified each disposition
against the code at HEAD; "verified" means I read the gate/fix in the shipped
code (line refs are HEAD line numbers).

| Channel | Disposition (HEAD) | Basis (my verification) |
|---|---|---|
| CH-1 Registry global total (read) | CLOSED | No on-chain security reader of `getTotalSpent()`; SDK inspection only. |
| CH-2 Rollover, global day | ACK | Permissionless `rollover()` etc., monotone-forward-only. |
| CH-3 NFT re-binding | DELETED (vacuous) | `setTokenPolicy` absent; zero matches. |
| CH-4 NFT transfer | ACK (by design) | Bearer entitlement; OZ holder/approved-only transfers. |
| CH-5 EntryPoint `msg.sender` keying | CLOSED | Canonical StakeManager keying. |
| CH-6 Shared EntryPoint code | EXCL (A4) | Canonical EP, out of scope. |
| CH-7 Stream `setRegistry` | CLOSED | Setter deleted; registry immutable. |
| CH-8 One-bundle delay | ACK | Rejection + re-bundle; bound unquantified. |
| CH-9 Shared roles | EXCL by class | Owner=admin by default; `renounceOwnership` live (OZ `Ownable.sol:76`) is a CH-9 note (owner-only self-harm), not a new channel — §3.5. |
| CH-10 Zero-cap policy (`maxSpendPerTx==0`) | **CLOSED** (was PARTIAL) | CH-50 fix verified: binding gate (`ZeroMaxSpendPerTx`, Lib `:1420`), DRAFT leg (a) (Registry `:656`), legacy-funding leg (b) (Lib `:629`), rebaseline leg (c) (Lib `:793`), funding-gate reason (Lib `:1634`). All four funding routes closed — §3.4. |
| CH-11 `checkpointStream` | ACK (bound 0) | Permissionless but advances only its own stream's checkpoint. |
| CH-12 Paymaster native store `B_p` / direct-deposit brick (F-S1-1) | CLOSED-BY-ASSUMPTION | `receive()` present; brick condition intact; closure rests on the 8.5.11 acceptance of option (a) as a default under "Sob pass kor", NOT an explicit owner choice. |
| CH-13 Stake lifecycle | OPEN | Stake functions unchanged; `withdrawStake` guard gap closed under CH-41. |
| CH-14 Recording failure (best-effort) | OPEN | Every postOp recording call still try/catch + event only. |
| CH-15 Settle failure in `postOp` | OPEN | `settle` revert → event only, `R_p` not decremented. |
| CH-16 Low-prefund charge path | OPEN | Canonical EntryPoint semantics. |
| CH-17 Shared reserver / relayer | OPEN | One reserver key spans policies/units sharing a reservation; `reserve` itself is well-gated (stream ownership, quota, budget/daily, live-count). |
| CH-18 NFT channels beyond transfer | OPEN | Admin/minter powers unchanged. |
| CH-19 Rollover epochs | ACK | Unchanged, monotone-forward-only. |
| CH-20 Registry spend-ledger writes | CLOSED as security channel; OPEN as monitoring divergence | Writes land in shared `_totalSpent`; no security reader remains. |
| CH-21 EntryPoint `_compensate` + nonce | ACK | Unchanged. |
| CH-22 Timelock operations | OPEN | No timelock exists in code; D-5 parameters-only. |
| CH-23 Deployer-retained admin | OPEN | Deployer's role NOT renounced (`DeployGasPass.s.sol:337-342` grants admin role without renouncing the deployer's). |
| CH-24 Dormant TrustRegistry | DORMANT | Zero refs in `contracts/` except its own file; default-off; `ConfigureGasPass` only. |
| CH-25 Direct `spendFromStream` | CLOSED | `onlyPolicyPaymaster` (live registry binding + authorized spender). |
| CH-26 Policy → paymaster re-binding | CLOSED | `PaymasterRepointForbidden` on any paymaster change. |
| CH-27 Reservation pointer re-points | CLOSED (transfer half); OPEN residual (shared deployment) | `setPaymaster` deleted; `settle` two-leg gate documented; one reservation can still serve two units (procedure-only fix, T-N1). |
| CH-28 Paymaster control-plane pointer re-points | CLOSED | All four setters + `setFeeCeiling`/`setLegacyPaymasterDataAllowed`/`setGuardian` call `_requirePointersNotFrozen()`. |
| CH-29 Defender pointer + parameter re-points | CLOSED (two documented accepted residuals) | Latch covers defender params at activation/binding/funding/rebaseline; residuals: (i) never-configured zero params = explicit DISABLED; (ii) nonzero→1-wei tightening while live allowed. |
| CH-30 Shared halt channels | OPEN by design | Guardian pause/trip, permissionless `evaluateAndTrip`, asymmetric unpause. |
| CH-31 `markUsed` replay-map, no reader | DORMANT | `isReplayed` has no on-chain caller. |
| CH-32 Unbounded ledger-write → global halt | CLOSED | Registry leg retired; defender-rate leg closed by CH-42 binding. |
| CH-33 Sponsor lifecycle + authorization | OPEN by design | Sponsor-or-admin powers unchanged. |
| CH-34 Global entitlement-token re-point | CLOSED (deliberate no-recovery residual) | First set requires nonzero code + ERC-1155 `supportsInterface(0xd9b67a26)`; second swap reverts. Per-policy token has no interface check (residual, adds no power). |
| CH-35 Stream-controller owner lifecycle | OPEN | `createStream`/`pauseStream`/`cancelStream` owner-only, no freeze; cancel remains the R-1 trigger class. |
| CH-36 Stream `setSpender` arbitrary authorization | CLOSED | `spendFromStream` additionally requires the policy paymaster. |
| CH-37 Shared EntryPoint deposit (N1) | CLOSED | 1:1 enforced on-chain at creation + allowlist. |
| CH-38 Shared defender breaker + spend buckets (N2) | CLOSED-BY-ASSUMPTION (topology) + CH-42 code fix | Residual: defender↔policy 1:1 has no on-chain exclusivity — two paymasters may point at one defender; the defender's read side takes an arbitrary `policyId` and is not bound to `this.policyId`. Requires deliberate mis-wiring against procedure. |
| CH-39 Shared block clock | ACK | Bounded to seconds. |
| CH-40 ERC-1155 receiver callback | ACK, bounded | No `onERC1155Received`/`onERC721Received` anywhere in `contracts/`; callback surface not exhaustively modelled. |
| CH-41 `withdrawStake` without `nonReentrant` (N10) | CLOSED | `withdrawStake` is `external nonReentrant onlyOwner`; custody-derived recipient, no `to` param. |
| CH-42 Defender spend-rate ledger not policy-scoped | CLOSED by code | `_requirePolicyPaymasterOrAdmin` reverts `NotBoundPolicy` unless the named policy IS the defender's immutable `policyId`, on all three writes (`recordSpend`/`recordAttempt`/`recordFailure`). |
| CH-43 Pre-binding pointer choice unaudited, post-freeze permanent | CLOSED (per-policy-unit path); residual on singleton path | `_requireHasCode` on all four pre-binding setters; `VerifyWiringLib.verify` enforced in `DeployPerPolicyUnit.deployUnit` after step-5 and step-8, before funding. Residual: singleton path (`DeployGasPass`/`ConfigureGasPass`) does NOT call `VerifyWiring` — setter checks still cover it. |
| CH-44 Change 8 freeze leaves five setters unfrozen | CLOSED by code | All five setters call `_requirePointersNotFrozen()`. Residual: the direction split trusts the stream controller's `isStreamCancelled` answer (inside CH-43's compromised-pointer domain). |
| CH-45 Deleted `controllerRemoved` test leaves postOp guard untested | CLOSED | Direct `debitStream` harness tests exist (5 tests). |
| CH-46 Validation-gas inflation via unbounded external calls | **CLOSED** (was PARTIAL) | CH-49 fix verified: `_boundStreamId` now stipended (`VALIDATION_STREAM_CALL_GAS`, Paymaster `:3244`). Full hot-path sweep in §3.2: every validation external call is stipended. |
| CH-47 Library link-time integrity | CLOSED-BY-ASSUMPTION (deploy procedure) | Constructor probe + deploy-time normalized-codehash verification + SDK check. Assumption: layers (b)/(c) are script-enforced, not on-chain; the probe does not catch a targeted malicious library that implements `expectedDepositValue` correctly while no-opping `checkSpending`. Not re-verified by recomputation (as in Closer 13). |
| CH-48 PostOp gas inflation via uncapped external calls | CLOSED (stands) | 13 `POSTOP_*_CALL_GAS` stipends, sum 565,500; no stipend constant changed in 8.5.15. Residuals stand: burning-defender headroom 877 gas (thin); all-pointers aggregate ~696,990 over the floor (unreachable in practice — stream fail-closed reverts first). |
| CH-49 Validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` | **CLOSED** | One-line stipend verified in the diff (Paymaster `:3244`); test `test_8515_ch49_burnBoundedByStipend` passes in my run. |
| CH-50 DRAFT-phase cap zeroing reaches the CH-10 end state | **CLOSED** | Four legs verified in code + all 8 S2 tests pass in my run — §3.4. |
| CH-51 Window policies broken as shipped | **CLOSED** | 6 registry getters slimmed to single-slot reads (Registry diff, §3.4); stipends unchanged (196k/30k); real-EP tests `test_8515_realEP_windowFirstOp_*` pass in my run. The forge-direct postOp failure (671k) is a measurement artifact (separate top-level calls, fresh access lists) — documented in the Lib comment, not re-litigated here. |
| N1–N15 | Unchanged | N1=CH-37 CLOSED; N2=CH-38 CLOSED-BY-ASSUMPTION; N3=CH-17 OPEN; N4 CLOSED-BY-ASSUMPTION (per-unit topology; spender leg closed by CH-36); N5=CH-34 CLOSED; N6=CH-30 OPEN by design; N7=CH-28 CLOSED; N8 PARTIAL (divergence consequence CLOSED, swallow mechanism CH-14/CH-15 OPEN); N9=CH-39 ACK; N10=CH-41 CLOSED; N11=CH-40 ACK, bounded; N12=CH-8 ACK; N13=CH-12 CLOSED-BY-ASSUMPTION; N14 EXCL by class; N15=CH-12/B-FUND CLOSED-BY-ASSUMPTION. |

### 3.4 The 8.5.15 fixes, verified in the shipped diff (`a6f0741..9bc8e97`, contracts only)

Contract diff: `GasPassPaymaster.sol` 5 lines, `GasPassPaymasterLib.sol` 67 lines,
`GasPassRegistry.sol` 71 lines (plus 5 test/doc files in the phase). I read the whole contract diff:

- **CH-49:** exactly one code change — `_boundStreamId`'s `try streamController.isStreamCancelled(...)` gains `{gas: VALIDATION_STREAM_CALL_GAS}` (Paymaster `:3244`). No other validation call site changed (none needed — §3.2 sweep finds no other unstipended hot-path call).
- **CH-50, leg (a):** `Registry.updatePolicy` gains the DRAFT `maxSpendPerTx` check (Registry `:656`): DRAFT + nonzero→zero requires `_requirePaymasterDepositZero` (live `getDeposit()` via try/catch, reverts `CapRemovedWhileFunded` if nonzero or unreadable — fail-closed). Other caps keep the DRAFT exemption, as designed (only `maxSpendPerTx` is the check-8-skipped cap).
- **CH-50, leg (b):** `Lib.depositToEntryPoint` gains the unconditional zero-cap bound-policy reject (Lib `:629`, `FundingGateRejected(id, "maxSpendPerTx-zero")`). Bootstrap funding (no policy bound) is unaffected.
- **CH-50, leg (c):** `Lib.rebaselinePrechecks` gains the same reject (Lib `:793`).
- **CH-50, funding-gate half (pre-existing, confirmed):** `_derive` already rejects zero-cap at funding time (Lib `:1634`, reason `"maxSpendPerTx-zero"`), reached by `fundPolicy` via `_requireFundingGate`; binding already rejects it (`Lib.setPolicyAllowed`, `:1420`, `ZeroMaxSpendPerTx`). All four routes to a funded zero-cap policy are now closed: pre-funded (leg a), legacy funding (leg b), `fundPolicy` (gate), rebaseline (leg c); direct-EP `depositTo` beyond δ is blocked by check 2b (F-S1-1 brick, fail-closed). The exact 0.307-ether reproduction now reverts (S2 test `test_8515_CH50_sliverEndToEndNowReverts` passes in my run).
- **CH-51:** exactly six registry getters slimmed from full-struct copies to single-slot reads: `getRemainingQuota`, `getRemainingBudget`, `getRemainingDailySpend`, `getRemainingDailyTx`, `getRemainingWindowTx`, `getWindowTxCount`. No stipend constant changed (196k/30k stand); the window first-op gap is closed by the shared-transaction warming argument + the real-EP tests, not by a stipend raise (the 220k/50k raise was measured and rejected at 691,027 > 650k floor — recorded in the Lib comment). Validation measured 304,564 → 284,416 per the fix report (not re-measured by me; the real-EP window tests passing in my run corroborate the floor holding).

### 3.5 Near-misses examined and rejected (why these are NOT CH-52)

1. **Unstipended reads on advisory/off-hot paths** (`isLive()`'s `balanceOf`;
   `Lib.evaluateSponsorship`'s `isPaused`/`getPolicy`/`spendRateWindow`;
   `Lib._defenderHalted`'s `isPaused`/`isCircuitBreakerTripped`): none is
   reachable from `validatePaymasterUserOp` or `postOp`; all fail closed. Not a
   CH-46-family instance. Recorded here so Closer 15 need not rediscover them.
2. **`renounceOwnership` live on paymaster/stream/reservation** (OZ `Ownable.sol:76`,
   `Ownable2Step` does not override it): owner-only; calling it bricks the
   admin functions (ownerless unit — sponsorship itself continues until the
   deposit drains, since validation/postOp are EntryPoint-gated, not owner-gated).
   Same class as CH-9/CH-23 (owner-held powers); no new attacker capability.
   CH-9 note, not a new channel.
3. **Library external functions directly callable:** a direct call runs in the
   library's context with the caller's value/sender; it cannot move paymaster
   funds, write paymaster storage, or pass `settle`'s paymaster gate (the
   library address is neither the registry-bound nor the stored paymaster).
   `depositToEntryPoint` called directly can only donate the caller's own value
   to the named paymaster's EntryPoint deposit. CH-47 domain; inert.
4. **DRAFT-zeroing of caps other than `maxSpendPerTx`:** other caps keep the
   DRAFT exemption by design. No analogue of CH-50 exists for them: creation
   with those caps at 0 is already legal (they are legitimate DISABLED/unlimited
   by design), and no binding-time gate or proof (D-13 ranges only over
   `maxSpendPerTx`) is bypassed by zeroing them while DRAFT. The 8.5.15 S2 test
   `test_8515_CH50_otherCapDraftZeroingStillExempt` pins this.
5. **`releaseExpired` permissionless:** frees only reservations past `expiresAt`
   (reverts before expiry); an unexpired reservation is freed only via
   reserver-or-owner `release()`. CH-17 family, no new channel.
6. **`reserve()` self-reserve:** `onlyReserverOrSelf(user)` — a user may reserve
   for themselves, but only against their own quota, with stream-ownership,
   max-spend, budget/daily, and live-count checks. No cross-user effect.
7. **`settle()` two-leg gate (registry paymaster OR stored paymaster):** the
   shared-deployment residual is CH-27 as already recorded; per-policy topology
   makes the stored leg coincide with the registry leg. No new leg.
8. **R-23 fee divergence (§6):** refines the economics of the already-OPEN R-23
   channel; adds no entry point or value path. Not a new channel.
9. **Compiler warnings** in `forge build` (shadowing `reservedByPolicy` in
   `SponsorshipReservation.sol:897`, parameter shadowing in
   `SelfDefendingController.sol:331`, plus `block.timestamp` lint warnings in
   tests): pre-existing style/lint notes, no behaviour change. Not channels.

## 4. (b) Proof ledger recount — fresh script, exact reproduction

### 4.1 Method

My own script `recount.py` (saved to `~/workspace/8516-backup/s3/`, written from
scratch for this closer):

1. Parses ONLY `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 (the authoritative
   base), expanding grouped ID cells (`S-1, S-2, S-4, S-5, S-6`; `W-1…W-5, W-11,
   W-12`; `FZ-1, FZ-7`; `U-7i, U-7j`; `N-B29-1, N-B29-2`) and ranges, taking the
   leading status token per row (status in column 1 for §§4.1–4.3, column 2 for
   §4.4's CHG/C.2 tables). Channels are never folded in; restatements are new rows.
2. Applies the deltas, each verified by reading the cited phase file itself:
   8.5.10 (`PHASE_8_5_10_PROOF_LEDGER_UPDATE.md` — CHG-13 C→P), 8.5.11 (no letter
   move; F-S1-1 flag OPEN→ACCEPTED only), 8.5.12 (`PHASE_8_5_12_PROOF_LEDGER.md` —
   +6 C12 rows, all P), 8.5.13 (`PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` — N-CFG-3
   NP→C; C12-01…C12-06 P→D), Closer 13 (`PHASE_8_5_14_PROOF_LEDGER.md` —
   N-CFG-3 C→NP; D-13 P→C; C12-05 D→P; +3 C14 rows, all P), 8.5.15
   (`PHASE_8_5_15_PROOF_LEDGER_UPDATE.md` — C12-05, C14-01, C14-02, C14-03 P→D).
3. The script asserts at every step (id present, old status as expected, no
   duplicate id on add). It does NOT read `scripts/recount_ledger.py` or any
   prior recount script or `/tmp` file.

Two parser defects were found and fixed during my own run (both in my script,
not in the ledger): a digit requirement on ID cells dropped the three digit-less
rows `H-HALT-DEV` / `VAL-FLOOR` / `POSTOP-FLOOR`, and the §4.4 status column
(col 2, not col 1) was initially missed. After the fixes the base reproduces
exactly; the fixes are documented here so Closer 15 can see the script was
debugged against the file, not fitted to the headline — the intermediate
headlines (8.5.10/8.5.12/8.5.13/Closer 13) then reproduced without further
adjustment.

### 4.2 Result

```
BASE 8.5.9 parsed ids: 160
  split: P57 / C50 / NP14 / R17 / S13 / D9
  §4.1: 89 ids  P29 / C36 / NP9  / R11 / S4
  §4.2: 34 ids  P7  / C5  / NP2  / R6  / S6 / D8
  §4.3: 7  ids  P4  / C2  / NP1
  §4.4: 30 ids  P17 / C7  / NP2  / S3 / D1
  duplicates: NONE
8.5.10 CHG-13 C->P:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.11 (no letter move):   160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.12 +6 C12 rows P:      166 ids  P64 / C49 / NP14 / R17 / S13 / D9
8.5.13 merged:             166 ids  P58 / C50 / NP13 / R17 / S13 / D15
Closer 13 moves:           166 ids  P58 / C50 / NP14 / R17 / S13 / D14
Closer 13 +3 C14 rows:     169 ids  P61 / C50 / NP14 / R17 / S13 / D14
8.5.15 4x P->D:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
FINAL HEADLINE:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
CLAIMED:                   169 ids  P57 / C50 / NP14 / R17 / S13 / D18
```

**Reconciliation: EXACT match on every figure.** Total 169; split P57/C50/NP14/
R17/S13/D18 (sums to 169 ✓). No duplicate ids (parser asserts), no missing id
(every section subtotal reproduces: 89/34/7/30), no status mismatch (every delta
step asserted the expected old status and reproduced the phase's own stated
intermediate headline). Spot checks: D-13 C, N-CFG-3 NP, F-S1-1 P (flagged
ACCEPTED (a)), F-858-1 D, B2-9r NP, CHG-13 P, C12-05 D, C14-01/02/03 D,
N-U7-5 S, N-U7-6 S — all as claimed. The retired 8.5.5 headline
(39+36+9+7+8=99≠89) is not quoted anywhere in this report.

### 4.3 What was NOT re-derived in this closer

- **D-13 (C) and N-CFG-3 (NP):** carried unchanged from the 8.5.15 adjudication.
  The 8.5.15 S3 already re-derived both on fixed code and kept them (D-13: the
  degraded δ/2 bound is unproven — tail residue `e` (P13-03) unproven; N-CFG-3:
  governing precondition P13-01 as stated still false, restated P13-01' missing).
  The CH-50 closure changes the P-FLOAT-1 premise, but the residue-e ground for
  keeping D-13 at C is independent of it, and re-deriving it is out of this
  closer's scope (enumeration + recount). Closer 15 or a dedicated re-derivation
  may revisit; I record no opinion here beyond "carried, verified consistent
  with the recount".
- **F-S1-1 (P, flagged ACCEPTED (a)):** carried; see §7 for the (narrow)
  no-new-channel check only.
- **B2-9r (NP):** stays NOT PROVEN pending the second consecutive clean count
  (§1).

## 5. (c) Forge + SDK re-runs and contract sizes (my measurements)

### 5.1 Forge full suite

Command: `export PATH="$HOME/.foundry/bin:$PATH"; cd ~/workspace/pharos-gaspass && forge test`
(log: `~/workspace/8516-backup/s3/s3_forge.log`; started 2026-12-08 ~11:06 UTC).

```
Ran 59 test suites in 393.48s (634.74s CPU time): 816 tests passed, 0 failed, 2 skipped (818 total tests)
```

**EXACT match** with the claimed 816/0/2, 59 suites. The 2 skipped tests are the
live-gate skips in `NetworkSafetyGateRpc.t.sol` (my log lines 190–191):
`test_liveFullGatePassesAgainstAtlantic` and `test_livePaymasterWithoutCodeRejected`
(`[SKIP: Set GASPASS_LIVE_GATE_TEST=1 to run the live gate test.]`) — live tests
are prohibited in this phase; the skips are correct, not failures. No `[FAIL]`
lines anywhere in the log. Note: the run executed while sibling sergeants' forge
processes were also active (7 forge processes on a 1.5-CPU VM); counts are
unaffected.

### 5.2 8.5.15 regression tests in my run (spot grep of my log, all `[PASS]`)

- CH-50 (S2, 8/8): `test_8515_CH50_sliverEndToEndNowReverts`,
  `test_8515_CH50_prefundedDraftCapZeroingReverts`,
  `test_8515_CH50_unfundedDraftZeroingThenLegacyFundReverts`,
  `test_8515_CH50_zeroCapBoundPolicyCannotGainLedgerBackingViaRebaseline`,
  `test_8515_CH50_checkFundingGateReportsZeroCap`,
  `test_8515_CH50_draftCapZeroingOverZeroDepositStillAllowed`,
  `test_8515_CH50_nonzeroCapLegacyFundStillUngated`,
  `test_8515_CH50_otherCapDraftZeroingStillExempt`.
- CH-49/CH-51 (S1): `test_8515_ch49_burnBoundedByStipend`,
  `test_8515_plain_validateM2UnderFloor`, `test_8515_window_validateM2UnderFloor`,
  `test_8515_realEP_windowFirstOp_postOpIsolated`,
  `test_8515_realEP_windowFirstOp_validationFloor300k`.
- D-13 (S3 fixed-tree): `test_8515_D13_CH50_sliverReachableOnBase`,
  `test_8515_D13_FG7_stillBlocksNonDraftZeroing`,
  `test_8515_D13_smallOpValidatesUnderFundedNonzeroCap`,
  `test_8515_D13_zeroCapDirectDepositOpBlockedByFloatCap`,
  `test_8515_D13_zeroCapNoDepositOpBlockedByFloatCap`.

### 5.3 SDK vitest

Command: `cd ~/workspace/pharos-gaspass/sdk && npx vitest run`
(log: `~/workspace/8516-backup/s3/s3_sdk.log`).

```
Test Files  11 passed (11)
     Tests  142 passed (142)
  Start at  11:12:31
  Duration  45.10s (transform 4.29s, setup 0ms, collect 7.70s, tests 25.74s, environment 0ms, prepare 582ms)
```

**EXACT match** with the claimed 142/142, 11 files. Zero `FAIL` lines in the log.

### 5.4 Contract sizes

Command: `forge build --sizes` (exit 0; log `~/workspace/8516-backup/s3/s3_sizes.log`).
Method: runtime code size from the sizes table (first size column). EIP-170 limit
24,576 B. (Build ran with the sibling's untracked test file present; sizes are
per-contract and unaffected by test files. Build completed with pre-existing
compiler/lint warnings only — no errors.)

| Contract | Runtime size (mine) | Claimed (8.5.15) | Verdict |
|---|---|---|---|
| GasPassPaymaster | **24,562 B** (margin **14 B**) | 24,562 B (14 B) | ✓ EXACT |
| GasPassPaymasterLib | **20,846 B** | 20,846 B | ✓ EXACT |
| GasPassRegistry | **16,937 B** | 16,937 B | ✓ EXACT |
| GasPassNFT | 7,716 B | 7,716 B (8.5.9) | ✓ match |
| GasStreamController | 5,694 B | 5,694 B (8.5.9) | ✓ match |
| SelfDefendingController | 10,893 B | — (no 8.5.15 claim; was 10,594 B at 8.5.9, +299 from 8.5.13-era changes) | noted, no mismatch |
| SponsorshipReservation | 11,154 B | 11,154 B (8.5.9) | ✓ match |
| TrustRegistry | 6,253 B | 6,253 B (8.5.9) | ✓ match |

**The 14-byte paymaster margin is the thinnest recorded margin in the project
(66 B at 8.5.9 → 19 B at 8.5.13 → 14 B now).** Any future paymaster addition
re-opens F-858-1; the size regression test (`Phase859SizeLimit.t.sol`, passing
in my run) is the guard. Atlantic enforcement of EIP-170 remains UNVERIFIED
(no deployment in this phase).

## 6. (d) R-23 pause-drain — OPEN; bounded-residual framing judged

### 6.1 Status on shipped code: OPEN (Critical), no on-chain fix

Confirmed by reading the code: `cancelStream` is still owner-only and terminal;
`postOp` still reverts (`StreamDebitFailed`) when the context-pinned stream was
cancelled between validation and inclusion, with no fallback to the base ledger;
the EntryPoint still charges the victim op (`actualGasCost`) and the charge is
recorded in NEITHER ledger (`settledSpent` does not move; `SHORT_obs` rises by
exactly the charge). The R-23 measurement test passes in my full-suite run and
I re-ran it standalone (below).

### 6.2 Fresh re-measurement (my run)

Command: `forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv`
(file `tests/regression/Phase859Sergeant2.t.sol`, real EntryPoint, bundle
[cancel-stream op, victim op], both at 1 gwei).

```
[PASS] test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney() (gas: 3315675)
  R23 victim actualGasCost (wei): 382607000000000
  R23 victim gas (at 1 gwei): 382607
  R23 bundle tx gas: 522413
  R23 operator net at 1 gwei (wei): -139806000000000
```

| Measurement | Victim charge (gas) | Bundle tx gas | Operator net @1 gwei (gwei) |
|---|---|---|---|
| 8.5.6 F9 | 418,674 | 550,349 | ≈ −131,675 |
| 8.5.9 S2 (pre-integration) | 387,961 | 527,272 | −139,311 |
| 8.5.9 S3 (landed tree) | 398,685 | 538,489 | −139,804 |
| 8.5.14 (Closer 13) | — | — | −139,806 |
| **8.5.16 S3 (this audit)** | **382,607** | **522,413** | **−139,806** |

Note the victim charge fell 398,685 → 382,607 (−16,078 gas) and the bundle tx
gas fell by the same −16,076 gas: the CH-51 getter slimming saved ~16k gas on
the victim op's validation, which appears in both the charge and the tx total.
The net is therefore almost identical across all six measurements
(−139,804…−139,806 gwei): the net is dominated by the cancel op + EntryPoint
overhead, which the slimming did not touch. The test's assertions all hold on
the current tree (deposit delta equals the charge; no `SpendSettled`; exactly
one `PostOpRevertReason`; `settled` false; `settledSpent` unmoved; `SHORT_obs`
rises by exactly the charge; beneficiary receives both ops' charges).

### 6.3 Judgment: the framing is sound per-episode, NOT as an absolute "loses money" bound

The recorded framing ("bounded-residual framing sound at equal fees") is honest
as far as it goes — the test's own comment states the condition explicitly
("the griefing LOSES money at any gas price where the tx fee is >= the op
fee"). My judgment, after examining the mechanism:

1. **Sound (measured, six times): at equal fees the operator loses ~139.8k gwei
   per griefed op.** The net is structurally negative at equal fees: the bundle
   tx gas always exceeds the victim charge, because the tx gas includes the
   cancel op's execution plus EntryPoint overhead on top of the victim op's own
   gas. The six measurements cluster within 2 gwei of each other.
2. **NOT sound as an unconditional bound: "griefing loses money" rests on the
   equal-fees assumption, and fee divergence is realistic.** The victim op's fee
   (`actualUserOpFeePerGas` = min(`maxFeePerGas`, basefee + `maxPriorityFeePerGas`))
   is fixed by the victim at signing; the bundle tx's gas price is chosen by
   the bundler at submission. Nothing in the EntryPoint or in GasPass forces
   them equal. A victim op signed with fee headroom (high `maxFeePerGas` /
   priority fee) whose inclusion happens after the basefee falls can carry an
   op fee several times the bundle tx's gas price. The absolute net flips sign
   when `fee_op / price_tx > txGas / victimGas ≈ 522,413 / 382,607 ≈ 1.37` — a
   37% fee gap suffices. At that point the attacker-as-bundler/beneficiary
   PROFITS from the grief bundle in absolute terms. (The per-op charge is still
   capped in wei by `maxSpendPerTx` — check 8 rejects a higher worst-case cost —
   so the profit per op is bounded by `maxSpendPerTx` minus tx cost.)
3. **Sound (structural): the per-episode drain is bounded by H_halt.** Every
   griefed op raises `SHORT_obs` by exactly its charge (measured, asserted in
   the test), and the §9b halt trips validation once `SHORT_obs > H_halt`
   (0.06 ether). Maximum drain per halt-episode is therefore ≈ `H_halt` + one
   op charge. This bound does NOT depend on fees.
4. **Qualifier — repeatability:** the per-episode bound does not cap cumulative
   loss across episodes. After the halt trips, the owner rebaselines (adopting
   the shortfall into `E_p` — the sponsor absorbs the loss) and sponsorship
   resumes, so the episode can repeat. The sponsor's loss per episode is
   bounded; the number of episodes is not.
5. **Not measured (stated as reasoning, not as a bound):** whether griefing
   beats *honest inclusion* of the same victim op. The cancel op's own charge
   is a wash for an attacker who is both op sender and beneficiary, and the
   cancel adds only tx gas — which suggests the grief's marginal profit vs
   honest bundling is negative — but the success-case victim charge was not
   measured in this audit, so I do not claim the marginal bound as proven.

**R-23 verdict: OPEN (Critical). Soundly bounded per-episode by H_halt; the
absolute "griefing loses money" claim is fee-conditional and must not be quoted
without the equal-fees condition.** Mitigations remain the §9b halt + key
separation (the cancel requires the stream-controller owner key; a third-party
griefer must be or bribe the bundler).

## 7. (e) F-S1-1 acceptance framing — no new channel

Checked only insofar as it affects the enumeration. The acceptance artifacts
are: `docs/F_S1_1_ACCEPTANCE.md` (option (a) record), `docs/F_S1_1_REDEPLOY_RECOVERY.md`
(procedure), `scripts/DetectBrickedPaymaster.s.sol` (detector), and
`tests/regression/Phase8511BrickDetector.t.sol` (6/6 in the suite). The detector's
`run()` is `external view` and calls only view functions (`expectedDeposit`,
`getDeposit`, `shortObserved`, `FUNDING_DELTA`, `FUNDING_HALT_BOUND`,
`boundPolicyId`, `paused`); it moves no value and writes no state. The redeploy
recovery is a procedure document, not code. **No new channel arises from the
acceptance/monitoring code.** The brick condition itself is unchanged
(`receive()` + direct `depositTo` above δ still bricks the paymaster for that
policy; the finding stays PROVEN, flagged ACCEPTED (a) as a default under
"Sob pass kor", not an explicit (a)-over-(b) owner choice). F-S1-1 was not
re-audited in depth.

## 8. Remaining risks (S3 scope, for the coordinator)

| Item | Severity | Note |
|---|---|---|
| R-23 pause-drain | Critical, OPEN | §6: per-episode bound sound (H_halt); absolute "loses money" fee-conditional; repeatable across rebaselines. |
| B2-9r | NOT PROVEN | Needs Closer 15 consecutive-clean (count now 1 of 2). |
| Paymaster size margin 14 B | High (fragility) | Any paymaster addition re-opens F-858-1; size test is the guard; Atlantic EIP-170 enforcement unverified. |
| D-13 (C) / N-CFG-3 (NP) | Open | Carried, not re-derived here (§4.3). Residue `e` (P13-03) still unproven; restated P13-01' still missing. |
| CH-48 residual: burning-defender headroom 877 gas | Low–Medium | Unchanged; 700k floor remains optional defense-in-depth. |
| CH-38 residual: defender↔policy 1:1 procedure-only (read side unbound) | Low | Requires deliberate mis-wiring against procedure. |
| CH-43 residual: singleton deploy path unattested | Medium | `DeployGasPass`/`ConfigureGasPass` do not call `VerifyWiring`; setter checks still cover it. |
| CH-27 residual: one reservation can serve two units | Low | Procedure-only fix (per-unit reservations). |
| CH-17/N3, CH-22, CH-13/14/15/16/18/30/33/35 | Low–Medium | OPEN by design / canonical semantics / no timelock — unchanged. |
| F-S1-1 | Accepted (a) default | Brick still possible by construction; monitoring + redeploy recovery only. |

## 9. Evidence appendix

- Audited commit: `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b` (`git rev-parse HEAD`,
  working tree clean at start).
- Enumeration script + raw output: `~/workspace/8516-backup/s3/enumerate.py`,
  `~/workspace/8516-backup/s3/enumeration_raw.txt`.
- Recount script: `~/workspace/8516-backup/s3/recount.py` (run output in §4.2).
- Forge log: `~/workspace/8516-backup/s3/s3_forge.log` (59 suites, 816/0/2).
- SDK log: `~/workspace/8516-backup/s3/s3_sdk.log` (11 files, 142/142).
- Sizes log: `~/workspace/8516-backup/s3/s3_sizes.log` (`forge build --sizes`, exit 0).
- R-23 standalone re-run: §6.2 (command + emitted values).
- Contract diff read: `git diff a6f0741..9bc8e97 -- contracts/` (CH-49/CH-50/CH-51).
- Ledger files read: `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` (§§4.1–4.4),
  `PHASE_8_5_10_PROOF_LEDGER_UPDATE.md`, `PHASE_8_5_11_PROOF_LEDGER_UPDATE.md`,
  `PHASE_8_5_12_PROOF_LEDGER.md`, `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`,
  `PHASE_8_5_14_PROOF_LEDGER.md`, `PHASE_8_5_15_PROOF_LEDGER_UPDATE.md`,
  `PHASE_8_5_14_S3_REPORT.md` (§3 inventory), `PHASE_8_5_15_FIX_REPORT.md`,
  `PHASE_8_5_15_TEST_RESULTS.md`.

*End of report. Verdict stays FAIL until Closer 15 passes (B2-9r needs the second
consecutive clean count; R-23 remains OPEN). No repo file was modified by this
audit except this deliverable.*
