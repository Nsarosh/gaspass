# Phase 8.5.6 — Sergeant 2: Channel Inventory Rebuild (B2-9)

**Scope:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (8.5.5; `contracts/`
byte-identical to `e6c549d`).
**Method:** independent re-enumeration from the shipped contracts (`contracts/*.sol`,
6,859 lines) plus the canonical EntryPoint v0.7.0
(`sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol`,
`StakeManager.sol`). Automated source-level enumeration (function/role/payable/
call-site greps) followed by manual review of every state-mutating entry point.
**Status of this document:** DESIGN ONLY. No production contract, test, or SDK
file was modified. Disposable harness in `/tmp/s856-s2/` only.
**Verdict on B2-9 (enumeration completeness): REFUTED as a completeness claim
— again.** The 8.5.4 enumeration CH-1–CH-11 was already refuted by the 8.5.4
re-audit (CH-12–CH-25). This rebuild **confirms all 14 of CH-12–CH-25 against
shipped code** and finds **16 further channels, CH-26–CH-41**, that appear in
neither enumeration — 11 found independently here (CH-26–CH-36) and 5 from
the 8.5.5 cross-check (CH-37–CH-41; N1, N2, N9, N10, N11). The inventory
below (41 channels) is the most complete produced so far, and its
completeness is still **NOT PROVEN** (see §6 for the tooling limitations and
the unresolved dynamic-call paths).

## 0. How this rebuild was done (reproducible method)

1. Enumerated every `external`/`public` function with a body in all 7 unit
   contracts + `IEntryPointV07` (grep `function … (external|public)`), and
   classified each by state effect (mutating / view / pure).
2. Grepped every value-movement primitive: `.call{value:}`, `.transfer`,
   `.send`, `delegatecall`, `staticcall`, `payable`, `receive()`,
   `fallback()`, `selfdestruct`, `create`/`create2`, `assembly`.
   Result: exactly **one** raw value call in the whole repo
   (`GasPassPaymaster.sol:1022`, `withdrawNative`); **no** `delegatecall`,
   **no** `selfdestruct`, **no** `create`/`create2`, **no** `assembly`,
   **no** `fallback()` in any unit contract; exactly **one** `receive()`
   (`GasPassPaymaster.sol:815`).
3. Grepped every cross-contract call site in `validatePaymasterUserOp`,
   `postOp`, `reserve`/`settle`, `recordSpend` paths, and every role-gated
   setter, and read each function's access control by hand.
4. Drove 36 adversarial Foundry tests against the real contracts
   (`/tmp/s856-s2/tests/S856S2.t.sol` + `tests/TN10.t.sol`, harness copied
   read-only from `tests/helpers/GasPassHarness.sol`): **36 passed, 0 failed**
   (command + log in §8). Every channel marked TESTED below has a named
   passing test; channels marked SOURCE are established by cited source
   lines only (no executable test exists for them in this harness).

## 1. Channel table (CH-1–CH-41)

Status key: **CLOSED** (mechanism verified in shipped code) · **CONDITIONAL**
(closes only if specified-but-unshipped mechanism ships) · **ACKNOWLEDGED**
(known, bounded, accepted as design) · **EXCLUDED** (explicitly out of claim)
· **OPEN** (no closing mechanism exists, specified or shipped) ·
**DORMANT** (live code, currently unwired / unread).

