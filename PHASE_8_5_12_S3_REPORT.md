# Phase 8.5.12 — Sergeant 3: B2-9r + Full Channel Enumeration (Closer 12)

**Role:** Sergeant 3, Closer 12 fresh independent adversarial re-audit.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or existing document
was modified. Local only. $0 spent. No deployment, transactions, PHRS,
Mainnet, private keys, or paid services.
**Audited commit:** `92c461208b20183b610fa5bdaaa4b878c9e789b5` (Phase 8.5.11).
Working tree was clean at start except two untracked peer reports
(`PHASE_8_5_12_S1_REPORT.md`, `PHASE_8_5_12_S2_REPORT.md`, written by the
parallel Closer 12 sergeants while this audit ran). **I did not read them**,
to preserve the independence of this enumeration. `forge test` only
regenerates gitignored build artifacts; the tree is unchanged by this audit
apart from this report.
**Toolchain:** Foundry 1.10.1 (commit `7c15a1dd`), solc 0.8.24, optimizer 200,
Cancun. `/tmp` harnesses from prior phases were NOT relied upon (the
runtime restarted mid-audit and wiped `/tmp` state); every verification
below is from the repo's own shipped source and its own test suite.

## Verdict summary (S3 scope: B2-9r + channel enumeration)

- **B2-9r (channel-inventory completeness): NOT PROVEN — again.** This
  re-enumeration found **one new channel (CH-48, postOp gas inflation via
  uncapped external calls)** that appears in none of CH-1–CH-47, and
  downgraded two 8.5.10 closure claims (CH-43 PARTIAL, CH-10
  MISCLASSIFIED-as-fixed). The pattern of the last four phases repeats:
  every fresh enumeration finds something the previous one missed.
- **8.5.10 fix claims, verified against code (not reports):**
  CH-42 CLOSED by code; CH-44 CLOSED by code; CH-45 CLOSED (direct test);
  CHG-13 CLOSED (test in repo suite); CH-29 DRAFT hole CLOSED by the latch
  (with two documented accepted residuals); CH-34 first set CLOSED
  (with a deliberate no-recovery residual); CH-46 CLOSED for the
  validation path; CH-47 CLOSED-BY-ASSUMPTION (deploy-script/SDK pin, not
  on-chain); **CH-43 PARTIAL** (constructor checks + funding guard ship,
  but the funded-unbound re-point window stays open on-chain and the
  `VerifyWiring` attestation is invoked by no deploy script and mentioned
  nowhere in the runbook); **CH-10 NOT fixed** (the 8.5.10 "CH-10 re-gating"
  claim re-gates *defender* params, not the policy's own `maxSpendPerTx`;
  a pre-funded unit can still bind a zero-cap policy ungated).
- **Tests re-run by me:** targeted 8.5.10 suites 45/45 pass; full Foundry
  suite **769 passed / 0 failed / 2 skipped (771 total), 49 suites,
  exit 0** — matches the claimed numbers exactly; SDK vitest **142/142**.
  Contract sizes re-measured: paymaster 24,490 B (86 B margin), library
  20,467 B.
- **Closer 12 cannot pass on S3's evidence alone:** B2-9r is NOT PROVEN,
  CH-48 is OPEN, CH-43 is PARTIAL, CH-10's residual is OPEN, and F-S1-1
  (CH-12) rests on a *default* taken under a general directive, not an
  explicit owner choice of option (a). A PASS here does not authorise
  deployment or submission.

---

## 1. Method

1. Enumerated every `external`/`public` function with a body in all 8
   shipped contracts (`contracts/*.sol`, 9,942 lines) plus the entry-point
   interface, by grep + hand review of each function's access control and
   state effect. Value-movement primitives re-grepped: exactly **one** raw
   value call in the repo (`GasPassPaymaster.withdrawNative`, `.call{value:}`
   to a custody-derived recipient); **no** `delegatecall` keyword, **no**
   `selfdestruct`, **no** `create`/`create2`, **no** `assembly` in
   contracts except the single hand-written `STATICCALL` probe in
   `_linkedStreamCancelled` (`GasPassPaymaster.sol:1558-1566`); **no**
   `fallback()`; exactly **one** `receive()` (`GasPassPaymaster.sol:1325`).
2. Read `PHASE_8_5_6_CHANNEL_INVENTORY.md`, `GATE_D_REENUMERATION.md`, and
   `PHASE_8_5_10_FIX_REPORT.md` as **claim lists only**, then verified
   every 8.5.10 fix claim against the cited code lines and the named
   regression tests (all re-run, §5).
3. Hunted for CH-48+ in: files added in 8.5.10/8.5.11 (detector script,
   `VerifyWiring`/`VerifyLibraryLink` scripts, harness changes), the
   library's new/changed functions, SDK-initiated flows
   (`sdk/examples/local-deploy.ts`, `sdk/src/*`), and any setter or role
   outside the freeze set.
4. A passing falsification test is recorded as **proof of the
   vulnerability**, not proof of safety, wherever it applies (see CH-42
   control test, CH-44 control test, CH-47 wrong-code test in §3).

---

## 2. Independent enumeration — every value-moving / authorization-changing entry point

Built from scratch from the shipped source. Views/pure readers are listed
only where they are the *read side* of a channel. Line numbers are HEAD
`92c4612`.

### 2.1 GasPassPaymaster.sol (3,171 lines)

