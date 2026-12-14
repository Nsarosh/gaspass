# Phase 8.5.14 — Closer 13, Sergeant 3 Report

**Scope:** B2-9r fresh independent adversarial re-enumeration + proof-ledger recount + sizes.
**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (Phase 8.5.13 fix phase, HEAD of
`master`, working tree clean, no remote, local commits only).
**Author:** Sergeant 3 (subagent, read-only audit). **Date:** 2026-12-08.
**Method:** independent evidence only — disposable harnesses in `/tmp` (repo untouched);
previous reports were read as claim lists, never as proof. Every disputed channel was
reproduced by execution where a test could decide it. A passing falsification test is
recorded as proof of the vulnerability, not proof of safety.

## Verdict summary

| Question | Ruling |
|---|---|
| Second consecutive clean re-enumeration (B2-9r) | **NOT PROVEN — FAILED.** Two new channels found: **CH-49** (Low) and **CH-50** (Medium). |
| Ledger headline (166 ids, P58/C50/NP13/R17/S13/D15) | **Arithmetic CONFIRMED** by independent recount (exact match, no duplicates). **Content discrepancy:** the C12-05 row's claim that P-FLOAT-1 is "now satisfied by this fix" is **falsified** by CH-50. |
| Forge full suite | **794 passed / 0 failed / 2 skipped (796 total), 52 suites** — matches the claim exactly. |
| SDK vitest | **142 passed / 142, 11 files** — matches the claim exactly. |
| Paymaster size | **24,557 B — 19 B under the EIP-170 limit** — matches the claim exactly. Margin is thinner than 8.5.9's 66 B. |
| R-23 pause-drain | **Still OPEN, no on-chain fix.** Bounded-residual framing is sound at equal fees (operator loses ~139,806 gwei/attempt); profitable only above ~35.07% fee asymmetry. |
| Project verdict | **FAIL — unchanged.** Closer 13 does not pass. |

## 1. B2-9r ruling — NOT PROVEN

B2-9r requires a **second consecutive clean re-enumeration** (zero new channels) after
Closer 12's first re-enumeration, which itself found CH-48. My enumeration found **two new
channels** and downgraded two prior closures:

- **CH-49 (NEW, Low, OPEN)** — validation-gas inflation via the paymaster's **unstipended**
  `isStreamCancelled` call in `_boundStreamId`, on the validation hot path. The Closer 12
  closure of CH-46 ("CLOSED for the validation path") is therefore incomplete; **CH-46
  drops to PARTIAL**.
- **CH-50 (NEW, Medium, OPEN)** — DRAFT-phase cap zeroing reaches the CH-10 end state
  (bound + ACTIVE policy with `maxSpendPerTx == 0`, i.e. unlimited per-op spend) on a
  **pre-funded** unit. The disclosed C12-05 residual sliver said this required an
  *unfunded* unit; my proof shows funding state is irrelevant. **CH-10 drops to PARTIAL**
  (binding-time instance fixed; end state still reachable) and **P-FLOAT-1 is falsified
  as a code property**, which undermines N-CFG-3's CONDITIONAL (see §5.3).

The enumeration method: every external/public function in all contracts, all setters and
role changes, registry/NFT/shared-operator channels, shared stake and deposit channels,
pause/revoke/migration paths, reservation and entitlement channels, deployment scripts,
and the actual per-policy topology — cross-checked against CH-1–CH-48 and N1–N15, with
a complete `try`-call sweep of the validation and postOp hot paths (see §2.3).

## 2. New channels

### 2.1 CH-49 — Validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` (NEW, Low, OPEN)

**Location:** `contracts/GasPassPaymaster.sol:3241`, inside `_boundStreamId`, called from
`_buildPostOpContext` inside `validatePaymasterUserOp`:

```solidity
try streamController.isStreamCancelled(streamId) returns (bool cancelled) {
```

**The miss.** Closer 12 recorded CH-46 as "CLOSED for the validation path" on the basis of
28 stipend sites (18 in the lib + 10 in the paymaster). That count is correct — but the
sweep missed one site. `_boundStreamId` is the **only unstipended external call on the
validation/postOp hot paths**. Every other validation-path call carries a `{gas:}`
stipend: the lib `checkSpending` subtree (`checkQuota`/`checkGlobalCaps`/`checkRateLimit`,
registry reads, `reservedForExcluding`, `accruedQuota`), the paymaster's 10 stipend sites
(defender halt reads, registry reads, `streamEndTime`, `reservationExpiry`,
`hasValidReservation`), and the stipended `isStreamCancelled` in `_streamWiringStatus`
(lib:1905, 50k). `decodeContext` (postOp) makes no external calls. The reservation-internal
`isStreamCancelled` sites (`settle`:693, `_availableForReservation`:937) are bounded by
outer stipends (85k postOp `settle`, 50k validation `hasValidReservation`). The
`_linkedStreamCancelled` assembly STATICCALL forwards all gas but runs only in
owner-only setters.

**Proof by execution** (`S3Closer13CH49Test.test_s3_CH49_unstipendedBoundStreamIdBurnsValidation`,
in `/tmp/s3-sliver/tests/regression/S3Closer13.t.sol`, inheriting the P84 worst-case
fixture from `Phase8513Sergeant1CH48Test`). A burning stream-controller wrapper forwards
every call to the real controller and additionally burns gas on every `isStreamCancelled`
call (no storage writes in the fallback — staticcall-safe):