| # | Channel | Mechanism (exact site) | Blast radius | Status |
|---|---|---|---|---|
| CH-1 | Registry global total (read) | `SelfDefendingController.checkGlobalCaps` reads `registry.getTotalSpent()` (`SelfDefendingController.sol:470-474`) | All policies on the shared defender | CONDITIONAL (M-A rewire, undecided branch — S3-N8) |
| CH-2 | Rollover, global day | Permissionless `GasPassRegistry.rollover()` (`:543-554`) restores daily remaining on ALL policies | All policies | ACKNOWLEDGED (expected; bounded by per-policy daily cap) |
| CH-3 | NFT re-binding | `GasPassNFT.setTokenPolicy(tokenId, otherPolicy)` (`:106`) | Two policies per token | **REFUTED as stated** — `policyOf` has zero on-chain readers; T-N5b proves by execution that `setTokenPolicy` is a no-op on-chain (see §2). The row should be DELETED, not frozen. |
| CH-4 | NFT transfer | ERC-1155 `safeTransferFrom` / `gift` (`GasPassNFT.sol:225`) | Per-token holder | ACKNOWLEDGED (bearer entitlement by design) |
| CH-5 | EntryPoint `msg.sender` keying | `StakeManager.withdrawTo` (`:134-145`) / `withdrawStake` (`:112-127`) key on caller | Per-paymaster deposit/stake | CLOSED (verified; only `pm_p` moves `D_p`/`St_p`) |
| CH-6 | EntryPoint shared code | Canonical v0.7.0 bug affects all policies | All policies | EXCLUDED by class (A4 — no claim) |
| CH-7 | Stream `setRegistry` | `GasStreamController.setRegistry` (`:187-202`) re-points registry; side effect auto-authorises new registry as spender, revokes old | Per-stream + registry-as-spender | CONDITIONAL (freeze; freeze does not exist) |
| CH-8 | One-bundle delay | Bundle containing ops for `p` and `q` delays `q` by one bundle | Cross-policy timing | ACKNOWLEDGED (bound unquantified — no bound on bundle execution time exists anywhere; S3 §5.2 B2-10) |
| CH-9 | Shared roles | One admin/owner key across policies | All policies | EXCLUDED by class (A5) — **but see §5: the A5 monolith is refuted as a model; the exclusion hides 11 distinct key-holders** |
| CH-10 | Gas price | Spike raises every policy's per-op cost | All policies | ACKNOWLEDGED (bounded by `maxSpendPerTx` per op — **fails when `maxSpendPerTx == 0`, which means unlimited**; S2-N5) |
| CH-11 | `checkpointStream` | Permissionless `GasStreamController.checkpointStream` (`:324-336`) materialises accrued quota into stored state | Per-stream admission | ACKNOWLEDGED (monotone-forward-only; stale-checkpoint over-admission bound exactly 0) — TESTED |
| CH-12 | Paymaster native store `B_p` | `receive()` in (`GasPassPaymaster.sol:815`, empty, forwards nothing); `withdrawNative` out (`:1020-1028`, raw `.call{value:}` to arbitrary `to`); `depositToEntryPoint` (`:966`) / `addStake` (`:996`) convert `B_p` → `D_p` / `St_p` | Per-paymaster native balance; invisible to every ledger (`D-1`, `SHORT_obs`, GATE-HOT) | OPEN — TESTED |
| CH-13 | Stake lifecycle | `addStake` (value-in, `msg.value ≥ 0.1 ether`, `MIN_STAKE_WEI`, `:996`), `unlockStake` (`:1008`), `withdrawStake` (whole-stake, arbitrary `to`, **no `nonReentrant`**, `:1013-1018`) | Per-paymaster stake; not in `F_p = D_p − E_p` | OPEN — TESTED |
| CH-14 | Recording failure (best-effort) | Every recording call in `postOp` is try/catch with only an event on failure (`GasPassPaymaster.sol:1879-1949`); no `unrecordedSpend_p` counter exists | Defender + registry cap inputs silently undercount | OPEN — SOURCE (behaviour is the try/catch itself; a test can only observe the event) |
| CH-15 | Settle failure inside `postOp` | `reservation.settle` reverts → `ReservationSettleFailed`, spend recorded, `R_p` NOT decremented (`GasPassPaymaster.sol:1916-1936`; `SponsorshipReservation.sol:659-695`) | Reservation ledger overstates committed quota | OPEN — SOURCE |
| CH-16 | Low-prefund charge path | `INNER_REVERT_LOW_PREFUND`: full prefund charged, no `postOp`, no settlement bookkeeping (`EntryPoint.sol:127-133`, `:730-747`) | `S_p` blind; reservation stranded; `SHORT_obs` inflated by full prefund | OPEN — SOURCE (EntryPoint semantics verified from canonical source) |
| CH-17 | Shared reserver / relayer | One relayer authorised as reserver on all units: `reserve` / `markValidated` / `release` / `releaseAll` / `markFailed` (`SponsorshipReservation.sol:459,490,565,578,600,634`) | Cross-policy availability (all policies where authorised) | OPEN — TESTED (reserve/markFailed paths; release paths in harness) |
| CH-18 | NFT channels beyond transfer | `mintEntitlement` (MINTER_ROLE, no on-chain `U_p` cap, `:185-202`), `burnEntitlement` (holder-or-admin, `:203`), `gift` (`:225`), `setTokenExpiry` (extend, `:112`), `setTokenTransferable` (false→true, `:120`), `setBaseURI` (`:127`, metadata only), ERC-1155 `safeTransferFrom`/`setApprovalForAll` incl. `onERC1155Received` callback surface on recipient contracts | Per-token admission; minter can mint new entitled holders on any token-gated policy | OPEN — TESTED (mint/rebind/gift/expiry/transferable/burn/pause) |
| CH-19 | Rollover epochs (three functions) | Global-day `rollover()`, global-hour `rolloverHour()`, per-policy `rolloverWindow(policyId)` (`GasPassRegistry.sol:543-583`) — different blast radii, different ledgers reset; `rolloverWindow` is per-policy, NOT simultaneous | All policies (day/hour) / one policy (window) | ACKNOWLEDGED with correction — TESTED (all three permissionless) |
| CH-20 | Registry spend-ledger writes | `recordSpend` / `recordStreamDailySpend` write SHARED `_totalSpent` (`GasPassRegistry.sol:755-761`) that shipped `checkGlobalCaps` reads | All policies (write side of CH-1) | OPEN — TESTED (see CH-32 for the weaponised form) |
| CH-21 | EntryPoint `_compensate` + nonce | Bundler payment `collected` → beneficiary (`EntryPoint.sol:63`, `:174-208`); nonce consumption makes reverted-`postOp` charges permanent | Per-op; bundler-beneficiary recovery (S2-N12) | ACKNOWLEDGED (benign as a channel; material to the 1:1 masking bound) — SOURCE |
| CH-22 | Timelock operations | `queue`/`execute`/`cancel`, proposer/executor/canceller, `minDelay` — **the actor does not exist**: grep `Timelock` in `contracts/` returns zero hits | Every mechanism leaning on "the timelock" (resetCap, drain, rebaseline, ownership freeze, funding gate) | OPEN (uninstantiated) — SOURCE |
| CH-23 | Deployer-retained admin | `DEFAULT_ADMIN_ROLE` granted to `msg.sender` at construction (defender `:239`, registry `:318`, NFT `:97-98`, TrustRegistry `:204`); `MINTER_ROLE` to NFT admin | Full admin on defender + registry + trust until transferred | OPEN — SOURCE (deploy script grants admin to `params.admin` but never revokes the deployer; `DeployGasPass.s.sol:324-340`) |
| CH-24 | Dormant TrustRegistry | 5 functions + roles (`setTrustRules`, `setAllowlisted`, `setDenylisted`, `recordOutcome`, + views; `contracts/TrustRegistry.sol`, 462 lines); zero references in paymaster/registry | None today; full policy-gate surface if wired without reclassification | DORMANT — TESTED (deny-configured trust changes nothing; sponsorship proceeds) |
| CH-25 | Direct `spendFromStream` by non-paymaster spender | Registry auto-authorised as spender as a side effect of stream `setRegistry` (`GasStreamController.sol:187-202`); `spendFromStream` (`:464-492`, `onlySpender`) debits quota with no UserOp and no policy-cap check | Per-stream quota (availability, not funds) | OPEN — TESTED |
| CH-26 | **Policy → paymaster re-binding via `updatePolicy`** | `GasPassRegistry.updatePolicy` (`:417-451`) replaces the WHOLE policy struct; `paymaster` change is loosening (`isLoosening`, `SponsorshipPolicy.sol:197-198`) so it requires PAUSED — but sponsor-or-admin may pause → re-point → reactivate. Redirects future `recordSpend` gating, defender paymaster gate, and validation binding to a new (unaudited) paymaster. Old paymaster's `D_p` is NOT moved (CH-5 keying), so this is admission/control redirection, not theft of `D_p`. | One policy (its future sponsorship + ledger writes) | OPEN — TESTED |
| CH-27 | **Reservation pointer re-points** | `SponsorshipReservation.setPaymaster` (`:451`), `setRegistry` (`:434`), `setStreamController` (`:442`) — all `onlyOwner`. Re-pointing `paymaster` transfers `settle` authority (`onlyPaymaster`, `:659`); re-pointing `registry`/`streamController` changes the read sources for settle's stream-cancellation check. | All reservations on that unit | OPEN — TESTED (`setPaymaster` → attacker settles) |
| CH-28 | **Paymaster control-plane pointer re-points** | `GasPassPaymaster.setRegistry` (`:818`), `setDefender` (`:826`), `setStreamController` (`:835`), `setReservation` (`:847`), `setGuardian` (`:897`), `setStream`/`clearStream` (`:927/:941`), `setLegacyPaymasterDataAllowed` (`:891`) — all `onlyOwner`. Re-pointing `registry` changes the policy source for all 11 validation checks; `defender` changes halt/cap inputs; `reservation` changes the settle target; `streamController` changes stream reads. No freeze check exists in shipped code. | All policies on that paymaster | OPEN — TESTED (all four pointers re-point while funded; de-allowlist permitted) |
| CH-29 | **Defender pointer + parameter re-points / disablement** | `SelfDefendingController.setRegistry` (`:630`), `setPaymasterCaller` (`:639`), `setGlobalSpendCap` (`:646`), `setSpendRateThreshold` (`:654`), `setSpendRateWindow` (`:662`), `setMaxAttemptsPerWindow` (`:671`) — all `DEFAULT_ADMIN_ROLE`. `setRegistry` re-points the source of `getTotalSpent` (CH-1 read) and of `getPolicyPaymaster` (the gate for `recordAttempt`/`recordFailure`/`recordSpend`). Setters accept 0 with disabling semantics: cap 0 = unlimited, threshold/window 0 = trip off, maxAttempts 0 = disabled. | System-wide (single defender instance in the deploy script) | OPEN — TESTED (cap disabled by 0; re-point breaks the global-cap read) |
| CH-30 | **Shared halt channels** | Defender `pauseAll` / `tripCircuitBreaker` (guardian-or-admin, `:493/:517`), `resetCircuitBreaker` (admin-only, `:528`), permissionless `evaluateAndTrip` (`:565` — anyone may trip when the rate exceeds threshold), paymaster `pause()` (owner-or-guardian, `:947`; guardian can pause but NOT unpause, `:956`), NFT `pause()` (admin, `GasPassNFT.sol:134`; blocks transfers/mints, not burns). | System-wide (defender) / per-paymaster (paymaster pause) / all token-gated policies (NFT pause) | OPEN (availability) — TESTED (guardian pause/trip + asymmetric unpause + permissionless trip via CH-32) |
| CH-31 | **`markUsed` replay-map write with no reader (dormant)** | `SelfDefendingController.markUsed` (`:454`) — callable by admin or any allowlisted paymaster caller (`setPaymasterCaller`); writes `_usedHashes` with NO policy binding in the function itself (binding is a documentation requirement on the caller). `isReplayed` is never called by the paymaster (`GasPassPaymaster.sol:83`: replay marking is a NO-OP by explicit decision). | None today; if a future validation wires `isReplayed` in, any allowlisted caller can pre-mark legitimate `paymasterData` hashes and deny service | DORMANT — TESTED (hash marked used; sponsored op still succeeds) |
| CH-32 | **Unbounded ledger-write amounts → global halt weapon** | `GasPassRegistry.recordSpend` (`:755`) and `SelfDefendingController.recordSpend` (`:482`) take `amount` as an unconstrained parameter; the only caller gate is "policy paymaster or (defender) admin". A compromised policy paymaster calls `recordSpend(p, user, 100 ether)` directly → `_totalSpent` explodes → `checkGlobalCaps` returns false for EVERY policy (CH-1 read side) → system-wide validation halt. Defender-side fabrication inflates `_spendPerMinute` → `getSpendRate` → permissionless `evaluateAndTrip` trips the breaker (CH-30). | System-wide availability from ANY single policy's paymaster | OPEN — TESTED (both registries; global cap false; breaker tripped by attacker-called `evaluateAndTrip`) |
| CH-33 | **Sponsor lifecycle + authorization powers** | `GasPassRegistry.activatePolicy` / `pausePolicy` / `revokePolicy` (`:364/:380/:392`) and `authorizeUser` / `revokeAuthorization` (`:453/:474`) — all sponsor-or-admin, per policy. A compromised sponsor can revoke all users, pause/revoke the policy (availability), or authorize arbitrary users (admission). | One policy (admission + availability) | OPEN — TESTED |
| CH-34 | **Global entitlement-token re-point** | `GasPassRegistry.setEntitlementToken` (`:811`, admin-only) replaces the NFT contract for ALL token-gated policies; `checkEntitlement` (`:677`) then reads the attacker's contract. | All token-gated policies | OPEN — TESTED |
| CH-35 | **Stream-controller owner lifecycle powers** | `GasStreamController.createStream` (`:218`, owner-only, creates quota), `pauseStream`/`unpauseStream` (`:257/:271`), `cancelStream` (`:359`, terminal; the R-1 trigger — mid-flight cancel produces reverted-`postOp` charges). | Per-stream admission + availability; cancel is the demonstrated O-E1 trigger class | OPEN — SOURCE (cancel behaviour verified in the 8.5.4 re-audit and in `tests/integration/EntryPointInclusion.t.sol:505-570`; not re-driven here) |
| CH-36 | **Stream `setSpender` arbitrary authorization** | `GasStreamController.setSpender` (`:203`, owner-only) authorises ANY address as a spender; `spendFromStream` (`:464-492`) then debits that stream's accrued quota with no UserOp, no policy-cap check, and no EntryPoint involvement. Quota exhaustion without spending money. | Per-stream quota (availability) | OPEN — TESTED |
| CH-37 | **Shared EntryPoint deposit (N1)** | One paymaster, all policies: any allowlisted policy's `validatePaymasterUserOp`/`postOp` spends the single shared deposit `D` (`GasPassPaymaster.sol:967,976,1031`). `createPolicy` has NO paymaster-uniqueness check (`GasPassRegistry.sol:342`); the deploy script deploys ONE paymaster (`DeployGasPass.s.sol:290`). | All policies on the paymaster (drain: `p` spends `q`'s funding; `p`'s drain empties `q`) | OPEN under shipped singleton (TESTED — 8.5.5 S3 test 3; this harness `test_CH26_twoPoliciesShareOneDeposit`); CLOSED-BY-ASSUMPTION only under Option B — NO per-policy deployment procedure exists anywhere in the 8.5.4 package or repo |
| CH-38 | **Shared defender breaker + spend buckets (N2)** | Single defender instance: `recordSpend` (`SelfDefendingController.sol:482`, `_totalSpent` `:218`, `_spendPerMinute` `:213`) + permissionless `evaluateAndTrip()` (`:565`) + `pauseAll()`/`tripCircuitBreaker()` (`:493`/`:517`) → `isHalted()` gates EVERY policy's validation (`GasPassPaymaster.sol:1284-1289`). | All policies (correlated halt) | OPEN under shipped singleton (TESTED — 8.5.5 S3 test 4; this harness CH-20/CH-30 tests); CLOSED-BY-ASSUMPTION only under Option B (one defender per policy; `evaluateAndTrip` stays permissionless per unit) |
| CH-39 | **Shared block clock (N9)** | `block.timestamp` read by registry epochs (`GasPassRegistry.sol:543-578`), policy/authorisation/token/stream expiries, reservation `expiresAt`, stream accrual windows. Validator manipulation bounded to seconds (registry comment `:460-464`); day-boundary flip restores/expires every policy at once. | All policies (simultaneity) | ACKNOWLEDGED (bounded to seconds; the day-boundary effect is CH-2, the clock itself was unlisted) |
| CH-40 | **ERC-1155 receiver callback (N11)** | `GasPassNFT.gift` (`:225`) → `_safeTransferFrom` (`:229`) invokes recipient `onERC1155Received`; inherited `safeTransferFrom`/`safeBatchTransferFrom` likewise. The hook runs recipient code mid-transfer and can call permissionless functions (`rollover()`, `checkpointStream()`, `evaluateAndTrip()`, `releaseExpired()`, `reserve()`-as-self). | Per-transfer; cross-policy via permissionless calls | ACKNOWLEDGED, bounded (hook cannot move funds or call admin functions; `gift`/`burnEntitlement` are `nonReentrant`, but the hook's *other* calls are not re-entrant into the NFT) — SOURCE (no theft vector found; callback surface not exhaustively modelled, §6) |
| CH-41 | **`withdrawStake` without `nonReentrant` (N10)** | `GasPassPaymaster.withdrawStake` (`:1013`, `external onlyOwner`, NO `nonReentrant`) → `entryPoint.withdrawStake(to)` (native transfer to arbitrary `to`); cf. `withdrawFromEntryPoint` (`:974`, guarded) and `withdrawNative` (`:1020`, guarded). | Per-paymaster stake | **NOT EXPLOITABLE by a non-owner attacker — PROVEN by execution (T-N10, this phase)**: re-entrant second withdrawal fails (canonical EntryPoint zeroes the stake before the transfer, `StakeManager.sol:112-127`, verified; `onlyOwner` blocks the non-owner re-entry); the legitimate withdrawal completes exactly once. Cross-function re-entrancy IS possible when the owner itself is a re-entrant contract (guard gap real — re-entrant `withdrawFromEntryPoint` succeeds inside `withdrawStake`), but that attacker IS the owner, who could call it directly — no added power. Missing guard is a defence-in-depth deviation from V-1/V-3, not a drain. — TESTED |

## 2. Corrections to the 8.5.4 enumeration (verified in this rebuild)

- **CH-2 (S3-N5, confirmed):** the design lumps three functions as one
  simultaneous `rollover()`. Verified: `rollover()` (global day),
  `rolloverHour()` (global hour), `rolloverWindow(policyId)` (per-policy) are
  three functions (`GasPassRegistry.sol:543-583`) with different blast radii.
  Split as CH-19. All three are permissionless (TESTED).
- **CH-3 (REFUTED as stated — now PROVEN by execution, T-N5b, this phase):**
  `setTokenPolicy` changes `tokenPolicy[tokenId]`, a mapping with ZERO
  on-chain readers. The entitlement check reads `IERC1155.balanceOf` +
  `tokenExpiry` (`GasPassRegistry.sol:720,731`), never `policyOf`. T-N5b
  (this harness, `test_TN5b_setTokenPolicyIsNoopOnChain`): a token-gated
  policy's sponsored op succeeds before AND after re-binding the token to a
  different policy; a user without the token still fails. The 8.5.4 claim
  "re-binding moves an entitlement between policies" is false on-chain.
- **CH-8 (UNDERSTATED — corrected per 8.5.5 N12):** the effect is not "delays
  by one bundle" but **rejection + re-bundle**: any op's validation failure
  aborts the whole bundle (`FailedOp`/`FailedOpWithRevert`); the bundler may
  drop the op. No money effect; prefunds refunded.
- **CH-10 (S2-N5, confirmed):** the "bounded by `maxSpendPerTx`" bound fails
  when `maxSpendPerTx == 0`, which means UNLIMITED
  (`SponsorshipPolicy.sol:66-68`; validation check 8 skips the check when the
  cap is zero, `GasPassPaymaster.sol:1618-1619`).
- **CH-11 (confirmed):** `checkpointStream` is permissionless and its
  over-admission bound is exactly 0 because `accruedQuota` reads stored
  `accruedCheckpoint` only (`GasStreamController.sol:416-430`). TESTED:
  an attacker checkpoints a stream and the stored checkpoint materialises
  the full capped accrual.
- **CH-9 (refuted as a model — S3-N9, extended here):** "shared roles" as one
  excluded class hides at least 11 distinct key-holders with different blast
  radii (see §5 and `PHASE_8_5_6_THEOREM_B2.md`). The exclusion is honest
  only if each key-holder is named separately.
- **CH-1/CH-20 (extended):** the re-audit named the write transition; this
  rebuild shows the write takes an **unconstrained amount** and is therefore
  a weapon, not just a coupling (CH-32, TESTED).

## 3. Per-channel records (new channels CH-26–CH-36)

Each record: source/destination, asset/state, caller authority, policy scope,
cross-policy impact, attack scenario, mitigation, evidence.

### CH-26 — Policy → paymaster re-binding (`updatePolicy`)
- Source/destination: `GasPassRegistry.updatePolicy` → stored
  `SponsorshipPolicy.paymaster`.
- Asset/state: the policy's bound paymaster (validation binding, `recordSpend`
  gate, defender paymaster gate).