| Function | Line | Authority | Effect |
|---|---|---|---|
| `receive()` | 1325 | anyone, payable | Native inflow to `B_p`, invisible to every ledger (CH-12/F-S1-1) |
| `setRegistry` | 1332 | onlyOwner, frozen bound+funded | Re-points policy source (CH-28) |
| `setDefender` | 1343 | onlyOwner, frozen | Re-points halt/cap inputs (CH-28) |
| `setStreamController` | 1355 | onlyOwner, frozen | Re-points stream reads (CH-28) |
| `setReservation` | 1370 | onlyOwner, frozen | Re-points settle target (CH-28) |
| `setPolicyAllowed` | 1412 | onlyOwner | 1:1 binding + allowlist; disallow is the one-way emergency cutoff (CHG-13) |
| `setLegacyPaymasterDataAllowed` | 1430 | onlyOwner, frozen (8.5.10) | Re-opens legacy 84-byte validation path (CH-44) |
| `setGuardian` | 1441 | onlyOwner, frozen (8.5.10) | Guardian pause power (CH-44) |
| `setStream` / `clearStream` | 1480 / 1500 | onlyOwner, frozen w/ cancelled-link exception (8.5.10) | Per-(policy,user) stream binding (CH-44) |
| `pause()` / `unpause()` | 1546 / 1555 | owner-or-guardian / owner-only | Per-paymaster halt; asymmetric unpause (CH-30) |
| `setFeeCeiling` | 1573 | onlyOwner, frozen (8.5.10) | Re-sizes next funding/rebaseline gate (CH-44) |
| `fundPolicy` | 1646 | onlyOwner, funding-gated | Gated deposit funding |
| `depositToEntryPoint` | 1693 | onlyOwner | Legacy/ungated-while-unbound funding; `PolicyBindingBroken` guard (8.5.10) |
| `addStake` (payable) | 1764 | onlyOwner, floors enforced | `B_p` → EntryPoint stake |
| `unlockStake` | 1776 | onlyOwner | Begins unstake delay |
| `withdrawStake` | 1795 | onlyOwner, `nonReentrant`, custody-derived recipient, no `to` param | Whole-stake withdrawal (CH-41 closed) |
| `withdrawNative` | 1813 | onlyOwner, `nonReentrant`, custody-derived recipient | Only raw value call in repo (CH-12) |
| `withdrawFromEntryPoint` | 1733 | onlyOwner, `nonReentrant`, custody-derived, float-gated | Deposit withdrawal |
| `rebaselineDeposit` | 2002 | onlyOwner, requires paused | Re-anchors `E_p` to live `D` (U-7 §7; two-sided check, latch-gated) |
| `validatePaymasterUserOp` | 2178 | EntryPoint only (`CallerNotEntryPoint`, :2230) | All 11 validation checks |
| `postOp` | 2837 | EntryPoint only (`CallerNotEntryPoint`, :2842), `nonReentrant` | Settlement, recording, stream debit |
| `custodyRecipient()` | 1959 | view | Live sponsor read — the ONLY discretionary-withdrawal recipient |

Constructor (:1270): code-checks `registry_`/`defender_`/`streamController_`
(`PointerHasNoCode`, CH-43); does **not** take a `reservation_` argument
(reservation is wired only via the post-deploy setter, with **no** code
check); does **not** code-check `entryPoint_` (documented rationale:
`DepositInfo` fails closed on a codeless EntryPoint). Library-link probe
(:1308, `expectedDepositValue(100,40,10,5) == 55`, else
`LibraryLinkMismatch`, CH-47).

### 2.2 GasPassRegistry.sol (1,210 lines)

| Function | Line | Authority | Effect |
|---|---|---|---|
| `createPolicy` | 462 | admin | 1:1 paymaster binding enforced on-chain (`PaymasterAlreadyBound`, :495); record never cleared |
| `activatePolicy` | 510 | sponsor-or-admin | DRAFT/PAUSED → ACTIVE; latch-gated (8.5.10, :528) |
| `pausePolicy` / `revokePolicy` | 565 / 577 | sponsor-or-admin | Lifecycle; REVOKED terminal |
| `updatePolicy` | 607 | sponsor-or-admin; sponsor-change admin-only (:~650); loosening requires PAUSED; paymaster change reverts `PaymasterRepointForbidden` (:658); cap-removal-to-zero blocked unless DRAFT | Whole-struct replacement (CH-26) |
| `authorizeUser` / `revokeAuthorization` | 673 / 694 | sponsor-or-admin | Per-(policy,user) admission (CH-33) |
| `rollover` / `rolloverHour` / `rolloverWindow` | 763 / 792 / 776 | **permissionless** | Day/hour/window ledger resets (CH-2/CH-19) |
| `recordSpend` / `recordStreamDailySpend` | 985 / 1024 | paymaster-gated | Shared `_totalSpent` writes (CH-20; no security reader remains) |
| `setEntitlementToken` | 1058 | admin, one-time + ERC-1155 `supportsInterface(0xd9b67a26)` check (8.5.10, :1076-1083) | Global NFT pointer for all token-gated policies (CH-34) |

`checkEntitlementWithExpiry` / `_entitlementStatus` (:907-985): per-policy
`entitlementToken` wins over the global pointer; codeless token fails
closed; `balanceOf`/`tokenExpiry` failures fail closed. **No interface
check is applied to the per-policy token at create/update** — see §3,
CH-34 residual note (no added power: the sponsor choosing it can already
authorize arbitrary users directly).

### 2.3 SelfDefendingController.sol (894 lines)

| Function | Line | Authority | Effect |
|---|---|---|---|
| `recordAttempt` / `recordFailure` / `recordSpend` | 402 / 426 / 568 | policy-paymaster-or-admin, **bound to immutable `policyId`** (`NotBoundPolicy`, :878-879, CH-42) | Spend/attempt/failure ledgers; `_spendPerMinute` keyed by minute bucket only |
| `checkQuota` / `checkGlobalCaps` / `checkRateLimit` | 461 / ~515 / ~540 | view, **takes an arbitrary `policyId` argument — NOT bound to `this.policyId`** | Read side; see CH-38 residual (§3) |
| `markUsed` / `isReplayed` | 529 / 516 | admin or allowlisted paymaster caller | Writes `_usedHashes`; **no on-chain reader** (CH-31, dormant) |
| `pauseAll` / `unpauseAll` | 579 / 589 | guardian-or-admin / admin | System-wide (per-defender) halt |
| `tripCircuitBreaker` / `resetCircuitBreaker` | 603 / 614 | guardian-or-admin / admin | Breaker control |
| `evaluateAndTrip` | 651 | **permissionless** | Trips when spend rate exceeds threshold (CH-30) |
| `setPaymasterCaller` | 716 | admin | Allowlist for `markUsed` |
| `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` / `setMaxAttemptsPerWindow` | 727 / 741 / 755 / 770 | admin, nonzero→0 blocked while ACTIVE/PAUSED (`CapRemovalWhilePolicyLive`) | 0 = disabled semantics; latch `defenderParamsConfigured` set when all three nonzero at once (:733/:747/:761) |
| `paramsRemovedAfterConfiguration()` | 796 | view | Latch read: configured-once AND any of cap/threshold/window now 0 (CH-29) |

Constructor (:309): `registry_` + immutable `policyId_` (zero rejected).
**No `setRegistry`** — registry immutable (CH-29 pointer leg closed in 8.5.9).

### 2.4 GasStreamController.sol (560 lines)

| Function | Line | Authority | Effect |
|---|---|---|---|
| `setSpender` | 227 | onlyOwner | Authorises spenders; harmless since `spendFromStream` additionally requires the policy paymaster (CH-36 closed) |
| `createStream` | 242 | onlyOwner | Creates quota |
| `pauseStream` / `unpauseStream` | 281 / 295 | onlyOwner | Stream availability |
| `cancelStream` | 383 | onlyOwner, terminal | R-1 trigger class (CH-35) |
| `checkpointStream` | 348 | **permissionless** | Materialises accrued quota; bound exactly 0 (CH-11) |
| `spendFromStream` | 492 | `onlyPolicyPaymaster` (:175) + `authorizedSpenders` | Debits stream quota, no UserOp (CH-25 closed) |

