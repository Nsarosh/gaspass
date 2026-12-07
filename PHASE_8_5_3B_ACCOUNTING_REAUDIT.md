# Phase 8.5.3-B — Option B Independent Accounting Re-Audit

**Scope:** READ-ONLY audit of the Phase 8.5.3 Option B design (commit `6580af5`, 8 docs,
provisional verdict CONDITIONAL PASS). No Solidity implementation changes. No deployment,
no broadcast, no keys, no PHRS, no Mainnet. Repo `~/workspace/pharos-gaspass/`, HEAD
`6580af5`. EntryPoint v0.7.0 `0x0000000071727De22E5E9d8BAf0edAc6f37da032`; canonical v0.7
source verified byte-identical to upstream tag `v0.7.0` (vendored sha256 `ddad7396…`,
fixture keccak `0x8db5ff69…fc58` = pinned codehash).

**Method:** Coordinator + 3 sergeants, separate tasks. Sergeant 1 rebuilt the G-8 test-19
harness from repository source + `PHASE_8_5_2_G8_MEASUREMENT.md` (disposable, in
`/tmp/853b-measure/`; backup `~/workspace/853b-measure-backup/G8Test19B.t.sol`; repo
untouched). Sergeant 2 enumerated the transition set independently from code +
design docs (the Accounting §2 table used only as check target). Sergeant 3 attacked
every mechanism and the cross-policy isolation claims against shipped code. Missing
evidence is recorded as NOT PROVEN, never as a pass. Every claim in the three adopted
reports carries source file, function and line references.

**Design under audit (facts as claimed in 6580af5):** binding postOp 612,104 / 624,104
gas; 700k floor retained; headroom 12.56% central / 10.84% upper; minimum float
`H_p = (10U+1) × W′`, U=3, ≈0.0405 ETH; per-unit deployment gas 11,747,825; B-DRAIN,
B-STALE, B-CAP-RESERVE, B-CONFIGURE, P-FREEZE-B proposed; combined withdrawal gate
`min(F_p − R_p, D_p − R_p − H_p)`; B-C14 NOT PROVEN; FRAME 5,000 / OVH 6,000 provisional.
Prior review: 8.5.2 final adversarial review (commit `d1a56ee`) verdict FAIL.

## 0. Final verdict

# FAIL — IMPLEMENTATION PROHIBITED

The Option B topology survives — per-policy deposits are structurally isolating
on-chain, and the design's provisional CONDITIONAL PASS is not sustained. The
mechanisms that are supposed to make B safe fail or are unproven **at the
specification level**, several repeating the exact error classes the 8.5.2 review
already caught once (miscounted inventories, gates specified in one doc and omitted
in another, claims about shipped code that grep refutes). Do not implement on this
specification. No live exposure today (design-only phase, no escrow funded), but the
ungated `withdrawFromEntryPoint` and the `withdrawStake` / `withdrawNative` paths
must be closed in the same change as any B implementation, not as a follow-up.

## 1. Per-property verdicts

