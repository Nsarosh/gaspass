# Phase 8.5.2 — Final Adversarial Review

- **Project:** Pharos GasPass, repo `~/workspace/pharos-gaspass/`, HEAD `c1184b9`.
- **Network:** Pharos Atlantic Testnet only, chain 688689 (all measurements local Foundry runs; no live claims).
- **Review type:** READ-ONLY, independent adversarial review. The reviewers were NOT part of the 8.5.2 design team. No contract, SDK, script, test or deployment file was modified; no deploy, broadcast, wallet, key or PHRS was used; no Mainnet.
- **Design under review:** Phase 8.5.2 revision (commit `c1184b9`, 6 docs) — provisional verdict "DESIGN PASS — READY FOR INDEPENDENT RE-AUDIT". This review tests that verdict independently; it is NOT taken as given.
- **Prior context:** 8.5.1 design (commit `2217b3a`) → 8.5.1-D audit (commit `c30b463`) verdict **REJECT** (6 blocking findings) → 8.5.2 revision claimed to resolve all 6 on-chain.
- **Ground truth verified first-hand:** canonical EntryPoint v0.7.0 at `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` (package version 0.7.0, `package.json:4`); `contracts/GasPassPaymaster.sol` (2,514 lines), `contracts/GasPassRegistry.sol` (889), `contracts/SponsorshipReservation.sol` (935), `contracts/SelfDefendingController.sol` (729), `contracts/GasStreamController.sol`; `scripts/ConfigureGasPass.s.sol`; `tests/gas/GasProfilesPhase84.t.sol` (13 tests), `tests/gas/ReservationGas.t.sol`.
- **Sergeant drafts:** `/tmp/852f-drafts/S1.md` (properties 1–3), `/tmp/852f-drafts/S2.md` (properties 4–6), `/tmp/852f-drafts/S3.md` (property 7 + G-8 measurement + architecture).

## Final verdict

# FAIL — IMPLEMENTATION PROHIBITED

The design as specified (commit `c1184b9`) must NOT be implemented. Three of the seven properties FAIL as specified and three more are NOT PROVEN; only one PASSES. The failures are in the specification itself — the primary design document states the wrong withdrawal gate, the consolidated implementation spec omits the fix for a live ungated hole, a specified view is unimplementable, and the deployment script still implements the derivation the 8.5.1-D audit rejected. An implementation faithful to the design documents would ship the live `withdrawFromEntryPoint` hole unclosed and a backstop that cannot trip.

This FAIL is of the **design as specified**, not of the escrow approach. The core accounting survives every attack constructed (see §9): no attack breaks solvency (`F ≥ 0` holds everywhere), the M-A/α = 4/5 defender math is correct, OVH is measured at ~1,100 gas (≪ 28,200), and the 700k floor clears the 10% bar after correction (11.81% central / 10.84% upper bound). The design needs a specification-level revision per the §11 checklist, then a re-review — or adoption of architecture B (see §10), which sidesteps most of the failures structurally.

## Verdict table

| # | Property | Verdict |
|---|---|---|
| 1 | I-E2-R solvency invariant, master proof Ψ ≥ 0, M0–M8, S′, M3, H_MIN_FLOAT/WORST | **NOT PROVEN** |
| 2 | All revert-drain variants, incl. intra-bundle release + withdrawal | **NOT PROVEN** |
| 3 | Persistent D-1 enforcement across all entry points E1–E10 | **PASS** |
| 4 | Withdrawal isolation and reservation liability | **FAIL** |
| 5 | P-FREEZE and immutable pointer protection | **FAIL** |
| 6 | SETTLED-based defender accounting | **FAIL** |
| 7 | 700,000 postOp gas floor and worst-case headroom | **NOT PROVEN** |

---

## 1. Property (1) — I-E2-R solvency invariant: NOT PROVEN

Equations 1, 2, 3, 4, 5, 7, 9, 10, 11, 12 survive; the induction's transition list is complete (every state-changing operation on `D`, `E`, `R`, `R*` enumerated; no missing transition moves them); Theorem 2 stands. Two breaks:

### 1.1 NEW — eq. 6's `S′ ≤ W′` ("by construction") is FALSIFIED (FRAME gap)

`actualGasCost_pre` includes ~1–3k gas of EntryPoint frame overhead not bounded by any declared limit: the `innerHandleOp` frame, the revert-path `UserOperationRevertReason` event emission (`EntryPoint.sol:339–350`), and the `_validatePrepayment` tail after the paymaster call. With `fee = maxFeePerGas` (reachable in legacy mode), `S′` can exceed `W′` by `FRAME × fee`.

Falsifying sequence: fund policy P with exactly `W′` of escrow; `reserve(H, W′)`; `markValidated(H)`; submit the op with legacy gas fees and a reverting target call; at settlement `_debitEscrow(S′)` computes `S′ = W′ + FRAME×fee > E_p = W′` and reverts `InsufficientEscrow`; the whole `postOp` reverts; the deposit is charged `A_i`; escrow debited zero.

Consequences: the claim "the revised debit introduces no new `InsufficientEscrow` revert cause" (eq. 6) is **false**; scenario 5 in the Accounting Model §7 table ("`InsufficientEscrow` at settlement — unreachable by construction") is **reachable** for escrow within ~FRAME×fee of `W′`. **Solvency impact: nil** — the revert is an eq. 2 revert, covered by the op's own float lock (`ΔΨ = −A_i + W′_i ≥ 0`, since `A_i ≤ W′_i` by eq. 3). The impact is liveness/availability. Fix: add a measured `FRAME` bound to `W′` (e.g. `W′_i = max(maxCost, fullCost + (PEN_MAX_i + OVH + FRAME) × maxFeePerGas)`), with a falsifying test that funds exactly `W′` and settles a reverting op at `fee = maxFeePerGas`.

### 1.2 U-1 conditionality mis-specified (too strong AND too weak)

The design team's conditional FAIL ("proof complete conditional on U-1: OVH < 28,200") is honest in direction but wrong in content. (a) Too strong: the proof does **not** need true overhead `< 28,200` — it needs the constant `OVH` set **above** a measured true overhead with margin; 28,200 is the C-4 cap threshold (`0.1×500,000 − 0.9×86,896 = 50,000 − 78,206 < 0 ⟺ overhead < 28,206`), not a proof condition. (b) Too weak: even with OVH < 28,200 measured, the proof remains incomplete without the FRAME bound (§1.1). U-1 as stated covers neither. Restate U-1 as two measurements: (i) OVH as a true upper bound on `_postExecution` overhead across all paths (success, opReverted, postOpReverted cleanup) and set above it; (ii) a FRAME bound added to `W′`.

Further imprecision: OVH is said to include `INNER_GAS_OVERHEAD = 10000` (`EntryPoint.sol:41`), which is a 63/64 check constant, not consumed gas and not part of `A_i`. Harmless (conservative direction) but the definition must name the actually-consumed terms, including the try-call dispatch, which is not inside the gas delivered to `postOp` and must be inside OVH.

### 1.3 What holds for (1)