- Caller authority: sponsor-or-admin (`_requireSponsorOrAdmin`); paymaster
  change is loosening, so the policy must be PAUSED (or DRAFT) first
  (`isLoosening`, `SponsorshipPolicy.sol:197-198`).
- Policy scope: one policy.
- Cross-policy impact: none directly (per-policy binding); indirect: the
  re-pointed policy's ledger writes now come from attacker code, polluting
  the shared `_totalSpent` (CH-1/CH-20/CH-32).
- Attack scenario: compromised sponsor pauses policy `p`, re-points
  `paymaster` to an attacker paymaster, reactivates. Future ops under `p`
  validate against attacker code; the attacker paymaster's own deposit funds
  them, so this is control/admission redirection, NOT theft of the old
  paymaster's `D_p` (CH-5 keying blocks that).
- Mitigation: P-FREEZE-B freeze on `updatePolicy` paymaster-field changes
  while `D_p > 0` or `R_p > 0` (SPECIFIED, not shipped); plus timelocked
  ownership (nonexistent, CH-22).
- Evidence: TESTED — `test_CH26_paymasterRepointRevertsWhileActiveSucceedsWhilePaused`
  (revert while ACTIVE; success after pause; reactivation under attacker
  paymaster). Also TESTED: two policies share one deposit
  (`test_CH26_twoPoliciesShareOneDeposit`) — the per-policy `D_p` premise
  (S2-N2) is false in shipped code.