| Arm | Validation M2 (gas) |
|---|---|
| A — honest worst case, real stream pointer | **294,973** (reproduces S1 exactly; 5,027 gas of floor headroom) |
| B — wrapper, burn OFF (wrapper forwarding overhead) | 304,501 (overhead 9,528) |
| C — wrapper, burn ON, 20,000 gas per `isStreamCancelled` call | **373,762** |

Burn effect (B→C): **69,261 gas** across both `isStreamCancelled` calls. The burn is
symmetric and fully realised at both sites (20k < 50k stipend headroom at the stipended
site), so either site alone contributes ~half the effect (~34,630) — nearly 7× the honest
headroom of 5,027. Even crediting **only the unstipended site's nominal 20,000 burn**,
294,973 + 20,000 = 314,973 > 300,000. The test asserts all three conditions and passes.
(The 69,261 total exceeds the nominal 40,000 because the stipended site's real call can
exhaust its 50k stipend after the burn and the catch in `_streamWiringStatus` swallows
it — the full stipend is then consumed. That decomposition is inferred from the code,
not separately measured; the breach itself does not depend on it.)

**Impact.** A compromised or malicious stream controller (owner-wired pre-binding, inside
CH-43's compromised-pointer domain) plus an authorized user submitting ops can push
worst-case validation past the declared 300,000 floor. Consequence is availability
(ops fail validation against the declared limit) and bounded prefund griefing (extra
validation gas charged against the prefund, at most `maxSpendPerTx` per op via check 8).
No fund theft beyond the protocol prefund charge. **Severity: Low.**
**Fix (one line):** stipend the call exactly like its twin —
`isStreamCancelled{gas: VALIDATION_STREAM_CALL_GAS}(streamId)`.

### 2.2 CH-50 — DRAFT-phase cap zeroing reaches the CH-10 end state on a pre-funded unit (NEW, Medium, OPEN)

**The disclosed position.** The 8.5.13 ledger (C12-05 row) records CH-10 as FIXED by the
binding-time `ZeroMaxSpendPerTx` gate in `Lib.setPolicyAllowed`, with a "residual sliver:
bind-nonzero → update-to-zero while **UNFUNDED** → reactivate → legacy-fund with a
never-configured defender". The D-3 re-derivation (`docs/D3_REDERIVATION_8_5_13.md` §9,
P13-01) treats P-FLOAT-1 (`maxSpendPerTx ≠ 0`) as satisfied by this fix, pending
coordinator verification. The 8.5.13 ledger (§2.1) likewise says P-FLOAT-1 depends on
"C12-05 fix claimed by Sergeant 2, pending coordinator verification".

**The code path (all verified by direct read at HEAD).** The binding-time gate is real
(lib:1383 — `if (policy.maxSpendPerTx == 0) revert ZeroMaxSpendPerTx(policyId)`), and
`maxSpendPerTx == 0` means UNLIMITED in check 8 (lib:369, lib:1111-1112 — the check is
skipped when the cap is zero). But the gate fires **only at binding time**, and every
other gate in the sequence exempts DRAFT:

1. `createPolicy` with `maxSpendPerTx = 0.01 ether` (DRAFT) → `setPolicyAllowed` binds
   while DRAFT (cap nonzero, gate passes).
2. `updatePolicy` zeroes the cap while DRAFT — **FG-7 exempts DRAFT**
   (`GasPassRegistry.sol:640`: `if (stored.status != PolicyStatus.DRAFT &&
   _anyCapRemovedToZero(...))`), and the loosening pause-requirement also exempts DRAFT
   (`:627`).
3. `activatePolicy` — the CH-29 re-gating (`_requireDefenderParamsNotRemoved`,
   registry:522-535) checks **defender params only**; nothing in activation checks the
   policy's own `maxSpendPerTx`. The defender latch passes because the defender was
   never configured (a legitimate DISABLED decision). `SponsorshipPolicy.validate()`
   has no `maxSpendPerTx` check.
4. Result: a **bound + ACTIVE + funded** policy with `maxSpendPerTx == 0`.

**Proof by execution** (`S3Closer13SliverTest.test_s3_CH10_sliver_draftZeroingOnPrefundedUnit`).
On a unit pre-funded with **10 ether** while unbound: bind with cap 0.01 ether, zero the
cap while DRAFT, activate — then an op with worst-case cost **0.0117 ether validates**
(check 8 skipped). Control on a separate fresh unit (same op, cap 0.01 ether) reverts
`MaxSpendPerTxExceeded(0.0117 ether, 0.01 ether)` as expected. (A pre-zeroing control on
the same policy is impossible — DRAFT fails check 3 `PolicyNotActive` before check 8 —
hence the separate-unit control.) Test passes as a falsification proof.

**Why the disclosed sliver is wrong.** The sliver's "while UNFUNDED" qualifier is false:
funding state is irrelevant to the DRAFT path. The funding gate runs only on funding
calls and only at binding time for the cap; on a pre-funded unit it never re-runs. My
proof funds **before** binding; the disclosed sequence funds after activation. Both reach
the same end state. This is not a sliver — it is the same CH-10 end state reachable on
any unit whose policy is still DRAFT at zeroing time.