| # | Property | Verdict |
|---|---|---|
| 1 | B-C14 — no transition outside Accounting §2 exists | **FAIL (DISPROVEN)** |
| 2 | Theorem B-1 — solvency, Ψ_p ≥ 0 at all times | **NOT PROVEN** |
| 3 | Theorem B-2 — strict isolation (write-set enumeration) | **NOT PROVEN** |
| 4 | Theorem B-3 — revert fairness | **NOT PROVEN** |
| 5 | B-DRAIN — halt identity + I-DRAIN bound | **FAIL** |
| 6 | B-STALE — dead-man's switch | **FAIL** |
| 7 | B-CAP-RESERVE — δ_race = 0 | **NOT PROVEN** |
| 8 | B-CONFIGURE — 10-step derivation + two-phase script | **FAIL** |
| 9 | P-FREEZE-B — 15-setter freeze inventory | **FAIL** |
| 10 | Combined withdrawal gate — F_p − R_p ≥ H_p as claimed | **FAIL** (solvency conjunct passes) |
| 11 | B-FUND — funded only through gated path | **NOT PROVEN** |
| 12 | B-11 — reservation-contract target exclusion | **PASS** (as specified) |
| 13 | M7 — stream pause-drain closure | **NOT PROVEN** |
| 14 | FRAME ≤ 5,000 (design bound) | **FAIL** (measured 6,545–6,644) |
| 15 | OVH < 28,200 and ≤ 6,000 | **PASS** (measured 696–1,101) |
| 16 | Binding postOp = 612,104 / 624,104 as measurements | **REFUTED** (true 431,206 + debit → 441,556–465,906); valid as conservative bounds |
| 17 | 700k floor clears ≥10% | **PASS** (33.4–36.9% frame / 10.74–14.22% delta) |
| 18 | 650k floor clears ≥10% | **PASS on frame basis** (28.3–32.1%) — reverses design §2 verdict |
| 19 | Validation floor 300k clears ≥10% | **CONDITIONAL PASS** (needs test 16B ≤ 270,000) |
| 20 | First escrow debit 27–34k (three-counter) / 22k (single-balance) | **PASS** three-counter (27,700–34,700); **FAIL** single-balance 22k (measured 10,350–13,100) |
| 21 | Cross-policy (a) spend another's deposit | **PASS** |
| 22 | Cross-policy (b) withdraw another's escrow | **FAIL for stake**; PASS-conditional for deposit/escrow (iff B-CUSTODY ships) |
| 23 | Cross-policy (c) consume another's reservations | **PASS on-chain, qualified** (shared reserver can `markFailed` across all policies) |
| 24 | Cross-policy (d) trigger another's recovery lock | **PASS on-chain, qualified** (shared guardian/monitor; correlated B-STALE halt on monitor outage) |
| 25 | Cross-policy (e) change another's security parameters | **PASS on-chain per-contract, qualified** (shared registry admin + shared timelock owner) |
| 26 | Penalty-identity gap G ≈ 54,000 | **NOT PROVEN** (open anomaly) |
| 27 | PostOp-revert charge reachable in real handleOps | **NOT PROVEN** (no trigger found; deposit delta 0) |

## 2. B-C14 — DISPROVEN (Sergeant 2)

70 transitions independently enumerated (T-01–T-70); **61 outside the §2 table**.
Per-transition: PASS 17, FAIL 13, NOT PROVEN 40. Of the 9 §2 rows: 4 FAIL (R2 settle,
R3 reverted postOp, R6 `creditEscrowFromFloat`, R9 validation), 3 NOT PROVEN (R1
reserve, R7 withdraw, R8 top-up), 2 individually correct in isolation (R4 release,
R5 `markFailed`) but broken in combination. Consequence: B-C1 downgraded to
NOT PROVEN (induction list incomplete + three steps use false equations), B-C2
NOT PROVEN as implemented, B-C9 NOT PROVEN as a property of shipped code.

Strongest counterexamples (full detail in `PHASE_8_5_3B_TRANSITION_INVENTORY.md`):

- **T-02 — direct permissionless `EntryPoint.depositTo(pm_p)`**
  (`StakeManager.sol:63`) moves `D_p` outside §2, bypasses all B-FUND gates, and
  bypasses B-DRAIN's `IN_p` (masks a drain).
- **T-11/T-14 (settle) — §2 R2 wrong three ways:** `F_p += w` is false (final-state
  `F_p` is unchanged when `ΔD = w`, falls by `ΔD − w` otherwise); `R_p -= w` is
  false (code releases the FULL `reservedAmount`,
  `SponsorshipReservation.sol:659-695`); "`w − w = 0`" is arithmetically wrong under
  its own premises. Stream-backed ops are worse: the escrow debit is only
  `basePortion`; the float absorbs the entire `streamPortion` (T-61).
- **T-13 (validation) — EntryPoint debits `D_p` by `prefund` *before* validation**
  (`EntryPoint.sol:536-537`, verified first-hand in v0.7.0 source); §2 R9 omits it,
  so Theorem B-1's "Ψ_p ≥ 0 at all times" is false mid-bundle (transient
  `−(prefund + w_i)` dip when the float is tight).
- **T-16 (reverted postOp) — §2 R3's `R_p -= w` is false in the reverting tx**
  (rollback); the release happens later, so R3+R5 double-count the release.
- **T-39 (B-DRAIN) — the identity as specified is degenerate:**
  `SHORT_p = max(0, X − X) ≡ 0`. The halt can never fire as written.
- **T-41 (`updatePolicy`) — one call can raise `maxGasPerTx`** (invalidating
  `W′`/`H_p`/`C_p` with no re-derivation), re-point the paymaster with `D_p > 0`,
  and re-point the sponsor with `D_p > 0`; the design's stated sponsor gate does
  not exist in code and has no enforcement site.