### CH-27 — Reservation pointer re-points
- Source/destination: `SponsorshipReservation.setPaymaster` /
  `setRegistry` / `setStreamController` → stored pointers.
- Asset/state: `settle` authority (`onlyPaymaster`); settle's
  stream-cancellation read source.
- Caller authority: reservation `onlyOwner`.
- Policy scope: all reservations on that unit (all policies sharing it).
- Cross-policy impact: yes — one reservation unit serves many policies.
- Attack scenario: owner re-points `paymaster` to an attacker contract;
  the attacker calls `settle` on live reservations with arbitrary amounts,
  decrementing `R_p` arbitrarily and corrupting reservation accounting.
- Mitigation: freeze `setPaymaster`/`setRegistry`/`setStreamController`
  while any reservation is live (SPECIFIED, not shipped).
- Evidence: TESTED — `test_CH27_reservationSetPaymasterTransfersSettleAuthority`
  (attacker settle reverts before re-point, succeeds after).

### CH-28 — Paymaster control-plane pointer re-points
- Source/destination: `GasPassPaymaster.setRegistry` / `setDefender` /
  `setStreamController` / `setReservation` / `setGuardian` /
  `setStream` / `clearStream` / `setLegacyPaymasterDataAllowed`.
- Asset/state: the policy source for all 11 validation checks; halt/cap
  inputs; settle target; stream reads; per-(policy,user) stream binding.