**Impact.** A bound + ACTIVE policy with `maxSpendPerTx == 0` validates any op cost, so
per-op spend is bounded only by prefund / deposit / float — a single op can consume a
large share of the deposit instead of being capped. Same impact class as CH-10.
Requires the DRAFT-zeroing sequence plus a pre-funded (or legacy-funded) unit plus a
never-configured defender — an owner/sponsor misconfiguration (or malicious sponsor) in
the trusted window, not an external attacker. **Severity: Medium.**
**Fix candidates (not decided here):** reject `maxSpendPerTx == 0` in
`SponsorshipPolicy.validate()`; or check the cap in `activatePolicy`; or remove the
DRAFT exemption from the FG-7 cap-removal guard for the `maxSpendPerTx` leg.

**Consequences.** (a) **CH-10 drops to PARTIAL** — binding-time instance fixed, end state
still reachable. (b) **P-FLOAT-1 is falsified as a code property** — the D-3 derivation
doc states it plainly: "With `maxSpendPerTx == 0` the tail is bounded only by prefund /
deposit / float, and the bound below does NOT hold as stated." The D-13/T1 code-form
bound `X_rev(bundle) ≤ H_halt + maxSpendPerTx` therefore does not hold as stated for
DRAFT-zeroed policies. (c) **N-CFG-3's C rests on a failed precondition** — see §5.3.

### 2.3 Hot-path `try`-call sweep (how CH-49 was isolated)

Complete sweep of every `try` external call in `GasPassPaymaster.sol` and
`GasPassPaymasterLib.sol`, classified by path. Hot paths (validation + postOp):
**every call stipended except paymaster:3241 (CH-49)**. Unstipended calls elsewhere are
all on owner / advisory / funding / view paths, none on hot paths:
lib:504 (`_defenderParams`), :529 (`_boundLivePolicy`), :550
(`_requireDefenderParamsNotRemoved`), :672 (`custodyRecipient`), :757/:773
(`rebaselinePrechecks`), :1357/:1437 (`setPolicyAllowed`), :1495/:1500
(`evaluateSponsorship`, advisory view), :1587/:1633 (`_derive`), :1694/:1699
(`_defenderCapAndThreshold`), :1708/:1713 (`_defenderHalted`); paymaster:2001
(`reservedByPolicy`, view/owner path), :2167 (`entryPoint.balanceOf`, `isLive` view).
`renounceOwnership` is **not** a new channel: the 8.5.5 inventory CH-9 row already notes
roles are "mutable (grant/revoke/renounce)", excluded by class (A5) — record only as a
CH-9 note (owner footgun: renouncing bricks owner functions irreversibly while
sponsorship continues; no attacker gain beyond owner compromise, which already permits
direct withdrawal).

## 3. Channel inventory — CH-1–CH-50 and N1–N15

Dispositions re-verified against code at HEAD `6632520`. "Closer 12" = the disposition in
`PHASE_8_5_12_S3_REPORT.md` §3; changes in this closer are marked **Δ**.