`setRegistry` **deleted** (8.5.9, change 17); `registry` immutable with
constructor zero-check. Stream ids are controller-global (`streamCounter`).

### 2.5 SponsorshipReservation.sol (963 lines)

| Function | Line | Authority | Effect |
|---|---|---|---|
| `setReserver` | 444 | onlyOwner | Authorises reserver keys (CH-17) |
| `reserve` | 475 | reserver-only | Commits quota `R_p` |
| `markValidated` | 550 | reserver-only | Marks a reservation validated |
| `release` / `releaseAll` | 563 / 585 | reserver-or-user | Releases reservations |
| `releaseExpired` | 603 | permissionless | Releases expired reservations |
| `markFailed` | 619 | reserver-only | Marks a reservation failed |
| `settle` | 671 | live policy paymaster **or** immutable stored paymaster | Decrements `R_p`; cross-policy settle residual (CH-27) |

`setPaymaster`/`setRegistry`/`setStreamController` **deleted** (8.5.9);
pointers immutable. Per-unit reservations are a **procedure** (runbook
Step 2b, REQUIRED); no on-chain check prevents sharing one reservation
across units.

### 2.6 GasPassNFT.sol (285 lines) — all admin-gated unless noted

`setTokenExpiry` (:113), `setTokenTransferable` (:121), `setBaseURI` (:128),
`pauseToken` (:139), `unpauseToken` (:145) — `DEFAULT_ADMIN_ROLE`.
`mintEntitlement` (:188, MINTER_ROLE, no on-chain per-policy cap),
`burnEntitlement` (:207, holder-or-admin), `gift` (:230, holder →
`_safeTransferFrom`, invokes recipient `onERC1155Received`). **`setTokenPolicy`
is absent** — CH-3 stays deleted (zero matches for `setTokenPolicy` /
`policyOf` in `contracts/`).

### 2.7 TrustRegistry.sol (462 lines) — DORMANT

`setTrustRules` (:219), `setAllowlisted` (:237), `setDenylisted` (:248),
`recordOutcome` (:265), `recordViolation` (:296) + views. **Zero references
in any other contract** (grep confirms); default-off in deployment
(Change 20). CH-24 unchanged.

### 2.8 EntryPoint (canonical v0.7.0, vendored) + deployment scripts

EntryPoint is a constructor argument, unverified on-chain here (CH-5/CH-16/
CH-21 rest on the canonical-build assumption). Deployment scripts:
`DeployGasPass.s.sol` (singleton topology), `DeployPerPolicyUnit.s.sol`
(per-policy units), `GasPassDeployBase.s.sol` (calls `_verifyLibraryLink`,
:190-194), `VerifyLibraryLink.s.sol` (new, 8.5.10), `VerifyWiring.s.sol`
(new, 8.5.10), `DetectBrickedPaymaster.s.sol` (new, 8.5.11 — **view-only**
detector: `detect()` + `classify()`, no state changes, no new on-chain
entry point), `ConfigureGasPass.s.sol`, `FundPaymaster.s.sol`,
`VerifyDeployment.s.sol`, `NetworkSafetyGate.s.sol`.

**Key deployment facts verified in code:** `params.owner` defaults to
`params.admin` (`DeployGasPass.s.sol:206-207`); the deployer's own
`DEFAULT_ADMIN_ROLE` is **NOT renounced** (`:337-342` comment + `_grantAdminRoles`
only *adds* the admin role); `VerifyWiring` is **invoked by no deploy
script** (grep for `VerifyWiring` across `scripts/` returns only the file
itself) and **mentioned nowhere in the runbook** (grep for
`VerifyWiring`/`wiring attestation`/`owner trusted until` in
`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md` returns zero hits).

### 2.9 SDK / dashboard-initiated flows

`sdk/examples/local-deploy.ts`: `verifyLibraryLink` (defined :193, called
after all three paymaster deploys :508/:892/:1054); opt-in
`prelinkCancelledStream` (:376-387, :692 — test-only helper that creates,
links, then cancels a stream before binding, exercising the CH-44
re-link-over-cancelled path). No SDK direct `depositTo` call outside the
generated ABIs (mediated `depositToEntryPoint` only). No new SDK admission
path found. Dashboard (`app/`) typecheck was not re-run by me (out of S3
scope; 8.5.10 reports it clean).

---

## 3. Per-channel verdicts

Status key: **CLOSED** (mechanism verified in shipped code + test) ·
**CLOSED-BY-ASSUMPTION** (closes only under a stated assumption) ·
**PARTIAL** (fix covers part of the channel) · **OPEN** (no closing
mechanism) · **ACK** (acknowledged, bounded, by design) · **EXCL**
(excluded by class) · **DORMANT** · **DELETED** (vacuous) ·
**MISCLASSIFIED** (claim mislabels what was fixed).

### 3.1 CH-1–CH-41 (8.5.6 inventory, re-verified on HEAD `92c4612`)

