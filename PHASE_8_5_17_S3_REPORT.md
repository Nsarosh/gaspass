# Phase 8.5.17 — Sergeant 3 Report (Closer 15: Fresh Independent Adversarial Re-Audit)

**Sergeant:** S3 (Closer 15).
**Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17` (Phase 8.5.16, Closer 14, HEAD).
**Date:** 2026-12-08.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in the repo was
modified by this audit. Nothing committed. Local only, $0 spent, no deployment,
transactions, PHRS, Mainnet, private keys, or paid services.
**Working tree at audit start:** one untracked file NOT mine —
`tests/regression/Phase8517Sergeant1.t.sol` (created 2026-12-08 11:57:08 UTC, while
my full forge run was compiling). A second untracked file NOT mine,
`tests/regression/Phase8517Sergeant2.t.sol`, appeared 2026-12-08 12:05 UTC, after my
full forge run had started compiling, so it is NOT in my full-run counts. I did not
touch, delete, or edit either file. The deliverable file itself
(`PHASE_8_5_17_S3_REPORT.md`, this file) is the only file I created.
**Key scope fact, verified first:** `git diff --stat 9bc8e97..110c7b9` touches ZERO
`.sol` files — only 7 report `.md` files. The contracts at HEAD are byte-identical
to the contracts Closer 14 audited at `9bc8e97`. This closer therefore re-derives the
enumeration from the same shipped code, independently, rather than re-proving a
changed tree.

## Verdict summary

| Question | Answer |
|---|---|
| B2-9r re-enumeration | **CLEAN — count 2 of 2. B2-9r PROVEN** (subject to coordinator verification; see §1). No new channel found (no CH-52). |
| Proof ledger recount (fresh script) | **169 ids — P57 / C50 / NP14 / R17 / S13 / D18. EXACT match** with the claimed 8.5.15/8.5.16 headline. No double-count, no missing id, no status mismatch. Every section subtotal (89/34/7/30) and every intermediate headline reproduces. |
| Forge full suite (my run) | **62 suites: 828 passed / 2 failed / 2 skipped (832 total).** Both failures are in sibling Sergeant 1's untracked, mid-edit file (stale-compile artifact — see §5.1). Committed-tree subtraction: **816 passed / 0 failed / 2 skipped — EXACT match** with the claimed 816/0/2. S1's current on-disk file re-run standalone: **14/14 pass**. |
| SDK vitest (my run) | **142 passed / 0 failed, 11 files. EXACT match.** |
| Contract sizes (my `forge build --sizes`) | **Paymaster 24,562 B (14 B margin) — EXACT match. Registry 16,937 B — EXACT match. Lib 20,846 B — EXACT match.** All 8 contracts re-measured (see §5.4). |
| Validation gas (my re-measurement) | **Window M2 284,416 / plain M2 278,846 — EXACT match.** Burning-stream window M2 388,029 (150k burn) / 388,038 (700k burn): **delta 9 gas** — CH-49 bound holds; see §3.5 item 1. |
| R-23 pause-drain | **OPEN (Critical). NOT closed.** Re-measured by me standalone: victim charge 382,607 gas, bundle tx gas 522,413, operator net −139,806 gwei at 1 gwei — EXACT match with Closer 14. Per-episode H_halt bound stands; absolute "loses money" stays fee-conditional (§6). |
| F-S1-1 | Detector `run()` is `external view`; no new channel (§7). Brick condition unchanged. Not re-audited in depth (out of scope). |
| 8.5.15 fixes CH-49 / CH-50 / CH-51 | **All three verified present in shipped code** (same code as Closer 14 audited; zero `.sol` diff since), and all 8.5.15 regression tests pass in my forge run (§5.2). |

**Overall:** this closer passes its own scope (clean enumeration count 2 of 2,
exact recount, exact committed-tree test/size reproduction). B2-9r is PROVEN by the
two-count rule, subject to the coordinator recording the NP→P letter move. The
project verdict stays FAIL until the coordinator so records it and the remaining
open items are addressed: R-23 remains OPEN, D-13 stays C and N-CFG-3 stays NP
(carried, not re-derived here — see §4.3).

## 1. B2-9r statement (explicit, as required)

**This audit is a CLEAN re-enumeration: count 2 of 2 consecutive clean
re-enumerations required for B2-9r.**

- Method: fresh enumeration built from the shipped source itself (§3), not from
  prior reports. Every external/public function in `contracts/`, every public state
  variable (auto-getter) entry point, every setter and role change, every
  value-moving primitive, every external call on the validation and postOp hot paths
  (with its gas stipend checked), the registry / NFT / shared-operator channels,
  shared stake and deposit channels, pause / revoke / migration paths, reservation
  and entitlement channels, the deployment scripts, and the actual per-policy
  topology were enumerated and compared against CH-1–CH-51 and N1–N15.
- Result: **no CH-52 found, no missing channel, no duplicate channel, no vacuous
  claim, no assumption mistakenly classified as closed** (the near-misses I
  examined and rejected are listed in §3.5 with reasons; the count corrections in
  §8 are wording/arithmetic slips in prior reports, not channels).
- Consequence: the count advances to **2 of 2**. Per the task brief, a clean
  result here **PROVES B2-9r, subject to coordinator verification**. The letter
  move is B2-9r NP→P, to be recorded by the coordinator; if applied, the headline
  becomes **169 ids — P58 / C50 / NP13 / R17 / S13 / D18** (total unchanged at
  169). My recount in §4 verifies the CURRENT headline (P57/…) exactly; the
  prospective P58 headline is stated here, not smuggled into the recount.

## 2. Method and evidence discipline

- Prior reports (Gate D, 8.5.6 inventory, Closer 13 S3 report, Closer 14 S3 report,
  8.5.15 fix report) were treated as CLAIMS, not proof. The channel list in §3.3
  is the prior inventory as a comparison target; every disposition in §3 was
  re-derived from the code at HEAD.
- Enumeration tool: my own script `enumerate2.py` (saved to `/tmp/s3_8517/`,
  comment-stripped, brace-matched — it extracts every external/public function per
  contract/library/interface block). Raw output: `/tmp/s3_8517/enumeration2_raw.txt`.
  Two defects in my own tooling were found and corrected during the audit (both in
  my scripts, not in the repo): (i) the first version's contract regex matched the
  words "contract"/"library" inside comments; (ii) the value-primitive regex
  `\.call\s*{{` searched for a double brace and reported 0 low-level calls —
  corrected by direct grep, which finds exactly ONE `.call{value:}` site in all of
  `contracts/` (§3.1). Interface declaration blocks inside the implementation files
  are call-target interfaces, not entry points, and are excluded from the
  implementation counts below.
- Hot-path external-call sweep: every `try` and every direct external call
  reachable from `validatePaymasterUserOp` and from `postOp` was listed, its
  enclosing function identified mechanically (`ctx.py`, `ctx2.py` in
  `/tmp/s3_8517/`), and its gas stipend checked (§3.2).
- Ledger recount: my own script `recount8517.py` (saved to `/tmp/s3_8517/`),
  written from scratch; it parses `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4
  directly and applies deltas I verified by reading each phase's own ledger file.
  It does NOT read `scripts/recount_ledger.py` or any prior recount script (§4).
  One parser defect was found and fixed during my run (in my script, not the
  ledger): the status cell `**P, flagged OPEN**` (F-S1-1) was rejected until the
  trailing comma was stripped.
- Test/size runs: `forge test` (full suite, default config), `npx vitest run` in
  `sdk/`, `forge build --sizes`, plus standalone re-runs of the R-23 measurement,
  the M2 measurements, S1's file, and S2's file — all run by me on this tree (§5).
  Raw logs saved to `/tmp/s3_8517/` (`s3_8517_forge.log`, `s3_8517_sdk.log`,
  `s3_8517_sizes.log`, `s3_8517_s1_rerun.log`, `s3_8517_s2_rerun.log`,
  `s3_8517_r23.log`, `s3_8517_m2.log`).
- Caveat on concurrency: three `forge` processes (siblings' runs plus mine) were
  active during my full forge run on a 1.5-CPU VM; the run took 633.23 s wall and
  still completed with exact committed-tree counts. The sizes build and the
  standalone re-runs ran after the full run finished.

## 3. (a) B2-9r fresh re-enumeration — CH-1–CH-51 + N1–N15 vs shipped code

### 3.1 Entry-point inventory (from source, implementation functions only)

Counts below are implementation `external`/`public` functions per contract file
(interface stubs excluded; inherited OZ functions listed separately). Every
function listed was read for its caller gate and its value effect; the disposition
column maps it to the channel inventory in §3.3. My parser's grand total:
**180 implementation external/public functions** (NFT 13 + Paymaster 37 +
Lib 21 + Registry 37 + Stream 11 + Defender 29 + Reservation 17 + Trust 15).

**Value-moving primitives (direct grep, all of `contracts/`):** exactly ONE
low-level call — `GasPassPaymaster.sol:1897`
`(bool ok,) = payable(custody).call{value: amount}("")` inside owner-only,
`nonReentrant` `withdrawNative`, recipient `custodyRecipient()` only, amount ≤
balance (CH-41/CH-13 class). **Zero** `delegatecall`, **zero** `selfdestruct`,
**zero** `.transfer(`, **zero** `.send(`. **Zero** `tx.origin` anywhere in
`contracts/` or `scripts/`. Payable entry points in implementation code: only
`receive()` (Paymaster `:1352`) and `addStake` (Paymaster `:1845`, onlyOwner);
all other `payable` occurrences are interface declarations (EntryPoint
`depositTo`/`addStake`, `IPaymasterV07.handleOps` beneficiary) or the Lib's
`IEntryPointDepositLib.depositTo` stub.

**GasPassPaymaster.sol (37 external/public + `receive()` + constructor).**
State-changing / authorization-changing: `setRegistry`, `setDefender`,
`setStreamController`, `setReservation` (all `onlyOwner` + `_requirePointersNotFrozen`
+ `_requireHasCode`, CH-28/CH-43/CH-44); `setPolicyAllowed` (onlyOwner, CH-10/CH-29
binding gates — §3.4); `setLegacyPaymasterDataAllowed` (onlyOwner + freeze, CH-44,
verified `:1499-1500`); `setGuardian` (onlyOwner + freeze, CH-44, verified
`:1510-1511`); `setStream` / `clearStream` (onlyOwner, R-1 class); `pause`
(onlyOwnerOrGuardian) / `unpause` (onlyOwner) (CH-30); `setFeeCeiling` (onlyOwner +
freeze, C12-01, verified `:1655-1656`); `fundPolicy` (onlyOwner + funding gate,
CH-50 leg via `_derive`); `depositToEntryPoint` (onlyOwner, Lib leg (b));
`withdrawFromEntryPoint` (onlyOwner, `amount ≤ allowance`, recipient
`custodyRecipient()` — no `to` param); `addStake` (payable, onlyOwner,
`MIN_STAKE_WEI`); `unlockStake` (onlyOwner); `withdrawStake` (onlyOwner,
`nonReentrant`, recipient `custodyRecipient()`); `withdrawNative` (onlyOwner,
`nonReentrant`, the single low-level call above);
`rebaselineDeposit` (onlyOwner, Lib leg (c)). EntryPoint-gated:
`validatePaymasterUserOp` (view; `msg.sender == entryPoint`, 11 checks),
`postOp` (`msg.sender == entryPoint`, `nonReentrant`). Views: `fundingDerivation`,
`checkFundingGate`, `getDeposit`, `getDepositInfo`, `expectedDeposit`,
`shortObserved`, `reservedTotalForBoundPolicy`, `attributableFloat`,
`withdrawalAllowance`, `custodyRecipient`, `shortObservedAtValidation`,
`mechanismId`, `isLive`, `evaluateSponsorship`. Pure-reverting: `sponsor`
(reverts `DirectSponsorshipNotSupported`, verified `:2227-2228`). `receive()
external payable` (CH-12 / F-S1-1 — permissionless native inflow, brick condition
intact). Inherited OZ: `Ownable2Step` (`transferOwnership`, `acceptOwnership`,
`renounceOwnership`, `owner`, `pendingOwner`), `Pausable` (`paused`),
`ReentrancyGuard` (internal). `renounceOwnership` is live (OZ `Ownable.sol:76`,
verified in `lib/openzeppelin-contracts`, not overridden by `Ownable2Step`) —
owner-only self-harm, CH-9 class, not a new channel (§3.5).
*Count correction:* Closer 14's header said "36" but its own list enumerates 37
functions; my parser counts 37. Arithmetic slip in the prior header only.
**Public state-variable getters (read-only, additional callable surface):**
`entryPoint`, `registry`, `defender`, `streamController`, `reservation`,
`guardian`, `feeCeiling`, `streamOf`, `fundingSnapshot`, `allowedPolicies`,
`settled`, `fundedTotal`, `settledSpent`, `withdrawnTotal`,
`ledgerAdjustment`, `boundPolicyId`, `legacyPaymasterDataAllowed`,
`validityWindow`, plus public constants (`VALIDATION_GAS_FLOOR`,
`POST_OP_GAS_FLOOR`, `FUNDING_DELTA`, `FUNDING_HALT_BOUND`, …). All read-only;
no new channel.

**GasPassRegistry.sol (37 functions + 4 public-variable getters = 41 callable
entry points; see count note below).** Lifecycle (all sponsor-or-admin via
`_requireSponsorOrAdmin`, creation admin-only): `createPolicy` (admin-only,
forces DRAFT — verified `stored.status = PolicyStatus.DRAFT`), `activatePolicy`
(sponsor-or-admin + `_requireDefenderParamsNotRemoved`, CH-29 latch),
`pausePolicy`, `revokePolicy`, `updatePolicy` (sponsor-or-admin; sponsor change
admin-only; loosening requires PAUSED/DRAFT; FG-7 + CH-50 DRAFT leg — §3.4).
Authorization: `authorizeUser`, `revokeAuthorization` (sponsor-or-admin). Writes
gated to the bound paymaster: `recordSpend`, `recordStreamDailySpend` (both
`msg.sender == policy.paymaster`, CH-32). Permissionless, monotone-forward-only
epoch moves: `rollover`, `rolloverHour`, `rolloverWindow` (CH-2/CH-19).
Admin-only: `setEntitlementToken` (one-time, CH-34). Views: `isAuthorized`,
`getPolicy`, `isPolicyActive`, `isPolicyActiveStored`, `getRemainingQuota`,
`getRemainingBudget`, `checkEntitlement`, `checkEntitlementWithExpiry`,
`currentWindowEpoch`, `getRemainingDailySpend`, `getRemainingDailyTx`,
`getRemainingWindowTx`, `recordSpend`/`recordStreamDailySpend` (above),
`policyExists`, `getPolicyPaymaster`, `getPolicyOfPaymaster`,
`previewNextPolicyId`, `getUserSpent`, `getPolicySpent`, `getTotalSpent`
(no security reader — CH-1/CH-20), `getUserTxCount`, `getDailySpent`,
`getDailyTxCount`, `getWindowTxCount`, `getAuthorization`.
**Public-variable getters:** `paymasterPolicy` (`:388`), `currentDay` (`:407`),
`currentHour` (`:419`), `entitlementToken` (`:435`) — read-only.
*Count correction:* Closer 14 counted 41 by listing `currentDay`, `currentHour`,
`paymasterPolicy` (correct — public-var getters) AND `tokenExpiry` (incorrect).
`tokenExpiry` is NOT callable on the registry: it is declared only in the
`IGasPassEntitlementToken` interface (`:183`) and is a getter on the NFT contract
(`GasPassNFT.sol:47`, `mapping(uint256 => uint256) public tokenExpiry`); the
registry only *calls* it on the token (`:993`). Correct callable surface is
37 functions + 4 getters = **41 entry points, of which `tokenExpiry` is not one**
(the count coincides; the composition differs). Inherited `AccessControl`
(`grantRole`/`revokeRole`/`renounceRole`/`hasRole`/`getRoleAdmin` — CH-9 class).

**SelfDefendingController.sol (29 external/public + constructor).** Gated writes:
`recordSpend`, `recordAttempt`, `recordFailure` (all `_requirePolicyPaymasterOrAdmin`,
CH-42); `markUsed` (authorized paymaster caller or admin). Pause/breaker:
`pauseAll` (guardian-or-admin), `unpauseAll` (admin-only), `tripCircuitBreaker`
(guardian-or-admin), `resetCircuitBreaker` (admin-only),
`evaluateAndTrip` (permissionless auto-trip, fail-closed, CH-30). Admin-only
setters with CH-29 nonzero→0 guards: `setPaymasterCaller`,
`setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow`,
`setMaxAttemptsPerWindow`. Views: `isPaymasterCaller`, `checkRateLimit`,
`checkQuota`, `checkGlobalCaps` (reads `registry.getPolicySpent(policyId)` — M-A
rewire, CH-1/CH-20/CH-32), `isReplayed` (no on-chain reader — CH-31 DORMANT),
`isCircuitBreakerTripped`, `isPaused`, `isHalted`, `getSpendRate`,
`getFailureRate`, `paramsRemovedAfterConfiguration`,
`getTotalSpent`, `getAttempts`, `getCircuitBreakerReason`,
`getCircuitBreakerTrippedAt`, `streamOf`, `streamController`, `accruedQuota`.
**Public-variable getters (read-only):** `registry`, `policyId`,
`globalSpendCap`, `spendRateThreshold`, `spendRateWindow`,
`defenderParamsConfigured`, `maxAttemptsPerWindow`. Inherited `AccessControl` +
`Pausable` (CH-9 class).

**GasStreamController.sol (11 external/public + constructor).** Owner-only:
`setSpender`, `createStream` (validates nonzero user/cap/rate/time window),
`pauseStream`, `unpauseStream`, `cancelStream` (terminal; R-1 trigger class,
CH-35). Permissionless: `checkpointStream` (CH-11, bound exactly 0 — advances
only its own stream's checkpoint, no-op when cancelled/missing). Gated spend:
`spendFromStream` (`nonReentrant` + `onlyPolicyPaymaster` — msg.sender must be
the policy's paymaster per the live registry binding AND an authorized spender,
CH-25/CH-36). Views: `getStream`, `accruedQuota`, `isStreamCancelled`,
`streamEndTime`. **Public-variable getters (read-only):** `registry` (immutable),
`authorizedSpenders`, `streamCounter`. Inherited `Ownable2Step` (incl. live
`renounceOwnership`, CH-9 class). `setRegistry` DELETED (CH-7/CH-17); `registry`
immutable.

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
CH-27 transfer half CLOSED). **Public-variable getters (read-only):** `registry`,
`streamController`, `paymaster`, `reservers`. Inherited `Ownable2Step` (CH-9 class).

**GasPassNFT.sol (13 external/public + constructor).** Admin-only:
`setTokenExpiry`, `setTokenTransferable`, `setBaseURI`, `pauseToken`,
`unpauseToken`. Minter-only: `mintEntitlement` (`MINTER_ROLE`). Holder-or-admin:
`burnEntitlement`. Holder-only transfer: `gift` (`_safeTransferFrom`, subject
to `_update` transfer restrictions — CH-4 bearer by design). Views:
`entitlementOf`, `isExpired`, `isTransferable`, `isTransferFlagSet`,
`supportsInterface`. **Public-variable getters (read-only):** `tokenExpiry`,
`tokenPaused`. Inherited ERC-1155 (`safeTransferFrom`,
`safeBatchTransferFrom`, `balanceOf`, `balanceOfBatch`, `setApprovalForAll`,
`isApprovedForAll` — holder/approved-only by OZ) + `AccessControl` (CH-9 class).

**TrustRegistry.sol (15 external/public + constructor).** Admin-only:
`setTrustRules`, `setAllowlisted`, `setDenylisted` (`_checkRole(DEFAULT_ADMIN_ROLE)`).
Recorder-or-admin: `recordOutcome`, `recordViolation` (`_requireRecorder()`).
Views: `explainTrust`, `evaluateTrust`, `getTrustRules`, `isAllowlisted`,
`isDenylisted`, `getTargetStats`, `getTargets`, `getSpendThisHour`,
`getFailuresThisHour`, `getQuotaExhaustionsToday`. **DORMANT (CH-24):** zero
references in `contracts/` outside its own file; only `scripts/ConfigureGasPass.s.sol`
references it; default-off in `DeployGasPass` (Change 20). Inherited
`AccessControl` (CH-9 class).
*Count correction:* Closer 14's header said "13" but its own list enumerates 15
functions; my parser counts 15. Arithmetic slip in the prior header only.

**GasPassPaymasterLib.sol (library, 21 external functions — DELEGATECALL context).**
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
`effectiveCap`, `_isSubset`) — 0 external functions. `validate()` has NO
`maxSpendPerTx` check (verified by code read, `SponsorshipPolicy.sol:138-158`);
the CH-10 closure lives in the binding + funding gates, not in `validate()`
(C12-05 record, unchanged).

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
deploy; deployer retains `DEFAULT_ADMIN_ROLE` — CH-23, verified:
`_grantAdminRoles` returns early when admin == deployer and grants without
renouncing the deployer's role, `:337-342` + header note);
`DeployPerPolicyUnit.s.sol::run` / `deployUnit` (`VerifyWiringLib.verify`
enforced after step-5 wiring and after step-8 binding — CH-43 per-policy path
CLOSED, verified `:327`/`:430`); `ConfigureGasPass.s.sol::run` (incl.
TrustRegistry wiring, default-off); `FundPaymaster.s.sol::run` (runs the
`NetworkSafetyGate` first, requires caller == paymaster owner, sends PHRS to the
paymaster then calls `paymaster.depositToEntryPoint` — no gate bypass: the
on-chain gate still runs inside `depositToEntryPoint`);
`DetectBrickedPaymaster.s.sol::run` (view-only detector — §7);
`NetworkSafetyGate.s.sol::run` / `runFullGate`; `VerifyDeployment.s.sol::run`;
`VerifyWiring.s.sol::run` (view); `VerifyLibraryLink.s.sol::run` (view).
Per-policy topology as deployed by `deployUnit` (verified against the script's
own docstring, `:22-66`): ONE unit for ONE policy against the **SHARED registry
+ NFT**; per-unit fresh are the defender, stream controller, paymaster, and
reservation. *Wording correction:* Closer 14 §3.1/§3.3 said "one registry, one
defender, one stream controller, one NFT, one paymaster, one reservation per
unit". The registry and NFT are shared by design ("SHARED components (never
deployed per policy): GasPassRegistry (the policyId namespace + spend ledgers),
GasPassNFT (token types…)"). Not a channel — the shared registry is the
documented architecture, and its consequences are already recorded (CH-20/CH-32/
CH-42 policy-scoping, CH-38 procedure-only 1:1). The singleton topology survives
only via `DeployGasPass`/`ConfigureGasPass` (CH-27 shared-reservation residual,
CH-43 singleton residual — both already recorded, procedure-gated, no new channel).

### 3.2 Hot-path external-call sweep (validation + postOp)

Every external call reachable from `validatePaymasterUserOp` (checks 1–11) and
from `postOp` was listed, its enclosing function identified mechanically, and its
gas stipend checked. Result: **all hot-path external calls are gas-stipended**
(CH-46 complete for validation, CH-48 closed for postOp). Inventory (re-derived,
not copied):

- Validation (Paymaster `:2259-2738`): defender halt reads `isPaused` /
  `isCircuitBreakerTripped` (`VALIDATION_DEFENDER_HALT_CALL_GAS`, 2 stipends);
  registry reads `isPolicyActiveStored` / `getPolicy` / `getAuthorization` /
  `checkEntitlementWithExpiry` (`VALIDATION_REGISTRY_CALL_GAS`, 4 stipends).
  No unstipended external call exists in the validate region (verified by grep:
  zero matches for unstipended `try`/direct calls in `:2259-2738`). The region
  never calls `getDeposit()`/`shortObserved()`/`expectedDeposit()`/
  `getDepositInfo()` — validation does its own stipended reads.
- Validation via `_buildPostOpContext` / `_checkSpending` / Lib `checkSpending`:
  stream reads `isStreamCancelled` / `accruedQuota`
  (`VALIDATION_STREAM_CALL_GAS`, incl. the CH-49 fix in `_boundStreamId`,
  Paymaster `:3244` — verified present); reservation `hasValidReservation` /
  `reservedForExcluding` (`VALIDATION_RESERVATION_CALL_GAS`); defender quota
  `checkQuota` / `checkGlobalCaps` / `checkRateLimit`
  (`VALIDATION_DEFENDER_CALL_GAS`); registry reads `getRemainingBudget` /
  `getRemainingDailySpend` / `getUserTxCount` / `getRemainingDailyTx` /
  `getRemainingWindowTx` (`VALIDATION_REGISTRY_CALL_GAS`); reservation aggregate
  `reservedByPolicy` via Lib `_reservedTotalForBoundPolicy`
  (`VALIDATION_RESERVATION_CALL_GAS`, verified `:739-740` — stipended, contrary
  to the first-glance reading of the paymaster's own unstipended view wrapper,
  see §3.5 item 1); EntryPoint deposit read `balanceOf`
  (`VALIDATION_ENTRYPOINT_CALL_GAS`, in `shortObserved`, Paymaster `:1956`).
- PostOp: **13 `POSTOP_*_CALL_GAS` stipends, verified by count** (`grep -c "gas:
  POSTOP_"` in the Lib = 13): stream `isStreamCancelled` / `accruedQuota` /
  `spendFromStream` (Lib `:897/:904/:911`, in `debitStream`); registry
  `isPolicyActiveStored` / `getAuthorization` / `checkEntitlement` /
  `recordSpend` / `recordStreamDailySpend` (`:923/:931/:940/:979/:999`);
  reservation `hasReservation` / `settle` (`:1028/:1030`); defender
  `recordSpend` / `recordAttempt` / `recordFailure` (`:1053/:1058/:1081`).
  No unstipended external call exists in `settlePostOpLedgers` (`:964-1152`)
  or `debitStream` (`:888-...`) — the only unstipended lines in that range are
  `emit` statements.
- Unstipended external calls found anywhere in Paymaster/Lib, all classified
  off-hot-path (enclosing function established mechanically for each — see
  §3.5 item 1): `reservedTotalForBoundPolicy` view (Paymaster `:2001`,
  `try reservation.reservedByPolicy` without stipend) — called only from
  `_requirePointersNotFrozen` (owner setters), `attributableFloat` (view),
  `withdrawalAllowance` (view); never from validation (Lib `checkSpending`
  uses its own stipended internal helper). `isLive()`'s `balanceOf`
  (`:2167`); `Lib.evaluateSponsorship`'s `isPaused`/`getPolicy`/
  `spendRateWindow` (`:1532/:1537/:1544`); `Lib._defenderHalted`'s `isPaused`/
  `isCircuitBreakerTripped` (`:1745/:1750`, used by `isLive()` and owner-only
  `rebaselinePrechecks`); `Lib._derive`/`_defenderCapAndThreshold`/
  `_defenderParams`/`_boundLivePolicy`/`_requireDefenderParamsNotRemoved` reads
  (`:513/:538/:559/:1624/:1670/:1731/:1736`) — reached only from
  `fundingDerivation`/`checkFundingGate` (views), `depositToEntryPoint` /
  `rebaselinePrechecks` / `setPolicyAllowed` (owner-only); `custodyRecipient`'s
  `getPolicy` (`:699`, owner withdrawal paths); `setPolicyAllowed`'s
  `getPolicy`/`balanceOf` (`:1394/:1449`, owner-only). All fail closed
  (revert / `false`) without touching the 300k validation budget. A burning
  dependency on any of these paths fails closed without moving the validation
  floor.

### 3.3 Channel disposition vs CH-1–CH-51 and N1–N15

Prior status is Closer 14's inventory as amended by the 8.5.15 ledger update.
I re-verified each disposition against the code at HEAD where a line reference is
given; "verified" means I read the gate/fix in the shipped code. Dispositions
unchanged from Closer 14 unless noted.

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
| CH-9 Shared roles | EXCL by class | Owner=admin by default; `renounceOwnership` live (OZ `Ownable.sol:76`, verified) is a CH-9 note (owner-only self-harm), not a new channel — §3.5. |
| CH-10 Zero-cap policy (`maxSpendPerTx==0`) | **CLOSED** | CH-50 fix verified: binding gate (`ZeroMaxSpendPerTx`, Lib `:1420`), DRAFT leg (a) (Registry `:656`), legacy-funding leg (b) (Lib `:629-630`), rebaseline leg (c) (Lib `:793-794`), funding-gate reason (Lib `:1635`). All four funding routes closed — §3.4. |
| CH-11 `checkpointStream` | ACK (bound 0) | Permissionless but advances only its own stream's checkpoint. |
| CH-12 Paymaster native store `B_p` / direct-deposit brick (F-S1-1) | CLOSED-BY-ASSUMPTION | `receive()` present; brick condition intact; closure rests on the 8.5.11 acceptance of option (a) as a default under "Sob pass kor", NOT an explicit owner choice. |
| CH-13 Stake lifecycle | OPEN | Stake functions unchanged; `withdrawStake` guard gap closed under CH-41. Single low-level call site is `withdrawNative` (owner-only, custody-only). |
| CH-14 Recording failure (best-effort) | OPEN | Every postOp recording call still try/catch + event only. |
| CH-15 Settle failure in `postOp` | OPEN | `settle` revert → event only, `R_p` not decremented. |
| CH-16 Low-prefund charge path | OPEN | Canonical EntryPoint semantics. |
| CH-17 Shared reserver / relayer | OPEN | One reserver key spans policies/units sharing a reservation; `reserve` itself is well-gated (stream ownership, quota, budget/daily, live-count). |
| CH-18 NFT channels beyond transfer | OPEN | Admin/minter powers unchanged. |
| CH-19 Rollover epochs | ACK | Unchanged, monotone-forward-only. |
| CH-20 Registry spend-ledger writes | CLOSED as security channel; OPEN as monitoring divergence | Writes land in shared `_totalSpent`; no security reader remains. |
| CH-21 EntryPoint `_compensate` + nonce | ACK | Unchanged. |
| CH-22 Timelock operations | OPEN | No timelock exists in code; D-5 parameters-only. `deployUnit` docstring confirms "the TimelockController once it exists (it does not yet…)". |
| CH-23 Deployer-retained admin | OPEN | Deployer's role NOT renounced (`DeployGasPass.s.sol:337-342` grants admin role without renouncing the deployer's; verified). |
| CH-24 Dormant TrustRegistry | DORMANT | Zero refs in `contracts/` except its own file; default-off; `ConfigureGasPass` only. |
| CH-25 Direct `spendFromStream` | CLOSED | `onlyPolicyPaymaster` (live registry binding + authorized spender). |
| CH-26 Policy → paymaster re-binding | CLOSED | `PaymasterRepointForbidden` on any paymaster change. |
| CH-27 Reservation pointer re-points | CLOSED (transfer half); OPEN residual (shared deployment) | `setPaymaster` deleted; `settle` two-leg gate documented; one reservation can still serve two units (procedure-only fix, T-N1). |
| CH-28 Paymaster control-plane pointer re-points | CLOSED | All four setters + `setFeeCeiling`/`setLegacyPaymasterDataAllowed`/`setGuardian` call `_requirePointersNotFrozen()` (verified callers `:1358/:1372/:1387/:1405/:1500/:1511/:1655` + `:1550/:1571`). |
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
| CH-39 Shared block clock | ACK | Bounded to seconds. `block.timestamp` uses are expiry/epoch arithmetic only (verified by grep: NFT expiry, `validUntil`, entitlement expiry, policy expiry, epoch division, `pausedAt`). Zero `tx.origin`. |
| CH-40 ERC-1155 receiver callback | ACK, bounded | No `onERC1155Received`/`onERC721Received` anywhere in `contracts/`; callback surface not exhaustively modelled. |
| CH-41 `withdrawStake` without `nonReentrant` (N10) | CLOSED | `withdrawStake` is `external nonReentrant onlyOwner`; custody-derived recipient, no `to` param. |
| CH-42 Defender spend-rate ledger not policy-scoped | CLOSED by code | `_requirePolicyPaymasterOrAdmin` reverts `NotBoundPolicy` unless the named policy IS the defender's immutable `policyId`, on all three writes (`recordSpend`/`recordAttempt`/`recordFailure`). |
| CH-43 Pre-binding pointer choice unaudited, post-freeze permanent | CLOSED (per-policy-unit path); residual on singleton path | `_requireHasCode` on all four pre-binding setters; `VerifyWiringLib.verify` enforced in `DeployPerPolicyUnit.deployUnit` after step-5 (`:327`) and step-8 (`:430`), before funding. Residual: singleton path (`DeployGasPass`/`ConfigureGasPass`) does NOT call `VerifyWiring` — setter checks still cover it. |
| CH-44 Change 8 freeze leaves five setters unfrozen | CLOSED by code | All five setters call `_requirePointersNotFrozen()`. Residual: the direction split trusts the stream controller's `isStreamCancelled` answer (inside CH-43's compromised-pointer domain). |
| CH-45 Deleted `controllerRemoved` test leaves postOp guard untested | CLOSED | Direct `debitStream` harness tests exist (5 tests). |
| CH-46 Validation-gas inflation via unbounded external calls | **CLOSED** | CH-49 fix verified: `_boundStreamId` now stipended (`VALIDATION_STREAM_CALL_GAS`, Paymaster `:3244`). Full hot-path sweep in §3.2: every validation external call is stipended. Burning-pointer absolute floor is NOT claimed (see §3.5 item 1). |
| CH-47 Library link-time integrity | CLOSED-BY-ASSUMPTION (deploy procedure) | Constructor probe + deploy-time normalized-codehash verification + SDK check. Assumption: layers (b)/(c) are script-enforced, not on-chain; the probe does not catch a targeted malicious library that implements `expectedDepositValue` correctly while no-opping `checkSpending`. Not re-verified by recomputation (as in Closer 13/14). |
| CH-48 PostOp gas inflation via uncapped external calls | CLOSED (stands) | 13 `POSTOP_*_CALL_GAS` stipends, verified by count in the Lib; no stipend constant changed since 8.5.13 (zero `.sol` diff 9bc8e97..110c7b9). Residuals stand: burning-defender headroom 877 gas (thin); all-pointers aggregate ~696,990 over the floor (unreachable in practice — stream fail-closed reverts first). |
| CH-49 Validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` | **CLOSED** | One-line stipend verified in the code (Paymaster `:3244`); fresh delta measurement in §5.2: 550k extra burn moves validation by 9 gas (bound 5,000). |
| CH-50 DRAFT-phase cap zeroing reaches the CH-10 end state | **CLOSED** | Four legs verified in code + all 8 S2 tests pass in my run — §3.4. |
| CH-51 Window policies broken as shipped | **CLOSED** | 6 registry getters slimmed (Registry `:824/:841/:858/:871/:887/:1180` — verified by code read; five read one policy slot, `getRemainingWindowTx` reads two, `maxTxPerWindow` + `windowSeconds`, as Closer 14 corrected); stipends unchanged (196k/30k); real-EP tests pass in my run; clean M2 re-measured exactly (§5.2). |
| N1–N15 | Unchanged | N1=CH-37 CLOSED; N2=CH-38 CLOSED-BY-ASSUMPTION; N3=CH-17 OPEN; N4 CLOSED-BY-ASSUMPTION (per-unit topology; spender leg closed by CH-36); N5=CH-34 CLOSED; N6=CH-30 OPEN by design; N7=CH-28 CLOSED; N8 PARTIAL (divergence consequence CLOSED, swallow mechanism CH-14/CH-15 OPEN); N9=CH-39 ACK; N10=CH-41 CLOSED; N11=CH-40 ACK, bounded; N12=CH-8 ACK; N13=CH-12 CLOSED-BY-ASSUMPTION; N14 EXCL by class; N15=CH-12/B-FUND CLOSED-BY-ASSUMPTION. |

### 3.4 The 8.5.15 fixes, verified in the shipped code (zero `.sol` diff since Closer 14)

The contract code at HEAD is identical to Closer 14's audited commit, so the fixes
below are re-verified present, not re-derived from a new diff:

- **CH-49:** `_boundStreamId`'s `try streamController.isStreamCancelled(...)`
  carries `{gas: VALIDATION_STREAM_CALL_GAS}` (Paymaster `:3244`). No other
  validation call site lacks a stipend (§3.2 sweep).
- **CH-50, leg (a):** `Registry.updatePolicy` DRAFT `maxSpendPerTx` check
  (Registry `:656`): DRAFT + nonzero→zero requires `_requirePaymasterDepositZero`
  (live `getDeposit()` via try/catch, reverts `CapRemovedWhileFunded` if nonzero
  or unreadable — fail-closed). Other caps keep the DRAFT exemption, as designed.
- **CH-50, leg (b):** `Lib.depositToEntryPoint` unconditional zero-cap
  bound-policy reject (Lib `:629-630`,
  `FundingGateRejected(id, "maxSpendPerTx-zero")`). Bootstrap funding (no policy
  bound) is unaffected.
- **CH-50, leg (c):** `Lib.rebaselinePrechecks` same reject (Lib `:793-794`).
- **CH-50, funding-gate half (pre-existing, confirmed):** `_derive` rejects
  zero-cap at funding time (Lib `:1635`, reason `"maxSpendPerTx-zero"`), reached
  by `fundPolicy` via `_requireFundingGate`; binding rejects it
  (`Lib.setPolicyAllowed`, `:1420`, `ZeroMaxSpendPerTx`). All four routes to a
  funded zero-cap policy are closed. The exact 0.307-ether reproduction now
  reverts (test `test_8515_CH50_sliverEndToEndNowReverts` passes in my run).
- **CH-51:** six registry getters slimmed from full-struct copies to single-slot
  reads (verified by code read at `:824/:841/:858/:871/:887/:1180`; see the
  two-slot note on `getRemainingWindowTx` in §3.3). No stipend constant changed
  (196k/30k stand); the window first-op gap is closed by the shared-transaction
  warming argument + the real-EP tests, not by a stipend raise (the 220k/50k
  raise was measured and rejected at 691,027 > 650k floor — recorded in the Lib
  comment). Clean validation measured 284,416 (window) / 278,846 (plain) by me
  (§5.2), exact.

### 3.5 Near-misses examined and rejected (why these are NOT CH-52)

1. **Burning-stream validation M2 = 388,029 > 300k floor (fresh measurement).**
   On a window unit with a gas-burning stream controller, validation M2 measures
   388,029 (150k burn) and 388,038 (700k burn) — delta **9 gas** for 550k extra
   burn (my standalone run, §5.2). The absolute figure exceeds the 300k floor
   because each stipended stream read site saturates its full 50k stipend under
   burn (clean 284,416 + ~104k saturated stipends ≈ 388k). This is NOT a new
   channel: (i) the CH-49 claim was always the DELTA (bounded by stipends), and
   the delta holds (9 ≤ 5,000); the absolute floor claim (VAL-FLOOR, C) is
   stated for honest pointers (clean M2 284,416, exact); no claim of an absolute
   floor under burning pointers exists to be refuted. (ii) The burning pointer
   is owner-deployed pre-binding (CH-43 domain) — a burning stream controller
   can only DoS its own policy's validation, and an over-floor validation fails
   closed (op rejected, no theft). (iii) It is the already-recorded CH-46/CH-48
   residual (all-pointers aggregate over the floor, stream fail-closed reverts
   first). S1's own test comment states the same ("no <300k assertion on the
   BURNING measurement itself… the CH-49 claim is the DELTA"). Recorded here so
   Closer 16 / the coordinator need not rediscover the number.
2. **S1's `test_8517_CH50_zeroCapSliverOpBlockedAtCheck10c_03gwei` failing in my
   full run (stale-compile artifact).** The compiled version expected
   `InsufficientAttributableFloat(351,000×0.3 gwei, 0)` but got
   `UnaccountedSurplus(-2e15, 1e15)`. The op IS blocked (fail-closed) — just by
   the surplus check, which fires first because the test's 0.0005-ether direct
   deposit makes `SHORT_obs` negative beyond δ (F-S1-1 brick territory). The
   current on-disk file passes 14/14 standalone (§5.1), so this is a
   test-expectation artifact of a mid-edit compile, not a CH-50 re-open: the
   other CH-50 tests (prefunded zeroing, unfunded-zeroing-then-legacy-fund,
   rebaseline, sliver end-to-end) all pass, and the zero-cap op is blocked at
   every parameter point measured.
3. **Unstipended reads on advisory/off-hot paths** (`isLive()`'s `balanceOf`;
   `reservedTotalForBoundPolicy` view's `reservedByPolicy`;
   `Lib.evaluateSponsorship`'s `isPaused`/`getPolicy`/`spendRateWindow`;
   `Lib._defenderHalted`'s `isPaused`/`isCircuitBreakerTripped`;
   `Lib._derive`/`_defenderCapAndThreshold`/`_defenderParams`/
   `_boundLivePolicy`/`_requireDefenderParamsNotRemoved` reads): none is
   reachable from `validatePaymasterUserOp` or `postOp` (enclosing function
   established mechanically for each — §3.2); all fail closed. Not a CH-46-family
   instance. Recorded here so the next closer need not rediscover them.
4. **`renounceOwnership` live on paymaster/stream/reservation** (OZ
   `Ownable.sol:76`, verified in `lib/`; `Ownable2Step` does not override it):
   owner-only; calling it bricks the admin functions (ownerless unit —
   sponsorship itself continues until the deposit drains, since validation/postOp
   are EntryPoint-gated, not owner-gated). Same class as CH-9/CH-23
   (owner-held powers); no new attacker capability. CH-9 note, not a new channel.
5. **Library external functions directly callable:** a direct call runs in the
   library's context with the caller's value/sender; it cannot move paymaster
   funds, write paymaster storage, or pass `settle`'s paymaster gate (the
   library address is neither the registry-bound nor the stored paymaster).
   `depositToEntryPoint` called directly can only donate the caller's own value
   to the named paymaster's EntryPoint deposit. CH-47 domain; inert.
6. **DRAFT-zeroing of caps other than `maxSpendPerTx`:** other caps keep the
   DRAFT exemption by design. No analogue of CH-50 exists for them: creation
   with those caps at 0 is already legal (they are legitimate DISABLED/unlimited
   by design), and no binding-time gate or proof (D-13 ranges only over
   `maxSpendPerTx`) is bypassed by zeroing them while DRAFT. The 8.5.15 S2 test
   `test_8515_CH50_otherCapDraftZeroingStillExempt` pins this (passes in my run).
7. **`releaseExpired` permissionless:** frees only reservations past `expiresAt`
   (reverts before expiry); an unexpired reservation is freed only via
   reserver-or-owner `release()`. CH-17 family, no new channel.
8. **`reserve()` self-reserve:** `onlyReserverOrSelf(user)` — a user may reserve
   for themselves, but only against their own quota, with stream-ownership,
   max-spend, budget/daily, and live-count checks. No cross-user effect.
9. **`settle()` two-leg gate (registry paymaster OR stored paymaster):** the
   shared-deployment residual is CH-27 as already recorded; per-policy topology
   makes the stored leg coincide with the registry leg. No new leg.
10. **R-23 fee divergence (§6):** refines the economics of the already-OPEN R-23
    channel; adds no entry point or value path. Not a new channel.
11. **Public state-variable getters** (paymaster `registry`/`defender`/
    `streamController`/`reservation`/`guardian`/`feeCeiling`/…, registry
    `paymasterPolicy`/`currentDay`/`currentHour`/`entitlementToken`, NFT
    `tokenExpiry`/`tokenPaused`, etc.): all read-only. They widen the callable
    surface (counted in §3.1) but move no value and change no authorization.
    Not channels.
12. **Compiler warnings** in `forge build` (shadowing `reservedByPolicy` in
    `SponsorshipReservation.sol:897`, parameter shadowing in
    `SelfDefendingController.sol:331`, plus `block.timestamp` lint warnings in
    tests): pre-existing style/lint notes, no behaviour change. Not channels.
13. **`getDeposit()` / `getDepositInfo()` unstipended EntryPoint reads:**
    public views; `getDeposit()` is called only from owner/view paths
    (`_requirePointersNotFrozen`, owner funding fns, rebaseline) and from
    `postOp`'s post-settlement *event emission* (`:3050`, via
    `expectedDeposit()` — a pure ledger read, no external call). Never from
    validation. Not channels.

## 4. (b) Proof ledger recount — fresh script, exact reproduction

### 4.1 Method

My own script `recount8517.py` (saved to `/tmp/s3_8517/`, written from scratch
for this closer):

1. Parses ONLY `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 (the authoritative
   base), expanding grouped ID cells (`S-1, S-2, S-4, S-5, S-6`; `W-1…W-5, W-11,
   W-12`; `FZ-1, FZ-7`; `U-7i, U-7j`; `N-B29-1, N-B29-2`; `B-2″`) and ranges,
   taking the leading status token per row (status in column 2 for §§4.1–4.3,
   column 3 for §4.4's CHG/C.2 tables). Channels are never folded in;
   restatements are new rows.
2. Applies the deltas, each verified by reading the cited phase file itself:
   8.5.10 (`PHASE_8_5_10_PROOF_LEDGER_UPDATE.md` — CHG-13 C→P, the only move);
   8.5.11 (no letter move; headline 160 P58/C49/NP14/R17/S13/D9 in its file);
   8.5.12 (`PHASE_8_5_12_PROOF_LEDGER.md` — +6 C12 rows, all P, headline 166
   P64/C49/NP14/R17/S13/D9); 8.5.13 (`PHASE_8_5_13_PROOF_LEDGER_UPDATE.md` —
   N-CFG-3 NP→C; C12-01…C12-06 P→D; headline 166 P58/C50/NP13/R17/S13/D15);
   Closer 13 (`PHASE_8_5_14_PROOF_LEDGER.md` — N-CFG-3 C→NP; D-13 P→C;
   C12-05 D→P; +3 C14 rows, all P; headline 169 P61/C50/NP14/R17/S13/D14);
   8.5.15 (`PHASE_8_5_15_PROOF_LEDGER_UPDATE.md` — C12-05, C14-01, C14-02,
   C14-03 P→D; headline 169 P57/C50/NP14/R17/S13/D18).
3. The script asserts at every step (id present, old status as expected, no
   duplicate id on add). It does NOT read `scripts/recount_ledger.py` or any
   prior recount script or `/tmp` file from a prior closer.

One parser defect was found and fixed during my own run (in my script, not in
the ledger): the status cell `**P, flagged OPEN**` (F-S1-1, §4.4 C.2) was
rejected until the trailing comma was stripped. After the fix the base
reproduces exactly; the fix is documented here so the coordinator can see the
script was debugged against the file, not fitted to the headline — the
intermediate headlines then reproduced without further adjustment. (Closer 14's
script hit two different parser defects — digit-less rows and the §4.4 status
column — on the same file; mine hit a third, which is independent evidence the
scripts were written separately.)

### 4.2 Result

```
§4.1: 89 ids  P29 / C36 / NP9  / R11 / S4
§4.2: 34 ids  P7  / C5  / NP2  / R6  / S6 / D8
§4.3: 7  ids  P4  / C2  / NP1
§4.4: 30 ids  P17 / C7  / NP2  / S3 / D1
BASE 8.5.9: 160 ids  P57 / C50 / NP14 / R17 / S13 / D9
8.5.10 CHG-13 C->P:        160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.11 (no letter move):   160 ids  P58 / C49 / NP14 / R17 / S13 / D9
8.5.12 +6 C12 rows P:      166 ids  P64 / C49 / NP14 / R17 / S13 / D9
8.5.13 merged:             166 ids  P58 / C50 / NP13 / R17 / S13 / D15
Closer 13 moves +3 C14:    169 ids  P61 / C50 / NP14 / R17 / S13 / D14
8.5.15 4x P->D:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
FINAL HEADLINE:            169 ids  P57 / C50 / NP14 / R17 / S13 / D18
CLAIMED:                   169 ids  P57 / C50 / NP14 / R17 / S13 / D18
```

**Reconciliation: EXACT match on every figure.** Total 169; split P57/C50/NP14/
R17/S13/D18 (sums to 169 ✓). No duplicate ids (parser asserts, including
cross-section), no missing id (every section subtotal reproduces: 89/34/7/30),
no status mismatch (every delta step asserted the expected old status and
reproduced the phase's own stated intermediate headline). Spot checks: D-13 C,
N-CFG-3 NP, F-S1-1 P, F-858-1 D, B2-9r NP, CHG-13 P, C12-05 D, C14-01/02/03 D,
N-U7-5 S, N-U7-6 S, CHG-7 C, B2-9 R, B-2″ S — all as claimed. The retired 8.5.5
headline (39+36+9+7+8=99≠89) is not quoted anywhere in this report.

### 4.3 What was NOT re-derived in this closer

- **D-13 (C) and N-CFG-3 (NP):** carried unchanged from the 8.5.15 adjudication.
  The 8.5.15 S3 already re-derived both on fixed code and kept them (D-13: the
  degraded δ/2 bound is unproven — tail residue `e` (P13-03) unproven; N-CFG-3:
  governing precondition P13-01 as stated still false, restated P13-01' missing).
  The CH-50 closure changes the P-FLOAT-1 premise, but the residue-e ground for
  keeping D-13 at C is independent of it, and re-deriving it is out of this
  closer's scope (enumeration + recount). I record no opinion here beyond
  "carried, verified consistent with the recount".
- **F-S1-1 (P, flagged ACCEPTED (a)):** carried; see §7 for the (narrow)
  no-new-channel check only.
- **B2-9r (NP → P, this closer's verdict):** the letter move is the coordinator's
  to record (§1); my recount verifies the pre-move headline exactly.

## 5. (c) Forge + SDK re-runs and contract sizes (my measurements)

### 5.1 Forge full suite

Command: `export PATH="$HOME/.foundry/bin:$PATH"; cd ~/workspace/pharos-gaspass && forge test`
(log: `/tmp/s3_8517_forge.log`; started 2026-12-08 ~11:57 UTC).

```
Ran 62 test suites in 633.23s (1025.26s CPU time): 828 tests passed, 2 failed, 2 skipped (832 total tests)
```

The 2 failures are BOTH in sibling Sergeant 1's untracked file
(`tests/regression/Phase8517Sergeant1.t.sol:Phase8517Sergeant1Test`, 8 passed /
2 failed):
`test_8517_CH50_zeroCapSliverOpBlockedAtCheck10c_03gwei` and
`test_8517_ch49_burnDelta_windowUnit`. **Stale-compile artifact, not a
committed-tree failure — evidence:** (i) the file was saved at 11:57:08 UTC,
seconds after my run started compiling; (ii) the CH-49 failure message
("window M2 with burning stream must fit 300k: 388029 >= 300000") does not
exist anywhere in the on-disk file (grep over `tests/` finds only the
`<300k` assertions in the two clean-M2 tests, which pass); the on-disk CH-49
test contains only the delta assertion plus an explicit note that there is
"no <300k assertion on the BURNING measurement itself". (iii) Re-running the
current on-disk file standalone passes 14/14 (below). The committed tree
itself is untouched by either failure.

**Committed-tree reconciliation (subtraction, exact):** my run 828 passed /
2 failed / 2 skipped (832 total) minus S1's file (12 passed / 2 failed, 14
total) = **816 passed / 0 failed / 2 skipped (818 total), 59 suites — EXACT
match** with the claimed 816/0/2. (Sanity: 818 + 14 = 832 ✓; suite-result sums
give 828 passed / 2 failed, matching the final summary. The raw `[PASS]`-line
grep counts 842 because invariant tests print one `[PASS]` line per invariant
(14 lines for 2 counted tests, +12) and two realEP test names run in two
suites (+2) — the suite-result sums, not the line grep, are authoritative.)
The 2 skipped tests are the live-gate skips in `NetworkSafetyGateRpc.t.sol`:
`test_liveFullGatePassesAgainstAtlantic` and
`test_livePaymasterWithoutCodeRejected`
(`[SKIP: Set GASPASS_LIVE_GATE_TEST=1 to run the live gate test.]`) — live tests
are prohibited in this phase; the skips are correct, not failures. No `[FAIL]`
lines anywhere in the log except the two S1 lines (each printed twice: once in
its suite, once in the final "Failing tests" summary).

**Standalone re-run, S1's current on-disk file** (read-only execution;
`forge test --match-path tests/regression/Phase8517Sergeant1.t.sol`,
log `/tmp/s3_8517_s1_rerun.log`):
```
Ran 3 test suites in 94.29ms: 14 tests passed, 0 failed, 0 skipped (14 total tests)
```
Both previously-failing tests pass on the current file, confirming the
stale-compile diagnosis. (S2's file, `Phase8517Sergeant2.t.sol`, was created
12:05 UTC, after my full run started, so it is not in my full-run counts at
all; standalone re-run of its current version: 2 suites, **11/11 pass**,
log `/tmp/s3_8517_s2_rerun.log` — supplementary, not part of the headline.)

### 5.2 8.5.15 regression tests + my fresh M2 measurements (in my runs)

All 8.5.15 regression tests pass in my full run (spot grep of my log, all
`[PASS]`, 0 `[FAIL]` among `test_8515_*`):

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

**My fresh M2 measurements** (standalone, `-vv`, log `/tmp/s3_8517_m2.log`):

| Measurement | Mine | Claimed | Verdict |
|---|---|---|---|
| Clean window validate M2 | **284,416** | 284,416 | ✓ EXACT |
| Clean plain validate M2 | **278,846** | 278,846 | ✓ EXACT |
| Burning-stream window M2 (150k burn) | **388,029** | — (no prior claim) | new measurement |
| Burning-stream window M2 (700k burn) | **388,038** | — (no prior claim) | new measurement |
| CH-49 burn delta (550k extra burn) | **9 gas** | ≤ 5,000 bound | ✓ holds |

### 5.3 SDK vitest

Command: `cd ~/workspace/pharos-gaspass/sdk && npx vitest run`
(log: `/tmp/s3_8517_sdk.log`).

```
Test Files  11 passed (11)
     Tests  142 passed (142)
  Start at  12:11:42
  Duration  35.69s (transform 2.48s, setup 0ms, collect 4.30s, tests 24.86s, environment 0ms, prepare 300ms)
```

**EXACT match** with the claimed 142/142, 11 files. Exit 0.

### 5.4 Contract sizes

Command: `forge build --sizes` (exit 0; log `/tmp/s3_8517_sizes.log`).
Method: runtime code size from the sizes table (first size column). EIP-170 limit
24,576 B.

| Contract | Runtime size (mine) | Claimed | Verdict |
|---|---|---|---|
| GasPassPaymaster | **24,562 B** (margin **14 B**) | 24,562 B (14 B) | ✓ EXACT |
| GasPassPaymasterLib | **20,846 B** | 20,846 B | ✓ EXACT |
| GasPassRegistry | **16,937 B** | 16,937 B | ✓ EXACT |
| GasPassNFT | 7,716 B | 7,716 B | ✓ match |
| GasStreamController | 5,694 B | 5,694 B | ✓ match |
| SelfDefendingController | 10,893 B | 10,893 B (Closer 14) | ✓ match |
| SponsorshipReservation | 11,154 B | 11,154 B | ✓ match |
| TrustRegistry | 6,253 B | 6,253 B | ✓ match |

**The 14-byte paymaster margin is the thinnest recorded margin in the project
(66 B at 8.5.9 → 19 B at 8.5.13 → 14 B now).** Any future paymaster addition
re-opens F-858-1; the size regression test (`Phase859SizeLimit.t.sol`, passing
in my run) is the guard. Atlantic enforcement of EIP-170 remains UNVERIFIED
(no deployment in this phase).

## 6. (d) R-23 pause-drain — OPEN; bounded-residual framing judged (carried, re-measured)

### 6.1 Status on shipped code: OPEN (Critical), no on-chain fix

Confirmed by the zero `.sol` diff since Closer 14 plus my re-run below:
`cancelStream` is still owner-only and terminal; `postOp` still reverts
(`StreamDebitFailed`) when the context-pinned stream was cancelled between
validation and inclusion, with no fallback to the base ledger; the EntryPoint
still charges the victim op (`actualGasCost`) and the charge is recorded in
NEITHER ledger (`settledSpent` does not move; `SHORT_obs` rises by exactly the
charge).

### 6.2 Fresh re-measurement (my run)

Command: `forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv`
(file `tests/regression/Phase859Sergeant2.t.sol`, real EntryPoint, bundle
[cancel-stream op, victim op], both at 1 gwei; log `/tmp/s3_8517_r23.log`).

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
| 8.5.16 (Closer 14) | 382,607 | 522,413 | −139,806 |
| **8.5.17 S3 (this audit)** | **382,607** | **522,413** | **−139,806** |

Identical to Closer 14 to the gwei (the CH-51 getter slimming's ~16k gas saving
is already reflected in both). The test's assertions all hold on the current
tree (deposit delta equals the charge; no `SpendSettled`; exactly one
`PostOpRevertReason`; `settled` false; `settledSpent` unmoved; `SHORT_obs`
rises by exactly the charge; beneficiary receives both ops' charges).

### 6.3 Judgment (unchanged from Closer 14, re-measured, not re-litigated)

1. **Sound (measured, seven times now): at equal fees the operator loses
   ~139.8k gwei per griefed op.**
2. **NOT sound as an unconditional bound: "griefing loses money" rests on the
   equal-fees assumption, and fee divergence is realistic.** The absolute net
   flips sign when `fee_op / price_tx > txGas / victimGas ≈ 522,413 / 382,607
   ≈ 1.37` — a 37% fee gap suffices.
3. **Sound (structural): the per-episode drain is bounded by H_halt.** Every
   griefed op raises `SHORT_obs` by exactly its charge, and the §9b halt trips
   validation once `SHORT_obs > H_halt` (0.06 ether). Maximum drain per
   halt-episode ≈ `H_halt` + one op charge. This bound does NOT depend on fees.
4. **Qualifier — repeatability:** the per-episode bound does not cap cumulative
   loss across episodes. After the halt trips, the owner rebaselines (adopting
   the shortfall into `E_p`) and sponsorship resumes, so the episode can repeat.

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
`run()` is `external view` (verified `:157`) and calls only view functions
(`expectedDeposit`, `getDeposit`, `shortObserved`, `FUNDING_DELTA`,
`FUNDING_HALT_BOUND`, `boundPolicyId`, `paused`); it moves no value and writes
no state. The redeploy recovery is a procedure document, not code. **No new
channel arises from the acceptance/monitoring code.** The brick condition itself
is unchanged (`receive()` + direct `depositTo` above δ still bricks the
paymaster for that policy; the finding stays PROVEN, flagged ACCEPTED (a) as a
default under "Sob pass kor", not an explicit (a)-over-(b) owner choice).
F-S1-1 was not re-audited in depth.

## 8. Corrections recorded in this closer (no letter moves except B2-9r, §1)

1. **Paymaster entry-point count: 37, not 36** (Closer 14 header slip; its own
   list enumerates 37). No channel impact.
2. **TrustRegistry entry-point count: 15, not 13** (Closer 14 header slip; its
   own list enumerates 15). No channel impact.
3. **Registry callable surface: 37 functions + 4 public-var getters = 41, but
   `tokenExpiry` is NOT a registry entry point** (it is the NFT's getter;
   the registry only calls it on the token). Closer 14's count of 41 coincides
   but its composition wrongly included `tokenExpiry`. No channel impact.
4. **Per-policy topology wording: the registry and NFT are SHARED, not
   per-unit.** `deployUnit` deploys one unit for one policy against the shared
   registry + NFT; per-unit fresh are the defender, stream controller,
   paymaster, and reservation (script docstring `:22-66`, verified). Not a
   channel — the shared registry is the documented architecture; its
   consequences are CH-20/CH-32/CH-42/CH-38, all already recorded.
5. **My enumeration script's `.call{` regex searched for a double brace and
   reported 0 low-level calls; direct grep finds exactly one** (Paymaster
   `:1897`, `withdrawNative`, owner-only, custody-only). Corrected in §3.1;
   no channel impact.
6. **Burning-stream validation M2 measured: 388,029 / 388,038, delta 9 gas**
   (§3.5 item 1, §5.2). New measurement, not a new channel: the CH-49 delta
   bound holds; the absolute floor was never claimed under burning pointers.

## 9. Remaining risks (S3 scope, for the coordinator)

| Item | Severity | Note |
|---|---|---|
| R-23 pause-drain | Critical, OPEN | §6: per-episode bound sound (H_halt); absolute "loses money" fee-conditional; repeatable across rebaselines. |
| B2-9r | **PROVEN (this closer, pending coordinator recording)** | Count 2 of 2 clean. Letter move NP→P for the coordinator to record; prospective headline P58/C50/NP13/R17/S13/D18. |
| Paymaster size margin 14 B | High (fragility) | Any paymaster addition re-opens F-858-1; size test is the guard; Atlantic EIP-170 enforcement unverified. |
| D-13 (C) / N-CFG-3 (NP) | Open | Carried, not re-derived here (§4.3). Residue `e` (P13-03) still unproven; restated P13-01' still missing. |
| CH-48 residual: burning-defender headroom 877 gas | Low–Medium | Unchanged; 700k floor remains optional defense-in-depth. |
| CH-38 residual: defender↔policy 1:1 procedure-only (read side unbound) | Low | Requires deliberate mis-wiring against procedure. |
| CH-43 residual: singleton deploy path unattested | Medium | `DeployGasPass`/`ConfigureGasPass` do not call `VerifyWiring`; setter checks still cover it. |
| CH-27 residual: one reservation can serve two units | Low | Procedure-only fix (per-unit reservations). |
| Burning-stream validation M2 388,029 > 300k | Low (liveness only, owner-deployed pointer) | §3.5 item 1: delta-bounded (9 gas), fail-closed; absolute floor never claimed under burning pointers. |

## Appendix — commands run (exact)

- `git rev-parse HEAD` → `110c7b9ad1e5e45f88c64f124afb2682085aca17`;
  `git status --short` → only the two untracked sibling files;
  `git diff --stat 9bc8e97..110c7b9` → 7 `.md` files, 0 `.sol` files.
- `python3 /tmp/s3_8517/enumerate2.py` → 180 implementation external/public
  functions; raw output `/tmp/s3_8517/enumeration2_raw.txt`.
- `python3 /tmp/s3_8517/recount8517.py` → exit 0, all assertions pass; trace in §4.2.
- `forge test` → `Ran 62 test suites in 633.23s: 828 passed, 2 failed, 2 skipped
  (832 total)`; log `/tmp/s3_8517_forge.log`.
- `forge test --match-path tests/regression/Phase8517Sergeant1.t.sol` →
  `Ran 3 test suites: 14 passed, 0 failed, 0 skipped`.
- `forge test --match-path tests/regression/Phase8517Sergeant2.t.sol` →
  `Ran 2 test suites: 11 passed, 0 failed, 0 skipped` (supplementary).
- `forge test --match-test test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney -vv`
  → `[PASS]`, victim 382,607 / tx 522,413 / net −139,806 gwei.
- `forge test --match-test "test_8517_ch49_burnDelta_windowUnit|test_8517_window_validateM2|test_8517_plain_validateM2" -vv`
  → 3 passed; M2 388,029 / 388,038 / 284,416 / 278,846.
- `forge build --sizes` → exit 0; paymaster 24,562 B (14 B margin).
- `cd sdk && npx vitest run` → `Test Files 11 passed (11) / Tests 142 passed (142)`, exit 0.