- Caller authority: paymaster `onlyOwner`.
- Policy scope: all policies on that paymaster.
- Cross-policy impact: yes — one paymaster serves many policies (CH-26 test).
- Attack scenario: compromised owner re-points `registry` to a malicious
  registry that returns attacker-chosen policies/caps/authorizations; or
  re-points `defender` to a contract whose `isPaused()` always returns
  false; or clears the reservation pointer to disable settle bookkeeping.
- Mitigation: P-FREEZE-B freeze (SPECIFIED, not shipped). Note S2-N10: the
  freeze as specified for `setPolicyAllowed` also freezes the safe direction
  (`true → false` de-allowlist = emergency cutoff); the row needs a
  direction split.
- Evidence: TESTED — `test_CH28_paymasterPointersRepointWhileFundedNoFreeze`
  (all four pointers re-point while holding a 10 ether deposit; no freeze
  check fires because none exists) and
  `test_CH28_paymasterStreamBindingSetAndClear`.

### CH-29 — Defender pointer + parameter re-points / disablement
- Source/destination: `SelfDefendingController.setRegistry` /
  `setPaymasterCaller` / `setGlobalSpendCap` / `setSpendRateThreshold` /
  `setSpendRateWindow` / `setMaxAttemptsPerWindow`.
- Asset/state: the source of `getTotalSpent` (CH-1 read) and of
  `getPolicyPaymaster` (gate for `recordAttempt`/`recordFailure`/
  `recordSpend`); who may call `markUsed`; global cap/threshold/window.
- Caller authority: `DEFAULT_ADMIN_ROLE`.
- Policy scope: system-wide (single defender instance in the deploy script,
  `scripts/DeployGasPass.s.sol:273`).
- Cross-policy impact: total — one defender gates every policy.
- Attack scenario: admin re-points `registry` to an attacker contract whose
  `getTotalSpent()` returns 0, disabling the global cap; or sets
  `globalSpendCap = 0` (unlimited), `spendRateThreshold = 0` (trip off),
  `maxAttemptsPerWindow = 0` (disabled). All are shipped 0-means-disabled
  semantics (S2-N6), so no code change is needed to disable the defences.
- Mitigation: freeze + timelock (both unshipped/nonexistent); at minimum,
  the 0-means-disabled semantics must be an explicit deployment decision,
  not a silent default.
- Evidence: TESTED — `test_CH29_defenderGlobalCapDisabledBySettingZero`
  (cap 0 re-enables validation after a 100 ether inflation) and
  `test_CH29_defenderRegistryRepointBreaksGlobalCapRead` (re-point makes the
  global-cap read revert).

### CH-30 — Shared halt channels
- Source/destination: defender `pauseAll` / `tripCircuitBreaker` /
  `resetCircuitBreaker` / `evaluateAndTrip`; paymaster `pause()` /
  `unpause()`; NFT `pause()` / `unpause()`.
- Asset/state: system-wide halt flag; per-paymaster halt flag; NFT
  transfer/mint availability.
- Caller authority: guardian-or-admin (pause/trip); admin-only (reset,
  unpauseAll, NFT pause); **anyone** (`evaluateAndTrip`).
- Policy scope: system-wide (defender) / per-paymaster / all token-gated
  policies (NFT).
- Cross-policy impact: total for the defender halt — one guardian key halts
  every policy; one `evaluateAndTrip` call by anyone trips the breaker once
  the spend rate exceeds threshold (which CH-32 can manufacture).
- Attack scenario: compromised guardian pauses the defender (all policies)
  and the paymaster; nobody but admin can unpause (asymmetric by design).
  Or: an attacker inflates the spend rate via CH-32, then any address calls
  `evaluateAndTrip` to trip the breaker — a permissionless halt.
- Mitigation: none on-chain; guardian key hygiene + timelocked admin are
  the only mitigations, and the timelock does not exist (CH-22).
- Evidence: TESTED — `test_CH30_guardianHaltsPaymasterAndDefenderButCannotUnpause`,
  `test_CH30_guardianCanTripBreakerAdminOnlyReset`,
  `test_CH20_defenderLedgerFabricationByAdminTripsBreaker`.

### CH-31 — `markUsed` replay-map write with no reader (dormant)
- Source/destination: `SelfDefendingController.markUsed` →
  `_usedHashes[hash] = true`.
- Asset/state: replay-protection map that nothing reads.
- Caller authority: admin or any allowlisted paymaster caller
  (`setPaymasterCaller`, admin-only).
- Policy scope: none today (no policy binding in the function).
- Cross-policy impact: none today; **latent**: if a future validation wires
  `isReplayed` in, any allowlisted caller can pre-mark legitimate
  `paymasterData` hashes and deny service — with no policy scoping in the
  function, the poisoning would be global.
- Attack scenario (latent): allowlisted caller marks the hash of a victim's
  pending `paymasterData`; victim's next validation rejects as replayed.
- Mitigation: either delete the map or, when wiring it in, bind the hash to
  (policyId, sender, gas bound, expiry) inside `markUsed` itself — the
  current docstring already demands this binding but the code does not
  enforce it.
- Evidence: TESTED — `test_CH31_markUsedWritesStateNothingReads` (hash marked
  used; a sponsored op still succeeds, proving no reader exists).

### CH-32 — Unbounded ledger-write amounts → global halt weapon
- Source/destination: `GasPassRegistry.recordSpend` (paymaster-only) and
  `SelfDefendingController.recordSpend` (paymaster-or-admin) with an
  unconstrained `amount` parameter → `_totalSpent` / `_spendPerMinute`.
- Asset/state: the shared global total (CH-1 read side) and the defender's
  spend-rate buckets.
- Caller authority: any policy's paymaster (registry) / any policy's
  paymaster or admin (defender).