| # | Channel | Verdict (Closer 13) | Note |
|---|---|---|---|
| CH-1 | Registry global total (read) | CLOSED | No on-chain security reader of `getTotalSpent()`; SDK inspection only. |
| CH-2 | Rollover, global day | ACK | Permissionless `rollover()` etc., unchanged. |
| CH-3 | NFT re-binding | DELETED | `setTokenPolicy`/`policyOf`: zero matches. Vacuous. |
| CH-4 | NFT transfer | ACK | Bearer <redacted> by design. |
| CH-5 | EntryPoint `msg.sender` keying | CLOSED | Canonical StakeManager keying. |
| CH-6 | Shared EntryPoint code | EXCL | A4. |
| CH-7 | Stream `setRegistry` | CLOSED | Setter deleted; registry immutable. |
| CH-8 | One-bundle delay | ACK | Rejection + re-bundle; bound unquantified. |
| CH-9 | Shared roles | EXCL by class | Owner=admin by default; `renounceOwnership` is a CH-9 note, not a new channel (§2.3). |
| CH-10 | Gas price / `maxSpendPerTx==0` = unlimited | **Δ PARTIAL** (was OPEN residual) | Binding-time instance fixed (`ZeroMaxSpendPerTx`); end state still reachable via DRAFT zeroing — CH-50. |
| CH-11 | `checkpointStream` | ACK | Bound exactly 0. |
| CH-12 | Paymaster native store `B_p` / direct-deposit brick (F-S1-1) | CLOSED-BY-ASSUMPTION | Brick condition still in code; closure rests on the 8.5.11 acceptance of option (a), recorded as a **default under "Sob pass kor"**, explicitly NOT an owner choice of (a) over (b). |
| CH-13 | Stake lifecycle | OPEN | Stake functions unchanged; `withdrawStake` guard gap closed under CH-41. |
| CH-14 | Recording failure (best-effort) | OPEN | Every postOp recording call still try/catch + event only. |
| CH-15 | Settle failure in `postOp` | OPEN | `settle` revert → event only, `R_p` not decremented. |
| CH-16 | Low-prefund charge path | OPEN | Canonical EntryPoint semantics. |
| CH-17 | Shared reserver / relayer | OPEN | One reserver key spans all policies/units sharing the reservation. |
| CH-18 | NFT channels beyond transfer | OPEN | Admin/minter powers unchanged. |
| CH-19 | Rollover epochs (3 fns) | ACK | Unchanged. |
| CH-20 | Registry spend-ledger writes | CLOSED as security channel; OPEN as monitoring divergence | Writes land in shared `_totalSpent`; no security reader remains. |
| CH-21 | EntryPoint `_compensate` + nonce | ACK | Unchanged. |
| CH-22 | Timelock operations | OPEN | No timelock exists in code; D-5 is parameters-only adoption. |
| CH-23 | Deployer-retained admin | OPEN | Deployer's role is NOT renounced (`DeployGasPass.s.sol:337-342`). |
| CH-24 | Dormant TrustRegistry | DORMANT | Zero references outside `TrustRegistry.sol`; default-off. Verified: zero references in `contracts/` except `ConfigureGasPass`/`VerifyDeployment` scripts. |
| CH-25 | Direct `spendFromStream` by non-paymaster | CLOSED | `onlyPolicyPaymaster`; registry can never debit. |
| CH-26 | Policy → paymaster re-binding | CLOSED | `PaymasterRepointForbidden` on any paymaster change. |
| CH-27 | Reservation pointer re-points | CLOSED (transfer half); OPEN residual (shared deployment) | One reservation can still serve two units; fix is per-unit reservations, a REQUIRED runbook procedure (Step 2b) — procedure-only, no on-chain check. |
| CH-28 | Paymaster control-plane pointer re-points | CLOSED | All 9 setters call `_requirePointersNotFrozen()`. |
| CH-29 | Defender pointer + parameter re-points / disablement | CLOSED (with two documented accepted residuals) | Latch covers defender params at activation/binding/funding/rebaseline. **Note:** the latch does NOT cover the policy's own cap — the cap analogue of the CH-29 DRAFT hole is CH-50. Residuals: (i) never-configured zero params = explicit DISABLED; (ii) nonzero→1-wei tightening while live allowed. |
| CH-30 | Shared halt channels | OPEN by design | Guardian pause/trip, permissionless `evaluateAndTrip`, asymmetric unpause. |
| CH-31 | `markUsed` replay-map, no reader | DORMANT | `isReplayed` has no on-chain caller; replay marking is a NO-OP by decision. |
| CH-32 | Unbounded ledger-write → global halt | CLOSED | Registry leg retired; defender-rate leg closed by CH-42 binding. |
| CH-33 | Sponsor lifecycle + authorization | OPEN by design | Sponsor-or-admin powers unchanged. |
| CH-34 | Global entitlement-token re-point | CLOSED (with a deliberate no-recovery residual) | First set requires nonzero code + ERC-1155 `supportsInterface(0xd9b67a26)`; second swap reverts. Per-policy token has no interface check (residual, adds no power). |
| CH-35 | Stream-controller owner lifecycle | OPEN | `createStream`/`pauseStream`/`cancelStream` owner-only, no freeze; cancel remains the R-1 trigger class. |
| CH-36 | Stream `setSpender` arbitrary authorization | CLOSED | `spendFromStream` additionally requires the policy paymaster. |
| CH-37 | Shared EntryPoint deposit (N1) | CLOSED | 1:1 enforced on-chain at creation + allowlist. |
| CH-38 | Shared defender breaker + spend buckets (N2) | CLOSED-BY-ASSUMPTION (topology) + CH-42 code fix | **Residual:** defender↔policy 1:1 has no on-chain exclusivity — two paymasters may point at one defender; the defender's read side takes an arbitrary `policyId` and is not bound to `this.policyId`. Requires deliberate mis-wiring against procedure. |
| CH-39 | Shared block clock | ACK | Bounded to seconds. |
| CH-40 | ERC-1155 receiver callback | ACK, bounded | Callback surface not exhaustively modelled. |
| CH-41 | `withdrawStake` without `nonReentrant` (N10) | CLOSED | `withdrawStake` is now `external nonReentrant onlyOwner`; custody-derived recipient, no `to` param. |
| CH-42 | Defender spend-rate ledger not policy-scoped | CLOSED by code | `_requirePolicyPaymasterOrAdmin` reverts `NotBoundPolicy` unless the named policy IS the defender's immutable `policyId`, on all three writes. |
| CH-43 | Pre-binding pointer choice unaudited, post-freeze permanent | **Δ CLOSED (per-policy-unit path)** (was PARTIAL) | 8.5.13: `_requireHasCode` on all four pre-binding setters; `VerifyWiringLib.verify` enforced in `DeployPerPolicyUnit.deployUnit` after step-5 wiring and after step-8 binding, before funding; runbook Step 2c (wiring attestation) + Step 2d (fee-ceiling irreversibility) present. **Residual:** singleton path (`DeployGasPass`/`ConfigureGasPass`) does NOT call `VerifyWiring` — setter checks still cover it. |
| CH-44 | Change 8 freeze leaves five setters unfrozen | CLOSED by code | All five setters call `_requirePointersNotFrozen()`. Residual: the direction split trusts the stream controller's `isStreamCancelled` answer (inside CH-43's compromised-pointer domain). |
| CH-45 | Deleted `controllerRemoved` test leaves postOp guard untested | CLOSED | Direct `debitStream` harness tests exist (5 tests). |
| CH-46 | Validation-gas inflation via unbounded external calls | **Δ PARTIAL** (was CLOSED for the validation path) | 28 stipend sites verified; the one missed site is CH-49. PostOp leg was CH-48 (now closed, see below). |
| CH-47 | Library link-time integrity | CLOSED-BY-ASSUMPTION (deploy procedure) | Constructor probe (`expectedDepositValue(100,40,10,5) == 55`) + deploy-time normalized-codehash verification + SDK check. Re-verified: artifact `linkReferences` = 16 sites, matching `EXPECTED_LINK_SITES = 16` (a textual count of 17 includes the constructor probe, which lives only in creation code). Assumption: layers (b)/(c) are script-enforced, not on-chain; the probe does not catch a targeted malicious library that implements `expectedDepositValue` correctly while no-opping `checkSpending`. I did not independently recompute the normalized codehash value. |
| CH-48 | PostOp gas inflation via uncapped external calls | **Δ CLOSED** (was OPEN, Low) | 8.5.13: 13 `POSTOP_*_CALL_GAS` stipends in `GasPassPaymasterLib.sol` (lines 860, 867, 874, 886, 894, 903, 942, 962, 991, 993, 1016, 1021, 1044), sum 565,500. Re-measured in my copy within 27 gas of S1 (honest postOp 626,570 vs 626,543; burning defender 649,150 vs 649,123; burning registry 647,199 vs 647,172). Exact-650k supply tests pass (§7). **Residuals:** burning-defender headroom is 877 gas (thin); `windowSeconds > 0` first-write gap (§8); all-pointers aggregate ~696,990 over the floor (unreachable in practice — stream fail-closed reverts first). |
| CH-49 | Validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` | **Δ NEW (Low, OPEN)** | §2.1. |
| CH-50 | DRAFT-phase cap zeroing reaches the CH-10 end state on a pre-funded unit | **Δ NEW (Medium, OPEN)** | §2.2. |

| ID | Obligation | Verdict | Note |
|---|---|---|---|
| N1 | Shared EntryPoint deposit | CLOSED | = CH-37. |
| N2 | Shared defender breaker + spend buckets | CLOSED-BY-ASSUMPTION | = CH-38; read-side residual noted above. |
| N3 | Shared reserver | OPEN | = CH-17; no per-policy reserver split exists. |
| N4 | Stream controller: global spender set + global counter + single owner | CLOSED-BY-ASSUMPTION (per-unit topology) | Spender leg closed by CH-36; under the singleton flow the controller (and id namespace) is still shared. |
| N5 | Global entitlement-token swap | CLOSED | = CH-34. |
| N6 | NFT global pause | OPEN by design | = CH-30. |
| N7 | Paymaster pointer re-pointing | CLOSED | = CH-28. |
| N8 | `postOp` failure-swallow → global-total divergence | PARTIAL | Divergence consequence CLOSED (no security reader of the global total); the swallow mechanism itself (CH-14/CH-15) remains OPEN. |
| N9 | Shared block clock | ACK | = CH-39. |
| N10 | `withdrawStake` without `nonReentrant` | CLOSED | = CH-41. |
| N11 | ERC-1155 receiver callback | ACK, bounded | = CH-40. |
| N12 | Bundle atomicity (CH-8 correction) | ACK | Rejection + re-bundle. |
| N13 | Paymaster native balance (unattributed inflow) | CLOSED-BY-ASSUMPTION | = CH-12; F-S1-1 acceptance is a default, not an explicit choice. |
| N14 | Off-chain shared actors | EXCL by class | A5/A6; on-chain footprints are N2/N3/N5. |
| N15 | Direct `depositTo` inflow (B-FUND) | CLOSED-BY-ASSUMPTION | = CH-12/B-FUND; same default-acceptance caveat. |

## 4. Independent ledger recount — arithmetic CONFIRMED, one content discrepancy

**My script (fresh code, written for this closer):** `/tmp/s3_recount.py`. It parses the
authoritative base tables in `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §4.1–§4.4 from the file
itself (expanding grouped ID cells and `W-1…W-5`-style ranges), then applies the deltas
recorded in the 8.5.10 / 8.5.11 / 8.5.12 / 8.5.13 ledger files. It does **not** read or
use `scripts/recount_ledger.py` or any prior recount script.