- **T-21/T-24 (`withdrawStake`/`withdrawNative`) — arbitrary-destination value-out
  paths** with no gate and no custody rule, contradicting Withdrawal §2.1's "every
  value-out path" enumeration and B-CUSTODY's universality.

12 new contradictions Y-1–Y-12 (in the inventory), including: the §2 R6 vs §5 gate
contradiction for `creditEscrowFromFloat` (Y-2); `resetCap`'s undefined effect on
`SHORT_p` (Y-4); B-STALE's predicate has no specified writer (Y-6); B-2's write-set
enumeration omits the shared registry global total that the shipped
`checkGlobalCaps` reads (Y-8); the P-FREEZE-B table misses ≥4 setters (Y-9);
B-CONFIGURE step 4 ignores `δ_race` (Y-11).

Design-vs-code cross-check (§7 of the inventory): the entire B-LEDGER escrow ledger,
`creditEscrowFromFloat`/`withdrawEscrow`/`fundPolicy`, `pointerAgreement_p`,
`IN_p`/`OUT_p`/`SHORT_p`/`D0_p`/`resetCap`/`unrecordedSpend_p`/`capCommitted_p`/
`lastEvaluateAndTripAt`/B-FLAG, the combined withdrawal gate, B-CUSTODY, B-11,
B-FUND, and M7 are all **specified-only — zero hits in `contracts/`**.

## 3. Measurement — test 19B (Sergeant 1)

Full report: `PHASE_8_5_3B_G8_TEST_19B.md`. Harness rebuilt disposable in
`/tmp/853b-measure/` (backup `~/workspace/853b-measure-backup/G8Test19B.t.sol`); all
11 harness tests pass on re-run; repo untouched.

- **OVH (design formula): 696–1,101 across 7 variants** — PASS vs OVH < 28,200 and
  OVH ≤ 6,000.
- **FRAME (true `_postExecution` entry overhead): 6,545–6,644 — FAILS the FRAME ≤
  5,000 bound by 1,545–1,644 on every variant.** The 8.5.2 review's "~5,000–5,267"
  is the same quantity computed with the design's penalty formula, which over-counts
  the penalty by ~1,517 — the frame-direct value is ground truth. Consequence per
  the design's own criterion: recompute `W′` → ~1,310,600 gas (from 1,309,000),
  `H_p` → ~0.04063 ether (from 0.0405), H_MIN_FLOAT → 0.013106 ether (+0.12%).
- **Binding postOp: 431,206 gas** — the real split (stream drained + base record) +
  opReverted try frame in live `handleOps`, confirmed via a true split (stream
  0.0005, base 0.000507715 ether). With the future escrow debit: **441,556–465,906**.
  The design's 612,104/624,104 are **REFUTED as measurements** (overstate by
  ~158–171k) but remain valid as conservative bounds.
- **Floor: 700k PASSES on both bases** — 33.4–36.9% (frame) / 10.74–14.22%
  (delta). **650k PASSES on the true frame basis (28.3–32.1%)** — this reverses the
  design §2 verdict ("650k fails"), which rested on the inflated Method A delta.
  700k is retained regardless (uniformity + conservatism).
- **D-7b/C-4 reproduced:** 500k callGas on an escrowed-cap policy reverts
  `MaxSpendPerTxExceeded`; 100k on the same policy validates. Test 19 as specified
  is unconstructible on an escrowed policy.
- **Validation floor: CONDITIONAL PASS** — true validation frame 256,877 + 6,400
  escrow check → ~263,277, 12.24% headroom at 300k, conditional on test 16B (not
  built).
- **First escrow debit:** three-counter 27,700–34,700 (confirmed); **single-balance
  10,350–13,100 — refutes the design's 22,000** (no 0→X SSTORE: `fund()` pre-sets
  the balance non-zero).
- **Methodological finding M1:** Method A (`gasleft()`-delta on a directly-called
  `postOp`) overstates the real postOp by ~148k (frame) / ~159k (delta) — Foundry
  resets the warm/cold access list at each top-level call boundary (proven by
  traces), plus a ~21,100 direct-call frame surcharge. Method A figures are
  conservative upper bounds, not true costs.