- Eq. 2 (reverted postOp): holds. Reverting `postOp` rolls back the whole frame (incl. the `settled[userOpHash] = true` mark, `GasPassPaymaster.sol:1840–1841`); the EntryPoint charges `A_i ≤ prefund_i ≤ W′_i` via the `postOpReverted` cleanup; the nonce is consumed in the outer frame (`EntryPoint.sol:650`), so the charge is permanent and unrepeatable.
- Eq. 3 (`A_i = min(finalActualGasCost_i, prefund_i)`): holds in all branches, verified branch-by-branch; `prefund = fullCost` (`_getRequiredPrefund`, `EntryPoint.sol:402–412`); `fee_i ≤ maxFeePerGas` by code (`getUserOpGasPrice`, `EntryPoint.sol:757–769`).
- Eq. 4 (single penalty term on combined unused execution gas, `PEN_MAX` upper bound): holds (`EntryPoint.sol:720–729`).
- Eq. 5 (old debit refutation): holds structurally; `maxGasPerTx` has no on-chain upper bound (`SponsorshipPolicy.sol:135` requires only `> 0`).
- Eq. 7 (reservation lock, I-E4′): holds; aggregates are epoch-independent; `validUntil` clamp + EntryPoint AA32 block expired inclusion.
- Eq. 8 (settle reconciliation): holds only if eq. 6's second half holds; shortfall reachable by ~FRAME gas (benign direction: `settle()` does not revert on shortfall, but the preceding `_debitEscrow` revert means `postOp` reverts and `settle()` never runs).
- Eq. 9 (withdrawal gates as specified): holds as specification; current `withdrawFromEntryPoint` (`GasPassPaymaster.sol:974–980`) is **ungated** — the live hole (see §4).
- Eq. 10 (funding atomicity): holds; `entryPoint.depositTo` makes no external call back into the paymaster; `receive()` (`GasPassPaymaster.sol:815`) changes neither ledger nor deposit.
- Eq. 11 (float-lock gate in `reserve()`): holds as specified; must live in `reserve()`, never in validation (two-loop `handleOps`, view-only validation — `GasPassPaymaster.sol:1261`).
- Eq. 12 (concurrent ops): holds given M1+M3+M5 ship together.
- M0 base case: sound **conditional on M0 actually being performed** — the design honestly admits no on-chain check can prove "no UserOp naming this paymaster remains unincluded". I-E2-R is proven from the M0 state, not from an arbitrary deployment state.
- C-4's `postOpSlack ≥ 86,896` is not a proven bound for arbitrary ops (assumes actual postOp gas ≤ the 613,104 measured worst). Moot for solvency given D-C2 (cap complementary, M6 primary).

**Closes when:** (i) G-8 test 19 measures true `_postExecution` overhead as an upper bound and `OVH` is set above it; (ii) a `FRAME` bound is measured and added to `W′`; (iii) U-1 is restated as those two measurements.

---

## 2. Property (2) — Revert-drain variants: NOT PROVEN

### 2.1 Withdrawal variant (reserve → release → withdraw → include → revert → repeat): CLOSED

Verified: `handleOps` re-validates **on-chain in the same transaction** as execution (two-loop, `EntryPoint.sol:174–196`). With M1 Check 1 (`_requireReservationIfMandatory`, `GasPassPaymaster.sol:2258–2280`, status `Reserved` with `reservedAmount ≥ W′`), an op whose reservation was released fails re-validation with `ReservationRequired` and the **whole `handleOps` reverts, charging nothing**. Between the validation loop and the execution loop no external transaction can interleave. M1 Check 1 + M1 Check 2 + E8 jointly block every form constructed. Sub-variants closed: withdrawal of unreserved remainder (I-E4′: `U_p` non-decreasing across settlements, verified against `SponsorshipReservation.sol:659–703`); `markFailed` + withdraw (M1 Check 2 blocks `markFailed` for `Reserved`; currently `markFailed`, `SponsorshipReservation.sol:634–645`, accepts `Pending` and `Reserved` — the hole is real in current code); `releaseAll` batch (whole-call revert, `SponsorshipReservation.sol:600–615`). Duplicate hash / double inclusion closed (nonce consumed, `EntryPoint.sol:650`, `NonceManager.sol:36`; terminal reservation statuses permanent). Reservation release racing an already-validated op outside a bundle: closed by M1 Check 2 for `Reserved`; `Pending` cannot have validated; expired cannot be included (AA32 via the `validUntil` clamp). Note: `markValidated` is currently reserver-only (`SponsorshipReservation.sol:565–572`); M1's user-callable path is a proposed change — without it, self-reserved ops depend on the reserver (liveness only).

### 2.2 Stream-cancel variant (claimed closed by C-3): MISIDENTIFIED — cancel does not drain; pause does; C-3 closes neither

Attack as specified in RD-7: op validated with linked stream S; stream owner cancels (`GasStreamController.sol:359`, `onlyOwner`); op included; `postOp` `_debitStream` → `StreamDebitFailed` → revert → deposit charged. **Step 3 does not happen via real `handleOps`, even under current code without C-3.** The op's `postOp` receives the context from on-chain re-validation in the same `handleOps` transaction, and re-validation re-pins the stream via `_boundStreamId` (`GasPassPaymaster.sol:2450–2460`): if the stream is cancelled, `_boundStreamId` returns `bytes32(0)`, `ctx.streamId = 0`, `_debitStream` returns 0 immediately (`GasPassPaymaster.sol:2017–2020`), and the op **settles base-only — no revert, no drain**. (Corroborated by `accruedQuota` returning 0 for a cancelled stream, `GasStreamController.sol:416–436`.) The `_debitStream` cancelled check (`GasPassPaymaster.sol:2024–2045`) can fire only if the stream is cancelled after on-chain validation but before `postOp` **within the same `handleOps` transaction** — which requires an earlier op in the same bundle to cancel it; `cancelStream` is `onlyOwner` and the stream controller is hard-excluded as a target (`_isAllowedTarget`, `GasPassPaymaster.sol:2196–2205`).

**The REAL reachable stream drain is PAUSE, not cancel.** `_streamWiringStatus` (`GasPassPaymaster.sol:2360–2401`) does not check paused; `_boundStreamId` returns S for a paused stream; `accruedQuota` does **not** return 0 for paused streams (`GasStreamController.sol:416–436`); `postOp` `_debitStream` computes `streamPortion > 0` → `spendFromStream` reverts `StreamIsPaused` (`GasStreamController.sol:472`) → whole `postOp` reverts → deposit charged `A_i`, escrow zero, repeatable once per live reservation. This is closed by **M7** (pause/cancel revert while `liveByStream > 0`), **not** C-3. M7 is adopted (D-C9), so the pause variant is closed as specified — but the design attributes the stream-drain closure to C-3 and the cancel variant. **If M7 were dropped** (the design explicitly permits dropping it "as a recorded residual"), the pause variant survives as a bounded, owner-triggerable revert-drain: one `A_i` per live reservation, bounded by `R*` and absorbed by the float lock — solvency-safe, but a real drain of float that the C-3 claim does not cover. C-3 converts a base-only settlement into a validation rejection — an availability change, not a drain closure.

### 2.3 Intra-bundle variant (release + withdrawal in one bundle, claimed closed by C-7): CLOSED for post-C-7 policies; NOT PROVEN for legacy policies

Verified step by step: the release step **must** be a direct target call by the account (`release()` requires `msg.sender == r.user` or a reserver, `SponsorshipReservation.sol:583`); the withdrawal step as literally written is **already impossible today** — `_isAllowedTarget` (`GasPassPaymaster.sol:2196–2205`) hard-excludes the paymaster even if an admin adds it, so a direct `paymaster.withdrawEscrow` target call fails validation with `TargetNotAllowed` **without C-7** (the design does not note this); the `executeUserOp` bypass is closed (`_extractCalls`, `GasPassPaymaster.sol:2132–2170`, supports `execute`/`executeBatch` only). RD-18's "sponsor is the account owner" phrasing hides that the attack needs `sponsor == account` (direct call) or `sponsor == intermediary contract` — constructible in the MED-1 model (admin names the attacker contract as sponsor at creation), but the requirement is unstated.