| Stage | Ids | Split |
|---|---|---|
| 8.5.9 base (§4.1 89 + §4.2 34 + §4.3 7 + §4.4 30) | 160 | P57 / C50 / NP14 / R17 / S13 / D9 |
| 8.5.10 delta: CHG-13 C→P | 160 | P58 / C49 / NP14 / R17 / S13 / D9 |
| 8.5.11 delta: F-S1-1 flag OPEN→ACCEPTED (no letter move) | 160 | unchanged |
| 8.5.12 delta: +6 P rows C12-01…C12-06 | 166 | P64 / C49 / NP14 / R17 / S13 / D9 |
| 8.5.13 delta: N-CFG-3 NP→C; C12-01…C12-06 P→D | **166** | **P58 / C50 / NP13 / R17 / S13 / D15** |

**Result: MATCH.** The claimed headline (166 ids, P58/C50/NP13/R17/S13/D15) is reproduced
exactly. Every section subtotal reproduces exactly (89/34/7/30). **No duplicate ids, no
missing ids.** The intermediate headlines cross-check too: the 8.5.13 §4.5
Sergeant-3-scope headline (P62/D11) follows from its own three moves, and the four
coordinator-merged S1–S2 moves (C12-01/03/04/05 P→D) bring it to P58/D15.