- **Methodological finding M2 — penalty-identity gap G ≈ 54,000, open anomaly,
  NOT PROVEN.** The penalty formula implies `executionGasUsed` ≈ 423,840 for the
  control vs ~369,978 frame-decomposed; constant across variants, unattributable to
  any measured frame. It affects no verdict (all are direct measurements), but the
  penalty's absolute level is not independently reproduced.
- **Not covered:** tests 14B–18B, 20B–22B are not built (15B/17B must measure the
  shipping B binary — the floor numbers here are current-paymaster + probe debit,
  not B code). PostOp-revert charge NOT PROVEN (no reachable trigger; deposit
  delta 0). Design-doc inconsistency flagged: the escrow ledger shape differs
  between §0.2 (three counters) and §8 (single `escrowBalance`) of
  `PHASE_8_5_2_ESCROW_DESIGN.md`, and §8's claim the ledger is "already present"
  in the paymaster is false (zero occurrences).

## 4. Mechanism attacks (Sergeant 3)

Full report: `PHASE_8_5_3B_ATTACK_RESULTS.md`. 16 new contradictions BX-1–BX-16.

- **B-DRAIN — NOT PROVEN / FAIL:** the identity as printed is vacuous (BX-1:
  `B_p` defined as the expected balance makes `SHORT_p ≡ 0`, halt never fires);
  I-DRAIN (`SHORT_p ≤ H_p + W′`) is **false for intra-bundle multi-revert** — all
  validations in a bundle read pre-execution state, so one bundle can drain `N×W′`
  (honest bound ≈ `H_p + C_p`); the ~8%/~13-op masking bound is typical-case, not
  worst-case (reserve = declared `pmPostOpGasLimit`, unbounded above except by
  `maxSpendPerTx` — worst case ~1 op masks 1 revert); creep false-halt horizon
  ~4,050 ops, unmeasured; direct EntryPoint deposits bypass `IN_p`.
- **B-STALE — FAIL:** `evaluateAndTrip()` is permissionless in shipped code, so
  anyone — including the drainer — can refresh `lastEvaluateAndTripAt` at trivial
  cost; the switch measures "has anyone called it", not "is the monitor alive".
  The 2W_p factor is unjustified (up to 48h — the O-5 latency gap survives) and the
  timestamp's storage/writer is unspecified. False-stale by an attacker correctly
  fails.
- **B-CAP-RESERVE — NOT PROVEN:** serialisation core is sound, but δ_race=0 needs
  an unstated D-1 form (requiresReservation=false policies bypass it); the
  decrement set lists only settle()/release (markFailed, releaseExpired,
  settle-revert, and the decrement site unspecified — strand vs double-count); no
  reserve-time cap admission check (cap-lock grief ≤1h); fallback δ_race bound
  rests on unenforced `U_p` (authorizeUser uncapped on-chain).
- **B-CONFIGURE — FAIL:** step 2 references policy fields that don't exist
  (`pmVerificationGasLimit`, `pmPostOpGasLimit`, `maxFeePerGas` — no such fields in
  `SponsorshipPolicy`), so `WORST_p` is uncomputable; funding (B-FUND) never checks
  defender parameter values, so a unit can be funded with cap=0/threshold=0/window=0
  — N7 not actually closed on-chain; step 9 `resetCap()` contradicts §6's pause
  precondition; ownership-transfer-to-timelock step unspecified. The two-phase
  structure itself *is* enforced by ownership (sound).
- **P-FREEZE-B — FAIL:** "15" doesn't reproduce under any reading — row 15 names a
  non-existent setter (`setRequiresReservation`); row 3 is incoherent;
  `defender.setRegistry` (proven critical in 8.5.2 X-17) is missing; plus missed
  16th+ setters: `setReserver`, `transferOwnership`, `grantRole`, `setGuardian`,
  `setStream`/`clearStream`, `stream.setRegistry`.
- **Combined withdrawal gate — FAIL on its own claim:** the proof step is
  algebraically false — the gate preserves `D_p − R_p ≥ H_p`, not
  `F_p − R_p ≥ H_p`; it permits draining the float to zero whenever `E_p ≥ H_p`
  (counterexample given). Solvency conjunct passes. Also: the gate makes the §3.3
  full-drain procedure unexecutable through the same function; "every value-out
  path" omits `withdrawStake` (arbitrary `to`, ungated — real money, 0.1–1.0 PHRS)
  and `withdrawNative`; B-CUSTODY/sponsor-gate are new unshipped code; the
  paymaster-field change while funded is ungated.
