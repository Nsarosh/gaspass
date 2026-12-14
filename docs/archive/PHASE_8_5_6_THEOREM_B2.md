# Phase 8.5.6 — Sergeant 2: Theorem B-2″ (starting from 8.5.5's restatement)

**Scope:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (8.5.5).
**Target:** Theorem B-2′ (8.5.4) was WITHDRAWN by 8.5.5 and replaced by B-2″
(`PHASE_8_5_5_CHANNEL_INVENTORY.md` §3, restated, NOT proven). **This
document starts from 8.5.5's B-2″, not from B-2′.** It adopts 8.5.5's five
guarantees and their verdicts as the base, and adds the root-cause
remediation this phase owns: the split control plane (the A5 monolith is
still unmodelled in 8.5.5's version), the default-deployment key collapse,
the §6.1 pause-drain qualification on the custody claims, and the T-N10
settlement of the reentrancy qualification on guarantee (3).
**Method:** each adversary class is defined by the exact on-chain powers its
key-holder has in shipped code (verified by reading every role-gated
function), not by a label. Where the reference deployment collapses several
classes into one key, that is stated explicitly.
**Status:** DESIGN ONLY. This theorem is a specification of what the
architecture does and does not guarantee. It is not a proof that the
guarantees hold — several clauses are CONDITIONAL, NOT PROVEN, or FAIL, as
labelled.

## 0. What 8.5.5's B-2″ already established (adopted, not re-derived)

8.5.5's B-2″ (CHANNEL_INVENTORY.md §3) restated the five guarantees with
these verdicts, each backed by its own empirical harness (9 B2-9 tests, 10
U-7 tests, 13 O-E1 tests, all passing as falsification or demonstration):

| # | Guarantee | 8.5.5 verdict |
|---|---|---|
| (1) | User / policy-fault isolation (vs A1, A2, A3) | **NOT PROVEN** under Option B (three FAIL channels: N3 shared reserver, N5 global entitlement-token swap, N6 NFT global pause); **FAIL** under the shipped singleton (adds N1 shared deposit, N2 shared breaker) |
| (2) | Shared operator compromise (vs A5) | **NO CLAIM** (correctly excluded) — with the new qualification that the §6.1 pause-drain bypasses GATE-HOT custody (see §3 below) |
| (3) | Shared stake exposure | **PASS for money isolation; NOT PROVEN for the reentrancy deviation (N10); liveness per-unit** |
| (4) | Shared infrastructure / liveness failure | **Solvency PASS; liveness FAIL (by design, fail-closed)** |
| (5) | EntryPoint / protocol-level failure | **NO CLAIM vs protocol faults; PASS for the `msg.sender` keying property** |

What 8.5.5's B-2″ did NOT do (this phase's scope): split the A5 monolith
into per-key-holder classes (its §3.2 still lists the exclusion per class
but does not enumerate the classes' distinct powers or maximum impacts);
model the default-deployment key collapse; or settle N10 (T-N10 was
SPECIFIED, not run). Those three items are supplied in §1–§3 below. The
five guarantees themselves are carried forward unchanged in substance;
only guarantee (3) changes verdict (N10 settled by T-N10) and guarantee
(2) gains the pause-drain qualification.

## 1. System model (what the theorem is about)

- A **unit** is one paymaster + one registry + one defender + one stream
  controller + one reservation contract + one NFT contract, as deployed by
  `scripts/DeployGasPass.s.sol` (exactly one of each; a single defender,
  registry, and paymaster serve every policy).
- A **policy** `p` is a `SponsorshipPolicy` in the shared registry, bound to
  one paymaster (`policy.paymaster`), funded by that paymaster's single
  shared EntryPoint deposit `D` (there is NO per-policy deposit in shipped
  code — S2-N2; 8.5.5 U-7 test 8: `F_p + F_q = 20 ether` claimed vs 10
  real).
- Money states: `D` (EntryPoint deposit, per paymaster), `St` (EntryPoint
  stake, per paymaster), `B` (paymaster native balance). Ledgers: `S`
  (settled spends, registry + defender), `R` (reservations), stream quota.
- **Reference-deployment key collapse (PROVEN, deploy script):**
  `scripts/DeployGasPass.s.sol:200` defaults `params.owner` to
  `params.admin`, and the same `params.owner` is paymaster owner, stream
  owner, reservation owner, and NFT admin (`:278`, `:283`, `:295`, `:306`),
  while `params.admin` (+ the deployer, by construction) holds
  `DEFAULT_ADMIN_ROLE` on registry, defender, and TrustRegistry
  (`:324-340`). **In the default deployment, classes A5a–A5f below are ONE
  key-holder.** The theorem states per-class guarantees for a deployment
  that separates the keys; for the default deployment the guarantee is the
  UNION (i.e. the weakest class's blast radius applies to the whole unit).
  Any deployment that does not separate these keys MUST NOT claim the
  per-class guarantees. 8.5.5 notes the same fact (its §3.2 assumption 2);
  this document makes it load-bearing: the per-class table in §2 is void
  for the default deployment unless the keys are split and the deployer
  admin transferred (no procedure for either exists in the repo).

## 2. Adversary classes — the A5 monolith, split (fixes S3-N9)

8.5.5's B-2″ retains the A1–A6 classes; the 8.5.4 re-audit showed A5
conflates ≥8 distinct key-holders (S3-N9). The split below is the
root-cause fix for that defect. Each class is one key-holder with the exact
powers verified in shipped code.

| Class | Key-holder (actual) | On-chain powers (verified) |
|---|---|---|
| A1 | Authorised user (spender) | Submit UserOps; hold reservations (`reserve` for self); call permissionless functions (`rollover`, `rolloverHour`, `rolloverWindow`, `releaseExpired`, `checkpointStream`, `evaluateAndTrip`) |
| A2 | Sponsor (per policy) | `activatePolicy` / `pausePolicy` / `revokePolicy` / `authorizeUser` / `revokeAuthorization` / `updatePolicy` (sponsor-or-admin) on their policies; funds the deposit; sole recipient of gated withdrawals |
| A3 | Policy-instance state fault | A bug confined to one policy's stored state (one `SponsorshipPolicy`, one stream, one reservation set) |
| A4 | Shared-code fault | A bug in code shared by all policies (EntryPoint, registry, defender, paymaster, stream, reservation, NFT, OZ libraries) |
| A5a | Registry admin (`DEFAULT_ADMIN_ROLE` on registry) | `createPolicy`, `updatePolicy` (any policy), `setEntitlementToken` (global, CH-34/N5), role grants; deployer holds it by construction |
| A5b | Paymaster owner (Ownable) | All `set*` pointer re-points (CH-28/N7), `setPolicyAllowed`, `setStream`/`clearStream`, all four value-out functions (arbitrary `to` in shipped code), `pause`/`unpause` |
| A5c | Stream owner (Ownable) | `createStream`, `setRegistry`, `setSpender`, `pauseStream`/`unpauseStream`, `cancelStream` (R-1 trigger) |
| A5d | Reservation owner (Ownable) | `setRegistry`, `setStreamController`, `setPaymaster`, `setReserver` (CH-27) |
| A5e | NFT admin / minter | `DEFAULT_ADMIN_ROLE`: `setTokenPolicy` (no-op on-chain, T-N5b), `setTokenExpiry`, `setTokenTransferable`, `setBaseURI`, `pause`/`unpause` (CH-30/N6), `burnEntitlement` (any holder); `MINTER_ROLE`: `mintEntitlement` (unbounded by any on-chain `U_p` cap) |
| A5f | Defender admin (`DEFAULT_ADMIN_ROLE` on defender) | `setRegistry`, `setPaymasterCaller`, all global parameter setters (incl. 0 = disable), role grants; deployer holds it by construction |
| A5g | Guardian (defender `GUARDIAN_ROLE` + paymaster `guardian`) | Defender: `pauseAll`, `tripCircuitBreaker` (cannot unpause, cannot reset). Paymaster: `pause()` (cannot `unpause()`). Asymmetric by design. Note: `GUARDIAN_ROLE` is NOT granted by the defender constructor (`SelfDefendingController.sol:240-242`) — it must be granted deliberately. |
| A5h | Reserver / relayer (per reservation unit) | `reserve`, `markValidated`, `release`, `releaseAll`, `markFailed` on every unit where authorised (`setReserver`, A5d) — CH-17/N3 |
| A5i | Monitor | **DOES NOT EXIST in code** (grep `MONITOR_ROLE` / `noteHeartbeat` in `contracts/` = zero hits). Any theorem clause assuming a monitor is NOT PROVEN. |
| A5j | Deployer (constructor admin) | `DEFAULT_ADMIN_ROLE` on registry, defender, NFT, TrustRegistry until transferred; nothing in any doc or script requires the transfer. |
| A5k | Timelock proposer / executor / canceller | **DOES NOT EXIST in code** (grep `Timelock` in `contracts/` = zero hits). No `minDelay`, no role assignments, no address. |
| A6 | Bundler / EntryPoint operator | `handleOps` inclusion + ordering + beneficiary; controls inclusion timing; receives `_compensate` payments |
| A7 | Shared infrastructure | The single shared defender / registry / paymaster / EntryPoint deployment itself (liveness, not a key-holder) |

**Combined roles.** The deployment makes combined roles likely (one relayer
is the reserver on all units; the sponsor may also be the reserver; the
owner may also be the admin). A combined role-holder has the UNION of the
classes' powers, and the theorem's guarantees for that actor are the
INTERSECTION of the classes' guarantees (i.e. the weakest). There is no
"partially compromised operator" gap anymore: any subset of keys maps to
the union of the corresponding classes.

**Maximum cross-policy impacts per operator class** (the part 8.5.5's B-2″
does not enumerate):
- A5a: any policy's caps, paymaster binding (CH-26), sponsor, entitlement
  token; global entitlement-token re-point (CH-34/N5).
- A5b: ALL funds in `D`, `St`, `B` to ANY address (value-out functions take
  arbitrary `to` in shipped code); all pointers (CH-28/N7); halt one
  paymaster's policies.
- A5c: any stream's quota/lifecycle; cancel any stream (R-1 trigger).
- A5d: settle authority for all reservations (CH-27); reserver set for all
  units.
- A5e: mint unbounded entitlements; re-bind/expire/burn any token; halt all
  token movement (CH-30/N6).
- A5f: disable the global cap / trip / rate limits (0 = disabled); re-point
  the global-total read (CH-29); authorise `markUsed` callers.
- A5g: halt ALL policies (defender `pauseAll`, `tripCircuitBreaker`) and one
  paymaster's policies; CANNOT steal funds and CANNOT unpause.
- A5h: `markFailed`/`release` live reservations on every policy where
  authorised (availability only — no funds movement).
- A5j: everything A5a + A5f + A5e until admin is transferred; no mechanism
  requires the transfer.
- **In the default deployment these collapse into one key (§1): the maximum
  impact of compromising that key is TOTAL — all funds, all policies, all
  availability.**

## 3. Theorem B-2″ (8.5.5 base + this phase's amendments)

**Theorem B-2″ (Isolation, per adversary class).** Let `p ≠ q` be policies
sharing one unit. Then:

**(1) User / policy-fault isolation (vs A1/A2/A3) — NOT PROVEN under
Option B; FAIL under the shipped singleton (8.5.5, adopted).** Under Option
B as designed it HOLDS except through N3 (shared reserver — FAIL), N5
(global entitlement-token swap — FAIL), N6 (NFT global pause — FAIL), N8
(`postOp` swallow → global total — CONDITIONAL on the M-A rewire), N9
(shared clock — ACKNOWLEDGED, seconds-bounded), N11 (NFT callback —
ACKNOWLEDGED, bounded), N12 (bundle atomicity — ACKNOWLEDGED, no money
effect). CH-1 is CONDITIONAL on the M-A rewire; CH-3 contributes nothing
(vacuous — T-N5b proves `setTokenPolicy` is a no-op on-chain). Under the
shipped singleton it FAILS additionally through N1 (shared deposit —
demonstrated, 8.5.5 S3 test 3) and N2 (shared breaker — demonstrated, 8.5.5
S3 test 4). **Amendment (this phase):** the A2 half is now classed
precisely — a sponsor of `p` cannot spend `q`'s funds only in the sense
that there is no per-policy fund to steal from; `p`'s sponsor's ops DO
consume the shared `D` that also backs `q` (CH-37/N1). The isolation is
over the paymaster's deposit as a whole, not per policy. The condition for
any upgrade: the freeze (P-FREEZE-B) must ship (it does not), closing
CH-26, CH-3 (moot — vacuous), CH-7, and the companion withdrawal gates
(W-9) must ship (they do not); AND the reserver role must be split
per-policy (N3), the entitlement-token pointer per-policy or frozen (N5),
and the NFT pause per-token or the NFT split (N6). Until then the claim is
NOT PROVEN (B) / FAIL (S).

**(2) Shared operator compromise (vs A5) — NO CLAIM (correctly excluded),
with the pause-drain qualification (8.5.5 + this phase).** The operator
can: pause/trip any unit, change caps, re-point pointers (while unfunded,
or after draining), change sponsors/paymasters, authorise/revoke reservers
and spenders, pause/cancel any stream, swap the entitlement token, pause
the NFT. Weakened funds-flow claims C-F1/C-F2 (8.5.4) survive only if
GATE-HOT + custody ship as specified — **with one exception this phase
adds, adopted from 8.5.5 §3.2 and proved by its O-E1 evidence: the §6.1
pause-drain moves deposit value to the EntryPoint beneficiary (the
bundler), NOT to `sponsor(p)`, and therefore bypasses GATE-HOT custody
entirely.** An operator who also runs the self-hosted bundler (the only
bundler that exists for Atlantic — no public bundler; `sdk/src/bundler.ts`)
drains the deposit to its own beneficiary address through an owner-only
`pauseStream` + self-bundled ops. Measured (8.5.5 O-E1, real `handleOps`):
deposit charged 406,483 gwei (base-exhausted) / 406,679 gwei
(base-covered) per paused-stream op, execution rolled back, zero ledger
recording, beneficiary paid exactly the charge. **Custody bounds
*withdrawals*; it does not bound *charges*.** C-F1/C-F2 as stated ("operator
can only move funds to the policy's own sponsor") are therefore FALSE for
charge paths even if GATE-HOT custody ships — the custody claim must be
restated as "operator withdrawals go only to `sponsor(p)`; operator-caused
*charges* go to the bundler beneficiary and are bounded only by B-DRAIN
v2" (which is NOT PROVEN: O-E1 trigger demonstrated but owner-gated, halt
unimplementable as specified — S3-N2). See `PHASE_8_5_6_VALUE_OUT.md` §4
for the full pause-drain inventory entry.

**(3) Shared stake exposure — PASS for money isolation; REENTRANCY
SETTLED by T-N10 (this phase); liveness per-unit.** No shared stake pool
exists — PROVEN (no contract holds stake for multiple policies; stake is
per-paymaster in the EntryPoint, keyed by `msg.sender`). A policy's stake
cannot be spent on another policy's ops. **Amendment (this phase — T-N10
RUN, 3 tests, canonical EntryPoint etched, codehash-pinned):**
`withdrawStake`'s missing `nonReentrant` is **NOT EXPLOITABLE by a
non-owner attacker**. A re-entrant second withdrawal during the stake
transfer fails (the canonical EntryPoint zeroes the stake before the
transfer, `StakeManager.sol:112-127`, verified; `onlyOwner` independently
blocks the non-owner re-entry); the legitimate withdrawal completes
exactly once (1 ether, no more). Cross-function re-entrancy IS possible
when the owner itself is a re-entrant contract (the guard gap is real — a
re-entrant `withdrawStake` → `withdrawFromEntryPoint` succeeds inside the
unguarded call), but that attacker IS the owner, who could call
`withdrawFromEntryPoint` directly — no added power. **Verdict: PASS for
money isolation; PASS for the reentrancy deviation (settled, not merely
bounded); liveness per-unit** (an `unlockStake` + delay strands the stake
for every policy on that paymaster under S; per-unit under B). The remaining
qualification: stake is outside the `D_p`/`F_p` accounting, so a stake move
never affects `F_p`.

**(4) Shared infrastructure / liveness failure — solvency PASS; liveness
FAIL (by design, fail-closed) (8.5.5, adopted).** Money cannot move without
a transaction. Liveness fails correlatedly: shared breaker trip halts every
policy (demonstrated); monitor outage halts every policy under B-STALE v2
by design; bundler down halts every policy (single self-hosted bundler);
`rollover()` restores all policies at once (demonstrated); gas-price spike
hits all policies at once (bounded per-op). **Amendment (this phase):** the
monitor in this clause (A5i) does not exist in code, so the "monitor
outage" leg is a design property, not a code property; the correlated-halt
legs that exist in code are the breaker (CH-38/N2), the global cap
(CH-1/CH-32), and the guardian pause (CH-30).

**(5) EntryPoint / protocol-level failure — NO CLAIM vs protocol faults;
PASS for the keying property (8.5.5, adopted).** A bug in canonical
EntryPoint v0.7.0 affects all policies. What *is* proven is narrower:
**money movement through the EntryPoint is keyed by `msg.sender`** —
`withdrawTo`/`withdrawStake` move only the caller's own deposit/stake
(CH-5, PASS), and `depositTo` is permissionless *inflow* only (N15).
The `handleOps` beneficiary is paid exactly the per-op actual gas cost
(measured: 406,483 gwei = beneficiary receipt, 8.5.5 O-E1). **Amendment
(this phase):** the `postOpReverted` retry does not happen in canonical
v0.7.0 (8.5.5 F-RETRY, measured: `postOp` called exactly once) — any
clause assuming a retry is false; and `INNER_REVERT_LOW_PREFUND` is
unreachable on this binary (8.5.5 O-E1 T-9) — the low-prefund charge path
(CH-16) remains the charge semantics if reached, but is not a live trigger
on the shipping binary.

## 4. The A3/A4 decision procedure (fixes S3 §11.2(e))

A fault is **A3** (policy-instance) iff it is confined to state keyed by a
single `policyId` (or a single stream/reservation set) AND no shared code
path reads that state for another policy. It is **A4** (shared-code) iff the
fault is in code executed for many policies, OR in shared state read across
policies. Application:
- `checkGlobalCaps` reading `_totalSpent` (CH-1/CH-20): **A4** — shared
  state, shared code, cross-policy read.
- A fault in one defender's stored per-policy values (if per-policy defender
  state ever ships): **A3** — but the defender stores NO `policyId` today
  (grep: zero hits in `SelfDefendingController.sol`), so no A3 defender
  fault is currently expressible; the defender is entirely A4.