| # | Channel | Verdict | Evidence |
|---|---|---|---|
| CH-1 | Registry global total (read) | **CLOSED** | No on-chain security reader of `getTotalSpent()` remains: grep across `contracts/` finds only doc comments; the only live readers are SDK inspection (`sdk/src/inspection.ts:560-565,1153-1168`, monitoring only). `checkGlobalCaps` reads per-policy `getPolicySpent(policyId)` (Gate D §5 J26, re-confirmed by grep). |
| CH-2 | Rollover, global day | **ACK** | Unchanged; permissionless `rollover()` etc. |
| CH-3 | NFT re-binding | **DELETED** | `setTokenPolicy`/`policyOf`: zero matches in `contracts/`. Vacuous, unchanged. |
| CH-4 | NFT transfer | **ACK** | Bearer entitlement by design. |
| CH-5 | EntryPoint `msg.sender` keying | **CLOSED** | Unchanged; canonical StakeManager keying. |
| CH-6 | Shared EntryPoint code | **EXCL** | A4, unchanged. |
| CH-7 | Stream `setRegistry` | **CLOSED** | Setter deleted; registry immutable, constructor zero-check (`GasStreamController.sol:88-89,201-202`). |
| CH-8 | One-bundle delay | **ACK** | Rejection + re-bundle; bound unquantified, unchanged. |
| CH-9 | Shared roles | **EXCL** by class, key-collapse still true | `DeployGasPass.s.sol:206-207` defaults owner=admin; deployer role never revoked (:337-342). One address controls the whole unit by default. |
| CH-10 | Gas price / `maxSpendPerTx==0` = unlimited | **OPEN** (residual) — 8.5.10 claim **MISCLASSIFIED** | See §3.3.1. |
| CH-11 | `checkpointStream` | **ACK** | Bound exactly 0, unchanged. |
| CH-12 | Paymaster native store `B_p` / direct-deposit brick (F-S1-1) | **CLOSED-BY-ASSUMPTION** | Brick condition still in code (`receive()` :1325 + `_checkFundingLedger` `UnaccountedSurplus`, :2055-2068). Closure rests entirely on the 8.5.11 acceptance of option (a) — which `docs/F_S1_1_ACCEPTANCE.md:119-127` records as a **default taken under the general directive "Sob pass kor"**, explicitly NOT an owner choice of (a) over (b). The assumption ("owner accepts fail-closed + monitoring + redeploy recovery") is therefore unconfirmed by an explicit decision. |
| CH-13 | Stake lifecycle | **OPEN** (unchanged in substance) | Stake functions unchanged; `withdrawStake` guard gap closed under CH-41. |
| CH-14 | Recording failure (best-effort) | **OPEN** | Every `postOp` recording call still try/catch + event only (`GasPassPaymasterLib.sol:859,933,938,961`). |
| CH-15 | Settle failure in `postOp` | **OPEN** | `settle` revert → event only, `R_p` not decremented (`GasPassPaymasterLib.sol:910`). |
| CH-16 | Low-prefund charge path | **OPEN** | Canonical EntryPoint semantics, unchanged. |
| CH-17 | Shared reserver / relayer | **OPEN** | `setReserver` owner-only; `reserve`/`markValidated`/`markFailed` reserver-gated; one reserver key spans all policies/units sharing the reservation. Fails under S **and** B. |
| CH-18 | NFT channels beyond transfer | **OPEN** | Admin/minter powers unchanged (`GasPassNFT.sol:113-145,188-230`). |
| CH-19 | Rollover epochs (3 fns) | **ACK** | Unchanged. |
| CH-20 | Registry spend-ledger writes | **CLOSED** as security channel; OPEN as monitoring divergence | Writes still land in shared `_totalSpent`, but no security reader remains (CH-1 evidence). A fabricated write now corrupts only monitoring/SDK reads. |
| CH-21 | EntryPoint `_compensate` + nonce | **ACK** | Unchanged. |
| CH-22 | Timelock operations | **OPEN** | No timelock exists in code. `docs/PHASE_8_5_11_D3_D6_ADOPTION.md:170,189-202`: D-5 "ADOPTED (parameters only)" — explicitly "NO TIMELOCK EXISTS, nothing depends on one". The adoption is a parameter record, not an instantiation. |
| CH-23 | Deployer-retained admin | **OPEN** | `_grantAdminRoles` only adds the admin role; deployer's role is NOT renounced (`DeployGasPass.s.sol:337-342`). |
| CH-24 | Dormant TrustRegistry | **DORMANT** | Zero references outside `TrustRegistry.sol`; default-off. |
| CH-25 | Direct `spendFromStream` by non-paymaster | **CLOSED** | `onlyPolicyPaymaster` (`GasStreamController.sol:175,492-495`); registry can never debit. |
| CH-26 | Policy → paymaster re-binding | **CLOSED** | `updatePolicy` reverts `PaymasterRepointForbidden` on any paymaster change (`GasPassRegistry.sol:658`); no other writer of a stored policy's paymaster exists. |
| CH-27 | Reservation pointer re-points | **CLOSED** (transfer half); **OPEN** residual (shared deployment) | Setters deleted; pointers immutable. Residual: one reservation can still serve two units and the stored paymaster can settle another policy's reservation (`SponsorshipReservation.sol:671-682`); fix is per-unit reservations, now a REQUIRED runbook procedure (Step 2b). Procedure-only, no on-chain check. |
| CH-28 | Paymaster control-plane pointer re-points | **CLOSED** | All 9 setters now call `_requirePointersNotFrozen()`: 4 pointer setters (`GasPassPaymaster.sol:1333,1344,1356,1371`) + 5 CH-44 setters (:1431,:1442,:1481,:1501-1502,:1574). Freeze condition verified (:1393-1407). |
| CH-29 | Defender pointer + parameter re-points / disablement | **CLOSED** (with two documented accepted residuals) | 0-means-disabled case: guard on all four setters (`CapRemovalWhilePolicyLive` while ACTIVE/PAUSED). DRAFT hole: latch `defenderParamsConfigured` + `paramsRemovedAfterConfiguration()` (`SelfDefendingController.sol:271,733-761,796-800`) enforced at `activatePolicy` (`GasPassRegistry.sol:528`), `setPolicyAllowed` (`GasPassPaymasterLib.sol:1284`), `depositToEntryPoint` (:522), `rebaselinePrechecks` (:669). 9 CH-29 tests pass (§5). Residuals, both documented and accepted: (i) never-configured zero params = explicit DISABLED decision (latch never fires); (ii) nonzero→1-wei tightening while live is allowed (pinned by `test_8510_CH29_tighteningWhileLiveAccepted`, availability effect only, admin-only). |
| CH-30 | Shared halt channels | **OPEN** by design | Guardian pause/trip, permissionless `evaluateAndTrip`, asymmetric unpause — unchanged. |
| CH-31 | `markUsed` replay-map, no reader | **DORMANT** | `isReplayed` (`SelfDefendingController.sol:516`) has no on-chain caller; paymaster header (:96) confirms replay marking is a NO-OP by decision. |
| CH-32 | Unbounded ledger-write → global halt | **CLOSED** | Registry leg retired (CH-1/CH-20); defender-rate leg closed by the CH-42 binding (§3.2). |
| CH-33 | Sponsor lifecycle + authorization | **OPEN** by design | Sponsor-or-admin powers unchanged. |
| CH-34 | Global entitlement-token re-point | **CLOSED** (with a deliberate no-recovery residual) | First set now requires nonzero code **and** ERC-1155 `supportsInterface(0xd9b67a26)` (`GasPassRegistry.sol:1076-1083`), else `EntitlementTokenNotERC1155`; second swap still reverts `EntitlementTokenAlreadySet` (:1062). Residual (deliberate): no unwire-to-`address(0)` recovery — a bad first set to a *conforming* ERC-1155 can only be escaped per-policy via `updatePolicy`. Residual note: the **per-policy** `entitlementToken` field has **no** interface check at create/update (`SponsorshipPolicy.validate()` does not check it); `_entitlementStatus` only fails closed on codeless/non-ERC-1155 tokens. This adds no power — the sponsor choosing the pointer can already authorize arbitrary users directly — so it is a CH-34 residual, not a new channel. |
| CH-35 | Stream-controller owner lifecycle | **OPEN** | `createStream`/`pauseStream`/`cancelStream` owner-only, no freeze; cancel remains the R-1 trigger class. |
| CH-36 | Stream `setSpender` arbitrary authorization | **CLOSED** | `spendFromStream` additionally requires the policy paymaster (CH-25); `setSpender` is a harmless on/off switch. |
| CH-37 | Shared EntryPoint deposit (N1) | **CLOSED** — stronger than Gate D recorded | 1:1 is enforced **on-chain at creation**, not only by deployment procedure: `createPolicy` reverts `PaymasterAlreadyBound` if the paymaster already has a policy (`GasPassRegistry.sol:488-497` — DRAFT included, record never cleared), and the allowlist enforces it independently (`GasPassPaymasterLib.setPolicyAllowed`, :1264+). A second policy on one paymaster cannot be created, drafted, or allowlisted. |
| CH-38 | Shared defender breaker + spend buckets (N2) | **CLOSED-BY-ASSUMPTION** (topology) + CH-42 code fix; see residual below | Per-policy defenders under `DeployPerPolicyUnit`; cross-policy *write* closed by the CH-42 binding. **Residual (asymmetry, §3.3.3):** unlike CH-37, the defender↔policy 1:1 has **no on-chain exclusivity enforcement** — nothing prevents two paymasters from pointing at one defender. The defender's *read* side (`checkQuota`/`checkGlobalCaps`/`checkRateLimit`) takes an arbitrary `policyId` argument and is NOT bound to `this.policyId`; only the write side was bound in 8.5.10. A shared defender would couple halt state across its units and make a non-bound unit's global cap ineffective (its spend cannot be recorded — the CH-42 gate rejects it) while subjecting it to the bound unit's trip. Requires deliberate mis-wiring against the deployment procedure (per-policy units deploy fresh defenders), so this is a residual of CH-38, not a new channel. |
| CH-39 | Shared block clock | **ACK** | Bounded to seconds. |
| CH-40 | ERC-1155 receiver callback | **ACK**, bounded | Callback surface not exhaustively modelled; unchanged. |
| CH-41 | `withdrawStake` without `nonReentrant` (N10) | **CLOSED** | `withdrawStake` is now `external nonReentrant onlyOwner` (`GasPassPaymaster.sol:1795`); recipient is custody-derived, no `to` param. T-N10's "not exploitable by non-owner" result stands. |