- Policy scope: system-wide — one policy's paymaster halts every policy.
- Cross-policy impact: total availability. No money is stolen; all
  sponsorship stops.
- Attack scenario: compromised paymaster for policy `p` calls
  `registry.recordSpend(p, user, 100 ether)` directly (not via `postOp`);
  `checkGlobalCaps` returns false for every policy. Or the defender variant
  inflates the spend rate and anyone trips the breaker (CH-30).
- Mitigation: bound `recordSpend` amounts to the settled cost of an actual
  op (requires the EntryPoint to be the caller, or a `postOp`-only gate —
  neither exists: `postOp` is the only legitimate caller but the functions
  are public); or make `checkGlobalCaps` read a per-policy total (M-A
  rewire, undecided). No mitigation ships.
- Evidence: TESTED — `test_CH20_paymasterInflatesGlobalTotalToHaltEveryone`
  (100 ether inflation → `checkGlobalCaps` false for all) and
  `test_CH20_defenderLedgerFabricationByAdminTripsBreaker`.

### CH-33 — Sponsor lifecycle + authorization powers
- Source/destination: `GasPassRegistry.activatePolicy` / `pausePolicy` /
  `revokePolicy` / `authorizeUser` / `revokeAuthorization`.
- Asset/state: policy lifecycle status; per-(policy,user) authorization.
- Caller authority: sponsor-or-admin per policy.
- Policy scope: one policy (admission + availability).
- Cross-policy impact: none directly; indirect via shared deposit (a paused
  policy's deposit is still spendable by other policies on the same
  paymaster — S2-N2).
