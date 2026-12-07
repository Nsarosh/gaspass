# Phase 8.5.6 — Updated Architecture (Simplification)

**Phase:** 8.5.6 Sergeant 3 (architecture simplification).
**Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `7275456` (Phase 8.5.5, DESIGN FAIL).
**Companions:** `PHASE_8_5_6_CONFIG_SCHEMA.md` (B-CONFIGURE rebuild),
`PHASE_8_5_6_PROOF_LEDGER.md` (reconciled ledger: baseline 29/33/15/8/4, extended 32/34/20/14/28 + 2 DISCHARGED, 130 rows — corrected in the coordinator's 8.5.7 revision).
**Mode:** DESIGN ONLY. No contract, SDK, script, test, or deployment file in the repo was modified.
No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.
**Closes (in part):** re-audit closer 7 (deployment procedure specified; O-F2 decided;
stake/native gates resolved) and closer 10 in part (A5 split table; timelock instantiation
specified; heartbeat mirror eliminated by design). Implementation NOT authorised.

## 0. Verdict

# CHOSEN: B-1:1 enforced (one paymaster + one deposit + one defender + one stream + one reservation per policy) + the 8.5.5 U-7 §7 treatment (two-sided validation check + ledger-based `min` withdrawal gate). Fallback: B-PM (paymaster-granularity accounting). REJECTED: the current singleton topology for any per-policy isolation claim.

The current topology — one paymaster, one defender, one stream, one reservation, one
registry, one NFT, one timelock-that-does-not-exist — cannot carry the claims made for it:
two policies bound to one paymaster share one 10-ether deposit (demonstrated live, S856
`test_twoPoliciesShareOnePaymasterDeposit`); the defender's cap/threshold/window are global
and the defender stores no `policyId`; the registry's `_totalSpent` is global and is read
by the defender (CH-1); the reserver is shared (N3); the entitlement token is registry-global
(N5); the NFT pause is global (N6). **The 8.5.1-MED-1 MUST-FIX (standing user order,
2026-12-07 ~23:02 Dhaka — "8.5.1-MED-1 MUST be fixed before the final submission — via
per-policy escrow or mandatory non-zero defender cap") is satisfied by this architecture
only in the sense that the design now specifies per-policy escrow (B-1:1, separate
deposits) AND a mandatory non-zero defender cap per policy (FG-5/FG-9) — it is NOT
satisfied by shipped code, and no implementation is authorised by this document.**

**Honest limit, stated up front:** B-1:1 closes N1 (shared deposit) and N2 (shared
defender) and the per-policy cap/threshold storage problem. It does NOT close N3 (shared
reserver), N5 (global entitlement-token swap), N6 (NFT global pause), N8 (`postOp`
failure-swallow as an interaction), N10 (`withdrawStake` reentrancy), or CH-1's write side
until the specific fixes in §9 ship. And under B-2″ clause (4), **liveness FAILs by design**:
per-policy isolation means a policy's own breaker halts its own policy — correlated halts
are not fixed by topology, they are the price of it. Any document that claims B-1:1
"fixes isolation" without naming (4) is overclaiming.

## 1. The topology that doesn't exist

**Finding (S856-ARCH-01, PROVEN):** NO per-policy deployment procedure exists anywhere in
the 8.5.4 package or the repo. The deploy script (`scripts/DeployGasPass.s.sol:268-313`)
deploys SINGLETONS: one registry (`:268`), one defender (`:273`), one stream (`:278`),
one NFT (`:283`), one paymaster (`:290`), one reservation (`:305`), one trust registry
(`:313`), under one `GASPASS_OWNER` / `GASPASS_ADMIN` / `GASPASS_GUARDIAN` (`:48-68`).
There is no function, script, or document that deploys a second paymaster, wires a second
defender, or binds a second policy to a second deposit. **Option B's isolation claims rest
on a 1:1 topology that has no deployment procedure — a topology that requires a procedure
that doesn't exist is not a topology.** This document specifies the procedure (§5); until
it is deployment-tested (T-N1), the 1:1 claim is SPECIFIED, not PROVEN.

## 2. The chosen topology (B-1:1 enforced + §7 treatment)

**Per policy `p`, one unit is deployed:**

| Component | Per policy | Shared | Why |
|---|---|---|---|
| `GasPassPaymaster` | **YES** (one per policy) | — | N1: separate `D_p` (EntryPoint deposit keyed by paymaster address) and separate `B_p` (native balance). Two policies can never spend each other's deposit. |
| `SelfDefendingController` | **YES** (one per policy) | — | N2: separate breaker; per-policy `C_p`/`T_p`/`W_def` (schema doc §9, resolution A). The existing global setters become per-instance setters — no defender code change. |
| `GasStreamController` | **YES** (one per policy) | — | N4 latent: per-policy spender set; the registry is auto-authorised only on the unit's own stream. |
| `SponsorshipReservation` | **YES** (one per policy) | — | N3: per-policy reserver scoping becomes structural (one reserver per policy, not one reserver for all policies). |
| `GasPassRegistry` | — | **YES** (one) | Policy records live here; `policyId` namespace is global. The registry's global counters (`_totalSpent`) are NOT used for per-policy decisions after the M-A rewire — see §3. |
| `GasPassNFT` | — | **YES** (one) | Token types live here; per-token pause replaces the global pause (§9). |
| EntryPoint v0.7.0 | — | **YES** (canonical, Pharos Atlantic) | Protocol-level; not ours to change. |
| `TimelockController` (OZ) | — | **YES** (one per deployment) | §9: instantiated with named proposer/executor/canceller and `minDelay`; owns all units. The deploy script currently deploys NO timelock (grep zero hits) while the design assumes one (CH-13). |

**What "enforced" means:** `createPolicy` REVERTS if the nominated paymaster is already
bound to another policy (F-U7-3, specified in 8.5.5 U7 §8; test T-N1 must prove it).
The funding gate (§4 of the schema doc) REVERTS if the policy's defender instance does
not hold exactly the derived `C_p`/`T_p`/`W_def`, if `maxSpendPerTx == 0`, if
`requiresReservation == false`, or if the defender is zero. **No policy can be funded
outside its unit.** A direct `depositTo` can still put money into a paymaster's EntryPoint
deposit (U-1 PROVEN, unpreventable) — but under B-1:1 that money lands in exactly ONE
policy's deposit, and the §7 treatment (below) prevents it from being spent or withdrawn
as if it were attributed funding.

**The §7 treatment (8.5.5 U7 §7, adopted verbatim — SPECIFIED, not built):**
Part 1 — two-sided validation check (`−δ ≤ SHORT_obs ≤ H_halt`, where
`SHORT_obs = (D0_p + N_p − X_p) − A_p − prefund_current`); Part 2 — ledger-based
withdrawal gate (`amount ≤ min(allow_ledger, allow_live)`); Part 3 — masking bound
PROVEN (gross ≤ ~0.0603 ether at R1, net ≤ H); Part 4 — gated rebaseline as a funding
event (re-runs the funding gate, emits `DepositRebaselined`, cannot silently absorb
surplus). Implementation obligations S-1–S-7 and falsification tests F-U7-1–F-U7-7 are
SPECIFIED, not built. **This architecture does not re-specify §7; it adopts it and names
the topology it depends on.**

**Key splitting — decided, not deferred:** the units are NOT owned by separate per-policy
keys. One `TimelockController` per deployment owns all units; the deployer multisig is the
proposer. Rationale: topology closes A1–A3 channels (a bug in `p` cannot touch `q`'s
deposit because the state is separate), not A5 channels (a malicious/compromised owner
can drain any unit — A5 is excluded by class, B2-2). Per-policy key splitting would add
N×3 key-management surfaces for zero additional A1–A3 isolation, and would make the
emergency pause (guardian) unworkable. The A5 exclusion is stated here, not hidden:
**under this architecture, the owner can still steal everything; the claim is that a bug
or a user cannot.**

## 3. O-F2 resolution — one ledger shape (N-CFG-3, SPECIFIED as a decision)

The 8.5.4 ledger shape is incoherent (S3-N1): `E_p` is defined twice — once as the
"escrow set aside" (WORST `C_p + H_p`, an amount that is NOT in the deposit) and once as
the "expected deposit" (`D0_p + N_p − X_p`, a balance of the live deposit). The two
definitions differ by `D_p` and are used interchangeably in the WORST `C_p + H_p` formula,
the D-1/D-13/FZ-3/B2-7 chains, and the GATE-HOT gates. **Decision (this document):**
- `E_p := D0_p + N_p − X_p` — the EXPECTED DEPOSIT, and nothing else. `D0_p` is the deposit
  at funding (snapshot at first funding; updated only by a gated rebaseline-as-funding-event);
  `N_p` is the NET paymaster-mediated deposit flow since last re-baseline (signed; `+=` on
  `depositToEntryPoint`, `−=` on `withdrawFromEntryPoint` — the S1 draft §2.3 semantics,
  adopted verbatim per closer 2); `X_p` is settled charges recorded in `postOp`.
- The "escrow set aside" reading of `E_p` is DELETED. GATE-HOT is restated without it:
  gate (0) `D_p − R_p ≥ H_p` (live); gate (1) `amount ≤ D_p − R_p − H_p`;
  gate (2) `amount ≤ E_p − R_p` AND `amount ≤ D_p − R_p − H_p` (the `min` of the ledger
  allowance and the live allowance — this IS the §7.2 `min` gate, and it is the only place
  `E_p` is read as a bound).
- D-1 is restated as: `A_p + X_p + SHORT_p ≥ D0_p + N_p − δ` — every wei is either still
  in the deposit, recorded as settled, recorded as reverted, or inside the masking error
  `δ` (PROVEN ~0.0603 ether gross, U-7g).
- `F_p` (the "float" / unaccounted outflow view) is defined as `F_p := D_p − E_p − SHORT_p`
  and is expected to be ≈ 0 within `δ`; it is a MONITORING quantity, not a gate input.
  (Under B-SLIM, `E_p ≡ 0` was a different deletion — B-SLIM is NOT chosen; see §4.)
- **Status:** SPECIFIED as a decision. The re-derivation of D-1, GATE-HOT, `SHORT_obs`,
  and the D-13 bound from the new definition is a proof task for the re-audit (closer 1),
  not claimed here. The 8.5.5 U7 §7 treatment is consistent with this shape and is not
  re-specified.

## 4. Alternatives compared

| Criterion | (A) Current singleton (shipped) | (B) B-1:1 enforced + §7 (CHOSEN) | (C) B-PM (paymaster-granularity accounting) | (D) B-1:1 with shared defender | (E) One global paymaster + global caps only |
|---|---|---|---|---|---|
| Security isolation (per-policy money) | FAIL — shared `D_p` (S2-N2 live); shared `_totalSpent` (CH-1); shared reserver (N3); global token (N5); global pause (N6) | PASS for N1/N2; N3/N5/N6 closed by §9 fixes; N8/N10 remain (named, not hidden) | PARTIAL — per-policy spend caps + total solvency; per-policy money independence DROPPED by design | FAIL — N2 persists (one breaker for all policies) | FAIL — no per-policy isolation at all; 8.5.1-MED-1 unaddressed |
| Implementation complexity | 0 (shipped) | MEDIUM — deployment procedure (§5) + funding gate + §7 treatment + §9 fixes; NO defender code change | LOW-MEDIUM — accounting change only; no new deployments | LOW — same deployments as (A) | LOW — delete per-policy machinery |
| Gas cost (per op) | Baseline | +0 per op (same validation path; the `min` gate is two reads + one comparison) | +1 read per op (paymaster-granularity totals) | Baseline | Baseline |
| Gas cost (per policy, deploy-time) | 0 | 4 deployments + wiring txs per policy (paymaster, defender, stream, reservation) — PHRS gas on Atlantic testnet; measured by T-N1 | 0 | 0 | 0 |
| Operational requirements | 1 owner/admin/guardian | 1 timelock + deployer multisig; per-policy funding-gate runs; per-policy `D0_p` snapshots | Same as (A) + paymaster-level accounting | Same as (A) | 1 owner; no per-policy ops |
| Testability | FAIL — cannot test per-policy isolation (shared state) | PASS — each unit testable in isolation; T-N1 is the deployment test | PASS (accounting-level) | FAIL — same as (A) for N2 | N/A (nothing to isolate) |
| Zero-budget feasibility | $0 | $0 USD; deploy gas is testnet PHRS (Atlantic faucet — NOT verified in this phase; T-N1 measures the actual cost and must name the funding source) | $0 | $0 | $0 |
| Pharos Atlantic compatibility | Deployed (singletons) | Same contracts, more instances; no new protocol dependency; EntryPoint v0.7.0 unchanged | Same contracts; accounting change only | Same contracts | Same contracts |
| Liveness (B-2″ clause 4) | FAIL by design (correlated halt) | FAIL by design (per-policy halt is the price of isolation) — STATED, not hidden | FAIL by design | FAIL by design | FAIL by design |
| Verdict | REJECTED for per-policy claims | **CHOSEN** | FALLBACK if per-policy deployment is operationally infeasible (owner decision, §10) | REJECTED | REJECTED |

**Why (B) over (C):** (C) is strictly weaker on the property the user ordered fixed
(8.5.1-MED-1: per-policy escrow OR mandatory non-zero defender cap). (C) keeps shared
money and caps the loss; (B) separates the money. (C) remains the fallback if the owner
judges per-policy deployment operationally infeasible — but that judgement must be recorded
in writing (§10, decision D-4), because it weakens the MED-1 fix from escrow to capping.
**Why not (D):** it keeps the single most dangerous shared component (the breaker) while
paying the deployment cost of (B). **Why not (E):** it deletes the property rather than
fixing it.

## 5. The per-policy deployment procedure (design only — N-CFG-2, SPECIFIED)

This procedure is the missing topology. It is written as a script specification; the
script itself is not written (implementation NOT authorised) and the procedure is not
deployment-tested (T-N1). Each step names its failure mode and its verification.

**Preconditions:** EntryPoint v0.7.0 live on Pharos Atlantic (chain 688689); one shared
`GasPassRegistry` deployed (or the existing one); one shared `GasPassNFT` deployed;
one `TimelockController` deployed with `minDelay` (≥ 86400 s recommended; exact value is
an owner decision, §10) and named proposer (deployer multisig), executor (`address(0)` —
anyone may execute after the delay, so execution cannot be censored by the proposer),
canceller (proposer). The deployer is NOT an admin of any unit after wiring (CH-9:
`_grantAdminRoles` must renounce the deployer's roles, or the deployer retains admin —
the deploy script currently does not renounce; the procedure requires renouncement).

**Per policy `p` (repeat for each new policy):**

| Step | Action | Verification (must pass before the next step) |
|---|---|---|
| 1 | Deploy `SelfDefendingController` (unit defender) with `registry` = shared registry, `owner` = timelock, `guardian` = timelock's guardian role. | Read `registry`/`owner`/`guardian` back from the deployment; confirm they match the procedure inputs. |
| 2 | Deploy `GasStreamController` (unit stream) with `registry` = shared registry, `owner` = timelock. | Read back; confirm. |
| 3 | Deploy `SponsorshipReservation` (unit reservation) with `registry` = shared registry, `streamController` = unit stream, `owner` = timelock. | Read back; confirm the reservation points at the UNIT stream, not a shared one. |
| 4 | Deploy `GasPassPaymaster` (unit paymaster) with `entryPoint` = canonical, `registry` = shared registry, `defender` = unit defender, `streamController` = unit stream, `owner` = timelock, `guardian` = timelock's guardian role, `validityWindow` = 900. | Read back all pointers; confirm each points at the UNIT components (this is the N7 check — a wrong pointer here is a cross-policy channel). |
| 5 | Wire the unit: `defender.setRegistry` (already set at deploy — verify, do not re-set); `paymaster.setReservation(unit reservation)`; `stream.setRegistry` (verify the auto-authorisation: the new registry is authorised as spender, the old revoked — `GasStreamController.sol:191-197`). | Read back `paymaster.reservation`, `stream.registry`, `defender.registry`; confirm the unit is closed (no pointer to any other unit's component). |
| 6 | Create the policy: `registry.createPolicy(...)` with `paymaster` = unit paymaster, `sponsor` = `sponsor(p)`, `requiresReservation = true`, `maxSpendPerTx ≠ 0`, all caps as derived (§7 of the schema doc). | Read the policy back via `getPolicy`; confirm every field matches the derivation. **If any field differs, STOP — do not fund.** |
| 7 | Derive `C_p`/`T_p`/`W_def` from the funding amount `D0_p` and the policy's caps (schema doc §7); set them on the UNIT defender via `setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` / `setMaxAttemptsPerWindow`. | Read the four values back from the defender; confirm they equal the derivation exactly. **Mismatch → STOP, do not fund (FG-5).** |
| 8 | `paymaster.setPolicyAllowed(policyId, true)` — binds the policy to its unit paymaster. | Read `paymaster.allowedPolicies(policyId)`; confirm `true`. **Also confirm no OTHER policy is allowlisted on this paymaster (F-U7-3 enforcement: one policy per paymaster).** |
| 9 | Authorise users: `registry.authorizeUser(policyId, user)` per user (each call is a separate transaction; there is NO count cap in shipped code — the procedure records the authorised-user count in the deployment record, and the `U*_p` fallback field (if mandated) enforces it). | Read the authorised set back (off-chain record; no on-chain count exists — the absence is a known gap, D-6). |
| 10 | **Funding gate (FG-1–FG-11, schema doc §10):** run the gate against the CURRENT policy, defender params, and funding amount. If it reverts, STOP — do not fund. | Gate passes (all 11 rules). Record `D0_p`, `FEE_CEILING`, the derivation, and the gate inputs in the deployment record. |
| 11 | Fund: `paymaster.depositToEntryPoint{value: D0_p}()` (owner/timelock). | Read `entryPoint.balanceOf(unit paymaster)`; confirm it equals `D0_p`. Record `D0_p` as the funding snapshot. |
| 12 | Activate: `registry.activatePolicy(policyId)`. | Read `getPolicy` status; confirm ACTIVE. The unit is live. |

**Failure modes (each is a STOP, not a warn-and-continue):** any read-back mismatch;
any gate revert; any pointer to another unit's component; a second policy binding to an
already-bound paymaster (reverts by F-U7-3); a funding amount that would make `C_p < W′_p`
(FG-6); a live base fee above `FEE_CEILING` (FG-8's sizing assumption). **Rollback:**
if a step fails after step 4, the unit paymaster holds no deposit (funding is step 11) —
the failed unit is abandoned (its paymaster is never allowlisted, never funded) and the
procedure restarts from step 1. There is no "repair in place" for a mis-wired unit.

**Cost note:** per policy, the procedure is 4 deployments + ~8 wiring/funding transactions.
The exact PHRS cost is measured by T-N1; this document does not assert a number. On
Atlantic testnet the cost is testnet PHRS, not dollars — the $0 budget is unaffected in
USD terms, but the PHRS must come from somewhere (faucet or a funded deployer wallet),
and T-N1 must name the source.

## 6. Minimal privileged setters (setter reduction)

The 8.5.4 inventory counts 103 strictly state-mutating functions (79 implemented + 24
inherited; ledger §5.1). This section removes or constrains the ones that are unnecessary
or unprovable. Every removal is a DESIGN decision (SPECIFIED), not a code change.

| Setter / mechanism | Current state | Decision | Reason |
|---|---|---|---|
| `paymaster.setRegistry` / `setDefender` / `setStreamController` / `setReservation` (`GasPassPaymaster.sol:818-856`) | Owner-only, re-pointable while funded (N7) | **Make constructor-immutable per unit.** Re-pointing is only needed for redeploys; a redeploy IS a new unit (§5). The four setters are deleted from the paymaster (or, if deletion is judged too invasive, frozen while `D_p > 0 OR R_p > 0` — the freeze key from FZ-3, which is itself NOT PROVEN maintainable; immutability is preferred precisely because it needs no freeze key). | Eliminates N7 structurally; eliminates the freeze-read circularity (S2-N14) for these pointers. |
| `defender.setRegistry` (`SelfDefendingController.sol:630`) | Admin, re-pointable (CH-1's write side) | **Constructor-immutable per unit** (same reasoning). | Eliminates the FZ-5 freeze row structurally. |
| `stream.setRegistry` (`GasStreamController.sol:191`) | Owner, auto-authorises the new registry as spender (N4) | **Constructor-immutable per unit.** The auto-authorisation becomes a deploy-time fact, not a runtime re-pointing. | Eliminates N4's re-pointing channel; the latent "registry is authorised yet never calls `spendFromStream`" remains (CH-7) and is closed by removing the registry from the spender set entirely (§9). |
| `registry.setEntitlementToken` (`GasPassRegistry.sol:811`) | Admin, registry-global (N5) | **Delete the global pointer; add a per-policy `entitlementToken` field to the policy struct** (new storage; set at `createPolicy`, changeable only via the field gate with `D_p == 0`). | N5: one admin call currently changes the entitlement gate for every token-gated policy or unwires them all. A per-policy pointer makes the blast radius one policy. |
| `nft.setTokenPolicy` (`GasPassNFT.sol:106`) | Admin, writes a mapping nothing on-chain reads (CH-3 vacuous) | **Delete the function and the `tokenPolicy` mapping** (or keep as an off-chain annotation with an explicit "informational only" comment — the shipped comment already says informational only; the deletion is preferred because a write that looks like a control is a trap for operators). | A setter that controls nothing is a hazard, not a feature. T-N5b proves the no-op. |
| `nft.pause()` / `unpause()` (`GasPassNFT.sol:132-139`) | Admin, GLOBAL (all tokenIds) | **Replace with per-token `pauseToken(tokenId)` / `unpauseToken(tokenId)`**; the global pause is deleted. (N6.) | One admin call currently blocks mints and transfers for every token type. Per-token pause makes the blast radius one token type. |
| `nft.setTokenExpiry` / `setTokenTransferable` | Admin, per-token | **KEEP** — already per-token; the granularity is right. | No change needed. |
| `defender.setGlobalSpendCap` / `setSpendRateThreshold` / `setSpendRateWindow` / `setMaxAttemptsPerWindow` | Admin, global | **KEEP as per-instance setters** (resolution A — the "global" in the name becomes "per-unit"). Their 0-means-disabled semantics are KEPT (schema doc §4) — the funding gate (FG-5) is what enforces non-zero values, not a setter shape check. | No defender code change; the funding gate carries the enforcement. |
| `registry.authorizeUser` | Sponsor/admin, no count check (D-6) | **KEEP the function; add an enforced count cap `U*_p` ONLY if the FG-8 mandate is not adopted** (schema doc §7 fallback). Under the mandate, the count is recorded off-chain and the race term is gone. | The function is needed; the missing count is only load-bearing if the mandate is dropped. |
| `registry.setPolicyAllowed` (paymaster-side) | Owner | **KEEP; split the freeze direction** — `false → true` frozen while funded; `true → false` ALWAYS permitted (emergency cutoff must never be frozen; schema doc §3.3 M-05). | The 8.5.4 freeze froze both directions; freezing the cutoff is a safety bug. |
| `paymaster.pause()` / `unpause()` (`:947-960`) | Guardian can pause, NOT unpause | **KEEP as is** (asymmetric by design). | The asymmetry is the point: a compromised guardian can halt but cannot resume. |
| `paymaster.withdrawFromEntryPoint` / `withdrawStake` / `withdrawNative` | Owner, arbitrary `to` | **Replaced by the value-out design in §9** (timelock-only drain + custody + balance). The three functions' current signatures (arbitrary `to`) are DELETED as specified. | Arbitrary-`to` withdrawals are the U-7e / pause-drain / custody holes. |
| `registry.rollover()` / `rolloverHour()` / `rolloverWindow()` | Permissionless, monotone-forward | **KEEP** — but the B-STALE clock is fixed to `block.timestamp` (no stored-epoch staleness) and the heartbeat mirror is NOT created (§8). | The functions are needed; the staleness problem is in what READS them, not in the functions. |
| `TrustRegistry` (whole contract) | Dormant, zero on-chain callers | **EXCLUDED from deployment** (architecture doc §8). The contract file is kept (deletion is a bigger step); the deploy script no longer deploys it and no unit points at it. | 462 lines of dormant code with a `trustScore` oracle nobody calls. Revisit the moment trust is wired in — the exclusion is load-bearing. |
| `Ownable2Step` / `AccessControl` inherited setters (`transferOwnership`, `grantRole`, `revokeRole`, `renounceRole`, `renounceOwnership`) | Inherited, 24 mutating | **Constrain by role, not by deletion:** ownership transfer is timelock-only (T1–T5, C-10); `renounceOwnership` / `renounceRole` are FROZEN while any policy is funded (C-10); the deployer's roles are RENOUNCED at deploy time (CH-9). | Inherited setters cannot be deleted without forking OZ; they are constrained by the timelock + freeze. |

**Net effect on the mutating count:** −4 paymaster pointer setters (deleted), −1 defender
`setRegistry` (deleted), −1 stream `setRegistry` (deleted), −1 registry `setEntitlementToken`
(replaced by a struct field), −1 NFT `setTokenPolicy` (deleted), −1 NFT global `pause`/`unpause`
(replaced by 2 per-token functions: net +1), −3 value-out functions (replaced by 1 drain:
net −2), −1 TrustRegistry deployment (whole contract excluded). Roughly 103 → ~93 mutating
functions, with the blast radius of the remainder reduced to one policy per unit. The exact
count is re-derived by the re-audit after implementation; this document does not claim a
final number.

## 7. Separation of stake, deposit, float, and policy accounting

One table, four buckets, no shared state between them. This is the accounting shape the
funding gate (§10 of the schema doc) and the §7 treatment read.

| Bucket | Where it lives | Who can move it | Invariant |
|---|---|---|---|
| **Stake `St_p`** | EntryPoint `deposits[paymaster]` stake record (`StakeManager.sol:73-127`), per paymaster | `addStake` (owner, ≥ 0.1 ether, delay ≥ 3600 s); `unlockStake` (owner); `withdrawStake` (owner — see §9: timelock-only drain + `nonReentrant`) | Stake is NEVER spendable as sponsorship and NEVER part of `D_p`/`F_p`. A paymaster with `St_p > 0` and `D_p == 0` is a staked-but-unfunded unit — it cannot sponsor. |
| **Deposit `D_p`** | EntryPoint `deposits[paymaster].deposit` (live balance `A_p`), per paymaster | IN: `depositToEntryPoint` (owner, mediated) + `entryPoint.depositTo` (anyone, unmediated — U-1); OUT: EntryPoint settlement charges + `withdrawFromEntryPoint` (see §9) | `D_p` is the ONLY spendable bucket. `D_p − R_p ≥ H_p` at all times (gate 0). |
| **Float `F_p`** | Ledger (new state, per policy — the §7 treatment's `D0_p`, `N_p`, `X_p`, `SHORT_obs`) | Written ONLY by the funding gate, `postOp` (settled charges → `X_p`), and gated rebaseline (funding event) | `A_p + X_p + SHORT_p ≥ D0_p + N_p − δ` (restated D-1, §3). `F_p` is a MONITORING quantity, never a gate input. |
| **Policy accounting** | Registry counters, per policy: `_policySpent`, `_userSpent`, quota, budget, daily spend, tx counts | `recordSpend` (paymaster-only, `GasPassRegistry.sol:755-761`) | Counters are per-policy; the GLOBAL `_totalSpent` is NOT read for per-policy decisions after the M-A rewire (see below). `recordSpend` failure inside `postOp` is caught and swallowed (N8) — the failure is recorded off-chain via the `SpendFailed` event, and the op is charged anyway (the bundler is paid; the ledger is marked). |

**The M-A rewire (B2-7, branch CHOSEN):** retire the global read. `checkGlobalCaps`
(`SelfDefendingController.sol:470-474`) currently reads `registry.getTotalSpent()` (the
global total, CH-1). Under B-1:1 the defender reads the policy's OWN totals
(`getPolicySpent(policyId)` + `getTotalSpent` is deleted as a defender input, or the
defender is given the `policyId` at deploy time and reads only that policy's counters).
The alternative branch (restate B-SETTLED so the global read is harmless) is REJECTED:
it keeps a global coupling in the hottest path of the most security-critical check for
no benefit. **Status:** SPECIFIED. The rewire is a code change in the defender + registry
(new view `getPolicySpent` if it does not exist — verify against the registry ABI before
implementation; the re-audit owns that check).

**Native balance `B_p` (N13):** plain transfers to a paymaster land in `B_p`, emit no
`Deposited` event, and are invisible to `SHORT_obs` (S3-N3). Rule (SPECIFIED): **`B_p`
is transit-only — it must be 0 at rest.** Any `B_p > 0` found by the monitor is an alert;
the funding procedure sweeps `B_p` into `D_p` (via `depositToEntryPoint`) or out (via the
drain, §9) before activation, and the monitor treats a nonzero `B_p` at rest as a
miswiring signal, not as spendable float.

## 8. What was removed and why

| Removed | Why | What replaces it |
|---|---|---|
| `feeCeiling` as a per-policy field | No storage exists; a fee ceiling is a chain property, not a policy property (schema doc §8) | Deployment-wide `FEE_CEILING` constant, recorded in the deployment record, re-checked at every funding/rebaseline |
| `maxUsers` / `U_p` | No such field exists; every formula using it is anchored to nothing (S856-CFG-03) | The FG-8 mandate (`requiresReservation == true` at funding) removes the race term the `U_p` bound existed for; the `U*_p` fallback field exists only if the mandate is dropped |
| The 8.5.4 §2.1 schema | False in five of ten rows (schema doc §2) | The rebuilt schema (schema doc §3) |
| The 8.5.4 §5 `updatePolicy` table | Not exhaustive (S2-N7); direction-wrong for `maxSpendPerTx → 0` (S2-N17) | The corrected complete table, derived from `isLoosening()` (schema doc §6) |
| B-SLIM (`E_p ≡ 0`) | Gate (2) is unexecutable under it (S2-N11); it deletes the ledger the §7 treatment needs | The single `E_p` definition (§3) |
| The "escrow set aside" reading of `E_p` | Incoherent with the "expected deposit" reading (S3-N1) | `E_p := D0_p + N_p − X_p`, expected deposit only (§3) |
| Global defender params as per-policy caps | No per-policy storage home; one deployed defender (S2-N6) | One defender per policy (resolution A, schema doc §9) |
| The heartbeat mirror (paymaster-side `lastHeartbeatAt_pm` + `noteHeartbeat`) | **Correction (S856-ARCH-02): no heartbeat symbol exists in shipped contracts** — grep `Heartbeat|heartbeat|noteHeartbeat|lastHeartbeat` in `contracts/` returns zero hits at HEAD `7275456`. The mirror is a design-only mechanism (B-STALE, S1-N4) that was never implemented. The design choice is: **never create it.** When the heartbeat mechanism is implemented, the heartbeat is stored ONLY on the defender and the paymaster reads it via a defender view, following the existing `isCircuitBreakerTripped()` try/catch pattern (`GasPassPaymaster.sol:1074, 1127, 1289`). One writer, one reader, no mirror, no caller/atomicity problem. | Defender-stored heartbeat + paymaster view read |
| The stored-epoch clock (B-STALE reads stored `currentDay`/`currentHour`/`_currentWindowEpoch`) | Stored epochs go stale; validation must read wall-clock | B-STALE clock fixed to `block.timestamp` (closer 11); `rollover()` functions remain for the counters, but liveness reads use timestamps |
| `TrustRegistry` from deployment | Dormant (zero on-chain callers); 462 lines; the deploy script deploys it for nothing | Excluded from the deploy script; revisited the moment trust is wired in |
| The `postOpReverted` retry | REFUTED — `postOp` is called exactly once in canonical v0.7.0 (8.5.5 OE1 §6.1); no retry exists | Deleted from the design's vocabulary |
| The "15 setters" / "105 externally callable" headlines | Both false (ledger §5.1: 103 mutating; 151/197/242 by method) | The method-by-method decomposition (ledger §5.1) |
| The event-count detector (U-7 closer (a)) | REFUTED as specified — EVM code cannot read events; `Deposited` carries no sender/amount (U-7a) | The §7 treatment (two-sided check + `min` gate) |
| The SDK/frontend-restriction and documentation-promise mitigations for U-7 | Rejected in 8.5.5 U7 §8.3 (they constrain the wrong layer) | On-chain mechanisms only |
| The `reservation == 0` fail-closed freeze rule | Permanently freezes legitimately reservation-less units (S2-N14) | FG-10: `reservation == 0` permitted; the freeze read for such units is `R_p == 0` (vacuously true) |

## 9. Exact proposed code changes (design only — implementation NOT authorised)

Each change names the file, the function, and the exact new behaviour. None is implemented
by this document. The coordinator owns the implementation decision; the re-audit owns the
verification.

1. **`contracts/GasPassRegistry.sol` — `createPolicy` (`:342`):** add the F-U7-3
   enforcement — revert `PaymasterAlreadyBound` if `policyOfPaymaster[paymaster] != 0`
   (new mapping, set on creation, never cleared — a paymaster is bound once, forever).
   Add the per-policy `entitlementToken` field to the struct (replacing the registry-global
   pointer, §6) — set at creation, changeable only via `updatePolicy` with `D_p == 0`.
2. **`contracts/GasPassRegistry.sol` — `updatePolicy` (`:417`):** the field gate calls
   `isLoosening()` (unchanged) AND the FG-7 rule: lowering `maxSpendPerTx` to 0 requires
   `D_p == 0` (not merely PAUSED). `status` remains unchangeable here (`:439`).
3. **`contracts/GasPassRegistry.sol` — `authorizeUser` (`:453`):** unchanged, unless the
   FG-8 mandate is dropped — in which case add the `U*_p` count check (new policy field
   `maxUsers` — the ONLY legitimate introduction of that name — enforced here).
4. **`contracts/GasPassRegistry.sol` — `setEntitlementToken` (`:811`):** DELETED (replaced
   by the per-policy field, change 1).
5. **`contracts/GasPassRegistry.sol` — `recordSpend` (`:755`):** unchanged in behaviour;
   add a `SpendFailed` event emission path for the `postOp` catch branch (N8) so a
   swallowed record failure is monitor-visible. (The failure is still swallowed — the
   op is charged anyway — but it is no longer silent.)
6. **`contracts/GasPassRegistry.sol` — new views:** `getPolicySpent(bytes32)` (per-policy
   total, for the M-A rewire); `getPolicyOfPaymaster(address)` (for F-U7-3). Verify
   against the existing ABI before adding (the re-audit owns that check).
7. **`contracts/GasPassPaymaster.sol` — funding gate (NEW function, e.g.
   `checkFundingGate(bytes32 policyId, uint256 amount)`):** enforces FG-1–FG-11 (schema
   doc §10) before any `entryPoint.depositTo` call. Called by `depositToEntryPoint` and
   by `rebaselineDeposit()` (change 12).
8. **`contracts/GasPassPaymaster.sol` — pointer setters (`:818-856`):** DELETED
   (`setRegistry`, `setDefender`, `setStreamController`, `setReservation`) — pointers are
   constructor-immutable per unit (§6). The constructor already takes them; no new
   parameter is needed.
9. **`contracts/GasPassPaymaster.sol` — `depositToEntryPoint` (`:966`):** calls the funding
   gate (change 7) before `entryPoint.depositTo`; updates `N_p` (`+= amount`) and emits
   `DepositRecorded(policyId, amount, N_p)`.
10. **`contracts/GasPassPaymaster.sol` — `withdrawFromEntryPoint` (`:974`):** signature
    changed to `withdrawFromEntryPoint(uint256 amount)` (NO `to` parameter — custody,
    W-7); recipient is `sponsor(policyId)` derived live; amount gated by the §7.2 `min`
    gate (`min(allow_ledger, allow_live)`); `nonReentrant` kept; `N_p` updated (`−= amount`);
    emits `WithdrawalRecorded`. **Timelock-only:** callable only by the timelock (owner is
    the timelock — no code change needed beyond the timelock owning the unit).
11. **`contracts/GasPassPaymaster.sol` — `withdrawStake` (`:1013`):** add `nonReentrant`
    (T-N10 to prove exploitability first — the guard is added regardless, because the
    absence is PROVEN and the exploitability is NOT PROVEN; a missing guard on a
    whole-stake arbitrary-`to` withdrawal is not a bet worth taking); signature changed to
    `withdrawStake()` with recipient `sponsor(policyId)` derived live (no `to` parameter);
    timelock-only. **Note:** stake withdrawal is a whole-stake operation (no amount
    parameter exists in the EntryPoint), so no amount-based gate can bind it — the gate
    is the timelock + the custody rule, not a number.
12. **`contracts/GasPassPaymaster.sol` — `withdrawNative` (`:1020`):** signature changed to
    `withdrawNative(uint256 amount)` (no `to`); recipient `sponsor(policyId)`; amount
    `≤ B_p` (the balance rule — the "(0)+(1) on adjusted float" forms are deleted as
    undefined, S2-N3/S2-N4); `nonReentrant` kept.
13. **`contracts/GasPassPaymaster.sol` — `setPolicyAllowed` (`:873`):** unchanged in code;
    the freeze direction is split by policy (schema doc §3.3 M-05): `false → true` frozen
    while funded; `true → false` always permitted.
14. **`contracts/GasPassPaymaster.sol` — `rebaselineDeposit()` (NEW function):** specified
    as a funding event (8.5.5 U7 §7.4): re-runs the funding gate (change 7), emits
    `DepositRebaselined`, and CANNOT silently absorb surplus — a rebaseline that would
    absorb unattributed surplus above `δ` triggers the lower-side halt instead.
15. **`contracts/GasPassPaymaster.sol` — `validatePaymasterUserOp` (`:1261`):** add the
    §7.1 two-sided validation check (`−δ ≤ SHORT_obs ≤ H_halt`, computed from the ledger
    + live `A_p` + `prefund_current`); add the `postOp` try/catch with the `SpendFailed`
    event (change 5). `validatePaymasterUserOp` remains `view` — the two-sided check
    reads state only (no writes), so the `view` property is preserved.
16. **`contracts/SelfDefendingController.sol` — `setRegistry` (`:630`):** DELETED
    (constructor-immutable, §6). **`checkGlobalCaps` (`:470`):** re-pointed at per-policy
    totals via the M-A rewire (§7) — reads `registry.getPolicySpent(policyId)` for the
    unit's policy (the defender stores its `policyId` at deploy time — new immutable
    field). The 0-means-disabled semantics are KEPT.
17. **`contracts/GasStreamController.sol` — `setRegistry` (`:191`):** DELETED
    (constructor-immutable, §6). **Spender set:** the registry is REMOVED from the
    auto-authorised spender set (CH-7 — the registry never calls `spendFromStream`);
    spenders are the unit's paymaster only.
18. **`contracts/SponsorshipReservation.sol`:** per-policy scoping becomes structural
    (one reservation contract per policy, §2). `releaseAll` (`:600-616`) is added to the
    C-8 decrement set (the 8.5.4 omission). No function signature changes specified here
    beyond the per-policy deployment.
19. **`contracts/GasPassNFT.sol` — `setTokenPolicy` (`:106`) + `tokenPolicy` mapping:**
    DELETED (CH-3 vacuous). **`pause()`/`unpause()` (`:132-139`):** replaced by
    `pauseToken(tokenId)` / `unpauseToken(tokenId)` (N6). `setTokenExpiry` /
    `setTokenTransferable` kept.
20. **`contracts/TrustRegistry.sol`:** EXCLUDED from deployment (§8). No code change.
21. **`scripts/DeployGasPass.s.sol`:** rewritten to the §5 procedure — deploys the shared
    registry + NFT + timelock once, then one unit (defender + stream + reservation +
    paymaster) per policy, wires it, runs the funding gate, funds, activates. The deployer
    RENOUNCES its roles after wiring (CH-9). The timelock is INSTANTIATED (it does not
    exist today) with `minDelay` ≥ 86400 s, proposer = deployer multisig, executor =
    `address(0)`, canceller = proposer.
22. **`sdk/`:** NO CHANGE. The SDK reads the same ABIs; the new functions (`checkFundingGate`,
    `rebaselineDeposit`, `getPolicySpent`, `getPolicyOfPaymaster`, `pauseToken`) are
    additive. The SDK must NOT be used to bypass the funding gate (it cannot — the gate
    is on-chain).

**What is deliberately NOT changed:** the defender's 0-means-disabled setter semantics
(the funding gate enforces non-zero, not the setters); the `validate()` checks (they are
correct as far as they go — the gap is the missing funding gate, not `validate()`);
`isLoosening()` (it is the correct direction oracle — the 8.5.4 table should have been
derived from it, and now is); the EntryPoint interface (canonical v0.7.0, not ours);
the registry's stored-epoch counters (the B-STALE fix is in what READS them, not in the
counters).

## 10. Owner decisions (exact wording — these are OWNER decisions, not technical TODOs)

The following decisions cannot be taken by an agent. Each is stated with the exact wording
the owner is asked to confirm. No implementation step in §9 may begin before decisions
D-1 and D-2 are recorded, because they determine whether the design is implementable at
all.

**D-1 — O-E1, closer (b) (the trigger):**
> "I accept that no attacker-reachable real-`handleOps` `postOp`-revert trigger has been
> demonstrated, and I authorise the design to proceed on closer (b): the B-DRAIN v2 halt
> is restated as defence-in-depth (it engages only if a trigger is ever found), and the
> float rule is restated so it does not depend on an unproven trigger. I understand the
> trigger class has been demonstrated twice in real `handleOps` but only via owner-gated
> actions, and that no A1-reachable trigger is known."
>
> ALTERNATIVE (if the owner does not accept (b)): "I authorise funding the hunt for an
> A1-reachable trigger (a dedicated red-team run against the shipping binary on a local
> fork, with the trigger class from the re-audit probe as the starting point). No design
> work on B-DRAIN v2 proceeds until the hunt reports."

**D-2 — U-7, bounded mitigation (the money):**
> "I accept bounded mitigation for U-7: the §7 treatment (two-sided validation check +
> ledger-based `min` withdrawal gate + B-1:1 topology) bounds the masking error to
> ~0.0603 ether gross at R1 and net ≤ H, and I accept that full B-FUND closure is
> impossible under per-policy accounting over a shared per-paymaster deposit — which is
> why the topology is B-1:1, not shared. I understand the §7 treatment is specified, not
> built, and that no implementation is authorised by this document."
>
> ALTERNATIVE: "I authorise funding the §7 treatment's implementation and its falsification
> tests F-U7-1–F-U7-7, and I accept that the design remains FAIL until they pass."

**D-3 — O-F2, the ledger shape:**
> "I adopt the single `E_p` definition in §3 (`E_p := D0_p + N_p − X_p`, expected deposit
> only; the 'escrow set aside' reading is deleted) and I accept that the re-derivation of
> D-1, GATE-HOT, and the D-13 bound from it is a proof task for the re-audit, not a claim
> made by this document."

**D-4 — B-PM fallback (the operational judgement):**
> "I judge per-policy deployment (4 deployments + ~8 transactions per policy, §5) to be
> operationally feasible / NOT feasible [delete one]. If NOT feasible, the architecture
> falls back to B-PM (paymaster-granularity accounting: per-policy spend caps + total
> solvency, per-policy money independence dropped), and the 8.5.1-MED-1 fix is recorded
> as capping, not escrow."

**D-5 — Timelock `minDelay` and key roles:**
> "I set the `TimelockController.minDelay` to [86400 seconds / other: ___], the proposer
> to [deployer multisig address: ___], and I confirm the deployer renounces its roles
> after wiring (CH-9). I understand the timelock does not exist today and must be
> deployed as part of the §5 procedure."

**D-6 — `FEE_CEILING` (the sizing constant):**
> "I set the deployment-wide `FEE_CEILING` to [___ wei/gas], based on the live Atlantic
> base fee at deploy time plus a safety multiple of [___]. I understand that if the live
> base fee exceeds `FEE_CEILING`, new fundings and rebaselines revert (fail-closed) until
> the constant is re-set, and that existing funded policies are unaffected."

## 11. Residual risks (input to the coordinator's register — built on R-01–R-40, NONE CLOSED)

This section does not replace `PHASE_8_5_5_RESIDUAL_RISKS.md` (R-01–R-40, none closed);
it maps this architecture's decisions onto it and adds the new risks this architecture
introduces. The coordinator owns the final register.

| Risk | Source | This architecture's effect |
|---|---|---|
| R-25 (8.5.1-MED-1, Critical, OPEN) | No per-policy escrow / no mandatory non-zero defender cap | ADDRESSED BY DESIGN (B-1:1 + FG-1/FG-5/FG-9), NOT by code. Remains OPEN until §9 ships and T-N1 passes. |
| R-23 (pause-drain, Critical) | The §6.1 pause-drain moves deposit value to the EntryPoint beneficiary (the bundler), NOT to `sponsor(p)` — custody bounds withdrawals, not charges | UNCHANGED by topology (the drain is a charge, not a withdrawal). The §7.1 two-sided check bounds it (`SHORT_obs ≤ H_halt`); the pause itself is the trigger. The owner must understand: pausing does not protect the deposit from the pause-drain. |
| R-01–R-04 (O-E1 family) | Unproven trigger; owner-gated trigger class | UNCHANGED. Owner decision D-1. |
| R-05–R-12 (U-7 family) | Shared deposit, direct deposit, dust-splitting, rebaseline laundering | NARROWED by B-1:1 (shared-deposit double-counting is structurally impossible — one deposit per policy) and BOUNDED by §7 (masking ≤ ~0.0603 ether gross). Direct deposit into a unit's paymaster remains possible (U-1) but is bounded by the `min` gate. |
| R-13–R-20 (B2-9 / channel family) | N3/N5/N6/N8/N10/CH-12–CH-25 | N3/N5/N6 addressed by §9 changes (SPECIFIED, not built). N8 addressed by the `SpendFailed` event (monitor-visible, not silent) + the M-A rewire. N10 addressed by the `nonReentrant` + custody change (SPECIFIED; T-N10 to prove exploitability). CH-12–CH-25: Annex C carries the union; closure requires a revised CH table + independent re-enumeration. |
| R-21–R-24 (freeze / setter family) | Freeze key unmaintainable; pointer re-pointing; `renounceOwnership` | NARROWED by constructor-immutability (§6) — the freeze key problem is bypassed for the four paymaster pointers + `setRegistry`, not solved in general. The general freeze key (FZ-3) remains NOT PROVEN. |
| R-26–R-30 (gas family) | FRAME, 650k floor, validation floor, 14B–22B unexecuted | UNCHANGED. N-GAS-1 SPECIFIED. |
| R-31–R-40 (ops / deployment family) | No deployment procedure; no timelock; deployer-retained admin; shared clock | NARROWED: procedure specified (§5), timelock instantiation specified (§9 change 21), deployer renouncement specified (CH-9). All SPECIFIED, not built/tested. |
| **S856-ARCH-03 (NEW)** | Per-policy deployment multiplies the deploy-time attack surface: 4 contracts per policy, each with a constructor; a mis-wired unit (wrong pointer) is a cross-policy channel (N7) | MITIGATED by the §5 read-back verifications (every pointer read back before funding) and by the rule that a mis-wired unit is abandoned, never repaired in place. The residual is operator error at deploy time — the procedure is the control, and it is not yet tested (T-N1). |
| **S856-ARCH-04 (NEW)** | Per-policy deployment multiplies PHRS deploy cost; if the deployer wallet runs out of testnet PHRS mid-procedure, a policy is left half-deployed | MITIGATED by the ordering (funding is step 11, after all wiring) — a half-deployed unit holds no deposit. The residual is operational: T-N1 must measure the cost and name the PHRS source. |
| **S856-ARCH-05 (NEW)** | The shared registry remains a single point of failure for ALL policies (policy records, counters, `recordSpend` caller gate). A registry bug affects every unit. | ACKNOWLEDGED, not fixed: splitting the registry per policy would fragment the `policyId` namespace and is rejected as disproportionate. The registry is the one shared component that must be correct; it is the highest-value re-audit target. |
| **S856-ARCH-06 (NEW)** | Constructor-immutability (§6) means a mis-deployed unit cannot be repaired — it must be abandoned and re-deployed. If the deploy script has a systematic error, EVERY unit is mis-deployed. | MITIGATED by the §5 read-back verifications + the rule that funding never happens before verification. The residual is that the verifications are only as good as the procedure's author — T-N1 (deployment test) is the control. |

## 12. Test plan for the new architecture (SPECIFIED, not built)

| Test | What it proves | Status |
|---|---|---|
| T-N1 (per-policy deployment test) | The §5 procedure deploys two units; each policy's deposit is separate; a second policy binding to an already-bound paymaster reverts (F-U7-3); read-back verifications catch a deliberately mis-wired pointer | SPECIFIED (8.5.5 N-B29-3). Runnable only after the procedure is scripted. |
| F-U7-1–F-U7-7 | The §7 treatment's falsification tests (direct deposit, double-count, allowance inflation, dust-split, arbitrary-`to` recovery, selfdestruct surplus, rebaseline laundering) | SPECIFIED (8.5.5 U7 §8). |
| T-N10 | `withdrawStake` reentrancy exploitability (or its absence) | SPECIFIED (8.5.5 N-B29-1). Runnable against shipped code NOW — the cheapest next run. |
| T-N5b | `setTokenPolicy` is a no-op on-chain (`policyOf` zero readers — verified this phase by grep) | SPECIFIED (8.5.5 N-B29-2). Runnable NOW. |
| C-12 corrected vectors | The corrected funding/update vector set (schema doc §12) | SPECIFIED. |
| 14B–22B | Gas program on the shipping binary (G-15) | SPECIFIED (N-GAS-1). |
| S856 suite (45 tests) | The B-CONFIGURE rebuild's evidence (zero caps, check 8, `isLoosening` directions, defender globals, `H_p` overflow, S3-N6 live) | **EXECUTED: 45 passed, 0 failed** (fuzz 1,000 runs each). Full baseline: 646 passed, 0 failed, 2 skipped (648 total). Commands: `cd /tmp/s856-s3/harness && forge test --match-contract "S856" --fuzz-runs 1000`; `forge test --fuzz-runs 256`. Logs: `/tmp/s856-s3/run4.log`, `/tmp/s856-s3/full.log`. |

## 13. Verdicts recap

- **(A) B-CONFIGURE rebuild:** DELIVERED as a verified specification (schema doc; 45 executed
  tests). The 8.5.4 schema is discarded and replaced. Closer 6 closed as a specification;
  closer 7 partially closed (deployment test + O-F2 re-derivation remain).
- **(B) Ledger reconciliation:** DONE (ledger doc; baseline 29/33/15/8/4, extended 32/34/20/14/28 + 2 DISCHARGED, 130 rows — corrected in the coordinator's 8.5.7 revision: B2-8 REFUTED as stated, N-B29-1/2 DISCHARGED, N-U7-1…7 expanded).
  Closer 9 PARTIALLY DONE as a counting exercise (the 8.5.5 master table is 85 rows not 89; the 87-row updated ledger is 2 short of 89, shortfall unexplained). The design is still FAIL.
- **(C) Architecture simplification:** CHOSEN topology is B-1:1 enforced + §7 treatment,
  with B-PM as the fallback and the current singleton REJECTED for per-policy claims.
  The topology that doesn't exist is now specified (§5) but not deployment-tested.
  Liveness FAILs by design (B-2″ clause 4) — stated, not hidden.
- **Overall:** DESIGN FAIL — IMPLEMENTATION PROHIBITED. The three stop-condition gaps
  (O-E1 NOT PROVEN, U-7 NOT PROVEN, B2-9 REFUTED) are unchanged by this document. The
  next step is the owner decisions in §10, then a fresh independent re-audit of the
  revised design (closer 12).

*End of document. No repo file modified except this deliverable; no transaction, key, or
PHRS used; $0. Harness disposable in `/tmp/s856-s3/harness/` (45 tests, all passing;
full baseline 646 passed, 0 failed, 2 skipped).*