### 3.2 CH-42–CH-47 (Gate D, re-verified against the 8.5.10 fixes)

| # | Channel | Verdict | Evidence |
|---|---|---|---|
| CH-42 | Defender spend-rate ledger not policy-scoped | **CLOSED by code** | `_requirePolicyPaymasterOrAdmin` now reverts `NotBoundPolicy(policyId_)` unless the named policy IS the defender's immutable `policyId` (`SelfDefendingController.sol:878-879`), applied to all three writes (`recordAttempt` :403, `recordFailure` :427, `recordSpend` :569). Tests `test_CH42_*` 4/4 pass, including the falsification control `test_CH42_sameDefenderFabricationStillTripsOwnPolicy` — which **passes as proof that same-policy fabrication still trips its own policy** (expected: a compromised paymaster can halt its own policy; it cannot halt another's). |
| CH-43 | Pre-binding pointer choice unaudited, post-freeze permanent | **PARTIAL** — see §3.3.2 | Constructor code checks ship; `PolicyBindingBroken` funding guard ships; `VerifyWiring` exists but is unenforced. |
| CH-44 | Change 8 freeze leaves five setters unfrozen | **CLOSED by code** | All five setters call `_requirePointersNotFrozen()` (`GasPassPaymaster.sol:1431,1442,1481,1501-1502,1574`). Direction split verified: `setStream` skips the freeze only over a cancelled link, `clearStream` only for a cancelled or already-zero link, via `_linkedStreamCancelled` — hand-written assembly `STATICCALL` (`isStreamCancelled`, selector `0x87c5af1a`), fail-closed (no link / no controller / unreadable stream → false → freeze applies). Tests `test_CH44_*` 4/4 pass, including the falsification control `test_CH44_settersAllowedWhileUnbound`. **Residual:** the direction split trusts the stream controller's `isStreamCancelled` answer — a lying/compromised controller can falsely report "cancelled" and bypass the freeze for `setStream`/`clearStream`. This is inside CH-43's compromised-pointer domain (the controller is owner-chosen, and `setStreamController` is itself frozen), not a separate channel. |
| CH-45 | Deleted `controllerRemoved` test leaves postOp guard untested | **CLOSED** | Direct test exists: `DebitStreamHarness` exposes library-internal `debitStream` (`tests/regression/Phase8510Sergeant3.t.sol:45`); 5 tests pass (zero controller, codeless controller, zero stream id, unknown stream, real debit). No contract change was needed. |
| CH-46 | Validation-gas inflation via unbounded external calls | **CLOSED** for the validation path | 28 stipend sites verified by count and by site: 18 in `GasPassPaymasterLib.sol` (registry 100k, defender 100k, stream 50k, reservation 50k) + 10 in `GasPassPaymaster.sol` (incl. defender halt reads 20k at :2217/:2222, EntryPoint `balanceOf` 30k). Fail-closed semantics verified: try/catch sites revert with the check's own error on stipend exhaustion; plain registry calls propagate the revert (validation fails, no funds move). The unstipended `_defenderHalted` (`GasPassPaymasterLib.sol:1596-1611`) is used only on owner/advisory paths (`rebaselinePrechecks` :662, `evaluateSponsorship` :1385-1390, `isLive` via `GasPassPaymaster.sol:2083`) — not on the validation path. Gas-burning tests `test_8510_CH46_*` 4/4 pass. **Residual:** postOp external calls are uncapped — see CH-48 (§4). |
| CH-47 | Library link-time integrity (wrong-code library skips checks 8–10c) | **CLOSED-BY-ASSUMPTION** (deploy procedure) | Three layers verified: (a) on-chain constructor probe (`expectedDepositValue(100,40,10,5) == 55`, else `LibraryLinkMismatch`, `GasPassPaymaster.sol:1308`) — catches fallback-only/stale links at deploy; (b) deploy-time normalized-codehash verification, wired into the deploy flow (`GasPassDeployBase.s.sol:190-194`, called by `DeployGasPass.s.sol:188` and `DeployPerPolicyUnit.s.sol:283`; `EXPECTED_LINK_SITES = 16`); (c) SDK check (`sdk/examples/local-deploy.ts:193`, called :508/:892/:1054). Size test extended to 4/4 (runtime + init + codehash). **The assumption:** layers (b) and (c) are enforced by scripts, not on-chain. A deployer who bypasses the scripts (hand-rolled deploy, direct `forge create`) gets only the probe — and the probe does **not** catch a targeted malicious library that implements `expectedDepositValue` correctly while no-opping `checkSpending`. I did not independently recompute the normalized codehash value (`0x8e5d…` per the 8.5.10 report); the verifier test `test_8510_CH47_verifierRejectsWrongCodeLibrary` passes, which exercises the verifier end-to-end. |