- Attack scenario: compromised sponsor revokes all users and pauses the
  policy (availability), or authorizes arbitrary users (admission, bounded
  by the policy's caps and the shared deposit).
- Mitigation: none specified; sponsor key hygiene. Note the freeze does not
  cover lifecycle functions (they are the emergency controls).
- Evidence: TESTED — `test_CH33_sponsorCanPauseRevokeAuthorizeAtWill`.

### CH-34 — Global entitlement-token re-point
- Source/destination: `GasPassRegistry.setEntitlementToken` →
  `entitlementToken` (all token-gated policies read it in
  `checkEntitlement`, `:677`).
- Asset/state: the NFT contract used for every token-gated policy.
- Caller authority: registry admin.
- Policy scope: all token-gated policies.
- Cross-policy impact: total for token-gated admission — one call changes
  `checkEntitlement` outcomes everywhere (fail-closed if the new address has
  no code; attacker-controlled if it is a malicious NFT).
- Mitigation: freeze + timelock (unshipped/nonexistent).
- Evidence: TESTED — `test_CH34_setEntitlementTokenRepointsAllTokenGatedPolicies`.

### CH-35 — Stream-controller owner lifecycle powers
- Source/destination: `GasStreamController.createStream` (creates quota),
  `pauseStream` / `unpauseStream`, `cancelStream` (terminal).
- Asset/state: stream quota, accrual, cancellation flag.
- Caller authority: stream `onlyOwner`.
- Policy scope: per-stream (one (policy,user) pair).
- Cross-policy impact: cancel is the demonstrated O-E1 trigger class —
  a mid-flight cancel produces a reverted-`postOp` charge (up to `W′` per
  op, deposit-charged, ledger-blank); see 8.5.4 re-audit §13 and
  `tests/integration/EntryPointInclusion.t.sol:505-570`.
- Attack scenario: owner cancels a live stream between a victim op's
  validation and inclusion; `postOp` reverts (`StreamDebitFailed`); the
  deposit is charged with no ledger entry (CH-16-adjacent).
- Mitigation: R-1 remediation (8.5.5's scope) + freeze on `cancelStream`
  while in-flight ops exist (SPECIFIED, not shipped).
- Evidence: SOURCE (re-audit + existing integration tests; not re-driven in
  this harness).

### CH-36 — Stream `setSpender` arbitrary authorization
- Source/destination: `GasStreamController.setSpender` → `authorizedSpenders`;
  `spendFromStream` debits `stream.spent`.
- Asset/state: stream accrued quota.
- Caller authority: stream `onlyOwner` (authorize); any authorised spender
  (debit).
- Policy scope: per-stream quota (availability, not funds — no EntryPoint
  movement occurs).
- Cross-policy impact: the debit bypasses paymaster validation entirely —
  no UserOp, no policy-cap check, no `maxSpendPerTx` bound. An authorised
  spender can exhaust a stream's quota so the legitimate user's ops fail
  validation for insufficient stream quota.
- Attack scenario: compromised stream owner authorises an attacker address;
  the attacker drains the stream's accrued quota to zero.
- Mitigation: freeze `setSpender` while the stream is live (SPECIFIED, not
  shipped); or require `spendFromStream` callers to be the paymaster only
  (would close CH-25 as well — a design decision, not shipped).
- Evidence: TESTED — `test_CH36_ownerAuthorizesArbitrarySpenderToDrainStreamQuota`.

## 4. Channels the design gets right (confirmed in this rebuild)

- CH-5 CLOSED — verified: `StakeManager.sol:112-145`, `withdrawTo` /
  `withdrawStake` key on `msg.sender`; only `pm_p` moves `D_p`/`St_p`.
- CH-11 bound exactly 0 — verified: `accruedQuota` reads stored
  `accruedCheckpoint` only (`GasStreamController.sol:416-430`).
- CH-1 correctly identified as the cross-policy coupling; CH-20 correctly
  identified as its write side (extended here to CH-32).
- CH-7 correctly CONDITIONAL on the freeze (verified the freeze is
  specified-only: grep `FROZEN` in `contracts/` returns zero hits).
- CH-3 is NOT in this list anymore: it was "correctly CONDITIONAL" in the
  8.5.4 re-audit's reading, but 8.5.5 proved the channel itself vacuous
  (`policyOf` has zero on-chain readers) and T-N5b in this phase proves by
  execution that `setTokenPolicy` is a no-op on-chain. A freeze cannot close
  a channel that does not exist; the row should be DELETED, not frozen.

## 5. What CH-9 ("shared roles") hides

The design excludes roles "by class (A5 — no control isolation claim)".
In the reference deployment the key collapse is worse than the exclusion
admits: `scripts/DeployGasPass.s.sol:200` defaults `params.owner` to
`params.admin`, and the SAME `params.owner` is paymaster owner, stream
owner, reservation owner, and NFT admin (`:278`, `:283`, `:295`, `:306`),
while `params.admin` (+ the deployer, by construction) holds
`DEFAULT_ADMIN_ROLE` on registry, defender, and TrustRegistry
(`:324-340`). In the default deployment **one address controls the entire
unit** — paymaster, stream, reservation, NFT, registry admin, defender
admin, trust admin. Any theorem that treats these as separate key-holders is
false for the reference deployment; any theorem that treats them as one
key-holder must say so and price the blast radius accordingly. See
`PHASE_8_5_6_THEOREM_B2.md`.

## 6. Completeness — why this inventory is still NOT PROVEN

The 36 channels above are the most complete enumeration produced so far, but
completeness is **NOT PROVEN**, for these stated reasons:

1. **Manual curation is not a proof.** The enumeration was produced by greps
   plus hand review of 6,859 lines. A hand review can miss a path; no
   formal method (symbolic execution, model checking) was applied, and none
   is available in this environment at $0 budget.
2. **Dynamic-call paths are unresolved.** The only raw call is
   `withdrawNative` (`to.call{value:}`), whose recipient is an arbitrary
   address supplied by the owner — the recipient's fallback code is
   unbounded. `withdrawStake` lacks `nonReentrant` while its siblings have
   it (S2 §3.4); a re-entrant call from a recipient contract during an
   unguarded `withdrawStake` is blocked only by `onlyOwner` (which fails
   unless the recipient IS the owner — possible when the owner is a
   contract). This path is NOT fully analysed.
3. **ERC-1155 receiver callbacks.** `safeTransferFrom` / `gift` invoke
   `onERC1155Received` on contract recipients. The callback can re-enter
   NFT functions that lack `nonReentrant` (OZ `safeTransferFrom` itself has
   none; `gift`/`burnEntitlement` have it). No theft vector was found in
   this review (balances update before the callback in OZ `_update`), but
   the callback surface is not exhaustively modelled.
4. **Off-chain actors are out of scope.** The SDK/relayer/bundler that calls
   `reserve`, `markValidated`, `markFailed`, and `evaluateAndTrip` is not
   in this repo; its key management and its failure modes are not enumerated
   here. The monitor (assumed in T6) does not exist in code
   (grep `MONITOR_ROLE` / `noteHeartbeat` in `contracts/` returns zero hits).
5. **The EntryPoint is treated as canonical.** EntryPoint v0.7.0 behaviour is
   taken from the vendored source; a chain-level divergence (e.g. Pharos
   Atlantic executing a different EntryPoint build) would invalidate
   CH-5/CH-16/CH-21. The deployed EntryPoint address is a constructor
   argument, not verified on-chain here.
6. **New code invalidates the inventory.** Any future wiring (TrustRegistry,
   `isReplayed`, a timelock) introduces channels not listed here (CH-24,
   CH-31 are the dormant instances of exactly this risk). The inventory is
   valid for HEAD `7275456` only (`contracts/` byte-identical to `e6c549d`).

## 7. Cross-check against the 8.5.5 enumeration (N1–N6, N8, N15) and CH-12–CH-25

Phase 8.5.5 (commit `7275456`, `PHASE_8_5_5_CHANNEL_INVENTORY.md`) independently
found 8 channels outside CH-1–CH-11 (N1–N6, N8, N15) plus corrections
(CH-3 false as stated, CH-8 understated, N9 clock, N11 callback). This
section maps every 8.5.5 channel and every re-audit channel to this
inventory. **The union is the inventory to close** — neither enumeration
alone is complete, and all three agree the completeness claim is refuted.

| 8.5.5 / re-audit ID | Channel | This inventory | Disposition |
|---|---|---|---|
| N1 | Shared EntryPoint deposit | CH-37 | Added here (was evidence under CH-26 only). FAIL (S); CLOSED-BY-ASSUMPTION (B), no deployment procedure. Demonstrated by 8.5.5 S3 test 3. |
| N2 | Shared defender breaker + spend buckets | CH-38 | Added here (was split across CH-30/CH-32). FAIL (S); CLOSED-BY-ASSUMPTION (B). Demonstrated by 8.5.5 S3 test 4. |
| N3 | Shared reserver | CH-17 | Already present (re-audit). FAIL under S **and** B — the design never splits the reserver role per policy. Demonstrated by 8.5.5 S3 test 5. |
| N4 | Stream controller: global spender set + global counter + single owner | CH-35/CH-36 | Present as owner powers + `setSpender`; the **global `streamCounter` id namespace** is new here as a sub-item of CH-35 (ids are controller-global, not per-policy). Latent (no caller today except via CH-7 auto-authorisation). |
| N5 | Global entitlement-token swap | CH-34 | Already present. FAIL under S **and** B (registry stays a shared singleton under Option B). Demonstrated by 8.5.5 S3 test 6. |
| N6 | NFT global pause | CH-30 | Already present (NFT pause listed as a halt surface in CH-30). FAIL under S **and** B. Demonstrated by 8.5.5 S3 test 7. |
| N7 | Paymaster pointer re-pointing | CH-28 | Already present. CONDITIONAL on the freeze (nonexistent). |
| N8 | `postOp` failure-swallow → global-total divergence | CH-14 + CH-20 | Present as the two halves; the **interaction** (a failed `recordSpend` inside `postOp` understates the global total so other policies' `checkGlobalCaps` admits spend that should be refused; trigger is a paymaster re-point while funded) is recorded here as a sub-item of CH-14. Demonstrated by 8.5.5 S3 test 9. CONDITIONAL on the M-A rewire under B. |
| N9 | Shared block clock | CH-39 | Added here. ACKNOWLEDGED (bounded to seconds). |
| N10 | `withdrawStake` without `nonReentrant` | CH-41 | Added here. **SETTLED by T-N10 this phase: NOT EXPLOITABLE by a non-owner attacker** (see CH-41). |
| N11 | ERC-1155 receiver callback | CH-40 | Added here (was a §6 limitation note only). ACKNOWLEDGED, bounded. |
| N12 | Bundle atomicity (CH-8 correction) | §2 correction | Applied: rejection + re-bundle, not one-bundle delay. |
| N13 | Paymaster native balance (unattributed inflow) | CH-12 | Already present. |
| N14 | Off-chain shared actors (single bundler, single SDK reserver key, single monitor key, single deploy-time admin/owner/guardian) | Scope note (§6.4) | EXCLUDED by class (A5/A6) for control/liveness; the on-chain footprints are N2/N3/N5. The bundler-beneficiary role in the §6.1 pause-drain is the material part — see `PHASE_8_5_6_VALUE_OUT.md` §4. |
| N15 | Direct `depositTo` inflow (B-FUND) | CH-12 / B-FUND IN-1 | Already present. FAIL as an omission (S); ACKNOWLEDGED-as-B-FUND (B). Demonstrated by 8.5.5 S3 test 8. |
| CH-12 | Paymaster native store `B_p` | CH-12 | Confirmed. |
| CH-13 | Stake lifecycle | CH-13 | Confirmed; extended by CH-41 (T-N10). |
| CH-14 | Recording failure (best-effort) | CH-14 | Confirmed; extended by N8 interaction. |
| CH-15 | Settle failure inside `postOp` | CH-15 | Confirmed. |
| CH-16 | Low-prefund charge path | CH-16 | Confirmed (also 8.5.5: INNER_REVERT_LOW_PREFUND unreachable on this binary — O-E1 T-9; the path remains the charge semantics if reached). |
| CH-17 | Shared reserver | CH-17 | Confirmed (= N3). |
| CH-18 | NFT channels beyond transfer | CH-18 | Confirmed; CH-3 portion REFUTED as stated (T-N5b). |
| CH-19 | Rollover epochs (three functions) | CH-19 | Confirmed. |
| CH-20 | Registry spend-ledger writes | CH-20 | Confirmed; extended by CH-32 (weaponised form). |
| CH-21 | EntryPoint `_compensate` + nonce | CH-21 | Confirmed. |
| CH-22 | Timelock operations (nonexistent) | CH-22 | Confirmed. |
| CH-23 | Deployer-retained admin | CH-23 | Confirmed. |
| CH-24 | Dormant TrustRegistry | CH-24 | Confirmed. |
| CH-25 | Direct `spendFromStream` by non-paymaster spender | CH-25 | Confirmed; extended by CH-36 (`setSpender`). |

**Three channels FAIL under Option B itself** (8.5.5, corroborated here): N3
shared reserver (CH-17), N5 global entitlement-token swap (CH-34), N6 NFT
global pause (CH-30). These are not deployment assumptions — they persist
under the per-policy topology because the registry, NFT, and reserver role
stay shared singletons under Option B. Any revised channel table that claims
Option B closes them is false.

## 8. Tests executed (disposable harness, `/tmp/s856-s2/`)

Command (from `/tmp/s856-s2`, Foundry 1.10.1, solc 0.8.24):

```
~/.foundry/bin/forge test -vv
```

Result: **36 passed, 0 failed, 0 skipped** (full log:
`/tmp/s856-s2/test-run.log`). Harness: `tests/S856S2.t.sol` (33 tests, each
with an explicit security assertion) + `tests/TN10.t.sol` (3 tests against
the REAL canonical EntryPoint v0.7.0 bytecode, etched from the repo fixture
and codehash-pinned) + `GasPassHarness.sol` (copied read-only from the repo's
`tests/helpers/`). No repo file was modified; no deployment, transaction,
key, or PHRS was used; $0.

Coverage map (test → channel): direct-deposit bypass, plain-transfer
`B_p`, `B_p`→`D_p` conversion → CH-12/B-FUND; `withdrawNative`,
`withdrawFromEntryPoint`, stake lifecycle, `withdrawEscrow` non-existence →
CH-12/CH-13/value-out; global-total inflation (registry + defender),
permissionless trip → CH-1/CH-20/CH-32/CH-30; paymaster re-point while
ACTIVE (revert) / PAUSED (success), two-policies-one-deposit → CH-26/CH-37;
reservation `setPaymaster` → CH-27; paymaster pointer re-points →
CH-28; defender cap disable + registry re-point → CH-29; guardian
pause/trip asymmetry → CH-30; `markUsed` dormant → CH-31; sponsor
lifecycle → CH-33; entitlement-token re-point → CH-34; stream spender
+ checkpoint + registry side effect → CH-36/CH-11/CH-25; reserve with
zero deposit (B-11 refutation) → CH-15-adjacent; NFT mint/rebind/gift/
expiry/transferable/burn/pause → CH-18; TrustRegistry dormant → CH-24;
rollovers + `releaseExpired` permissionless → CH-19; `postOp` idempotency
+ caller gate → S3-N2 support; **T-N5b** `setTokenPolicy` no-op on-chain →
CH-3 REFUTED as stated (by execution); **T-N10** `withdrawStake`
reentrancy → CH-41 NOT EXPLOITABLE by a non-owner (double-withdrawal
fails, legitimate withdrawal completes exactly once; owner-contract
cross-function re-entrancy succeeds but adds no power beyond direct owner
calls).

Specified but NOT executed: CH-14/CH-15/CH-16 failure paths as
end-to-end EntryPoint flows (the underlying semantics are verified from
canonical EntryPoint source; the existing
`tests/integration/EntryPointInclusion.t.sol` already drives the R-1
cancel path live against etched EntryPoint bytecode, and 8.5.5 ran 13
O-E1 tests + 9 B2-9 tests + 10 U-7 tests against the same fixture);
CH-35 cancel (same reason); the ERC-1155 callback re-entrancy surface
(§6.3); T-N1 per-policy deployment test (blocked: no deployment procedure
exists — 8.5.5 REGRESSION_TESTS §3.3).

## 9. Findings register (this document)

| ID | Finding | Status |
|---|---|---|
| S856-C1 | B2-9 completeness claim REFUTED again: 16 new channels CH-26–CH-41 beyond CH-12–CH-25 (11 found here, 5 from the 8.5.5 cross-check) | REFUTED (as a completeness claim) |
| S856-C2 | CH-1/CH-20 write is a weapon, not just a coupling: unconstrained `recordSpend` amounts halt all policies (CH-32) | PROVEN (test) |
| S856-C3 | Reference deployment collapses all control keys into one address by default (CH-9 hides this) | PROVEN (deploy script) |
| S856-C4 | `markUsed` is a live write with no reader; wiring it in later without binding the hash creates a global DoS vector (CH-31) | PROVEN (test: no reader) |
| S856-C5 | Inventory completeness remains NOT PROVEN (§6: manual method, dynamic calls, callbacks, off-chain actors, EntryPoint trust, future wiring) | NOT PROVEN |
| S856-C6 | CH-8 bound ("one bundle's execution time") still unquantified; CH-10 bound fails when `maxSpendPerTx == 0` | NOT PROVEN (bound) / REFUTED (zero-cap case) |
| S856-C7 | CH-3 REFUTED as stated and PROVEN by execution (T-N5b): `setTokenPolicy` is a no-op on-chain — `policyOf` has zero on-chain readers | REFUTED (as stated) / PROVEN (by execution) |
| S856-C8 | N3/N5/N6 FAIL under Option B itself (shared reserver, global entitlement-token swap, NFT global pause) — not deployment assumptions | FAIL (under S and B) |
| S856-C9 | T-N10 settles N10: `withdrawStake` reentrancy NOT EXPLOITABLE by a non-owner attacker (double-withdrawal fails; cross-function re-entrancy requires the owner to be a re-entrant contract and adds no power) | PROVEN (test, canonical EntryPoint) |
| S856-C10 | CH-1–CH-11 scorecard after this rebuild + 8.5.5: correct as stated 8, understated 1 (CH-8), false as stated 1 (CH-3), conditional on unshipped mechanisms 2 (CH-1(B), CH-7) | REFUTED (as a complete and correct table) |