**Content discrepancy (not arithmetic).** The 8.5.13 ledger's C12-05 row
(`PHASE_8_5_13_PROOF_LEDGER_UPDATE.md:234`) states P-FLOAT-1 is "**now satisfied by this
fix**". That statement is **false** — falsified by CH-50 (§2.2). The row's D letter
records the binding-time fix, which is real; but the premise it carries into N-CFG-3
does not hold. See §5.3 for the recommended letter consequence.

## 5. Ledger rows affected by this closer's findings

### 5.1 CH-10 — recommend PARTIAL (ledger has no CH-10 row; the obligation rows that carry it are C12-05 and P-FLOAT-1)

The binding-time fix is proven present; the end state is still reachable. Any row that
treats "zero-cap policy cannot be bound+active" as a code property is overstated.

### 5.2 C12-05 — D stands only for the binding-time instance; its evidence sentence is false

The D records "FG-1 leg re-gated at binding (`ZeroMaxSpendPerTx`); … Residual sliver:
bind-nonzero → update-to-zero while UNFUNDED → …". The "while UNFUNDED" qualifier is
disproven (§2.2). The D may stand as "the disclosed binding-time defect is fixed", but
the row must be corrected to record that the end state remains reachable via DRAFT
zeroing on a pre-funded unit (CH-50), and the "P-FLOAT-1 now satisfied" sentence must be
struck.

### 5.3 N-CFG-3 — recommend NP until CH-50 is closed (currently C)

The C records "re-derivation DELIVERED, conditional on P13-01…P13-07". The derivation
itself (`docs/D3_REDERIVATION_8_5_13.md` §§3–6, telescoping-lemma test pin) is sound
**given** its preconditions — I spot-checked the doc and its §9 table. But P13-01
(P-FLOAT-1) is now **falsified, not merely open**: the derivation doc (§9, line 412)
marked it "OPEN (other sergeant; fix claimed, pending verification)", and this closer's
verification answers it in the negative. A conditional whose governing precondition is
false cannot be relied upon: the D-13/T1 bound does not hold as stated for DRAFT-zeroed
policies. **Recommendation: N-CFG-3 → NP** (re-derivation delivered, governing
precondition failed) until CH-50 is closed and P-FLOAT-1 is re-verified as a code
property. The coordinator adjudicates; I do not change the letter here. (P13-03, the
carried masking bound, was not re-proven in this closer either — it remains a carried
precondition, as the ledger already states.)

### 5.4 CH-46 / B2-9r

CH-46's "CLOSED for the validation path" is downgraded to PARTIAL by CH-49. B2-9r stays
**NP** (see §1) — a fix phase cannot prove enumeration completeness, and this closer's
enumeration found two new channels.

## 6. Forge + SDK re-runs (exact results)

**Forge full suite — re-run by me:** `794 passed / 0 failed / 2 skipped (796 total),
52 suites, 269.08 s`. Log: `/tmp/s3_forge_full.log`. Matches the claimed 794/0/2 exactly.
(One suite took 266.88 s — a fuzz suite.)

**SDK vitest — re-run by me:** `142 passed / 142, 11 files`. Matches the claim exactly.