**The gap:** the reservation contract is **NOT** in the paymaster's hard-exclusion list (`_isAllowedTarget` excludes paymaster, registry, EntryPoint, stream controller — not the reservation contract or defender). C-7 (registry policy-write-time check) is therefore the **only** barrier on the release step. C-7 is enforced at `createPolicy`/`updatePolicy`; the funding paths (E1 `fundPolicy`, E2 `creditEscrowFromFloat`) do **not** check `allowedTargets`. A policy created **before** C-7 ships with the reservation contract in `allowedTargets` can be funded with escrow **after** C-7 ships and the intra-bundle attack remains fully executable until someone calls `updatePolicy` to remove the target. The migration is off-chain and unenforced on-chain. (No escrowed policy exists today, so no live exposure — but legacy non-escrow policies with the reservation contract allowlisted could be funded the day escrow ships.) **Fix (2 lines, validation-time, unconditional):** add the reservation contract (and the defender) to `_isAllowedTarget`'s hard exclusion. That closes the release step for **all** policies including legacy ones, independent of migration.

**Verdict (2): NOT PROVEN.** Withdrawal variant closed; stream-cancel variant misidentified (real drain is pause, closed by droppable M7, not C-3); intra-bundle variant closed for post-C-7 policies but not proven for legacy policies. All residual drains constructed are bounded by the float lock and cannot break `F ≥ 0` — solvency survives — but the claimed closures as stated are not all proven.

---

## 3. Property (3) — Persistent D-1 across E1–E10: PASS

Predicate I-D1: `∀p: E_p > 0 ⟹ (requiresReservation(p) ∧ maxSpendPerTx(p) ≠ 0)`. All real entry points gated; the predicate is an inductive invariant given E1/E2/E3/E4/E8 ship together.

| # | Entry point | Result |
|---|---|---|
| E1 | `fundPolicy` | Blocked as specified: RR check (retained) + paymaster-binding check `policy.paymaster == address(this)` (C-5, mirrors `setPolicyAllowed`, `GasPassPaymaster.sol:873–881`). |
| E2 | `creditEscrowFromFloat` | Blocked as specified: new RR check closes Gap 1 (the 8.5.1 omission); float-headroom gate strengthened to `F − R` (eq. 10). |
| E3 | `updatePolicy` flip RR true→false | Blocked as specified: escrow-outstanding bar reads `paymaster.escrowOutstanding(policyId)` via try/catch, fail-closed. Flip at `E_p = 0` is permitted but harmless — any later funding re-checks RR at E1/E2; no funding path bypasses RR. "Escrow outstanding" **is** the right condition. |
| E4 | `setPolicyAllowed` | Blocked as specified: re-check for already-funded policies; allowlist-at-zero then fund blocked at E1/E2. |
| E5 | `createPolicy` | Blocked as specified by C-7 (`SystemContractAsTarget`) — subject to the §2.3 migration caveat for pre-C-7 policies. `createPolicy` is admin-only (`GasPassRegistry.sol:342–355`). |
| E6 | Activation / reactivation | Harmless as specified: activation without funding cannot spend; activation of a funded non-RR policy is unreachable (E3) and still caught by E8. |
| E7 | Reservation-config flag | **VACUOUS — no such flag exists** (`SponsorshipReservation.sol` has no `setRequiresReservation`/`updateReservationConfig`). Not a hole; the design should not list it as a "new" gate. |
| E8 | Direct UserOp validation (`_checkSpending`) | Blocked as specified (load-bearing, correctly placed): runs inside `validatePaymasterUserOp` (`GasPassPaymaster.sol:1261`), on-chain per op in the validation loop (`EntryPoint.sol:183–190`). One spec inconsistency: the E8 formula omits the D-7b conjunct (`maxSpendPerTx > MAX_ESCROWED_MAX_SPEND` → `MaxSpendPerTxNotBoundedForEscrow`) — config points cover it, but the formula should be completed since E8 is claimed to be the load-bearing backstop. |
| E9 | `setPolicyMaxSpendPerTx` / loosening `maxSpendPerTx` | Blocked as specified: D-7a/b enforced at funding (M5) and at `updatePolicy` (E9), re-checked at validation. Current code check 8 (`GasPassPaymaster.sol:1631–1633`) *skips* the cap when `maxSpendPerTx == 0` — exactly why D-7a (`≠ 0`) must be enforced for escrowed policies. |
| E10 | `withdrawEscrow` / `cancelEscrow` | Permitted and harmless: withdrawing to zero legitimately ends the predicate's antecedent; re-funding blocked at E1/E2. |

**Invariant (a) — no policy can spend another policy's escrow: CONFIRMED.** Every escrow access is keyed by the validated `policyId` or the pinned `ctx.policyId` (`_decodeContext`, `GasPassPaymaster.sol:2465–2492`); `postOp` requires `msg.sender == address(entryPoint)` (`:1828`), so the context cannot be forged. No transfer function and no cross-policy parameter exist. Legacy 84-byte `paymasterData` path: all checks run identically on both formats (`_parseUserOp`, `GasPassPaymaster.sol:1360–1415`). `updatePolicy` raising `maxGasPerTx` after funding: not blocked by M5, harmless for solvency (each op individually locked via the reserve gate; `S′ ≥ A` independent of `maxGasPerTx`).

**Verdict (3): PASS** (minor notes only: E7 vacuous; E8 formula omits the D-7b conjunct).

---

## 4. Property (4) — Withdrawal isolation and reservation liability: FAIL

The Accounting Model's gate derivations (eq. 9–11: `withdrawEscrow ≤ U_p`, `withdrawFromEntryPoint`/`creditEscrowFromFloat ≤ F − R`) are sound, and with those gates a withdrawal provably cannot strand a live reservation. **The design as specified defeats them.**

### 4.1 N1 — Two different `withdrawFromEntryPoint` gates (NEW contradiction)

- Accounting Model eq. 9 and Attack Analysis RD-14 §3 specify the revised gate `amount ≤ F − R`.
- Escrow Design §9 states the gate as "`withdrawFromEntryPoint` ≤ deposit − `totalEscrowOutstanding`" — i.e. `amount ≤ F`, the **OLD 8.5.1 gate**. Same F-only wording in §2 (C-5 residual risk).
- RD-14 §4 itself proves the F-only gate insufficient: "under the 8.5.1 `F`-only gate, a withdrawal could take `F` to zero while `R > 0`, leaving live reservations' revert exposure unbacked."
- Attack: fund `D = 3W'`, `E = 2W'`, one live reservation `R = W'` (`F = W'`); owner calls `withdrawFromEntryPoint(to, W')` — passes the F-only gate (`W' ≤ F`), fails the F−R gate (`W' > F − R = 0`); the reserved op's `postOp` later reverts charging `A_i` against zero float → `F < 0`, I-E2-R broken. **This alone fails the property as specified.**

### 4.2 N2 — The consolidated implementation spec omits the live-hole fix