- A fault in one policy's stored `SponsorshipPolicy`: **A3** — unless the
  fault is in `updatePolicy`/`isLoosening` code itself, which is A4.
- A fault in `reserve()`/`settle()` logic: **A4** (one reservation contract
  serves all policies); a fault in one reservation's stored record: **A3**.
- A fault in the shared `reservers` mapping (N3): **A4** — one mapping,
  all policies. (This is why N3 FAILS under Option B: the reserver role is
  shared *code and state*, not per-policy state.)

## 5. What would make each clause PROVEN (closers)

| Clause | Closer |
|---|---|
| (1) user/policy-fault isolation | Ship P-FREEZE-B (with the S2-N10 direction split: freeze `false → true` allowlist changes, permit `true → false`); ship companion withdrawal gates W-9; split the reserver role per policy (N3); split or freeze the entitlement-token pointer (N5); split or per-token-scope the NFT pause (N6); AND resolve S2-N2 by either enforcing one-paymaster-per-policy in code (registry uniqueness check) or restating the claim over the shared deposit. Delete CH-3 (vacuous — T-N5b). |
| (2) operator compromise | Nothing to "close" — the NO-claim is PROVEN by enumeration. The actionable items are key separation at deployment (distinct keys for A5a–A5h, deployer admin transferred to the timelock once it exists) and restating C-F1/C-F2 to exclude charge paths (pause-drain). |
| (3) shared stake | CLOSED by T-N10 for the reentrancy deviation. Remaining: add `nonReentrant` to `withdrawStake` anyway (defence-in-depth, one line, removes the owner-contract cross-function path). |
| (4) liveness | No on-chain close exists for CH-30/CH-32 as shipped: the global halt is a single point of failure by design. The honest options are (i) accept correlated halt as a design property and document it, or (ii) redesign to per-policy defenders/registries (topology change, §6). |
| (5) protocol | No close available inside this repo (canonical EntryPoint is trusted code). Restate the retry/low-prefund comments to match canonical behaviour (8.5.5 F-RETRY). |
| (f) timelock (A5k nonexistent) | Deploy a `TimelockController` with stated `minDelay` and named proposer/executor/canceller; migrate ownership/admin to it; re-verify every clause that cites it. |
| (g) monitor (A5i nonexistent) | Either implement the monitor on-chain (heartbeat + alert rules as contract state with a named `MONITOR_ROLE`) or restate B-FUND/B-STALE as off-chain-operational properties that the on-chain design does NOT guarantee. |