### 3.3 Findings that change a prior verdict

#### 3.3.1 CH-10 — 8.5.10 "re-gating" claim is MISCLASSIFIED (OPEN residual)

The 8.5.10 report §1.2 is titled "CH-29 DRAFT hole + CH-10 re-gating —
defender-params latch". The latch re-gates **defender** params
(cap/threshold/window) at activation, binding, legacy funding, and
rebaseline. It does **not** touch the policy's own `maxSpendPerTx`:

- `SponsorshipPolicy.validate()` rejects `maxGasPerTx == 0` but has **no**
  check on `maxSpendPerTx` (`SponsorshipPolicy.sol:139-158`). A zero-cap
  policy can be created.
- Neither `setPolicyAllowed` (`GasPassPaymasterLib.sol:1264-1371`) nor
  `activatePolicy` (`GasPassRegistry.sol:510-530`) checks the policy's
  `maxSpendPerTx`.
- The funding gate *does* reject zero-cap policies — but only on funding
  calls (`_derive`/`fundingGateReason`: `maxSpendPerTx-zero`,
  `GasPassPaymasterLib.sol:1487-1488`).

So the Gate D residual survives exactly as stated: a **pre-funded /
bootstrap unit** (funded while unbound, when `depositToEntryPoint` is
ungated) can bind and activate a zero-cap policy with no gate re-run, and
validation check 8 is then skipped (`caps.maxSpendPerTx == 0` →
unlimited, `GasPassPaymasterLib.sol:1050`). Per-op spend is then bounded
only by the prefund/maxCost, the deposit, and the float cap — a single op
can consume a large share of the deposit instead of being capped at
`maxSpendPerTx`. Severity: Medium (requires the pre-funded path + a
zero-cap policy; bounded by the deposit, not by a cap). Fix: reject
`maxSpendPerTx == 0` in `SponsorshipPolicy.validate()`, or re-run the
funding gate at binding/activation.

#### 3.3.2 CH-43 — PARTIAL, not closed (funded-unbound re-point window open on-chain)

What shipped: (a) constructor code-existence checks for
registry/defender/streamController (`GasPassPaymaster.sol:1289-1295`) —
note the **reservation is not a constructor argument and is never
code-checked** (only `setReservation`, which accepts any address
including an EOA; a codeless reservation is treated as "layer disabled");
(b) `VerifyWiring.s.sol` — a thorough attestation (code presence,
same-registry consistency, bound-policy agreement) that correctly
**rejects** a funded-unbound re-point in its own test
(`test_CH43_verifyWiringRejectsFundedUnboundRepoint` passes — as proof
the script *detects* the bad state); (c) the `PolicyBindingBroken`
funding guard for bound units whose registry no longer knows the policy
(`GasPassPaymasterLib.sol:510`).

What did **not** ship: any on-chain closure of the funded-unbound window
itself. `_requirePointersNotFrozen()` returns early when
`boundPolicyId == 0` (`GasPassPaymaster.sol:1394`), and the four pointer
setters impose **no code check** on the new pointer (only `setRegistry`
zero-checks). So a funded-but-unbound paymaster can still be re-pointed
at an arbitrary registry/defender/controller/reservation, then bound,
then frozen into the bad wiring. Gate D option (b) required
"codehash-pinned wiring + a deploy-time verification script"; what
shipped is code-*existence* checks + a script that **nothing invokes**:
`VerifyWiring` is referenced by no deploy script and mentioned nowhere
in the runbook (verified by grep, §2.8), and the runbook's "intended
address" check is circular in practice (the deployment record is
auto-generated by the deploy script from what was actually deployed).
The 8.5.10 claim "pre-binding window closed (option b)" is therefore
overstated. Severity: Medium (requires owner-key compromise or operator
error pre-binding; consequence is permanent — abandon unit, same
recovery as F-S1-1). Fix: invoke `VerifyWiring.verify()` inside the
deploy scripts before funding/binding (or gate `depositToEntryPoint` /
first binding on a wiring attestation), and add a code check to
`setReservation` / the pre-binding setters.

#### 3.3.3 CH-38 residual — defender 1:1 is procedure-only (no on-chain exclusivity)

Recorded under CH-38 in §3.1. The paymaster↔policy 1:1 is enforced
on-chain (CH-37, CLOSED by code); the defender↔policy 1:1 is not. This
asymmetry is the reason CH-38 stays CLOSED-BY-ASSUMPTION rather than
CLOSED.

### 3.4 N1–N15 (8.5.5 obligations, re-verified)

| ID | Obligation | Verdict | Note |
|---|---|---|---|
| N1 | Shared EntryPoint deposit | **CLOSED** | = CH-37, on-chain 1:1 at creation + allowlist. |
| N2 | Shared defender breaker + spend buckets | **CLOSED-BY-ASSUMPTION** | = CH-38; per-policy defenders by procedure + CH-42 write binding; read-side residual noted in §3.3.3. |
| N3 | Shared reserver | **OPEN** | = CH-17; fails under S **and** B — no per-policy reserver split exists anywhere. |
| N4 | Stream controller: global spender set + global counter + single owner | **CLOSED-BY-ASSUMPTION** (per-unit topology) | Spender leg closed by CH-36; id namespace is per-controller, and per-unit controllers ship under `DeployPerPolicyUnit`. Under the singleton `DeployGasPass` flow the controller (and its id namespace) is still shared — the closure is topology-dependent. |
| N5 | Global entitlement-token swap | **CLOSED** | = CH-34; one-time + ERC-1155 check closes the swap regardless of topology. Per-policy-token note in §3.1 CH-34. |
| N6 | NFT global pause | **OPEN** by design | = CH-30. |
| N7 | Paymaster pointer re-pointing | **CLOSED** | = CH-28. |
| N8 | `postOp` failure-swallow → global-total divergence | **PARTIAL** | Divergence consequence CLOSED (no security reader of the global total); the swallow mechanism itself (CH-14/CH-15) remains OPEN. |
| N9 | Shared block clock | **ACK** | = CH-39. |
| N10 | `withdrawStake` without `nonReentrant` | **CLOSED** | = CH-41. |
| N11 | ERC-1155 receiver callback | **ACK**, bounded | = CH-40. |
| N12 | Bundle atomicity (CH-8 correction) | **ACK** | Rejection + re-bundle. |
| N13 | Paymaster native balance (unattributed inflow) | **CLOSED-BY-ASSUMPTION** | = CH-12; F-S1-1 acceptance is a default, not an explicit choice. |
| N14 | Off-chain shared actors | **EXCL** by class | A5/A6; on-chain footprints are N2/N3/N5. New instance: the SDK now also links the library and runs mediated funding (CH-47 deploy-time trust) — covered under CH-47's assumption. |
| N15 | Direct `depositTo` inflow (B-FUND) | **CLOSED-BY-ASSUMPTION** | = CH-12/B-FUND; same default-acceptance caveat as CH-12. |

