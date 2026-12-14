# Phase 8.5.3 — Architecture Decision (Option B)

**Status:** DESIGN ONLY. Companion to `PHASE_8_5_3_OPTION_B_DESIGN.md`.
**Sources:** S3 §F draft; S1 §10–§13; S2; 8.5.2 review §§10–11; 8.5.2 design §4;
8.5.1-D audit; Phase 8.6 free-infrastructure report.
**Recommendation:** **Option B — one independent paymaster + deposit per policy
(B-LEDGER primary, B-SLIM fallback), per-policy reservation + defender + stream
controller, shared registry + NFT, timelock-owned, with the §D gates and the §E
defender design.** Recommended on security properties alone, NOT on code-change count.

## 1. The three architectures (and the evaluated alternatives)

| | (1) Revised A-P | (2) Option B (recommended) | (3) A-PP (per-policy float partitions) |
|---|---|---|---|
| Topology | 1 shared paymaster + shared deposit; per-policy escrow ledger (M0–M8 + C-1–C-7) | 1 paymaster + 1 deposit per policy; per-policy escrow/reservation/defender/stream | Shared paymaster + shared physical deposit; float partitioned in a sub-ledger (`F_p` per policy) |
| Solvency isolation (`D ≥ E`) | Proven conditional on ~15 mechanisms + FRAME bound + G-8 pass (review property 1 NOT PROVEN as specified) | **Proven by construction per policy** — EntryPoint accounting; `D_p ≥ 0` mechanically | Proven per partition conditional on the partition ledger + the same ~15 mechanisms (NOT PROVEN — no proof exists) |
| Liveness isolation | **NO** (Theorem 2 — proven impossible for a shared float; B.1 grief constructible, zero cost) | **YES, by construction** — P's reverts/reservations cannot touch Q's deposit or float | **YES, conditional** — per-partition Ψ_p ≥ 0 (same induction, per partition); conditional on the partition accounting being correct |
| Fairness (P pays for P's reverts) | No (socialised in shared float; no write-off, D-C3) | **Yes, by construction** | Yes, per partition (ledger-attributed) |
| Revert-drain across policies | Closed per-policy by M1/M3/M6/C-3/C-7 (NOT PROVEN as specified: pause variant misattributed, legacy intra-bundle gap, FRAME gap) | **Impossible across policies**; bounded within a policy by its own deposit + B-DRAIN-HALT | Closed per partition if the partition ledger is correct; a ledger bug re-opens it for ALL policies (shared physical deposit) |
| Pointer/migration safety | FAIL as specified (X-16/X-17/X-21/X-23); fixable per §D but the fixes are ~15 interacting gates | **PROVEN as specified** — no stale pointer exists; migration is per-policy, live-keyed, funding-gated | Same as A-P PLUS partition-pointer wiring (worse) |
| Defender: settled bound | Correct math, FAIL as a system (X-19/X-20/X-22/X-23/X-24) | **PROVEN as specified** — cap + drain halt + staleness halt on-chain; early trip honestly monitor-dependent | Same as A-P (shared defender or per-partition defender — either the shared coupling or new code) |
| Defender: reverted-drain visibility | Invisible; bound = float-lock + off-chain top-up duty | **Visible + halts on-chain** (B-DRAIN) | Visible per partition ONLY if a per-partition SHORT is computed (same mechanism as B-DRAIN, per partition — not specified anywhere) |
| Per-op gas (postOp binding) | 617,304 corrected → 700k floor REQUIRED | 612,104 / 624,104 (B-LEDGER) → 700k retained (12.56% / 10.84%) | Same as A-P + partition debit (worse than A-P) |
| Validation | 269,770 predicted → 300k floor (10.08%, conditional) | ≈ 262–265k projected → 300k clears ~12% (PROJECTION) | Same as A-P + partition reads (worse) |
| Deployment gas | 0.0177 PHRS once | 0.01175 PHRS/policy + 0.0060 shared | Same as A-P + partition deployment |
| Funding (excl. ΣE_p) | 1 stake + 0.0122 float (UNDERSIZED for >1 user) | P stakes + P floats (honest per-policy sizing) | 1 stake + Σ per-policy floats (= B's float total, no saving) |
| Operational burden | 1 deployment; 1 float duty (UNSTAFFED, B-17); migrations are global drains | P deployments; P stakes; P floats (each sponsor-owned); P defender configs; P monitor targets; migrations LOCAL (one policy) | 1 deployment + P float duties + partition bookkeeping (BOTH burdens) |
| Code changes vs 8.5.1 | **Largest** (7 closures + M0–M8 + defender rework + Configure rework) | New deployment topology; per-policy paymaster SIMPLER (escrow deleted under B-SLIM); defender/stream/reservation unchanged (redeployed per policy); Configure rework + new gates | Largest + partition ledger + partition gates (strictly more than A-P) |
| Recovery | Expiry (≤1 h) + owner top-up (unstaffed); shared-paymaster bug fix = redeploy ALL policies down | Per policy: sponsor tops up own deposit; bug in one unit = redeploy THAT unit only | Per partition for float; shared-paymaster bug = all policies (same as A-P) |
| New trust assumptions | 15 mechanisms correct; float duty staffed; OVH+FRAME measured; single-paymaster topology | Each unit deployed+wired correctly (blast radius 1 policy); registry maps correctly; B floors measured; timelock keys | All of A-P's + partition ledger correct |
| U-6 | PENDING — must be answered quantitatively | **MOOT** — no shared float, no narrowing to accept | MOOT for liveness, but the partition ledger reintroduces a narrowing (solvency conditional on ledger correctness) — U-6 in a new form |
| When to choose | P large AND narrow scope accepted in writing AND float duty staffed AND G-8 passes AND fresh re-audit passes | **Default (recommended)** | Never as an architecture |

## 2. The fourth architecture — A-PP, evaluated (not dismissed)

**Design.** Shared paymaster + shared physical deposit `D`, but the float is partitioned
in a sub-ledger: `F_p` per policy, reserve gate `amount ≤ F_p − R_p`, top-ups attributed
per policy (`creditFloat(p, amount)` moving float from unallocated `F_u = D − E − ΣF_p`
into `F_p`), revert charges debited from `F_p` (ledger), settled ops accreting to `F_p`.

**Theorem 2 does NOT rule it out.** Theorem 2 proves strict isolation impossible for a
SHARED float; a PARTITIONED float is a different design. The per-partition potential
`Ψ_p = F_p − R*_p ≥ 0` follows the same induction as Accounting Proof §2, per partition
(the transition list is the same, with `F` replaced by `F_p` and reverts attributed to
the reverting policy's partition). Liveness isolation is therefore PROVABLE per
partition, conditional on the partition accounting. This is stated explicitly so the
option is evaluated, not dismissed as "not specified".

**Why it is still REJECTED (strictly dominated by B).**
1. It has B's operational cost (P float duties, per-policy sizing, per-policy top-ups)
   AND A-P's software-isolation risk (the physical deposit is still shared; a
   partition-ledger bug re-opens cross-policy coupling for ALL policies — the isolation
   is CONDITIONAL on ~16 mechanisms being correct, where B's is STRUCTURAL).
2. It has the LARGEST code surface (A-P's 15 mechanisms + partition ledger + partition
   gates + `creditFloat` + per-partition SHORT accounting).
3. Its float total is `Σ F_p` — exactly B's float total under honest sizing (§3) — so
   it saves nothing over B while keeping A-P's shared-deposit risk.
4. The physical-shared-deposit subtlety: the EntryPoint charges `D` regardless of
   partitions; if a bug lets `F_p` go negative, the shortfall is socialised to `F_u`
   then to other partitions — the failure mode is silent ledger drift, detectable only
   by the same SHORT computation B-DRAIN does per paymaster (which A-PP would need per
   partition — new, unspecified).

**Attack sequence (A-PP partition-bug variant).** A bug in `creditFloat` (or a
`settle()` that decrements the wrong partition) lets policy P's reverts debit `F_Q`
instead of `F_P`. Q's admissions then halt (its float is consumed by P's reverts)
while Q's own accounting is untouched — the B.1 grief, reintroduced through a ledger
bug rather than through sharing. The falsifier is the per-partition invariant test
(`F_p ≥ 0` for all `p` over fuzzed reserve/settle/revert sequences) — which does not
exist and would have to be written. Residual: the partition ledger is the single point
of failure for the isolation it claims.

**Verdict: A-PP is strictly dominated by B.** The only case for A-PP over B would be a
hard constraint that separate paymaster deployments are impossible (e.g. a
single-paymaster requirement from an external integration) — no such constraint is
recorded anywhere in the repo. If such a constraint appears, A-PP is the fallback and
its partition ledger must be specified and proven before any implementation; until then
it is recorded as evaluated-and-rejected, not open.

## 3. Funding model and crossover analysis (the "P ≤ 5" number, redone with costing)

Policy money `Σ E_p` (sponsor budgets) is IDENTICAL under both architectures and is
excluded from the comparison — it is not overhead.

| Component | A-P (shared) | B (per policy) | Nature |
|---|---|---|---|
| Stake | 1× (0.1 min / 1.0 recommended PHRS) | P× (same per paymaster) | LOCKED capital, recoverable after unstake delay (≥3600 s min, 24 h recommended). `MIN_STAKE_WEI = 0.1 ether`, `MIN_UNSTAKE_DELAY_SEC = 3600`; runbook recommends ≥ 1 PHRS. Tests stake 1 ether. |
| Float `H` | 1× `H_MIN_FLOAT` = 0.0122 PHRS (fixed 10×WORST) | P× `H_p` = (10U+1)·W′ | LOCKED capital (deposit headroom), recoverable on drain. The A-P figure is UNDERSIZED for >1 concurrent user; honest A-P float for U concurrent users is U×0.0122 (and honestly (10U+1)·W′ under the corrected formula). |
| Deployment gas | 0.0177 PHRS once | 0.01175 PHRS per policy (+ 0.0060 shared base) | BURNED (1 gwei). Negligible vs stake. |
| **Extra cost of B over A-P** | — | **(P−1) × (stake + H_p) + deployment-gas diff** | |

**Numbers.** Per additional policy beyond the first (with `H_p ≈ 0.0405` at `U = 3`):
- Stake 1.0 (recommended) + H 0.0405: **1.0405 PHRS/policy**.
- Stake 0.1 (on-chain minimum) + H 0.0405: **0.1405 PHRS/policy**.
- Faucet 0.2 PHRS/day (best-corroborated, unverified — Phase 8.6): 1.0405 → **5.2
  days/policy**; 0.1405 → **0.70 days/policy**. At the conflicting 0.01/12 h = 0.02/day
  figure: **52 days** / **7.0 days** per policy. For P=5 (4 extra policies): 20.8 /
  2.8 days at 0.2/day; 208 / 28 days at 0.02/day.
- The 8.6 hard floor before any deposit is ≈ **1.0165 PHRS** (realistic need ~1.1–1.5
  PHRS). At minimum stake, that floor covers B's overhead to about P≈7; at recommended
  stake, it covers P=1 only.

**Crossover formula (replaces the constant).** There is no P at which B becomes cheaper
in funding — B is always more expensive by `(P−1)(stake + H_p)`. The crossover is
funding-vs-risk, not funding-vs-funding, and the decision rule must be a BUDGET
constraint, not a P threshold:

```
P_max = floor((Budget − ΣE_p − deployGas) / (stake + H_p)) + 1
```

where `Budget` is PHRS the deployer HOLDS (not faucet-days). **The "P ≤ 5 → B" number
is UNJUSTIFIED as a constant — confirmed (review §10):** it swings 100× with the two
unfixed inputs (stake 0.1 vs 1.0 = 10×; faucet 0.2 vs 0.02/day = 10×). Any threshold
stated as a bare P without naming (stake, `H_p`, Budget, faucet rate) is not a costing,
it is a slogan.

**The pooling subtlety (honest statement both directions).** A-P's apparent float
saving (1×0.0122 vs P×0.0122) is an artifact of UNDERSIZING the shared float:
10×WORST covers one user's load, and A-P with U concurrent users honestly needs
U×0.0122 (and (10U+1)·W′ under the corrected formula). If per-policy user counts are
`u_p` with `Σu_p = U`, then B's total float `Σ (10u_p+1)·W′` EQUALS honest A-P float
(up to the per-policy +1 terms). The real pooling benefit of A-P is only STATISTICAL
MULTIPLEXING (not all users revert simultaneously) — which is precisely the benefit
that creates the B.1 grief (one user's 9 zero-cost reservations blocking all users for
≤1 h). Under honest sizing there is no float saving; under fixed-10× sizing there is
a saving bought with a liveness hole. This dissolves the strongest quantitative
argument for A-P.

**What A-P costs that B does not (the risk side of the crossover).** Under A-P the
deposit at risk from any single mechanism failure is the WHOLE shared deposit
`D = ΣE_p + F`; the liveness coupling (B.1 grief: ≤1 h block of ALL users by one
user's 9 zero-cost reservations) is a standing availability hole; the float top-up duty
is a single unstaffed duty whose failure halts ALL policies. Under B each of those is
per-policy. The crossover question is therefore: "is `(P−1)(stake + H_p)` PHRS of
locked (recoverable) capital worth removing the shared-deposit blast radius, the
cross-policy liveness grief, and the single float duty?" For a testnet deployment where
the capital is faucet PHRS (recoverable stake, recoverable float — only deployment gas
is burned), the answer is yes for every P the budget covers.

## 4. Alternatives C1–C7 (evaluated)

| ID | Alternative | Verdict |
|---|---|---|
| C1 | Standalone escrow contract | Rejected (8.5.2 §4.1, confirmed): no stronger isolation than A-R (same shared deposit, same revert drift), worse gas (+25–40k/op cross-contract call), new wiring surface. Under B it is moot (no separate escrow contract — the ledger lives inside `pm_p`). |
| C2 | Vault / reimbursement model | Rejected (8.5.2 §4.2, confirmed): timing-impossible as a solvency guarantee (reimbursement after the spend; a reverting `postOp` never triggers reimbursement). Under B it is moot. |
| C3 | B+A hybrid (shared paymaster for small policies, dedicated for large) | Not an architecture — a deployment policy over A and B (8.5.2 §4.3, confirmed). Its properties are the union of A-R's and B's weaknesses for the shared cohort. Recorded as a MIGRATION path only (start B for all policies; if a policy grows to need A-P's pooling — it will not, per §3 — the hybrid adds nothing). Not selected. |
| C4 | EntryPoint sub-accounts | Not an option (8.5.2 §4.4, confirmed): v0.7 has no sub-account concept; a paymaster's deposit is a single balance keyed by the paymaster address. |
| C5 | Shared defender v2 with per-policy maps | Evaluated here (S3-NEW). One defender with per-policy `(cap, threshold, window, _totalSpent_p, buckets_p)` maps. Saves 2,282,676 gas/policy (≈ 0.00228 PHRS — the smallest cost component) but reintroduces a shared contract whose bug affects ALL policies' backstops (though not their FUNDS — the defender cannot move funds; a defender bug affects trip/cap enforcement, and a defender outage fails validation closed for ALL policies via the try/catch → `GlobalCapExceeded` path). The saving is negligible against the stake (0.1–1.0 PHRS) and the risk is a shared backstop outage. **Rejected:** per-policy defender instances (no new code, blast radius one policy). |
| C6 | Minimal-proxy clones (EIP-1167) of the paymaster | Evaluated here (S3-NEW). Clones share the paymaster logic; deployment falls from 5,503,714 gas to ~45k + init per policy. Saves ~0.0055 PHRS/policy — again the smallest cost component (stake dominates 20–180×). Adds initializer risk (the clone must be initialized atomically; a missed/unprotected initializer is a takeover vector) and a new deployment path to audit. **Not an architecture:** recorded as a possible future deployment optimization, only with measurements and only after B's floors are proven with the full paymaster. Not recommended now. |
| C7 | Shared stream controller under B | Evaluated here (S3-NEW). Saves 1,442,626 gas/policy but its `setRegistry` freeze key needs Σ_p D_p (enumeration — impossible, X-16 trap) and its `setSpender` surface is global. **Rejected** for the same reason as the shared defender: the saving is small, the freeze becomes uncomputable. Per-policy stream controllers are the recommendation (Option B Design §1.1). |

## 5. Recommendation — why B, in order of weight

1. **Structural isolation beats software isolation.** A-P's isolation rests on ~15
   mechanisms that must ALL be correct (its own §0 concedes dropping any one re-opens
   MED-1); the 8.5.1-D audit found 6 blocking defects in the analogous design, and the
   8.5.2 review found 3 FAIL + 3 NOT PROVEN in the revision. B's isolation rests on
   the EntryPoint's own accounting (audited, in production) plus one-policy-per-deposit.
   The largest change set (A-P) is also the largest implementation risk.
2. **The pointer/migration failure class disappears.** No stored paymaster pointer can
   go stale (Withdrawal §5); agreement is checkable per policy and funding-gated
   (B-FUND); the timelock is anchored on-chain; all 15 setters are frozen while funded
   (P-FREEZE-B). The 8.5.2 review's properties (5) FAIL and (4) FAIL are closed by
   construction under B, not by additional mechanisms.
3. **The defender stops being blind.** B-DRAIN turns the reverted-`postOp` drain from
   an invisible, unbounded (under A-P) loss into a visible, on-chain, halting signal —
   possible ONLY because one policy owns one deposit. The hard cap and the drain halt
   are on-chain guarantees; only the ~80% early trip remains monitor-dependent, and
   the Defender Design states that split honestly with the loss bounds in both cases.
4. **U-6 disappears.** No shared float, no Theorem 2 narrowing, no unstaffed single
   float duty. The owner decision reduces to "accept per-policy isolation by
   construction" — which needs no U-6. (If A-P is ever revisited, U-6 must be answered
   in its quantitative form.)
5. **Recovery is local.** Every failure mode is bounded to one policy; a bug fix
   redeploys one unit; a migration drains one policy; a float top-up is one sponsor's
   duty.
6. **The gas debate disappears.** The 700k floor, the C-4/D-7b contradiction, the
   ledger-shape inconsistency (B-6/B-7/B-8) are artifacts of the shared-paymaster
   escrow design. B's binding postOp (612,104/624,104, B-LEDGER) clears the existing
   700k floor — subject to measurement (Gas Analysis §6, O-E2).

**Conditions and caveats (stated plainly, not buried):**
- B's gas floors are PROJECTIONS in the sense that no B-unit measurement exists yet
  (O-E2). A B G-8 equivalent must measure the binding postOp and validation before
  implementation. The 612,104/624,104 figures are a measured A-P baseline plus an
  analytic first-debit — not a B-unit measurement.
- B's funding scales linearly in P (P stakes + P floats). The crossover is a BUDGET
  constraint (§3 formula), not a P threshold: adopt B while `(P−1)(stake + H_p)` fits
  the deployer's HELD balance. At minimum stake (0.1) the 8.6 floor (~1.0165 PHRS)
  covers B to about P≈7; at recommended stake (1.0) it covers P=1. Do NOT adopt
  "P ≤ 5 → B" as a rule — adopt B because P is small and the isolation is structural,
  and re-evaluate with the §3 formula if P grows.
- B still needs D-1 per policy, M1, M7 (non-droppable), C-7/hard-exclusion, the FRAME
  bound in `W′` (B-5 survives), and the per-policy reservation split. Those are the
  same mechanisms with one-policy blast radius — not zero mechanisms.
- **When A-P would be right:** if P turns out large (tens of policies) AND the float
  duty is explicitly staffed per policy (named sponsor, funding source, response time,
  monitoring) AND the honest float sizing is funded AND the G-8 suite passes on
  corrected figures AND the implementation is independently re-audited AND the owner
  answers U-6's four quantitative questions in writing. None of those conditions holds
  today.
- **When A-PP would be right:** only if a hard constraint forbids separate paymaster
  deployments — no such constraint is recorded. Otherwise A-PP is dominated (§2).

## 6. Decision rule (replaces G-1's "P ≤ 5" rule)

| Inputs | Selection |
|---|---|
| Any P, deployer holds `P×(stake + H_p) + ΣE_p + deployGas` | **B (recommended).** Structural isolation; U-6 moot. |
| P large AND funding envelope exceeded AND owner answers U-6 §4 questions in writing AND float duty staffed AND G-8 passes AND fresh re-audit passes | A-P (revised per Withdrawal/Defender §§ as applicable + review §11 items 1–9). |
| P large AND funding envelope exceeded AND U-6 unanswered or float duty unstaffed | **Neither — do not implement.** The choice is between an unfunded B and an unaccepted A-P; the correct action is to fund B or narrow the deployment (fewer policies), not to ship A-P on an open U-6. |
| Hard constraint: separate paymaster deployments impossible (recorded, with source) | A-PP (evaluated §2) with a specified, proven partition ledger — or A-P as above. No such constraint is recorded today. |
| Any P, any B gate in Withdrawal/Defender §§ dropped | **Re-decide.** The §D/§E gates are a package for B as the 8.5.2 closures were for A-P. Dropping B-DRAIN re-opens the invisible-drain gap (bounded per policy, but invisible); dropping the freeze table re-opens X-23 per policy; dropping B-FUND re-opens miswired funding. Record which gate was dropped and re-evaluate. |