**My disposable sliver suite** (`/tmp/s3-sliver/tests/regression/S3Closer13.t.sol`,
3 suites, **21 passed / 0 failed**): the CH-10 sliver falsification test, the
windowSeconds measurement test, the exact-650k postOp tests, the CH-49 test, plus the
inherited S1 CH-48 tests (which reproduce S1's numbers within 27 gas).

## 7. Contract sizes (re-measured)

`forge build --sizes` at HEAD `6632520`:

| Contract | Size | Note |
|---|---|---|
| GasPassPaymaster | **24,557 B** | **19 B under the EIP-170 limit (24,576 B).** Matches the claim. |
| GasPassPaymasterLib | 20,563 B | Linked library. |
| GasPassRegistry | 19,976 B | |
| SelfDefendingController | 10,893 B | |
| SponsorshipReservation | 11,154 B | |
| GasStreamController | 5,694 B | |
| GasPassNFT | 7,716 B | |
| TrustRegistry | 6,253 B | Dormant. |

**Thin-margin warning.** The paymaster margin is now 19 B, down from 66 B at 8.5.9.
Any future growth re-opens F-858-1; the size regression test is the guard, and Atlantic
enforcement of the limit remains UNVERIFIED.

## 8. R-23 assessment — still OPEN; bounded-residual framing sound at equal fees

**Re-measured by me** (`test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`,
`tests/regression/Phase859Sergeant2.t.sol:494`): victim **398,734 gas** / bundle
**538,540 gas** / net **−139,806 gwei** at equal 1 gwei fees. Claimed: 398,726 / 538,531 /
−139,805 (deltas +8 / +9 / −1 gas — immaterial, same conclusion). **No on-chain fix.**

The framing is sound: at equal fees the operator **loses** ~139,806 gwei per attempt, so
no rational operator runs it. The drain becomes profitable only with fee asymmetry
above 538,540 / 398,734 ≈ **1.3507 (~35.07%)** — e.g. the victim's op landing in a
congested block while the operator's bundle lands cheap. The loss is bounded by
`H_halt` + one max charge per prior analysis. **Practical verdict:** no practical attack
causes real economic loss at equal fees; the residual is a bounded, loss-making
griefing vector whose profitability depends on fee asymmetry the operator cannot
control. R-23 stays OPEN (Critical) pending the user decision; nothing in this closer
changes its status.

## 9. 8.5.13 fix spot-checks — present in shipped code at HEAD

All verified by direct read/grep at `6632520`, not from reports:

- **CH-48 stipends:** all 13 `POSTOP_*_CALL_GAS` sites present in
  `GasPassPaymasterLib.sol` (lines 860, 867, 874, 886, 894, 903, 942, 962, 991, 993,
  1016, 1021, 1044); sum 565,500.
- **CH-43 checks:** `_requireHasCode` assembly helper (`gt(pointer,0)` + `extcodesize`,
  selector `0xccf748ac`) called from all four pre-binding setters;
  `VerifyWiringLib.verify` enforced in `DeployPerPolicyUnit.deployUnit` after step-5
  wiring (line 327) and after step-8 binding (line 430), before funding (step 10).
  Runbook Steps 2c (wiring attestation) and 2d (fee-ceiling irreversibility) present in
  `docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`.
- **C12-02 tail:** `OE1_POST_OP_TAIL_GAS = 17,944` in both copies (paymaster:744,
  lib:340).
- **CH-10 binding gate:** `ZeroMaxSpendPerTx` in `Lib.setPolicyAllowed` (lib:1383).
- **Other spot verifications:** `sponsor()` reverts `DirectSponsorshipNotSupported`;
  stream `onlyPolicyPaymaster` requires a live policy paymaster AND authorized spender
  (direct library calls cannot debit streams); reservation `settle` requires a live
  policy paymaster or the immutable stored paymaster; `reserve` is
  `onlyReserverOrSelf`; `createPolicy` is admin-only; `setEntitlementToken` first set
  requires nonzero code + ERC-1155 `supportsInterface(0xd9b67a26)`, zero reverts;
  `rebaselineDeposit` requires paused + two-sided funding check; constructor
  code-checks registry/defender/streamController but NOT `entryPoint` (documented) and
  takes no reservation argument; `pause()` is owner-or-guardian, `unpause()`
  owner-only; SDK has no direct `depositTo` call in `sdk/src/` logic (only a generated
  ABI entry); `FundPaymaster.s.sol` funds via legacy `depositToEntryPoint` (owner-only).
  Selector verified: `cast sig "isStreamCancelled(bytes32)"` = `0x87c5af1a`, as used in
  `_linkedStreamCancelled` assembly (paymaster:1606).

## 10. Other confirmed residuals (independent numbers where measured)

- **windowSeconds first-write gap (Low, confirmed, disclosed in 8.5.13).**
  `test_s3_windowSeconds_recordSpendGas`: direct `recordSpend` gas — windowSeconds=0 →
  **180,006**; windowSeconds=3600 → **204,590**; delta **24,584** (epoch-slot cold read +
  `_windowTxCount` first-write SSTORE). Windowed first-write 204,590 > 196,000 postOp
  registry stipend by ~8,590 → that `recordSpend` OOGs best-effort (`SpendRecordFailed`),
  registry quota under-counted by one op per new (user, epoch), self-correcting next op.
  My numbers independently confirm the fix report's "~+20,000" estimate. (The 700k
  postOp floor question is still open — 700k was NOT adopted in 8.5.13 — but this gap
  is about the 196k per-call stipend, not the floor.)
- **Exact-650k postOp supply (63/64-rule caveat closed for honest pointers).**
  `test_s3_postOp_exact650k_honest` and `test_s3_postOp_exact650k_burningDefender`:
  calling `postOp{gas: 650_000}` (the production model for a minimally-declared op),
  the honest worst case completes with late defender reports landed
  (`getFailureRate == 1`), and the burning-defender case completes (test-frame delta
  649,161).
- **F-S1-1 (P, flagged ACCEPTED option (a)):** unchanged. The acceptance is a default
  under "Sob pass kor", NOT an explicit (a)-over-(b) owner choice — revisitable. The
  brick condition, detector, and redeploy runbook are unaffected by this closer.
- **PostOp floor 650k vs 700k:** 700k NOT adopted in 8.5.13; the 650k floor stands with
  3.62% headroom (626,456 vs 650,000) and an 877-gas burning-defender margin. The
  floor question remains a coordinator/user decision, not an audit finding.
- **Singleton deploy path unattested** (CH-43 residual): `DeployGasPass` /
  `ConfigureGasPass` do not call `VerifyWiring`; setter code checks still cover it.