**Scorecard vs the 8.5.10 claims:** of the 14 Gate D items, 11 are
confirmed fixed/closed as claimed (CH-42, CH-44, CH-45, CHG-13, CH-29
DRAFT hole, CH-34 first set, CH-46 validation leg, CH-47 deploy pin,
CH-28 completion, ledger fix, Change-20 staleness), 2 are overstated
(CH-43 partial, CH-10 misclassified), and 1 (F-S1-1/D-3–D-6) was
explicitly untouched by 8.5.10 and is addressed only by the 8.5.11
default-acceptance (CH-12 caveat above).

---

## 4. New channels — CH-48+

### CH-48 — PostOp gas inflation via uncapped external calls (NEW, Low) — OPEN

- **Source/destination:** `GasPassPaymasterLib.settlePostOpLedgers`
  (`GasPassPaymasterLib.sol:844-980`) → registry / reservation /
  defender / stream-controller calls with **no `{gas:}` stipend**:
  `spendFromStream` (:791), `registry.recordSpend` (:859),
  `reservation.settle` (:910), `defender.recordSpend` (:933),
  `defender.recordAttempt` (:938), `defender.recordFailure` (:961).
  All are try/catch (fail-closed for *correctness*), but the gas burned
  inside them is charged to the paymaster deposit via `actualGasCost`,
  bounded only by the prefund per op.
- **Asset/state:** the deposit `D_p` — accelerated drain, not a floor
  breach. A compromised or gas-burning pointer (CH-43 domain) can
  inflate every postOp up to the prefund. The measured postOp worst case
  (626,456 vs the 650k floor) was measured against **honest** pointers
  only; no test executes a gas-burning pointer in postOp (the CH-46
  gas-burning harness covers validation only).
- **Caller authority:** whoever controls the wired defender / registry /
  reservation / stream controller (owner / pre-binding choice).
- **Policy scope:** one unit's ops. **Cross-policy impact:** none
  directly (per-unit pointers).
- **Mitigation:** apply the CH-46 stipend pattern to the postOp
  settlement calls (fixed stipends, fail-closed on exhaustion), and/or
  re-measure the 650k postOp floor against adversarial pointers.
  Evidence: a gas-burning defender/registry/reservation test in postOp
  must not push postOp over the floor.
- **Evidence:** cited lines; no test exists (grep for a postOp
  gas-burning test returns none). **Not** a duplicate of CH-46: CH-46
  is validation-floor availability (300k, fail-closed by revert);
  CH-48 is postOp value drain (650k, charged to the deposit, bounded
  by prefund). Same class (unbounded external-call gas), different
  path, different bound, different effect.

No other CH-48+ channel was found. Specifically checked and **not** new
channels (all fall inside already-listed channels or are by design):
- `setPolicyAllowed`'s binding-*release* on registry-read failure
  (`PolicyRebound`, `GasPassPaymasterLib.sol:1330-1352`) — a documented
  recovery path, reachable only when the unit is unfunded with no live
  reservations (the freeze blocks it otherwise); no funds at stake.
- `prelinkCancelledStream` (SDK, test-only) — opt-in helper for the
  CH-44 legal re-link path; no production entry point.
- `DetectBrickedPaymaster.s.sol` (8.5.11) — view-only detector; no
  state changes, no new on-chain entry point.
- Per-policy `entitlementToken` without an interface check — CH-34
  residual, no added power (§3.1).
- Shared-defender read-side coupling — CH-38 residual (§3.3.3).

---

## 5. Tests reproduced by me

All commands run from `~/workspace/pharos-gaspass`, Foundry 1.10.1.
No source file was modified; `forge test` only regenerates gitignored
build artifacts.

**Note on an interrupted run:** my first full-suite attempt was killed
by a VM/runtime restart mid-run (session `proc_5a5a7d3038af`, empty
saved log, no recorded output). I re-ran the full suite cleanly with
output to `/tmp/s3-full-suite.log`; the result below is from the
completed re-run, not the interrupted one.

| Command | Result |
|---|---|
| `forge test --match-contract "Phase8510Sergeant1Test\|Phase8510Sergeant2Test\|Phase8510Sergeant3Test\|Phase859SizeLimitTest"` | **45 passed, 0 failed, 0 skipped** (4 suites). Includes all CH-42 (4), CH-44 (4), CH-43 (6), CH-29 latch (9), CH-34 (3), CH-47 (3), CH-46 burning-pointer (4), CH-45 (5), CHG-13 (2), CH-29 tightening (1), size (4). |
| `forge test` (full suite) | **769 passed, 0 failed, 2 skipped (771 total), 49 suites, 246.91 s, exit 0** — matches the claimed 769/0/2 exactly. The 2 skips are the live-gate skips in `NetworkSafetyGateRpc.t.sol` (correctly skipped; live tests prohibited). |
| `cd sdk && npx vitest run` | **142 passed (142), 11 files, exit 0** — matches the claim exactly. |
| `forge build --sizes` | Paymaster **24,490 B** (86 B margin under EIP-170); library **20,467 B**; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B. Matches the 8.5.10 report exactly. |

**Falsification-test semantics (stated explicitly):** the following
passing tests prove the *vulnerability / residual*, not safety —
`test_CH42_sameDefenderFabricationStillTripsOwnPolicy` (same-policy
fabrication still trips its own policy),
`test_CH44_settersAllowedWhileUnbound` (setters succeed while unbound —
the pre-binding window),
`test_8510_CH47_wrongCodeSkipsChecks_control` (wrong-code library skips
checks 8–10c in validation),
`test_CH43_verifyWiringRejectsFundedUnboundRepoint` (the script detects
the bad state — it does not prevent it on-chain).
The CH-47 wrong-code test is a *falsification* test: it passes by
demonstrating the attack works when the link is wrong; the *closure*
is the deploy-time verifier (`test_8510_CH47_verifierRejectsWrongCodeLibrary`),
not the probe alone.