- **B-FUND — NOT PROVEN:** bypassable via permissionless direct
  `entryPoint.depositTo` (`StakeManager.sol:63`).
- **B-11 — PASS** as specified (shipped exclusion list confirms reservation+defender
  are missing today). **M7 pause-drain closure — NOT PROVEN:** no enforcement site
  specified anywhere in the package.

## 5. Cross-policy isolation (Sergeant 3)

- (a) Spend another Paymaster's deposit: **PASS**.
- (b) Withdraw another policy's escrow: **FAIL for stake**, PASS-conditional for
  deposit/escrow (iff B-CUSTODY ships).
- (c) Consume another policy's reservations: **PASS on-chain, qualified** (shared
  reserver can `markFailed` across all policies).
- (d) Trigger another policy's recovery lock: **PASS on-chain, qualified** (shared
  guardian/monitor; correlated B-STALE halt on monitor outage).
- (e) Change another policy's security parameters: **PASS on-chain per-contract,
  qualified** (shared registry admin + shared timelock owner can change any policy's
  parameters).

**Key explicit trust assumption:** isolation holds against users / per-policy
faults / code faults, **not against the shared operator** — the design's Theorem
B-2 must be restated with that qualification (its exception list covers shared
code, not shared roles).

## 6. What survived

- Option B topology itself (per-policy deposits structurally isolating on-chain;
  B-TOP proof sound).
- OVH measurement (696–1,101; < 28,200 and ≤ 6,000 confirmed).
- 700k floor on both bases; WORST / H_MIN_FLOAT arithmetic (subject to the FRAME
  recompute in §3).
- D-1 persistence (8.5.2 property 3 PASS, unchallenged here).
- Solvency itself (no attack breaks `F ≥ 0`); `E == 0 ⟹ R == 0`.
- B-CONFIGURE's two-phase structure enforced by ownership; S3 subtraction
  refutation; step-3 WORST→W′ correction verified consistent across all four docs.
- `setSpender(paymaster, false)` fails closed at validation; direct native transfers
  create no spend authority.

## 7. What this re-audit does NOT establish

- Tests 14B–18B, 20B–22B are not built; the floor numbers here are
  current-paymaster + probe debit, not B code.
- PostOp-revert charge reachability is NOT PROVEN (no trigger found).
- The penalty-identity gap G ≈ 54,000 is an open anomaly.
- B-C14 is DISPROVEN, not merely unproven — the §2 table is wrong, not just
  incomplete.

## 8. Path forward

1. **Revise the design** per `PHASE_8_5_3B_OPEN_BLOCKERS.md` (P0 items first),
   then **re-audit** before any implementation decision. The revision is
   specification-level: fix the B-DRAIN identity, the withdrawal-gate algebra, the
   B-STALE writer, the B-CONFIGURE derivation, the P-FREEZE-B inventory, the
   `updatePolicy` gates, and the §2 table — or adopt a different architecture.
2. **Re-measure on frame basis:** all Method A-derived figures (binding postOp,
   650k verdict, debit figures) must be re-derived on the true frame basis; rebuild
   tests 14B–22B against the shipping B binary when it exists.
3. **Close the ungated value-out paths** (`withdrawFromEntryPoint`,
   `withdrawStake`, `withdrawNative`) in the same change as any B implementation,
   not as a follow-up.
4. Neither path authorises implementation. Both require the work above plus a
   fresh independent review.

## 9. Traceability

- Design under audit: commit `6580af5` (8 docs), provisional CONDITIONAL PASS.
- Prior review: 8.5.2 final adversarial review, commit `d1a56ee`, verdict FAIL.
- This re-audit: `PHASE_8_5_3B_G8_TEST_19B.md` (Sergeant 1, 826 lines),
  `PHASE_8_5_3B_TRANSITION_INVENTORY.md` (Sergeant 2, 1,871 lines),
  `PHASE_8_5_3B_ATTACK_RESULTS.md` (Sergeant 3, 1,062 lines),
  `PHASE_8_5_3B_OPEN_BLOCKERS.md` (coordinator, consolidated blockers).
- Harness: `/tmp/853b-measure/` (disposable), backup
  `~/workspace/853b-measure-backup/G8Test19B.t.sol`. All 11 harness tests pass on
  re-run. Repo untouched (`git status` clean before commit).
