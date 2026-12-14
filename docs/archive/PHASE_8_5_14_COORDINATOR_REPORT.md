# GasPass Phase 8.5.14 — Closer 13 — Coordinator Report

**Auditor:** Coordinator (Phase 8.5.14), independent verification of Sergeants 1–3.
**Audited commit:** `6632520419d2a19d315f280a1e1d8bbe3c248a02` (`6632520`, "Phase 8.5.13:
fix Closer 12 findings"), branch `master`, repo `~/workspace/pharos-gaspass/`,
working tree clean, no remote, local commits only.
**Date:** 2026-12-08.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in the repo was
modified by the audit. All coordinator probes ran in a disposable copy at
`/tmp/cl14-coord/` (rsync of the repo, excluding `out`, `cache`, `.git`, `sdk`,
`node_modules`); the only new test file lives in that disposable copy, never in the
repo. Local Foundry execution only. No deployment, no transactions, no PHRS, no
Mainnet, no private keys, no paid services. $0 budget.
**Toolchain:** forge 1.10.1, solc 0.8.24, Node v24.22.1.
**Claim status key:** PROVEN = measured by the coordinator on the audited commit;
CORROBORATED = measured by a sergeant and independently reproduced or arithmetically
confirmed by the coordinator; SERGEANT-ONLY = measured by a sergeant, not re-runnable
by the coordinator (harness lost to a `/tmp` wipe — see §7); NOT PROVEN = claimed but
not established; REFUTED = contradicted by a measurement.

## 0. Verdict: FAIL — Closer 13 does not pass

Three independent sergeants, three FAILs. Two new channels (CH-49, CH-50), one new
High finding (CH-51, window policies broken as shipped), D-13 demoted, N-CFG-3
demoted, C12-05 re-opened, B2-9r NOT PROVEN. The 8.5.13 fixes are largely real
(CH-43, C12-01, C12-02, D-3 code-form identity, D-1/GATE-HOT all verify), but the
CH-10 update leg is open and the window policy class cannot validate or settle its
first op of an epoch. Full verdict with the exact grounds is in
`PHASE_8_5_14_FINAL_VERDICT.md`.

## 1. What the coordinator verified independently

### 1.1 Full suite, SDK, sizes — all reproduced exactly

| Check | Command (repo, unless noted) | Result | Match |
|---|---|---|---|
| Forge full suite | `forge test` | **794 passed / 0 failed / 2 skipped, 52 suites, 162 s** | Exact |
| SDK vitest | `cd sdk && npx vitest run` | **142 passed / 142, 11 files** | Exact |
| Contract sizes | `forge build --sizes` | Paymaster **24,557 B** (19 B margin); lib 20,563 B; registry 19,976 B; defender 10,893 B; reservation 11,154 B; stream 5,694 B; NFT 7,716 B; TrustRegistry 6,253 B | Exact (S3's table) |

### 1.2 Sergeant 2 harnesses — re-run in the disposable copy, all pass, numbers exact

S2's harnesses survive at `~/workspace/cl13-audit-harnesses/` and were re-run
unmodified in `/tmp/cl14-coord/`:

- `Closer13Sergeant2EntryPointTest` (5 tests, real etched EntryPoint v0.7):
  `test_cl13_ch10_sliverEndToEnd` **PASS** — true charge **0.307068 ether**,
  recorded 0.306222, err 1,692 gas (exact match to S2); control
  `test_cl13_ch10_controlOriginalCapBlocks` **PASS** (same op blocked under the
  original 0.01-ether cap); `test_cl13_c1201_prefundCheckBlocksOverDepositOp`
  **PASS** — D 0.0401899 ether, SHORT 0.0598101, `FailedOp(0, "AA31 paymaster
  deposit too low")`, D unchanged (exact match); `test_cl13_d3_telescopingVariant`
  **PASS**; `test_cl13_haltBoundaryJustBelowThenAbove` **PASS** — SHORT
  0.05582276 admits, 0.063491332 rejects with exact `UnaccountedShortfall`
  (exact match).
- `Closer13Sergeant2Test` (5 tests, MockEntryPoint): sliver state-level,
  CH-43 proxy, CH-43 self-consistent fake set, wrong-interface pointer, T13
  rebind — **all PASS**.

The CH-10 sliver is therefore **proven twice independently by execution**
(S2 + coordinator), on top of S3's independent pre-funded-unit proof (CH-50).
It is the strongest falsification in this closer.

### 1.3 CH-49 — reproduced by the coordinator with a FRESH test (stronger result)

S3's harness was lost to a `/tmp` wipe, so the coordinator wrote a new test from
scratch in the disposable copy (`tests/regression/Cl14CoordCH49.t.sol`,
inheriting the repo's own `Phase8513Sergeant1CH48Test` fixture and its
`GasBurningPostOpStream` wrapper — burn 20,000 gas per `isStreamCancelled` call):

| Arm | Validation M2 (gas) |
|---|---|
| A — honest, real stream pointer | **294,973** (exact match to S3 and to S1's fixture figure) |
| B — wrapper pointer, burn OFF | 304,340 (S3: 304,501; wrapper forwarding overhead, within 161 gas) |
| C — wrapper pointer, burn ON | **435,362** (S3: 373,762 — see note) |

Burn effect B→C: **131,022 gas** (S3: 69,261). The difference is explained, not
contradictory: the repo's wrapper burns on all three stream selectors
(`isStreamCancelled` / `accruedQuota` / `spendFromStream`), while S3's custom
wrapper burned only on `isStreamCancelled`; validation also reads `accruedQuota`
through the stipended checkSpending path, so my test burns there too. The
verdict is the same and my number is stronger evidence. The decisive arithmetic
uses only my own honest control: honest headroom is 5,027 gas, and the nominal
20,000 burn at the unstipended site alone gives 294,973 + 20,000 = **314,973 >
300,000**. **CH-49 PROVEN by coordinator execution.** (The coordinator test file
is in the disposable copy only; the numbers above are recorded here.)

### 1.4 Code-read verification of every key citation

All verified by direct read/grep at HEAD `6632520` (not from any report):

- **CH-49 site:** `GasPassPaymaster.sol:3241` —
  `try streamController.isStreamCancelled(streamId)` with **no `{gas:}` stipend**,
  inside `_boundStreamId` (`:3235`), called at `:2492` from `_buildPostOpContext`
  (`:2487`), inside `validatePaymasterUserOp` (`:2259`). On the validation hot
  path, unstipended. CONFIRMED.
- **CH-10 sliver path:** FG-7 DRAFT exemption, `GasPassRegistry.sol:640`
  (`if (stored.status != PolicyStatus.DRAFT && _anyCapRemovedToZero(...))`);
  `activatePolicy` (`:510–535`) checks defender params only
  (`_requireDefenderParamsNotRemoved`), **no cap check**; `ZeroMaxSpendPerTx`
  gate in `GasPassPaymasterLib.sol:1383` fires **only at binding time** (inside
  `setPolicyAllowed`); check 8 skips zero cap (lib `:369` comment: "UNLIMITED in
  check 8"). The FG-7 comment's rationale ("the funding gate still applies FG-1
  at funding/allowlist time") is **falsified by the sliver**: the binding-time
  gate never re-runs on update/activate, and legacy `depositToEntryPoint` skips
  its gate when the defender is never configured. CONFIRMED.
- **Stipends:** 13 `POSTOP_*_CALL_GAS` constants, sum **565,500** (awk over the
  constants). `POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS = 196_000` (lib `:307`),
  `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS = 30_000` (lib `:308`).
  CONFIRMED.
- **Doc arithmetic error (S1):** `GasPassPaymasterLib.sol` lines 296–297 state the
  sum as 550,500 and the aggregate as ~681,990; correct is **565,500 /
  ~696,990** (off by exactly 15,000). CONFIRMED by read. Low severity, fix the
  comment.
- **Tail:** `OE1_POST_OP_TAIL_GAS = 17_944` in both copies (paymaster `:744`,
  lib `:340`). CONFIRMED.
- **VerifyWiring:** enforced in `DeployPerPolicyUnit.s.sol` at `:327` and `:430`;
  **zero references** in `DeployGasPass.s.sol` / `ConfigureGasPass.s.sol`
  (grep-verified). Singleton attestation gap CONFIRMED.
- **Fee ceiling:** deploy script enforces **only nonzero**
  (`DeployPerPolicyUnit.s.sol:238` `if (cfg.feeCeiling == 0) revert
  ProcedureRequiresFeeCeiling()`; env var defaults 0 at `:492`). A 1-wei ceiling
  passes silently. S2's "1 wei passes" CONFIRMED.
- **`fundingSnapshot` dead:** written only at paymaster `:1732` (`fundPolicy`);
  read by no gate (grep over `contracts/`). CONFIRMED.

### 1.5 Ledger recount — fresh script, MATCH

The coordinator wrote a new recount script from scratch
(`/tmp/cl14-recount.py` — parses the 8.5.9 base tables §§4.1–4.4 from the file
itself, expanding grouped IDs and `…` ranges; applies the 8.5.10/8.5.11/8.5.12/
8.5.13 deltas, each verified by reading the source ledger file). It does NOT
read `scripts/recount_ledger.py` or any prior recount script. Result:

- Base 8.5.9: §4.1 89 / §4.2 34 / §4.3 7 / §4.4 30 = **160 ids,
  P57/C50/NP14/R17/S13/D9**, no duplicates. (One parser edge found and fixed
  mid-run: the F-S1-1 row's status cell reads "**P, flagged OPEN**" — the fix was
  in the coordinator's parser, not in the ledger.)
- After deltas (CHG-13 C→P; F-S1-1 flag only; +6 P rows C12-01…C12-06; N-CFG-3
  NP→C; C12-01…C12-06 P→D): **166 ids, P58/C50/NP13/R17/S13/D15 — MATCH** with
  the claimed headline, exactly. The discrepancy is content, not arithmetic
  (C12-05's "P-FLOAT-1 now satisfied by this fix" sentence is false — see §3).

## 2. Cross-checks between the three sergeant reports

| Point | S1 | S2 | S3 | Coordinator adjudication |
|---|---|---|---|---|
| CH-10 sliver / CH-50 | — | PROVEN (0.307 ether op) | PROVEN (pre-funded unit, 0.0117 ether op) | **PROVEN, twice independently + coordinator re-run.** Same hole, two different sequences; funding state is irrelevant. |
| CH-49 | — | — | PROVEN (373,762) | **PROVEN by coordinator's own test (435,362).** Stronger result; difference explained (wrapper selector set). |
| Window gap | PROVEN (recordSpend 212,077; postOp 671,115; validation 304,594) | — | PROVEN (direct recordSpend 204,590 vs 196k) | **PROVEN (mechanism + magnitude).** Both sergeants independently measure the same +24,584 delta (S1 trace: 212,077−187,493; S3 direct: 204,590−180,006). S1's exact totals are consistent with it (626,543+24,584+~20,000 ≈ 671,127 vs measured 671,115, within 12 gas). |
| Defender margins | [3,027, 4,000) — 8.5.13 "~1,000–1,200" REFUTED | Carries "~1,000–1,200", "not re-measured by me" | — | **S1's measurement stands; the 8.5.13 claim is REFUTED as understated.** No sergeant contradiction — S2 explicitly did not re-measure. |
| Method A 300,710 | REFUTED as a meter (real-EP AA36: 300,000 succeeds) | — | Lists "Method A 300,710 breaches" in risk table | **S1 wins.** Method A is NOT a real breach (proven by real EntryPoint). The "Method A breach" framing is retired. The floor is still genuinely thin (0.89% M2 headroom; CH-49 breaks it). |
| N-CFG-3 label | — | C label HONEST (doc states conditions) | Recommend NP (precondition falsified) | **Both right, different questions.** The doc is honest AND the letter must move: a conditional whose governing precondition (P13-01) is proven false cannot stand as CONDITIONAL PASS. **N-CFG-3 → NP.** |
| CH-43 | — | PROVEN + fake-set/proxy/singleton residuals | CLOSED (deployUnit path) + same residuals | **Agree.** CH-43 CLOSED for the deployUnit path; residuals stand. |
| C12-01 | — | PROVEN (incl. new spending leg) | — | **PROVEN.** S2's prefund probe (re-run by coordinator, exact) completes the proof. |
| C12-02 | — | PROVEN (0 gas/op variants) | PROVEN (re-ran S3 50-op pin) | **Agree.** Drift fixed; +1 gas/op is the base-shape worst case. |
| D-13 | — | CONDITIONAL (precondition fails) | (via N-CFG-3) | **CONDITIONAL.** Derivation correct under P-FLOAT-1; P-FLOAT-1 false globally. |
| R-23 | — | Carried, not re-verified | Re-measured (−139,806 gwei) | **Bounded-residual framing stands.** Five independent measurements (8.5.9/8.5.10/8.5.12/8.5.13/8.5.14) all ≈ −139,805 gwei. |

No sergeant contradiction survives adjudication. Every disagreement was a
difference of scope or framing, resolved above with the stronger evidence named.

## 3. Coordinator adjudications (ledger moves for this closer)

Base (verified §1.5): 166 ids, P58/C50/NP13/R17/S13/D15.

| Row | Move | Grounds |
|---|---|---|
| N-CFG-3 | **C → NP** | P13-01 (P-FLOAT-1) is falsified, not merely unverified: CH-50 reaches bound+ACTIVE with `maxSpendPerTx == 0` on a pre-funded unit (S3, S2, coordinator re-run). A conditional whose governing precondition is false is NOT PROVEN. (P13-03 carried masking bound remains a second, independent promotion blocker.) |
| D-13 | **P → C** | Derivation correct under P-FLOAT-1 only (S2); P-FLOAT-1 false as a global invariant. Holds on the subset of states where the cap is nonzero. |
| C12-05 | **D → P, flagged OPEN** | Re-opened: the finding as titled ("Zero-cap policy bindable on a pre-funded unit") is TRUE again via the DRAFT path (CH-50). The binding-time instance stays fixed — recorded in the row note, not as a D. The row's evidence sentences "P-FLOAT-1 now satisfied by this fix" and "while UNFUNDED" are struck as false. |
| C14-01 (NEW) | **P, flagged OPEN** | CH-49: validation-gas inflation via unstipended `isStreamCancelled` in `_boundStreamId` (Low). Proven by S3 and by the coordinator's own test (435,362). Fix: one-line stipend. |
| C14-02 (NEW) | **P, flagged OPEN** | CH-50: DRAFT-phase cap zeroing reaches the CH-10 end state on a pre-funded unit (Medium). Proven by S2, S3, and the coordinator's re-run (0.307 ether op). |
| C14-03 (NEW) | **P, flagged OPEN** | CH-51: window policies broken as shipped — first op of a new epoch loses TWO records (`recordSpend` 196k < 212,077 need; `recordStreamDailySpend` OOGs at 30k) AND validation breaches the 300k floor (304,594–304,624, ~4,600 over). (High.) See §4. |

**New headline: 169 ids — P61 / C50 / NP14 / R17 / S13 / D14.**
Arithmetic: P 58−1 (D-13) +1 (C12-05) +3 (new) = 61; C 50−1 (N-CFG-3) +1
(D-13) = 50; NP 13+1 (N-CFG-3) = 14; R 17; S 13; D 15−1 (C12-05) = 14.
Total 61+50+14+17+13+14 = 169. Full tables in `PHASE_8_5_14_PROOF_LEDGER.md`.

Channel dispositions changed by this closer: CH-10 OPEN-residual → **PARTIAL**;
CH-46 "CLOSED for the validation path" → **PARTIAL** (CH-49 instance); CH-48
CLOSED (stands — S1's window gap is a stipend-sizing failure inside CH-48's
closed scope, recorded as CH-51, not a CH-48 re-open); CH-43 CLOSED
(deployUnit path, residuals stand).

## 4. New finding CH-51 — window policies broken as shipped (High, OPEN)

S1 proved, S3 corroborated the mechanism, and the coordinator verified the
citations. The 8.5.13 fix report disclosed only the postOp half ("first op of a
new window epoch fails best-effort, self-correcting") and labelled it a Low
residual. That disclosure is incomplete in two ways:

1. **Two records lost, not one.** `recordSpend` needs 212,077 vs its 196,000
   stipend (short 16,077 — first-write `_windowTxCount` SSTORE 22,100 + ~2,484
   window-branch reads); `recordStreamDailySpend` ALSO OOGs at its 30,000
   stipend in the same shape (cascade: the failed `recordSpend` leaves the
   policy cold). S1 proved both by trace. The exact cold-case need for the daily
   call is NOT PROVEN (bounded below by 30,000; S1's structural estimate
   ~48,000–68,000 if fully cold).
2. **Validation breaches the floor.** Window validation M2 is 304,594–304,624
   vs the 300k floor — ~4,600 over, larger than the ±2.5k frame noise, so a real
   breach, not noise. A `windowSeconds > 0` policy cannot validate its first op
   of a new epoch at SDK defaults (which declare exactly the 300k floor).
   The 8.5.13 report did not disclose a validation breach.

Severity is High (not S3's Low, which covered only the postOp recordSpend half):
a supported policy shape is unusable for its first-op-of-epoch as shipped.
Fix direction (not decided here): raise `recordSpend` to ~220,000 and
`recordStreamDailySpend` to 50,000 (size-neutral — stipend constants are
immediates), and separately address window validation (cut validation cost on
the window path, raise the validation floor for window policies, or disallow
`windowSeconds > 0` until fixed). Note: no postOp floor change fixes the
validation breach.

## 5. Rulings the coordinator adopts

### 5.1 700k postOp floor: NOT REQUIRED (adopts S1)

- Worst honest shape with fixed stipends (window first-op): 642,595 EP-metered
  — fits 650k with 7,405 headroom (S1 mutant W1).
- Worst adversarial shape (burning defender): 649,123 — fits 650k with 877
  headroom (S1; S3 reproduced within 27 gas: 649,150).
- The shipped window failure is stipend-bound, proven by the 700k-cap test
  still losing `recordSpend` (S1 §2.1).
- **Ruling: keep the 650k floor; fix the stipends.** 700k remains optional
  defense-in-depth that would retire the thin 877-gas burning-defender headroom,
  but no measured shape requires it, and raising it alone fixes nothing.
- The window VALIDATION breach is out of scope of this ruling: no postOp floor
  change addresses it.

### 5.2 Method A: retired as a meter (adopts S1)

Real-EntryPoint AA36: `pmVerificationGasLimit` 300,000 succeeds on the
worst-case non-window op; 297,329 fails on the paymaster's own floor check, not
AA36. Method A (300,710) does not reflect real on-chain behaviour. The
validation floor HOLDS for non-window policies. The floor remains thin (0.89%
M2 headroom) and CH-49 shows one unstipended call breaks it — VAL-FLOOR stays a
Medium risk, but the "Method A breach" framing is retired.

### 5.3 Thin margins — reviewed explicitly

| Margin | Measurement | Assessment |
|---|---|---|
| EIP-170 paymaster size | 24,557 B, **19 B** under 24,576 (coordinator re-measured) | **CRITICALLY FRAGILE (PROVEN).** S1: one extra error + one-line check → 24,589 B (+32), OVER by 13 B, forge refuses the build; `optimizer_runs` 200→1000 → 26,909 B (+2,352). The 200-run setting is load-bearing. Any logic fix needs size budget first (lib has 4,013 B headroom). Stipend-constant changes are size-neutral. Compiler-version sensitivity untested (NOT PROVEN). |
| Validation headroom | M2 297,329 vs 300k = **0.89%** (2,671 gas); honest fixture 294,973 (5,027 gas) | Thin. Holds for non-window (real-EP proof). Breached by window policies (304,594) and by CH-49 (435,362 with a 20k burn). |
| PostOp headroom | Worst burning-defender 649,123 vs 650k = **877 gas** | Thin, within the ±2.5k frame noise; the real-EP meter could exceed 650k for this shape. Consequence is a failed postOp (records lost, spend charged), not a revert. 700k would retire it (optional). |
| Defender stipend margins | [3,027, 4,000) gas (S1 mutant ladder) | Adequate as measured, but only just above the ±2.5k frame noise. The 8.5.13 "~1,000–1,200" claim is REFUTED as understated. Re-measure after any defender/guard change; do not size defender stipends from trace brackets alone (they understate true need by ~2–2.8k). |
| `spendFromStream` refund tension | RESOLVED (S1): true need ≤ 43,000, shipped 48,000 → margin ≥ 5,000 | Non-threatening. The "gross = net + 4,800" reading is REFUTED for this call. |

### 5.4 F-S1-1 acceptance: correctly bounded

Unchanged by this closer. The acceptance is a default under "Sob pass kor", NOT
an explicit (a)-over-(b) owner choice — revisitable via the recorded override
path (fresh review + closer re-run). The brick condition, detector, and redeploy
runbook are unaffected by CH-49/CH-50/CH-51 (S2/S3 confirm; coordinator verified
no interaction: the sliver spends from the funded deposit, it does not create an
unaccounted surplus; CH-49 burns validation gas, it does not move deposit).

### 5.5 R-23: still OPEN (Critical); bounded-residual framing sound

No on-chain fix. Re-measured by S3: victim 398,734 / bundle 538,540 / net
−139,806 gwei at equal fees (deltas of +8/+9/−1 vs the claimed values —
immaterial). Profitable only above ~35.07% fee asymmetry. Five independent
measurements across phases all land at ≈ −139,805 gwei. No practical attack
causes real economic loss at equal fees. R-23 stays OPEN pending the user
decision; nothing in this closer changes its status.

### 5.6 D-3 re-derivation: code-form E_p PROVEN; D-13 CONDITIONAL; N-CFG-3 NP

- Code-form `E_p` identity: **PROVEN** (S2 telescoping variant, exact in wei;
  coordinator re-ran it).
- D-1 code-form two-sided bound: **PROVEN** (delta boundaries ±1 wei exact,
  S2, coordinator re-ran).
- D-1 loose form (`F_p ≥ 0` at all times): **REFUTED** as a code property
  (spending drives D below H — S2 drain test, D = 0.0362 < H = 0.0406).
- GATE-HOT code form: **PROVEN** (both legs; no bypass in code).
- D-13 code form: **CONDITIONAL** — derivation correct under P-FLOAT-1 only;
  P-FLOAT-1 false globally (CH-50).
- N-CFG-3: **NP** (§3). Promotion still blocked by P13-03 (masking bound
  carried, not re-proven on shipped code) even after CH-50 is closed.

## 6. What 8.5.13 got right (verified, not just unchallenged)

- **CH-43:** code checks on all 4 pre-binding setters + VerifyWiring enforced in
  deployUnit at `:327`/`:430` — PROVEN (S2 attacks, coordinator re-ran all 5
  MockEntryPoint tests). Residuals: self-consistent fake set binds/attests/funds
  (on-chain checks verify self-consistency only; intended-ness comes solely from
  the off-chain deployment record); EIP-1167 proxies indistinguishable;
  singleton path unattested (process gap, not a code hole — Step 2c instructs
  it, nothing enforces it; Step 4 `VerifyDeployment` misses 3 consistency legs
  and its doc says "warnings" while the code fails fatal).
- **C12-01:** fee-ceiling irreversibility PROVEN, all three legs, including the
  spending leg S2 proved empirically (EntryPoint prefund `AA31` — coordinator
  re-ran, exact). Procedure gaps remain: safety multiple unquantified, no
  live-base-fee check (1 wei passes), H stranded per migration (0.0406286
  ether).
- **C12-02:** drift fix PROVEN — base shape +1 gas/op steady state, variants
  0 gas/op (better); halt trips exactly at the boundary (coordinator re-ran).
- **CH-48 stipends:** all 13 present, sum 565,500 (coordinator verified by
  awk); floor binds vs any single malicious pointer (worst: burning defender
  649,123). The window gap is a stipend-sizing failure inside this scope, not a
  CH-48 re-open.
- **D-4 1:1 topology:** CONDITIONAL (registry + allowlist enforce at creation;
  conditional on the registry pointer not being re-pointed — T13, coordinator
  re-ran).
- **D-5 timelock:** NOT IMPLEMENTED (parameters only; owner is an EOA). Must not
  be promoted.
- **D-6 fee ceiling:** behaviour proven; value unset; funding gate rejects
  `feeCeiling-unset`.

## 7. Evidence limits (what the coordinator could NOT independently re-run)

`/tmp` was wiped twice during this closer (tmpfs cleared between turns), destroying
S1's and S3's disposable harnesses. The coordinator re-ran everything whose
harness survived (S2's, preserved at `~/workspace/cl13-audit-harnesses/`) and
re-proved CH-49 with a fresh test. Claims resting ONLY on wiped evidence, and how
they are treated:

| Claim | Status | Basis for relying on it |
|---|---|---|
| S1 window exact totals (postOp 671,115; validation 304,594–304,624) | SERGEANT-ONLY (figures) | Mechanism + magnitude corroborated: S3 independently measured the same +24,584 delta by a different method; S1's totals are arithmetically consistent with it (within 12 gas). The breach exceeds frame noise. |
| S1 defender-margin mutant ladder ([3,027, 4,000)) | SERGEANT-ONLY (brackets) | Apparatus corroborated: S3 reproduced S1's CH-48 numbers within 27 gas. The ladder itself was not re-run. |
| S3 CH-49 exact figure (373,762) | SUPERSEDED | Coordinator's own reproduction gives 435,362 (stronger); difference explained (wrapper selector set). |
| S1 P-B vs P-C daily-landing discrepancy; 307,065 validate outlier; exact cold-case `recordStreamDailySpend` need | NOT PROVEN (S1's own label) | Carried as NOT PROVEN caveats, not as findings. |
| S1 op2 `UnaccountedSurplus` revert assessment (harness artifact) | CONDITIONAL (S1's own label) | Assessed cause, not proven by a second experiment. |
| S3 CH-47 codehash value | NOT independently recomputed (S3's own caveat) | Carried. Link integrity still rests on script-enforced verification, not on-chain enforcement. |
| S1 compiler-version sensitivity of the 19 B margin | NOT PROVEN (untested) | Carried. Optimizer sensitivity alone proves fragility. |

No verdict in this report depends on a claim whose only evidence was wiped. The
FAIL rests on CH-50 (proven by S2, S3, and the coordinator's re-run), CH-49
(proven by S3 and the coordinator's own test), and CH-51 (mechanism corroborated
by two sergeants + coordinator citation verification).

## 8. Remaining risks (severity-ordered, consolidated)

| # | Risk | Severity | Status |
|---|---|---|---|
| CH-51 | Window policies broken as shipped (two records lost + validation breach) | **High** | NEW, OPEN |
| CH-50 | DRAFT cap zeroing → bound+ACTIVE zero-cap policy (unlimited per-op spend) | **Medium** | NEW, OPEN |
| R-23 | Pause-drain griefing | **Critical** | OPEN, no on-chain fix; bounded + loss-making at equal fees |
| F-S1-1 | Permissionless direct deposit above δ permanently bricks the paymaster | **High** | OPEN as accepted default (a); (a)/(b) is a user decision |
| CH-49 | Validation-gas inflation via unstipended `isStreamCancelled` | **Low** | NEW, OPEN (one-line stipend fix) |
| CH-46 | Validation-gas inflation (CH-49 instance) | Low | PARTIAL (was "CLOSED for the validation path") |
| CH-10 | Zero-cap policy end state (via CH-50) | Medium | PARTIAL |
| CH-43 | Singleton deploy path unattested; fake set; proxies | Medium | Residual |
| CH-38 | Defender↔policy 1:1 procedure-only (read side unbound) | Low | Residual |
| CH-27 | One reservation can serve two units | Low | Residual (procedure-only) |
| CH-17/N3 | Shared reserver key spans policies/units | Medium | OPEN by design |
| CH-22 | No timelock exists; owner is an EOA | Medium | OPEN |
| CH-13/14/15/16/18/30/33/35 | Stake lifecycle, postOp failure-swallow, low-prefund path, NFT admin, shared halt, sponsor powers, stream-owner lifecycle | Low–Medium | OPEN by design / canonical semantics |
| F-858-1 | Paymaster size margin 19 B | Low | Guarded by size test; Atlantic enforcement unverified |
| VAL-FLOOR | Validation headroom 0.89%; Method A retired as a meter | Medium | Thin |
| POSTOP-FLOOR | PostOp headroom 3.62%; burning-defender margin 877 gas | Medium | Thin; 700k optional defense-in-depth |
| N-CFG-3 | Re-derivation conditional on a falsified precondition | Medium | NP until CH-50 closed + masking bound re-proven |
| D-13 | Same-bundle bound holds only where P-FLOAT-1 holds | Medium | CONDITIONAL |
| DOC | Lib lines 296–297 stipend-sum arithmetic wrong (550,500/~681,990) | Low | Fix the comment |
| C12-01 proc | Safety multiple unquantified; 1-wei ceiling passes; H stranded per migration | Low | Procedure gaps |

## 9. What must happen before a closer can pass (coordinator scope)

1. Close **CH-50** (cap check at `SponsorshipPolicy.validate()` / `activatePolicy` /
   or remove the DRAFT exemption for the `maxSpendPerTx` leg) and re-verify
   P-FLOAT-1 **as a code property** — prove no entry-point sequence reaches
   bound+ACTIVE with `maxSpendPerTx == 0`. Correct the C12-05 row and re-derive
   D-13 / re-promote N-CFG-3 only after that.
2. Close **CH-49** (one-line stipend on `_boundStreamId`) and re-measure
   validation M2.
3. Close **CH-51** (window stipends 220k/50k + window validation fix) and
   re-measure both floors on the window shape.
4. Run a **third** consecutive clean re-enumeration: B2-9r needs two consecutive
   clean enumerations, and this closer found two new channels, so the count
   restarts at zero.
5. User decisions still pending (not decided here): F-S1-1 explicit (a) vs (b);
   R-23; postOp floor 650k vs 700k (coordinator ruling: 700k NOT REQUIRED, see
   §5.1 — the user may still adopt it as defense-in-depth).

## 10. Commands run (coordinator, selection)

- `forge test` (repo) → 794/0/2, 52 suites, 162 s.
- `npx vitest run` (sdk) → 142/142, 11 files.
- `forge build --sizes` (repo) → paymaster 24,557 B + 7 others.
- `forge test --match-contract Closer13Sergeant2EntryPointTest --match-test
  "test_cl13_ch10_sliverEndToEnd|test_cl13_ch10_controlOriginalCapBlocks|
  test_cl13_c1201_prefundCheckBlocksOverDepositOp|test_cl13_d3_telescopingVariant|
  test_cl13_haltBoundaryJustBelowThenAbove"` (/tmp/cl14-coord) → 5/5 PASS, exact
  numbers.
- `forge test --match-contract Closer13Sergeant2Test` (/tmp/cl14-coord) → 5/5 PASS.
- `forge test --match-contract Cl14CoordCH49Test` (/tmp/cl14-coord, coordinator's
  own test) → 9/9 PASS (8 inherited CH-48 tests + 1 new CH-49 test); arms
  294,973 / 304,340 / 435,362.
- `python3 /tmp/cl14-recount.py` → base 160 P57/C50/NP14/R17/S13/D9; after
  deltas 166 P58/C50/NP13/R17/S13/D15 — MATCH.
- Greps: `isStreamCancelled` / `_boundStreamId` / `ZeroMaxSpendPerTx` /
  `maxSpendPerTx == 0` / `VerifyWiring` / `fundingSnapshot` / stipend constants
  (awk sum 565,500) / `OE1_POST_OP_TAIL_GAS` / `ProcedureRequiresFeeCeiling`.

*End of coordinator report. No fix phase begun. No repo file modified by the audit
itself (only the seven deliverable files, committed by the coordinator at the end).*