**Not re-run by me:** the gas-floor measurements (validate 297,329 M2 /
300,710 Method A; postOp 626,456) and the ledger recount — both are
outside S3's B2-9r scope and were re-measured by Gate D S3 / 8.5.10
verification. I re-measured only contract sizes (above) and the test
counts. The M2-vs-Method-A validate discrepancy (297,329 vs 300,710,
i.e. a 710-gas breach under Method A) is recorded in the 8.5.10 report
and stands as a FLAG; it does not change any channel verdict here.

---

## 6. B2-9r completeness verdict — NOT PROVEN

**Verdict: B2-9r (channel-inventory completeness) is NOT PROVEN.**

Reasoning, in order of weight:

1. **A new channel was found in this pass (CH-48).** The inventory
   CH-1–CH-47 is therefore not complete as of HEAD `92c4612`. This is
   the fourth consecutive phase in which a fresh enumeration found
   channels the previous enumeration missed (8.5.4 re-audit: CH-12–CH-25;
   8.5.6: CH-26–CH-41; Gate D: CH-42–CH-47; this pass: CH-48). A method
   that misses something on every application cannot be claimed complete
   on the strength of its latest application.
2. **No structural completeness argument exists.** The method is still
   greps + hand review over ~9,942 lines of contracts (plus SDK/scripts).
   No formal method (symbolic execution, model checking, exhaustive
   state-space enumeration) was applied, and none is available at $0
   budget. The enumeration in §2 is reproducible (function/role/payable/
   call-site greps + hand review of every mutating entry point), but
   reproducibility is not a proof of exhaustiveness — it is a proof that
   the *same* method finds the *same* channels.
3. **The residual gap classes from 8.5.6 §6 / Gate D §8 are unchanged
   or worse:**
   - *Dynamic calls:* the library extraction adds 17 DELEGATECALL
     sites (CH-47's domain); the only raw value call remains
     `withdrawNative`; the single assembly block is the
     `_linkedStreamCancelled` STATICCALL probe. PostOp external calls
     are uncapped (CH-48) — a new instance of the class.
   - *ERC-1155 callbacks:* CH-40, still bounded-acknowledged, not
     exhaustively modelled.
   - *Off-chain actors:* SDK now also links the library and runs
     mediated funding; deploy-time linker/attestation trust (CH-43,
     CH-47) is procedure-enforced, not on-chain.
   - *EntryPoint trust:* still the canonical-v0.7.0 assumption; the
     deployed EntryPoint address is a constructor argument, unverified
     on-chain here.
   - *Future wiring:* TrustRegistry still dormant (default-off),
     `markUsed` still unwired, timelock still nonexistent — but the
     freeze now makes pre-binding wiring choices permanent (CH-43), so
     future-wiring risk concentrates at deploy time, where the only
     control (`VerifyWiring`) is opt-in and unenforced.
4. **Two 8.5.10 closure claims did not survive verification** (CH-43
   PARTIAL, CH-10 MISCLASSIFIED). Claims that overstate their own
   closure are themselves evidence the inventory/closure process cannot
   yet be trusted as complete: if the fix reports misjudge what was
   fixed, the inventory built from them inherits the error.
5. **What would change the verdict:** (a) an exhaustive enumeration
   method with a machine-checkable completeness argument (e.g. a
   complete state-transition table generated from the source, or
   symbolic-execution coverage of all external entry points); or (b) a
   second consecutive independent re-enumeration that finds **zero** new
   channels **and** zero downgraded closure claims. Neither holds today.

**What this does NOT mean:** the inventory is not *wrong* in the large
— CH-1–CH-47 as a list is substantially accurate, and the 8.5.10 fixes
for CH-42/CH-44/CH-45/CH-29/CH-34/CH-46 are real, code-verified, and
test-backed. "NOT PROVEN" means the completeness claim is unproven, not
that the inventory is useless. It means Closer 12 cannot certify
completeness, and the project verdict stays FAIL.

---

## 7. What must be fixed before Closer 12 can pass (S3 scope)

1. **CH-48** — cap postOp settlement calls with stipends (CH-46 pattern)
   and re-measure the 650k postOp floor against adversarial pointers.
2. **CH-43** — enforce the wiring attestation: invoke
   `VerifyWiring.verify()` inside the deploy scripts before
   funding/binding (or gate first funding/binding on it); add a code
   check to `setReservation` and the pre-binding setters; close or
   explicitly restate the funded-unbound re-point window. The runbook
   must name `VerifyWiring` as a REQUIRED step (it currently does not
   mention it at all).
3. **CH-10** — reject `maxSpendPerTx == 0` in
   `SponsorshipPolicy.validate()`, or re-run the funding gate at
   binding/activation, so a pre-funded unit cannot bind a zero-cap
   policy ungated.
4. **CH-47** — record explicitly that the library codehash pin is
   procedure-enforced (scripts/SDK), and that a hand-rolled deploy
   bypasses it except for the probe; or add an on-chain attestation
   (e.g. constructor codehash check against an immutable expected
   value) so the pin does not depend on the deployer running the
   scripts.
5. **CH-38 residual** — either enforce defender↔policy exclusivity
   on-chain (e.g. a registry/defender binding record like CH-37's
   `paymasterPolicy`), or record the per-policy-defender topology as
   an explicit deployment assumption with a `VerifyWiring`-style check
   that no two paymasters share one defender.
6. **CH-12 / F-S1-1** — obtain an **explicit** owner decision between
   option (a) and option (b). The current resolution is a default
   taken under a general directive; Closer 12 should not certify a
   HIGH finding closed on a default.
7. **B2-9r** — a second consecutive independent re-enumeration finding
   zero new channels and zero downgraded claims (see §6.5). This pass
   is the first of the two; it found CH-48 and two downgrades, so the
   count restarts.

## 8. Still open / pending (not decided here)

- CH-12/F-S1-1: brick condition live in code; acceptance is a default,
  not an explicit choice (§3.1).
- CH-22 (timelock): D-5 adopted as parameters only; no timelock exists.
- CH-10 residual, CH-17, CH-30, CH-33, CH-35, N3, N6: OPEN by design
  or unaddressed, unchanged.
- R-23 pause-drain (Critical): OPEN, no on-chain fix (not re-measured
  by me; Gate D/8.5.10 numbers stand unrebutted).
- Thin margins (FLAG, re-measured sizes only): paymaster 86 B under
  EIP-170; validate headroom 0.89% (M2) / breach under Method A;
  postOp 3.62% headroom.
- **Verdict stays FAIL until Closer 12 passes.** Nothing in this report
  authorises deployment or submission.