## 6. Recommended topology (what actually enforces the required property)

The required property — "compromise of policy `p`'s operator cannot move
`q`'s money or halt `q`" — **cannot be enforced in the current topology**
(one paymaster, one defender, one registry, one shared deposit). The
topology that enforces it:

1. **One paymaster per policy, enforced in code** (registry rejects a
   second policy binding to a paymaster that already has one). This makes
   `D_p` a real per-policy quantity and closes S2-N2 / CH-37/N1 at the root.
   (8.5.5's §7/§8.2 recommends the same enforced 1:1; the deployment
   procedure still does not exist — T-N1 is blocked on it.)
2. **One defender per policy** (or a defender keyed by `policyId`, which it
   currently lacks), so `checkGlobalCaps` cannot couple policies — or
   delete the global-total read entirely (M-A rewire, branch A: retire the
   read). Closes CH-38/N2.
3. **Per-policy reservation units with per-policy reserver sets**, so
   CH-17/N3 cannot cross policies.
4. **Per-policy entitlement-token pointers** (or a freeze on
   `setEntitlementToken` while any token-gated policy is funded), and a
   per-token pause (or an NFT split). Closes CH-34/N5 and CH-30/N6.
5. **Distinct keys** for paymaster owner, stream owner, reservation owner,
   NFT admin, registry admin, defender admin, guardian, and reserver — with
   the deployer admin transferred to a timelock (once it exists) at deploy
   time, enforced by a deploy-script assertion.