Escrow Design §8 (the checklist an implementer follows) does **not** contain the `withdrawFromEntryPoint` F−R gate — a modification to existing live code that is currently ungated (`GasPassPaymaster.sol:974–980`, the audit's path 6, "the live hole") — nor the `creditEscrowFromFloat` F−R gate (item 7 lists only the D-1 check). RD-14 §6 states the gate "must ship in the same change as escrow (not a follow-up), or escrow must not be funded before the gate exists" — but the spec that governs the change does not list it. An implementation built from §8 leaves `withdrawFromEntryPoint` ungated while escrow is funded: the owner can withdraw the deposit out from under all escrow claims in one call. §8 item 1 additionally claims the escrow mappings are "already present" — **false** (repo grep: zero escrow state in code; the only hit is a comment at `GasPassPaymaster.sol:375`).

### 4.3 N3 — RD-4's second check adopted nowhere

Attack Analysis RD-4 §3 proposes: "`withdrawEscrow`'s reservation read must revert (not read as 0) when `reservation == address(0)` **and** `E_p > 0`". This check appears in **neither** the Accounting Model (eq. 9 covers only codeless reservation pointer with non-zero address) **nor** Escrow Design §8. The surviving rule is the 8.5.1 one: "when no reservation contract is wired, the reserved figure is 0." The swap-to-0-and-withdraw variant is closed **only** by the M2 pin. If the pin is bypassed (implementation bug, or a deployment that funds escrow while `reservation == address(0)` — permitted, since nothing forbids funding with the layer disabled), there is no second check.

### 4.4 M3 duplicate float-lock aggregates can silently diverge

M3 specifies new reservation-contract state `_totalFloatLocked` (global `R`) and `_floatLockedByPolicy` (`R_p`) duplicating the existing `_reservedByPolicy` aggregate (`SponsorshipReservation.sol:322`, view `:712–714`), with equality "asserted in tests, not assumed". Every mutation site (`reserve()` `:551`, `_release` via `settle()` `:641`, `:682`, `:929`, `markFailed`) must update **both** aggregates identically. A single missed decrement understates `R` in the float-lock gate, overstating `F − R`. A test assertion is not a structural guarantee; the safe form (alias to the same storage) is optional, not mandatory. Latent divergence risk in the load-bearing gate input — NOT PROVEN at the mechanism level.

### 4.5 Role/custody gaps never closed

- `withdrawEscrow(policyId, amount, to)` takes an unrestricted `to`; the registry admin ("sponsor-or-admin") can withdraw any policy's entire unreserved escrow to **any** address, with no timelock and no restriction that `to == sponsor`. Escrow Design §9 scopes out owner protection for the **deposit** but never names admin withdrawal of **sponsors' escrow** to arbitrary addresses. The 8.5.1-D audit refuted claim (g) ("no owner/admin function can bypass the accounting rules") as a universal claim; the revision closes the pointer bypasses but never addresses this admin-custody path. (Accounting preserved — both sides move equally — so this is a custody hole, not a conservation break; it is in tension with the MED-1 threat model, which includes "a single admin/owner error".)
- E7 references a reservation-contract `requiresReservation` flag that does not exist (see §3).

**Verdict (4): FAIL.** The gate equations are sound, but the property fails as specified: the primary design document states the wrong (F-only) gate, the implementation spec omits the gate for the existing ungated function, RD-4's second check is adopted nowhere, and the spec falsely claims the escrow state already exists.

---

## 5. Property (5) — P-FREEZE and immutable pointer protection: FAIL

### 5.1 Setter inventory miscounted

**Nine** pointer setters exist, not eight: paymaster `setRegistry` (`GasPassPaymaster.sol:818`), `setDefender` (`:826`), `setStreamController` (`:835`), `setReservation` (`:847`); reservation `setRegistry` (`SponsorshipReservation.sol:434`), `setStreamController` (`:442`; design cites `:449` — line drift), `setPaymaster` (`:451`); defender `setRegistry` (`SelfDefendingController.sol:630`); stream controller `setRegistry` (`GasStreamController.sol:187`). Escrow Design §4's table lists all nine but its header says "all eight + two". The setter inventory was never reconciled against the code.

### 5.2 N5 — The immutable field is silently defeated by any paymaster migration (headline)

D-C7 adds `address public immutable escrowPaymaster` to the defender and stream controller, set once at construction; the freeze gate reads `IPaymaster(escrowPaymaster).totalEscrowOutstanding()`. **Immutable means it can never follow a paymaster migration.** RD-6 §6 explicitly contemplates "a legitimate paymaster migration (A → B)": drain A's escrow to zero, re-point both pointers, re-fund on B. After such a migration, `defender.escrowPaymaster == A` (drained, `totalEscrowOutstanding() == 0` forever) while live escrow sits on B. From that moment, `defender.setRegistry` and `streamController.setRegistry` read `0` and their freeze gates pass unconditionally — **permanently unfrozen while B holds escrow**.

Attack: (1) deploy paymaster A + defender D (`escrowPaymaster = A`) + stream controller S; fund escrow on A. (2) Migrate to B per RD-6 §6. (3) Admin/owner calls `D.setRegistry(attackerRegistry)` — gate reads `A.totalEscrowOutstanding() == 0` → passes. (4) `checkGlobalCaps` now reads `attackerRegistry.getTotalSpent()` (returns 0) → the cap never binds; `recordSpend`'s `_requirePolicyPaymasterOrAdmin` reads the attacker registry's `getPolicyPaymaster` → defender reporting can be redirected or silenced. Same on S: re-pointing the stream controller's registry breaks `spendFromStream`'s caller gate (`GasStreamController.sol:147`). The design never states that a paymaster migration requires redeploying the defender and stream controller, and `pointerAgreement()` does not check `escrowPaymaster` at all — so the unfreeze is **undetectable by every check the design specifies**. The same failure occurs at deployment: a wrong constructor argument (or a zero address, if permitted) silently disables both freezes from day one, again undetected. The design's residual R2 records only the shared-defender topology case; the single-paymaster migration case — the topology the design actually assumes — is not recorded anywhere.

### 5.3 N4 — `pointerAgreement()` clause (iii) is unimplementable as specified

Escrow Design §4 specifies clause (iii): "the registry's paymaster binding for every policy with `E_p > 0` equals `address(this)`". There is no on-chain enumeration of policies: `_policies` is a `mapping(bytes32 => SponsorshipPolicy)` (`GasPassRegistry.sol:261`); a repo-wide grep for `policyIds` / `allPolicies` / enumeration returns nothing. A view cannot iterate "every policy with `E_p > 0`" because the set is not enumerable on-chain, and the design never specifies adding an enumerable policy set. Clause (iii) cannot be implemented as written. Additionally, `pointerAgreement()` is a **view only** — it enforces nothing; nothing on-chain checks it before funding (`fundPolicy` has no `pointerAgreement()` requirement in any part of the spec). A miswired deployment can fund escrow with a false agreement. And it does not check `defender.escrowPaymaster == address(this)` or `streamController.escrowPaymaster == address(this)` at all (see §5.2).

### 5.4 N9 — Migration M-P's timelock has no on-chain anchor

M-P step (2) requires a timelocked transaction (≥ 3600 s, recommended 24 h; proposer ≠ executor; guardian can cancel). No timelock contract exists in the repo, no TimelockController is named, and nothing requires the paymaster/reservation/defender/stream-controller **owner** to be the timelock. All four setters are `onlyOwner` (paymaster `:818–847`; reservation `:434–451`; defender admin role `:630`; stream controller `onlyOwner` `:187`). If the owner is an EOA (the current deployment shape — Configure's `_preChecks` requires `paymaster.owner() == operator`, `scripts/ConfigureGasPass.s.sol:283`), the owner can call the setter directly the moment `E == 0`, bypassing the timelock, proposer/executor separation, and guardian-cancel entirely. The only on-chain migration guarantee is step (3)'s re-check (`E == 0` at setter time), which is just the freeze itself.

### 5.5 N6 — `setSpender` freeze: the two design docs contradict each other

Accounting Model M2 states the defender/stream-controller freeze covers "their `setRegistry`/`setSpender`". Escrow Design §4's table and §8 list only `setRegistry` for both. `setSpender` (`GasStreamController.sol:203`, owner-only) is frozen in one doc and unfrozen in the other. Consequence is bounded: `_requireStreamWiring` reverts `StreamSpenderNotAuthorized` when the paymaster is not an authorized spender (`GasPassPaymaster.sol:2403–2415`), and on-chain re-validation re-checks it, so `setSpender(paymaster, false)` fails closed at validation (no charge) rather than manufacturing a `postOp` revert. A specification contradiction, not a live hole — but the freeze's scope is not established by the design.

### 5.6 N11 — Defender parameter setters are not frozen

P-FREEZE covers only `setRegistry` on the defender. It does **not** cover `setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow` (`SelfDefendingController.sol:646–670`) — all admin-only, with **no bounds checks**. While escrow is outstanding, an admin can set cap = 0 (unlimited — `checkGlobalCaps` returns true immediately, `:473`), threshold = 0 (trip off — `evaluateAndTrip` no-ops, `:567`), or window = 0 (trip off) and silently disable the entire backstop without touching any pointer. (See also §6.)

**What holds for (5):** the setter-gate logic itself (`revert while totalEscrowOutstanding > 0`) is correctly specified for all nine setters, and the key is sound (`E == 0 ⟹ R == 0`, I-E4′). The `fundPolicy` paymaster-binding check (C-5) is correctly specified and mirrors `setPolicyAllowed` (`GasPassPaymaster.sol:873–881`).

**Verdict (5): FAIL.** The gate logic is correct, but the immutable-field workaround does not provide the same protection as a stored pointer: it is silently defeated by any paymaster migration and by constructor miswiring, neither detectable by the specified `pointerAgreement()` view — whose clause (iii) is itself unimplementable — and the migration timelock has no on-chain anchor. The freeze's scope is additionally inconsistent across the design's own docs (`setSpender`) and leaves the defender's backstop parameters mutable while escrow is outstanding.

---

## 6. Property (6) — SETTLED-based defender accounting: FAIL

### 6.1 What is correct

- **One basis (D-B1) is correctly specified for the cap.** `checkGlobalCaps` currently reads the registry's base-only total (`SelfDefendingController.sol:470–474`); M-A changes it to the defender's own `_totalSpent`. The defender's ledger already receives the full settled cost: the paymaster calls `defender.recordSpend(policyId, user, settledCost)` from `postOp` (`GasPassPaymaster.sol:1941`). After M-A, the cap bounds the same quantity the defender counts — the P0 base-only bypass is closed **for settled spend**.
- **Threshold arithmetic — independently recomputed.** With `threshold = ⌊4·cap/(5·window)⌋` and `getSpendRate(window) = ⌊windowSpend/window⌋` (`SelfDefendingController.sol:593–601`), the trip condition `rate > threshold` is first satisfied when trailing-window settled spend strictly exceeds 80% of the cap (verified numerically for cap = 100 ether at W = 600 / 3600 / 86400). A base-only drain and a postOp-heavy drain both trip before the cap is exhausted — both count identically in `_totalSpent` and `_spendPerMinute`. The strict `>` is **correct** with α = 4/5 (the 8.5.1-D failure was α = 1 combined with strict `>`). The degenerate floor `cap ≥ ⌈W/α⌉ = ⌈1.25·W⌉` wei is trivially satisfiable at ether scale.
- `checkGlobalCaps` is called in validation with a fail-closed try/catch (`GasPassPaymaster.sol:1668–1677`) — but only if `address(defender) != address(0)`; a zero defender skips the cap entirely (see §6.5).

### 6.2 N7 — The corrected derivation is enforced nowhere; the Configure script still implements the old one

Attack Analysis F-B-2 §3 specifies: cap `= D0 − H_MIN_FLOAT`; window `W ∈ [600, 86400]`, `W mod 60 == 0`; threshold `= ⌊4·cap/(5·W)⌋`; "script rejects" threshold `> ⌊4·cap/(5·W)⌋`, threshold 0, cap `> D0 − H_MIN_FLOAT`, cap `< ⌈1.25·W⌉`, window outside `[600, 86400]` or not a multiple of 60. The actual Configure script does **none** of this: `scripts/ConfigureGasPass.s.sol:86–92` documents the OLD derivation ("set it to `globalSpendCap / spendRateWindow`"), `:337–344` repeats it ("cap = funded deposit; window = 3600 s; threshold = cap / window"), and `_defenderSettings` (`:352–390`) blindly applies env values with no validation, no live-deposit read, no `totalEscrowOutstanding` read, and no `H_MIN_FLOAT` subtraction. `_preChecks` (`:266–308`) validates pointer agreement and roles only. Escrow Design §8 lists **no** Configure script changes at all. As specified, the deployment configures exactly the unpassable derivation the 8.5.1-D audit rejected. The corrected derivation exists only as prose in the Attack Analysis.

### 6.3 N8 — Escrow Design §5's backstop test spec is unpassable as written

Escrow Design §5 states the falsifying test as: "backstop trips **before 80% of the cap is spent**". The math proves the opposite: with strict `>` and `threshold = ⌊4·cap/(5·window)⌋`, at exactly 80% of cap spent the rate equals the threshold and the trip does **not** fire (verified numerically: windowSpend = 0.8·cap, W = 3600 → `rate > threshold` is `False`). The trip fires only once window spend **strictly exceeds** 80%. "Trips before 80% is spent" is unpassable as written — the same class of error as the 8.5.1-D P0 test spec this revision was supposed to replace. (Attack Analysis F-B-2 §5 states the test correctly — "cumulative settled > 0.8·cap" — so the two docs contradict each other on the same test.) Related quantitative error: F-B-2 §3 claims rounding slop is "net slop < 2 wei/s, negligible". That ignores the `+1` bucket in `getSpendRate` (`SelfDefendingController.sol:594`: `buckets = windowSeconds / RATE_BUCKET + 1`), which sums up to one extra minute of spend while dividing by `windowSeconds`. For a steady drain the measured rate is inflated by `(W+60)/W`: 1.10 at W = 600, 1.0167 at W = 3600 — so the effective trip point is ~72.7% of cap at W = 600, ~78.7% at W = 3600, not "~80%". Direction is safe (trips early) but the magnitude is not "2 wei/s" — up to a full minute of max-rate spend divided by the window — and the design's stated trip point is wrong by up to 7 points at the minimum window. It also means the extra bucket can cause false trips from spend just before the window (availability cost, not security).

### 6.4 The trip depends entirely on off-chain monitoring; nothing on-chain calls `evaluateAndTrip`

Repo-wide grep: `evaluateAndTrip` is called by **no** on-chain code. The paymaster never calls it; `checkGlobalCaps` is the only defender read in validation. The Configure script itself states it (`ConfigureGasPass.s.sol:91–93, 350–352`): "The monitor must call `evaluateAndTrip()` on its cadence; nothing calls it automatically." The "trips before 80%" property is therefore not an on-chain guarantee — it is a property of the monitor's cadence (300 s per the 8.5.1 LOW-1 design) and liveness. If the monitor is down, no trip fires, ever. The on-chain loss bound for settled spend is the **cap** check in validation (`_totalSpent + worstCaseCost ≤ cap`), which does not rely on monitoring — but the cap is a cumulative bound at 100%, not the 80% early trip the design claims as the backstop's value. The 20% headroom exists, by the design's own words (Escrow Design §5, T-B1), "for the window to close and the alert to fire" — i.e. for an **off-chain alert and manual response**, not for an on-chain halt. The task's acceptance criterion is explicit: a design is NOT accepted if it relies only on off-chain monitoring. The early-trip property does exactly that.

### 6.5 Reverted-`postOp` drain is invisible to the defender; other gaps

- `recordSpend` runs inside `postOp` (`GasPassPaymaster.sol:1941`). When `postOp` reverts, the entire frame rolls back — `recordSpend` never runs, `_totalSpent` and `_spendPerMinute` never move — while the EntryPoint still charges the deposit the full `A_i`. A drain conducted entirely through reverted postOps never trips the threshold at any spend level. The design admits this; F-B-2 §6 lists it as a measurement gap. The bound on revert-drain is the float-lock (M3) plus the owner's float top-up duty — an off-chain operational duty. If the owner tops up float on alert, the drain continues indefinitely in successive top-ups, with the defender silent throughout. The claim that the backstop "bounds the cumulative loss over a window" (Open Risks R3) is true only for **settled** loss. Total deposit loss (settled + reverted) has no defender bound.
- **Monitor-liveness design absent from all six 8.5.2 docs** (grep for "Tier": 0 hits). It exists only in the 8.5.1 LOW-1 design (`PHASE_8_5_1_LOW1_BACKSTOP_DESIGN.md` §3.2–3.3), which the 8.5.2 revision neither re-states nor re-verifies. The Tier 2 heartbeat slot (`lastEvaluateAndTripAt`) does not exist in code. The 8.5.1-D O-5 latency gap stands unaddressed: PAGE fires only after a full window (3,600 s) of monitor staleness, the manual halt is allowed up to 1 h after PAGE, while a burst drain completes in minutes — "by the time the dead-man's switch pages, the drain it exists to catch may already be complete" (`PHASE_8_5_1_D_OPEN_ISSUES.md:173`).
- **Backstop silently disableable by admin setters while escrow is outstanding** (see §5.6): `setGlobalSpendCap(0)`, `setSpendRateThreshold(0)`, `setSpendRateWindow(0)` — all admin-only, no bounds checks, not covered by P-FREEZE. A single admin error — squarely inside the MED-1 threat model — silently removes the backstop; the only trace is an event. Likewise, if the defender is `address(0)` at funding time, validation skips the cap entirely (`GasPassPaymaster.sol:1667`). Open Risks R4 admits a funding-time defender check is "recommended as defence-in-depth but is not specified in this design".
- **Cap staleness:** cap `= D0 − H_MIN_FLOAT` where `D0` is "the deposit at deployment (or at the last cap reset)". No cap-reset procedure, trigger, role, or condition is specified anywhere. After owner float withdrawals (gated by `F − R`, permitted) the cap is stale-high — the threshold is then derived from a deposit that no longer exists. Window bound: on-chain upper bound enforced (`MAX_RATE_WINDOW = 1 days`, `SelfDefendingController.sol:184`; `getSpendRate` reverts if `windowSeconds > MAX_RATE_WINDOW`, `:593`), but **no** on-chain lower bound and **no** multiple-of-60 enforcement, and the Configure script enforces neither.
- **Best-effort undercount:** `defender.recordSpend` is inside try/catch (`GasPassPaymaster.sol:1941–1945`, `DefenderReportFailed` on failure), so `_totalSpent` can undercount by `Σ unrecorded` (F-B-2 §3's own restatement: monitor-down worst case is `cap + δ_race + Σ unrecorded`). The "total lifetime spend can never exceed the cap" claim is false by the design's own restatement, and the undercount term is unbounded in the design.

**Verdict (6): FAIL.** The SETTLED-basis core is correct, but the property fails as a system: (a) the corrected derivation is enforced nowhere — the Configure script still sets the unpassable `cap/window` threshold and the implementation spec lists no script change; (b) the trip depends wholly on off-chain monitor cadence; (c) reverted-`postOp` drain is invisible to the defender; (d) the backstop can be silently disabled by unfrozen admin setters while escrow is outstanding; (e) the §5 test spec ("trips before 80% spent") is unpassable as written. The P0 trip-impossibility is fixed in the math and re-broken in the integration.

---

## 7. Property (7) — 700,000 postOp gas floor and worst-case headroom: NOT PROVEN

Full measurement record in `PHASE_8_5_2_G8_MEASUREMENT.md`. Summary:

- **OVH < 28,200: CONFIRMED.** G-8 tests 14–19 do not exist (GasProfiles has exactly 13 tests), so test 19 was built from scratch against the etched canonical EntryPoint v0.7.0. Trace ground truth on three runs: OVH ≈ **1,100 gas** (100k and 2M controls), **≈ 696** (500k opReverted); true `_postExecution` entry overhead ≈ 5,000–5,267. Margin ≈ 27,000 gas. The exact-formula cross-check reproduces measured δ to within 1 gas.
- **700k floor clears the 10% bar even after correction: 11.81% central, 10.84% upper bound.** The 650k floor FAILS it (5.03% corrected), so the raise to 700k is required, not optional. Baseline 590,104 (opReverted) reproduced exactly.
- **WORST = 0.00122 ether and H_MIN_FLOAT = 0.0122 ether: arithmetic confirmed.** But the 10× multiplier is arbitrary as a system-wide target — it equals exactly one user's maximum reservation load; there is no system-wide cap on live reservations.
- **v0.7 postOp behaviour confirmed from the actual EntryPoint code** (no retry, cleanup path, deposit charged `min(actualGasCost, prefund)`, state rollback). The paymaster's `_debitStream` docstring still asserts a v0.6-era retry — stale and false.

**What blocks a PASS:**
1. The design's debit figure (+23k) is **refuted as "worst case"**: the first debit on the design's own three-counter ledger is ≈ **27,200 gas** (analytic, EIP-2200) to ≈ 34,000 (trace-upper). F-GAS-2's "four cold SLOADs" are wrong (three are warm in postOp — validation read them in the same tx); it prices the SSTORE at 5,000 while missing the first-debit 20,000. Corrected binding: **617,304** (central) / 624,104 (upper); test-14's 630,000 ceiling passes with only ~6–13k slack.
2. **Ledger shape is inconsistent**: §0.2 says three counters, §8 says a single `escrowBalance`; §8's claim that the ledger is "already present" in the paymaster is false (zero occurrences by grep). The +23k matches the single-balance shape, not the specified three-counter shape.
3. **C-4 vs D-7b contradiction, proven empirically**: a 500k-callGas op under the design's own escrowed caps reverts with `MaxSpendPerTxExceeded` (0x70efcaf7); the 100k op on the same policy succeeds. Effective callGasLimit ceiling is ~100k, not 500k; the "lower the cap to 400k" fallback is vacuous, and test 19 as specified is unconstructible on an escrowed policy.
4. **G-8 tests 14–19 don't exist**, so the validation floor (10.08%, conditional on test 16 ≤ 270,000) is a prediction, not a measurement.

**Verdict (7): NOT PROVEN (as specified).** This is *not* a FAIL of the floor — the floor survives adversarial correction — but the property as the design states it cannot be signed off. Conditions to convert to PASS: (i) pick one ledger shape and re-derive the debit/binding/floor; (ii) reconcile the C-4 cap with D-7b; (iii) implement and run G-8 tests 14–19 (especially 14 and 16); (iv) correct the stale retry claims in code/tests.

---

## 8. Consolidated new contradictions

S1 findings 1–12 and S2 findings N1–N12, deduplicated (the "already present" false claim and E7 vacuity appear in both):

| # | Contradiction | Locations |
|---|---|---|
| X-1 | FRAME gap — eq. 6 `S′ ≤ W′` falsified by un-metered EntryPoint frame overhead (~1–3k gas); scenario 5 reachable | Accounting Model eq. 6; `EntryPoint.sol:339–350, 368–370, 674` |
| X-2 | U-1 conditionality mis-specified (too strong and incomplete; omits FRAME) | Accounting Model §1, §5; Open Risks U-1 |
| X-3 | Stream-drain misattribution — cancel does not drain via real `handleOps`; pause does; closed by droppable M7, not C-3 | Attack Analysis RD-7; `GasPassPaymaster.sol:2450–2460, 2017–2020, 2360–2401`; `GasStreamController.sol:472` |
| X-4 | C-7 leaves legacy policies exposed; paymaster hard exclusion omits the reservation contract; funding never checks `allowedTargets` | Escrow Design §3 C-7; `GasPassPaymaster.sol:2196–2205` |
| X-5 | Escrow Design §8 "(already present)" is false — zero escrow state/functions exist in code | Escrow Design §8 item 1; `GasPassPaymaster.sol:375` (only `escrow` hit) |
| X-6 | EntryPoint line citations in all 8.5.2 docs offset ~700 lines vs installed v0.7.0 source (substance verified correct) | All six 8.5.2 docs; `sdk/node_modules/@account-abstraction/contracts/core/EntryPoint.sol` |
| X-7 | OVH definition conflates `INNER_GAS_OVERHEAD` (check constant, not consumed gas) | Accounting Model §1; `EntryPoint.sol:41` |
| X-8 | C-4 `postOpSlack ≥ 86,896` not a proven bound for arbitrary ops | Gas Budget §3 |
| X-9 | E8 formula omits the D-7b `>cap` conjunct | Escrow Design §3 E8 |
| X-10 | E7 vacuous — no reservation-config flag exists | Escrow Design §3 E7; `SponsorshipReservation.sol` (full function list) |
| X-11 | `markValidated` currently reserver-only; M1 user-callable path is a proposed change (liveness only) | `SponsorshipReservation.sol:565–572` |
| X-12 | Stale v0.6 retry claims still in code: `_debitStream` NatSpec, `postOp` idempotency comment, test 8 | `GasPassPaymaster.sol:2017–2045, 1838–1841`; `GasProfilesPhase84.t.sol:206` |
| X-13 | `withdrawFromEntryPoint` gate stated F-only in Escrow Design §§2, 9 vs F−R in Accounting Model eq. 9 / RD-14; F-only proven insufficient by RD-14 §4 | Escrow Design §§2, 9 vs Accounting Model eq. 9, Attack Analysis RD-14 §§3–4 |
| X-14 | §8 omits the `withdrawFromEntryPoint` gate and the `creditEscrowFromFloat` F−R gate | Escrow Design §8; `GasPassPaymaster.sol:974–980` |
| X-15 | RD-4's second check (withdraw reverts when `E_p > 0` and reservation layer absent) adopted nowhere | Attack Analysis RD-4 §3 vs Accounting Model eq. 9, Escrow Design §8 |
| X-16 | `pointerAgreement()` clause (iii) unimplementable — no policy enumeration on-chain | Escrow Design §4; `GasPassRegistry.sol:261` |
| X-17 | Immutable `escrowPaymaster` silently defeated by any paymaster migration (RD-6 §6 contemplates A→B); undetectable | Escrow Design §4 D-C7; Attack Analysis RD-6 §6 |
| X-18 | M2 freezes `setRegistry`/`setSpender`; §4 table and §8 list only `setRegistry` | Accounting Model §5 M2 vs Escrow Design §§4, 8 |
| X-19 | Configure script still implements OLD derivation (cap = funded deposit, threshold = cap/window) with no validation; §8 lists no script change | `ConfigureGasPass.s.sol:86–92, 337–390, 266–308`; Escrow Design §8 |
| X-20 | "Trips before 80% of the cap is spent" (§5) vs strict-`>` math (trips only after >80%); "net slop < 2 wei/s" vs `+1` bucket in `getSpendRate` (up to 10% rate overstatement at W = 600) | Escrow Design §5 vs Attack Analysis F-B-2 §§3–5; `SelfDefendingController.sol:594` |
| X-21 | M-P timelock has no on-chain anchor (no timelock contract; owner need not be the timelock); setter inventory miscounted ("eight" vs 9) | Escrow Design §4; `ConfigureGasPass.s.sol:283` |
| X-22 | Tier 1/Tier 2 monitor-liveness absent from all six 8.5.2 docs (0 hits); Tier 2 heartbeat slot unimplemented; O-5 latency gap unaddressed | All six 8.5.2 docs; `SelfDefendingController.sol` (no `lastEvaluateAndTripAt`); `PHASE_8_5_1_D_OPEN_ISSUES.md:173` |
| X-23 | Defender parameter setters (`setGlobalSpendCap`, `setSpendRateThreshold`, `setSpendRateWindow`) unfrozen and unbounded — silent backstop disable while `E > 0` | `SelfDefendingController.sol:646–670`; Escrow Design §4 |
| X-24 | M3 duplicate float-lock aggregates duplicate `_reservedByPolicy` with only a test assertion keeping them in sync; cap "last reset" undefined; no funding-time defender check (R4) | Accounting Model §5 M3; Escrow Design §5; `SponsorshipReservation.sol:322, 712–714`; Open Risks §3 R4 |

## 9. What survived the attacks

- **Solvency itself:** no attack constructed breaks `F ≥ 0` — every residual drain is bounded by the float lock (eq. 2). Equations 1, 2, 3, 4, 5, 7, 9, 10, 11, 12 survive (eq. 1 and 8 conditional on eq. 6). The induction's transition list is complete. Theorem 2 stands.
- **D-1 persistence (property 3, PASS):** I-D1 holds across all real entry points given E1/E2/E3/E4/E8 ship together; invariant (a) confirmed — no policy can spend another's escrow.
- **Withdrawal variant of the revert-drain: closed** (M1 Check 1 + Check 2 + E8; on-chain re-validation in the same `handleOps` transaction).
- **Defender math:** M-A + α = 4/5 threshold math correct for settled spend; strict `>` correct with α < 1; base-only and postOp-heavy drains counted identically after M-A; `recordSpend` passes the full `settledCost`; `checkGlobalCaps` fail-closed in validation.
- **Gas core:** OVH ≈ 700–1,100 gas (≪ 28,200); 700k floor clears the 10% bar after correction (11.81% / 10.84%); 650k fails (5.03%); WORST/H_MIN_FLOAT arithmetic confirmed; v0.7 postOp behaviour confirmed against the actual EntryPoint.
- **`setSpender(paymaster, false)` fails closed at validation** (`StreamSpenderNotAuthorized`), so the N6 scope contradiction is not a live hole. Direct native transfers create no spend authority. `E == 0 ⟹ R == 0`, so the freeze key is sound.

## 10. Architecture decision — A-P vs B

Sergeant 3's independent comparison (full table in `PHASE_8_5_2_G8_MEASUREMENT.md` §C and the draft `/tmp/852f-drafts/S3.md` §C):

- **A-P** (shared paymaster + per-policy escrow): solvency isolation proven conditional on ~15 mechanisms all holding; strict liveness isolation proven impossible (Theorem 2). Isolation is SOFTWARE. Any one mechanism failing re-opens MED-1 for ALL policies. Binding postOp 617,304 (corrected) → 700k floor required. Float top-up duty unstaffed and unspecified.
- **B** (independent paymaster + deposit per policy): solvency AND liveness isolation BY CONSTRUCTION per policy — the EntryPoint's own accounting enforces it. A failure drains only that policy. Binding postOp ≈ 563k (projection, unmeasured) → the 650k floor clears and the 700k/C-4/D-7b debate disappears. B still needs D-1 within each policy, the defender per policy, and the per-policy reservation split — same mechanisms, one-policy blast radius. B's funding scales linearly in P (P stakes + P deposits + P floats) — on a faucet-constrained testnet that needs an explicit funding plan at P ≥ 5.
- The design's "P ≤ 5 → B" threshold **number is unjustified** (no costing, no crossover analysis, ignores linear funding on a faucet-constrained testnet), though its direction is right.
- **Reviewer recommendation: B** for the likely deployment (P small), because structural isolation beats 15-mechanism software isolation, U-6 disappears, the property-7 debate disappears, and recovery is local. Conditions: B's floors must be measured before implementation (S3-R2, unmeasured projections); funding plan for P stakes/deposits/floats; D-1 still needed per policy. **When A-P would be right:** P in the tens AND the float duty explicitly staffed (named owner, funding source, response time, monitoring) AND the G-8 suite passes on corrected figures AND the implementation is independently re-audited. None of those conditions holds today.
- **Unexamined fourth architecture (raised, not evaluated):** A-P with per-policy float partitions — a per-policy float sub-ledger inside the shared paymaster. Theorem 2 proves strict isolation impossible for a SHARED float; a PARTITIONED float is a different design the 8.5.2 docs dismiss as "not specified" rather than proving impossible or pricing the pooling-vs-partitioning tradeoff. If A-P is ever revisited, this option must be evaluated before accepting solvency-only isolation. See `PHASE_8_5_2_U6_DECISION.md`.

**U-6 is PENDING** — no owner decision is recorded anywhere in the repo; this review does not assume it approved. See `PHASE_8_5_2_U6_DECISION.md`.

## 11. Revision checklist — what must change before any re-review

### P0 (each blocks implementation)

1. Reconcile the `withdrawFromEntryPoint` gate to F−R in **every** doc and add it — plus the `creditEscrowFromFloat` F−R gate — to the §8 implementation spec as modifications of existing code (`GasPassPaymaster.sol:974–980` is currently ungated). (X-13, X-14)
2. Resolve the immutable-field vs paymaster-migration conflict: either forbid paymaster migration without redeploying defender/stream controller with a new `escrowPaymaster`, or replace the immutable field with a frozen stored pointer; add `escrowPaymaster` agreement checks to `pointerAgreement()`. (X-17)
3. Fix `pointerAgreement()`: drop or re-specify clause (iii) with an enumerable policy set; make `fundPolicy` check it (or state explicitly that it is a runbook-only diagnostic and name the on-chain check that replaces it). (X-16)
4. Carry the corrected defender derivation into the Configure script with the stated rejections (cap `= D0 − H_MIN_FLOAT`, window ∈ [600, 86400] multiple of 60, threshold `= ⌊4·cap/(5·W)⌋`); correct the §5 test spec to "trips once window spend strictly exceeds 80% of cap"; correct the `+1` bucket slop claim. (X-19, X-20)
5. Add the FRAME bound to `W′` (measured by G-8) and restate U-1 as two measurements (OVH upper bound; FRAME bound); fix the OVH definition (remove `INNER_GAS_OVERHEAD`). (X-1, X-2, X-7)
6. Close the intra-bundle gap for legacy policies: hard-exclude the reservation contract (and defender) in `_isAllowedTarget` (2 lines, validation-time, unconditional). (X-4)
7. Reconcile C-4 with D-7b: state the effective ~100k callGasLimit ceiling for escrowed policies; restate test 19's configuration; make the fallback non-vacuous. (See `PHASE_8_5_2_G8_MEASUREMENT.md` §A.6)
8. Pick ONE ledger shape (§0.2 three-counter vs §8 single-balance) and re-derive the debit, binding path and floor from it; correct the "(already present)" claim. (X-5; see measurement doc §A.3)
9. Implement and run G-8 tests 14–19, in particular test 14 (630,000 ceiling, ~6–13k slack under the corrected binding) and test 16 (validation ≤ 270,000). (See measurement doc §A.0, §A.5)
10. Decide the architecture: adopt B (reviewer recommendation for small P, with measured floors and a funding plan) or revise A-P per items 1–9 and re-review. Record U-6 explicitly if A-P is kept. (See `PHASE_8_5_2_U6_DECISION.md`)

### P1

11. Adopt or explicitly reject RD-4's second check (withdraw reverts when `E_p > 0` and reservation layer absent). (X-15)
12. Make M7 non-droppable or record the pause-variant drain as an accepted residual with its exact bound (one `A_i` per live reservation); correct the C-3 attribution (it closes no drain). (X-3)
13. Anchor M-P's timelock to an on-chain ownership requirement or drop the timelock claims; reconcile the setter inventory (9, not 8) and the `setSpender` scope across docs. (X-18, X-21)
14. Freeze (or bound on-chain) the defender parameter setters while `E > 0`; add the funding-time defender check (R4); define the cap-reset procedure. (X-23, X-24)
15. Mandate structural aliasing for the M3 float-lock aggregates (same storage as `_reservedByPolicy`), not a test assertion. (X-24)
16. Re-state the monitor-liveness design (Tier 1/Tier 2, dead-man's switch, PAGE→halt latency) in the 8.5.2 docs or record its absence as an open gap; state plainly that the early trip rests on off-chain monitoring and that total deposit loss (settled + reverted) has no defender bound. (X-22)
17. Address admin withdrawal of sponsors' escrow to arbitrary `to` (restrict `to == sponsor`, or timelock, or record as accepted custody risk). (§4.5)
18. Correct the stale v0.6 retry claims in code/tests when next touched; re-base all EntryPoint line citations to the installed v0.7.0 source; complete the E8 formula with the D-7b conjunct. (X-6, X-9, X-12)

### P2

19. Quantify the float sizing for the expected concurrent-user count (10× covers one user, not the system); specify the float top-up procedure (owner, funding source, response time). (See measurement doc §B.3 and `PHASE_8_5_2_U6_DECISION.md`)
20. Evaluate the fourth architecture (per-policy float partitions) before accepting solvency-only isolation under A-P. (See §10)

## 12. Traceability

- Sergeant drafts: `/tmp/852f-drafts/S1.md` (properties 1–3 + equation falsification), `/tmp/852f-drafts/S2.md` (properties 4–6), `/tmp/852f-drafts/S3.md` (property 7 + G-8 measurement + architecture). Measurement harness: `/tmp/852f-measure/` (disposable Foundry copy; repo untouched — `git status` clean at HEAD `c1184b9` during review).
- Companion deliverables: `PHASE_8_5_2_G8_MEASUREMENT.md`, `PHASE_8_5_2_U6_DECISION.md`, `PHASE_8_5_2_FINAL_BLOCKERS.md`.
- Verdict rule applied: a test passing is not sufficient if the underlying security invariant is not mathematically established; a property that relies only on off-chain monitoring, owner promises, documentation, try/catch without persistent accounting guarantees, assumptions that postOp is retried, unbounded trusted relayers, or unmeasured gas estimates is not accepted.