- **CH-38 read-side asymmetry** (residual): defender↔policy 1:1 is procedure-only;
  the defender's read side takes an arbitrary `policyId`.
- **CH-27 shared-deployment residual** (procedure-only): one reservation can serve two
  units; per-unit reservations are a runbook procedure, with no on-chain check.
- **CH-47 assumption:** library link integrity rests on script-enforced codehash
  verification, not on-chain enforcement.

## 11. Remaining risks with severity

| # | Risk | Severity | Status |
|---|---|---|---|
| CH-50 | DRAFT-phase cap zeroing → bound+ACTIVE zero-cap policy (unlimited per-op spend) | **Medium** | NEW, OPEN |
| CH-49 | Validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` | **Low** | NEW, OPEN |
| R-23 | Pause-drain (cancel-triggered drain) | **Critical** | OPEN, no on-chain fix; bounded + loss-making at equal fees |
| F-S1-1 | Permissionless direct deposit above δ permanently bricks the paymaster for that policy | **High** | OPEN as accepted default (a); (a)/(b) is a user decision |
| CH-10 | Zero-cap policy end state (via CH-50) | Medium | PARTIAL |
| CH-46 | Validation-gas inflation (CH-49 instance) | Low | PARTIAL |
| CH-43 | Singleton deploy path unattested | Medium | Residual |
| CH-38 | Defender↔policy 1:1 procedure-only (read side unbound) | Low | Residual |
| CH-27 | One reservation can serve two units | Low | Residual (procedure-only) |
| CH-17/N3 | Shared reserver key spans policies/units | Medium | OPEN by design |
| CH-22 | No timelock exists | Medium | OPEN |
| CH-13/14/15/16/18/30/33/35 | Stake lifecycle, postOp failure-swallow, low-prefund path, NFT admin powers, shared halt, sponsor powers, stream-owner lifecycle | Low–Medium | OPEN by design / canonical semantics |
| F-858-1 | Paymaster size margin 19 B | Low | Guarded by size test; Atlantic enforcement unverified |
| windowSeconds | First-write `recordSpend` OOGs best-effort per new (user, epoch) | Low | Confirmed residual |
| VAL-FLOOR | Validation headroom 0.89% (M2 297,329 vs 300k; Method A 300,710 breaches) | Medium | Thin; CH-49 shows one more call breaks it |
| POSTOP-FLOOR | PostOp headroom 3.62%; burning-defender margin 877 gas | Medium | Thin |
| N-CFG-3 | Re-derivation conditional on a falsified precondition (P13-01) | Medium | Recommend NP until CH-50 closed |

## 12. What must happen before a closer can pass (S3 scope)

1. Close **CH-49** (one-line stipend) and re-measure validation M2.
2. Close **CH-50** (cap check at `validate()` / `activatePolicy` / or remove the DRAFT
   exemption for the `maxSpendPerTx` leg) and re-verify P-FLOAT-1 **as a code property**
   — i.e. prove no entry-point sequence reaches bound+ACTIVE with `maxSpendPerTx == 0`.
3. Correct the C12-05 ledger row (strike "P-FLOAT-1 now satisfied by this fix"; record
   the DRAFT path) and adjudicate N-CFG-3 (recommended NP until (2) is done).
4. Run a **third** consecutive clean re-enumeration: B2-9r needs two consecutive clean
   enumerations, and this closer found two new channels, so the count restarts.
5. User decisions still pending (not decided here): F-S1-1 explicit (a) vs (b); R-23;
   postOp floor 650k vs 700k.

## 13. Evidence appendix

- **Repo:** `~/workspace/pharos-gaspass/`, HEAD `6632520419d2a19d315f280a1e1d8bbe3c248a02`,
  working tree clean before and after (read-only audit; no repo file modified).
- **Disposable sliver:** `/tmp/s3-sliver/` (contracts, tests, scripts, lib, foundry.toml,
  remappings.txt, foundry.lock). Harness: `/tmp/s3-sliver/tests/regression/S3Closer13.t.sol`
  (21 tests, 3 suites, all passing). Inventory parser: `/tmp/s3_inventory.py` →
  `/tmp/s3_inventory.txt` (300 external/public entries; WARNING: its line numbers are
  computed on comment-stripped source and do NOT match real file lines — all line
  numbers in this report were re-verified with grep).
- **Ledger recount script:** `/tmp/s3_recount.py` (fresh code; does not read
  `scripts/recount_ledger.py`).
- **Forge full-suite log:** `/tmp/s3_forge_full.log` (794/0/2, 52 suites, 269.08 s).
- **Toolchain:** forge 1.10.1 (`~/.foundry/bin`), Node v24.22.1.
- **Key test names:** `test_s3_CH49_unstipendedBoundStreamIdBurnsValidation`,
  `test_s3_CH10_sliver_draftZeroingOnPrefundedUnit`,
  `test_s3_windowSeconds_recordSpendGas`, `test_s3_postOp_exact650k_honest`,
  `test_s3_postOp_exact650k_burningDefender`,
  `test_R23_pauseDrainMeasurement_cancelTriggeredDrainLosesMoney`.

*End of report. No fix phase begun. No deployment, transaction, PHRS spend, or network
use. $0 budget.*