6. **Funding ledger in the paymaster** (see `PHASE_8_5_6_BFUND_PROOF.md`
   §6): validation caps sponsorship at owner-recorded funding minus
   recorded spends, so third-party direct deposits cannot buy sponsored ops.
   (Does NOT close the owner-attacker case — that needs the timelock.)

Without (1)–(4), any "per-policy isolation" claim is false for the shipped
deployment; with them, clauses (1) and (4) become provable in the form
stated. This is a redesign, not a patch — it is SPECIFIED here, not proven.
(8.5.5's alternative B-PM — paymaster-granularity accounting, keeping
multiple policies per paymaster but dropping per-policy money independence
as a claim — is the cheaper topology if the weaker guarantee is accepted;
it is SPECIFIED as an alternative, not recommended here.)

## 7. Findings register (this document)

| ID | Finding | Status |
|---|---|---|
| S856-T1 | Theorem B-2′ WITHDRAWN by 8.5.5; this document starts from 8.5.5's B-2″ (five guarantees, verdicts adopted in §0) | SPECIFIED (theorem statement, not a proof) |
| S856-T2 | A5 monolith split into A5a–A5k + A7 (this phase, §2); maximum cross-policy impacts enumerated per class | SPECIFIED |
| S856-T3 | Clause (1) NOT PROVEN (B) / FAIL (S) — adopted from 8.5.5; A2 half restated over the shared deposit (CH-37/N1) | NOT PROVEN / FAIL |
| S856-T4 | Clause (2) NO CLAIM — adopted; pause-drain qualification ADDED: C-F1/C-F2 false for charge paths even if GATE-HOT custody ships (custody bounds withdrawals, not charges) | NO CLAIM + qualification PROVEN (8.5.5 O-E1 measurement) |
| S856-T5 | Clause (3) reentrancy deviation SETTLED by T-N10: NOT EXPLOITABLE by a non-owner attacker (canonical EntryPoint, 3 tests PASS) | PASS (money + reentrancy) |
| S856-T6 | Clause (4) solvency PASS / liveness FAIL — adopted; monitor leg noted as design-only (A5i nonexistent) | PASS / FAIL |
| S856-T7 | Clause (5) NO CLAIM / PASS keying — adopted; retry/low-prefund corrections noted (8.5.5 F-RETRY, T-9) | NO CLAIM / PASS |
| S856-T8 | Default deployment collapses A5a–A5f into ONE key (PROVEN, deploy script) — per-class guarantees void unless keys are split | PROVEN |
| S856-T9 | A3/A4 decision procedure specified (§4); N3 classified A4 (why it FAILS under Option B) | SPECIFIED |
| S856-T10 | Enforcing topology specified (§6) — one paymaster/defender/reservation per policy + per-policy token pointers + key separation + funding ledger | SPECIFIED (design proposal, NOT proof) |
