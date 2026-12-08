# Phase 8.5.15 — Sergeant 3 Draft Ledger Update (D-13 / N-CFG-3 / recount / size watch)

**Sergeant:** Sergeant 3 (Phase 8.5.15).
**Worktree:** `~/workspace/pharos-gaspass-wt-s3`, branch `8515-s3`, base `a6f0741`.
**Status:** DRAFT for the coordinator to finalize after merging Sergeants 1–3.
**Do NOT treat this file as the phase ledger.** It does NOT overwrite
`PHASE_8_5_14_PROOF_LEDGER.md`. No status letter is moved in this draft
on the base tree: D-13 stays C, N-CFG-3 stays NP (see §2–§3 for the
evidence). The §5 projection is conditional on Sergeant 2's CH-50 fix
landing and being re-verified; it is not a move.

## 1. Recount verification (independent)

### 1.1 `scripts/recount_ledger.py` — verified, not trusted blindly

Read in full before running. What it counts:

- Parses the COMPLETE master tables in
  `PHASE_8_5_9_PROOF_LEDGER_UPDATE.md` §§4.1–4.4 only (the last file
  carrying complete tables); expands grouped ID cells (`S-1, S-2, …`)
  and `W-1…W-5`-style ranges; counts by leading status token; channel
  inventory items (CH-1…) are never folded into obligation totals.
- Applies deltas in order, each asserted against the parsed rows before
  applying: 8.5.10 CHG-13 C→P; 8.5.11 no letter moves; 8.5.12 +6 new
  PROVEN rows C12-01…C12-06; 8.5.13 Sergeant-3-only moves (N-CFG-3
  NP→C, C12-02 P→D, C12-06 P→D).
- Documented limitation (not a bug): Sergeants 1–2 8.5.13 moves
  (C12-01, C12-03, C12-04, C12-05 P→D) are NOT applied; the coordinator
  merges them. The script's final checkpoint is therefore the
  Sergeant-3-only 8.5.13 state, not the merged headline.

Run (worktree, base + S3 test file only — no contract change):

```
$ python3 scripts/recount_ledger.py   # exit 0
§4.1 Baseline-89: 89 ids  P 29 / C 36 / NP 9 / R 11 / S 4 / D 0
§4.2 Annex A:    34 ids  P 7 / C 5 / NP 2 / R 6 / S 6 / D 8
§4.3 Annex B:     7 ids  P 4 / C 2 / NP 1 / R 0 / S 0 / D 0
§4.4 Annex C:    30 ids  P 17 / C 7 / NP 2 / R 0 / S 3 / D 1
TOTAL 8.5.9: 160 ids  P 57 / C 50 / NP 14 / R 17 / S 13 / D 9  -> REPRODUCED EXACTLY
After 8.5.10 (CHG-13 C->P): 160 ids  P 58 / C 49 / NP 14 / R 17 / S 13 / D 9  -> REPRODUCED EXACTLY
After 8.5.11 (no letter moves): unchanged  -> REPRODUCED EXACTLY
After 8.5.12 (+6 P rows): 166 ids  P 64 / C 49 / NP 14 / R 17 / S 13 / D 9  -> REPRODUCED EXACTLY
After 8.5.13, Sergeant 3 only: 166 ids  P 62 / C 50 / NP 13 / R 17 / S 13 / D 11  -> REPRODUCED EXACTLY
RESULT: all claimed headlines reproduced exactly.
```

### 1.2 Hand cross-checks (independent of the script)

- Row counts vs id counts: §4.1 has 57 table rows expanding to 89 ids
  (grouped cells, e.g. `W-1…W-5, W-11, W-12` = 7 ids in one row,
  `G-1, G-2, G-3, G-4, G-7, G-9, G-12, G-13, G-14` = 9 ids,
  `S-1, S-2, S-4, S-5, S-6` = 5 ids); §4.2 32 rows → 34 ids; §4.3
  7 rows → 7 ids; §4.4 30 rows → 30 ids. Total 126 rows → 160 ids.
  The row/id gap is the grouping, not missing rows.
- Pre-delta assertions verified by grep in the 8.5.9 file: D-13 is P
  (line 259, "Unchanged (unit level)"); N-CFG-3 is NP (§4.4, "the
  re-derivation … is a re-audit task"); CHG-13 is C before the 8.5.10
  delta (script asserts it; the 8.5.10 ledger records the move);
  C12-01…C12-06 are absent from the 8.5.9 file (grep count 0).
- Merged 8.5.13 headline confirmed in `PHASE_8_5_13_PROOF_LEDGER_UPDATE.md`
  (lines 14, 158, 277): **166 ids, P 58 / C 50 / NP 13 / R 17 / S 13 / D 15**
  — i.e. the script's S3-only P62/D11 plus the four S1/S2 P→D moves
  (C12-01, C12-03, C12-04, C12-05): P −4, D +4. Arithmetic exact.
- Closer 13 headline confirmed by step arithmetic from the merged 8.5.13
  headline (see §1.3), matching `PHASE_8_5_14_PROOF_LEDGER.md` §2.5.

### 1.3 Closer 13 deltas re-applied (step arithmetic, verified)

| Step | Ids | P | C | NP | R | S | D |
|---|---|---|---|---|---|---|---|
| Before Closer 13 (merged 8.5.13) | 166 | 58 | 50 | 13 | 17 | 13 | 15 |
| N-CFG-3 C→NP | 166 | 58 | 49 | 14 | 17 | 13 | 15 |
| D-13 P→C | 166 | 57 | 50 | 14 | 17 | 13 | 15 |
| C12-05 D→P (re-opened) | 166 | 58 | 50 | 14 | 17 | 13 | 14 |
| +3 new rows C14-01/02/03 (P, flagged OPEN) | **169** | **61** | **50** | **14** | **17** | **13** | **14** |

Matches the Closer 13 headline exactly. No duplicates: C14-01/02/03
are new ids, absent before Closer 13.

## 2. D-13 — re-derivation against the BASE tree (a6f0741): STAYS C

### 2.1 What the derivation needs

`docs/D3_REDERIVATION_8_5_13.md` §6: D-13 (same-bundle bound
`X_rev(bundle) ≤ H_halt + maxSpendPerTx`) follows from L2-code + L3-code.
L3-code ("at most one further op's charge can land without a new
validation, and it is ≤ `maxSpendPerTx`") rests on check 8
(`GasPassPaymasterLib.sol:1133`: `worstCaseCost > maxSpendPerTx`
reverts) and carries the explicit precondition **P-FLOAT-1:
`maxSpendPerTx ≠ 0`**, because check 8 is SKIPPED when the cap is zero
(lib `:1111-1112` / `:1133`: `if (caps.maxSpendPerTx != 0 && …)`).

### 2.2 Independent reproduction on base (new evidence)

New test file `tests/regression/Phase8515Sergeant3.t.sol`
(2 tests, both PASS on base — run: `forge test --match-contract
Phase8515Sergeant3Test`):

- `test_8515_D13_CH50_sliverReachableOnBase` — bind-nonzero (DRAFT) →
  update-to-zero while DRAFT → activate. End state proven reachable:
  bound + ACTIVE policy with `maxSpendPerTx == 0` over a live 10-ether
  EntryPoint deposit (`paymaster.boundPolicyId() == id`,
  `allowedPolicies(id) == true`, status ACTIVE). The three gates that
  should have stopped it each miss this path, verified by code read:
  (i) FG-7 in `GasPassRegistry.updatePolicy` is skipped when the stored
  status is DRAFT (`contracts/GasPassRegistry.sol:640`:
  `if (stored.status != PolicyStatus.DRAFT && _anyCapRemovedToZero(…))`);
  the DRAFT loosening exemption also waives the PAUSED gate (`:627`);
  (ii) `activatePolicy` (`:510-544`) checks expiry + the
  defender-params-removed latch only — never `maxSpendPerTx`;
  (iii) `SponsorshipPolicy.validate()` (`contracts/SponsorshipPolicy.sol:139-163`)
  rejects a zero `maxGasPerTx` but never a zero `maxSpendPerTx`;
  (iv) the binding-time `ZeroMaxSpendPerTx` gate
  (`GasPassPaymasterLib.sol:1383`) runs once at `setPolicyAllowed`
  and never re-runs after a later update.
- `test_8515_D13_FG7_stillBlocksNonDraftZeroing` (negative control) —
  the same zeroing on a PAUSED (non-DRAFT) policy reverts
  `CapRemovedWhileFunded`. The exemption is DRAFT-specific, not a
  general absence of the gate.

Consequence: P-FLOAT-1 is FALSE as a code property on the base tree —
a bound + ACTIVE zero-cap policy is reachable, and in that state check 8
is skipped, so the execution tail L3-code bounds by `maxSpendPerTx` is
vacuous (the bound would read `X_rev ≤ H_halt + 0` while a single op
can spend up to its prefund; Closer 13 S2 measured 0.307 ether/op in
this state, coordinator re-ran exact). The derivation itself is correct
under P-FLOAT-1 (L2/L3 + the 3-op abort / halt tests still pass — full
suite green, see §6); only the precondition fails. **D-13 stays C.**
No letter is promoted on base.

### 2.3 Re-derivation against Sergeant 2's FIXED code: DONE 2026-12-08 — see §8

Sergeant 2's branch `8515-s2`, commit `f608452`, was forwarded and
re-derived against in a check worktree
(`~/workspace/pharos-gaspass-wt-s3-s2check`, same commit; this worktree
untouched). Result: **D-13 stays C, N-CFG-3 stays NP.** Full evidence
in §8. The sliver test fails on the fixed tree exactly as predicted
(§8.1), but the promotion bar is NOT met: P-FLOAT-1 as literally
stated is still false, and the degraded bound rests on the unproven
residue term (§8.4).

The promotion bar from the first draft is recorded here for the
record (it was NOT met): (1) close every path to a bound + ACTIVE
zero-cap policy — S2 closes every path to a bound + ACTIVE + FUNDED
zero-cap policy, not to the state itself; (2) full suite + SDK green
on the fixed tree — S2 reports 802/0/2 + SDK 142/142 (not
independently re-run by this sergeant; only the targeted contracts
were re-run, §8.1–§8.2); (3) paymaster size ≤ 24,576 B — VERIFIED,
24,557 B (§8.5).

## 3. N-CFG-3 — STAYS NP on base; no repair inside this scope

### 3.1 Why NP, not C

N-CFG-3 ("re-derivation of D-1/GATE-HOT/D-13 delivered, conditional on
P13-01…P13-07") was demoted C→NP by Closer 13 because its governing
precondition P13-01 (P-FLOAT-1) is FALSIFIED, not merely unverified
(§2.2 above reproduces the falsification independently). A conditional
whose governing precondition is false cannot stand as CONDITIONAL PASS
(Closer 13 judgment J-14-01, agreed).

### 3.2 Second, independent promotion blocker (P13-03)

Even with P-FLOAT-1 restored, N-CFG-3 cannot return to P. Its §7
masking bound (gross ≤ 0.0603 ether, net ≤ H) is CARRIED from U-7 §7.3
test 9 on the R1 fixture, not re-proven on shipped code
(`docs/D3_REDERIVATION_8_5_13.md` §7, §9 P13-03). The 8.5.5 closure
notes test 9 checks only the arithmetic instance of the interleave
bound (`59,088,361,804,104,706 wei ≈ 0.0591 ether`), not a real
`handleOps` drain on shipped code. Re-measuring the masking-bound
interleave on the shipped per-policy-unit code is the D-3r promotion
blocker and a separate test program; it was not attempted in this
phase (it is not a minimal fix to the governing precondition, and it
is not the CH-50 fix).

### 3.3 Repair assessment

- The governing precondition P-FLOAT-1's repair IS the CH-50 fix,
  which is Sergeant 2's scope. Repairing it here would take over
  S2's fix — explicitly out of scope. No code change to the governing
  precondition was made in this worktree.
- No other minimal, safe fix to the governing precondition exists
  inside this scope: the hole is the DRAFT exemption + missing
  activation check (§2.2), both on S2's path.
- **Verdict: N-CFG-3 stays NP.** Exact gap: (1) P13-01 false until
  S2's CH-50 fix lands AND is re-verified as a code property
  (no reachable bound+ACTIVE zero-cap state); (2) even then, P13-03
  (masking bound carried, not re-proven on shipped code) caps the
  restoration at C, not P, until the interleave is re-measured on
  shipped code.

## 4. Size watch

### 4.1 Base measurements (a6f0741, worktree build, artifact runtime bytes)

| Contract | Runtime | Creation | EIP-170 headroom |
|---|---|---|---|
| GasPassPaymaster | **24,557 B** | 25,960 B | **19 B** |
| GasPassPaymasterLib | 20,563 B | 20,616 B | 4,013 B |
| GasPassRegistry | 19,976 B | 20,198 B | 4,600 B |
| SelfDefendingController | 10,893 B | 11,521 B | 13,683 B |
| SponsorshipReservation | 11,154 B | 11,804 B | 13,422 B |
| GasPassNFT | 7,716 B | 8,745 B | 16,860 B |
| TrustRegistry | 6,253 B | 6,467 B | 18,323 B |
| GasStreamController | 5,694 B | 6,176 B | 18,882 B |

Method: `deployedBytecode` length from `out/` artifacts after
`forge build` in the worktree; cross-checked by the size-guard suite
`Phase859SizeLimitTest` (4/4 PASS, including the deployed
`code.length` EIP-170 assertions and the EIP-3860 init-code check:
paymaster init 26,184 B incl. args, lib init 20,616 B). Numbers match
the Closer 13 coordinator's re-measurement exactly (paymaster
24,557 B, lib 20,563 B, registry 19,976 B, defender 10,893 B,
reservation 11,154 B, stream 5,694 B, NFT 7,716 B, TrustRegistry
6,253 B).

### 4.2 Byte budget

- Paymaster budget: **19 B** under the 24,576 B EIP-170 limit. Any
  paymaster addition larger than 19 B overflows the build (forge
  refuses) unless offset by an honest saving of at least the excess.
- Lib budget: 4,013 B. Registry budget: 4,600 B. The CH-51 stipend
  changes (constants ~220k/50k in the lib) and a registry-side CH-50
  fix are not size-critical. The size-critical fix is CH-49: the
  one-line stipend lands in the PAYMASTER (`_boundStreamId`,
  `contracts/GasPassPaymaster.sol:3241`).
- Note: the stipend constant already exists — `VALIDATION_STREAM_CALL_GAS
  = 50_000` (`GasPassPaymaster.sol:534`) is defined but unused at the
  CH-49 site. The fix is therefore a `{gas: …}` forwarding addition
  only, no new constant. Its exact byte cost is being measured in a
  scratch copy (see §4.3); it was not applied to this worktree's
  contracts.

### 4.3 Sergeant-branch measurements: S2 DONE 2026-12-08, S1 PENDING

Sergeant 2 branch `8515-s2` commit `f608452`, measured independently
from `out/` artifacts in the check worktree (same forge build as the
§8 test runs): paymaster **24,557 B (UNCHANGED, 0 B delta — S2's
claim verified)**, lib 20,846 B (+283 B — matches S2), registry
20,062 B (+86 B — matches S2). Paymaster margin stays 19 B.
Sergeant 1 (CH-49/CH-51) still running; re-measure on their branch
when forwarded. The CH-49 stipend probe (§4.4) predicted +5 B for
that fix; S1's actual number governs.

### 4.4 Honest size savings: probed, none banked (none needed for the known fix)

- CH-49 stipend probe (disposable scratch copy `/tmp/s3-sizeprobe`,
  NOT in this worktree, NOT committed): adding
  `{gas: VALIDATION_STREAM_CALL_GAS}` to the `isStreamCancelled` call
  at `GasPassPaymaster.sol:3241` moves the paymaster 24,557 → **24,562 B
  (+5 B)**, lib unchanged at 20,563 B. Scratch baseline re-measured
  24,557 B first, so the +5 B delta is clean. **The likely S1 fix fits
  inside the 19 B budget with 14 B to spare.** If S1's actual fix
  differs in form, re-measure on their branch — do not trust this
  probe as their number.
- No dead public API found in the paymaster: every public/external
  function is referenced somewhere in-repo (contracts, scripts, SDK,
  tests, app/dashboard), and `mechanismId` / `isLive` / `sponsor`
  are interface-required overrides (`ISponsorshipAdapter`) that cannot
  be removed. Unused custom-error declarations cost ~0 bytes (only
  revert sites emit code), and NatSpec comments cost nothing, so
  neither is a saving. **No honest saving is claimed; none was banked.**
- Fallback if a future paymaster addition ever exceeds the margin
  (identified, NOT measured): move a cold admin body to
  `GasPassPaymasterLib` via DELEGATECALL, the established 8.5.9
  pattern (e.g. `rebaselineDeposit`, ~40 lines) — the wrapper stays,
  the body moves. No number is claimed for this until measured.

## 5. CONDITIONAL projection — SUPERSEDED by the §8 verdicts

The first draft's projection (D-13 C→P, N-CFG-3 NP→C, C12-05 P→D,
C14-02 P→D → **169 ids P 60 / C 50 / NP 13 / R 17 / S 13 / D 16**)
is WITHDRAWN: §8 finds the D-13 and N-CFG-3 legs do NOT verify
(D-13 stays C, N-CFG-3 stays NP). What remains for the coordinator
to adjudicate on S2's evidence is only the finding rows C12-05 and
C14-02 (CH-50), which are S2's rows, not S3's — this sergeant makes
no move on them. IF the coordinator discharges both on S2's evidence
(8/8 pass on the fixed tree, 4/8 fail on base — both independently
re-run, §8.1), the headline becomes **169 ids P 59 / C 50 / NP 14 /
R 17 / S 13 / D 16** (Closer 13 P61/C50/NP14/D14, minus C12-05 and
C14-02 from P, plus 2 to D). That is the coordinator's decision, not
a move in this draft. CH-49 (C14-01) and CH-51 (C14-03) moves belong
to Sergeant 1 and are NOT in this projection.

## 6. Test evidence (this worktree, base a6f0741)

- `Phase8515Sergeant3Test`: 2/2 PASS (sliver reachable on base;
  FG-7 control). Full forge suite: **796 passed / 0 failed / 2 skipped,
  53 suites** (794 base + the 2 new tests), exit 0, run in this worktree.
- SDK vitest: **142 passed / 142, 11 files**, run in this worktree
  (note: `sdk/node_modules` is absent from a fresh worktree — it is
  gitignored — so it was symlinked from the main repo's identical
  `sdk/node_modules` for the run; no SDK file was modified).
- Size-guard suite `Phase859SizeLimitTest`: 4/4 PASS (in the full run).
- No contract, SDK, or audit-evidence file was modified in this
  worktree. Only additions: `tests/regression/Phase8515Sergeant3.t.sol`
  (new evidence test), this draft file, and the sergeant report.

Fixed-tree evidence (check worktree `~/workspace/pharos-gaspass-wt-s3-s2check`,
commit `f608452`; full detail in §8):
- `Phase8515Sergeant3Test` on `f608452`: sliver FAILS with
  `CapRemovedWhileFunded(<policyId>)`; FG-7 control PASSES.
- S2's tests re-run: 8/8 PASS on `f608452`; 4/8 fail on base `a6f0741`
  (fail-on-old confirmed).
- `Phase8515Sergeant3FixedTest` (new probe, 3/3 PASS on `f608452`
  AND 3/3 PASS on base `a6f0741`): zero-cap op blocked by check 10c
  (`InsufficientAttributableFloat(0.000486 ether, 0)`) with and
  without a δ/2 direct deposit; control validates under funded
  nonzero cap. The e = 0 block is pre-existing check 10c, verified
  on both trees — S2's fix contributes the reachability closure
  (§8.1), not this block. Committed in this worktree as
  `tests/regression/Phase8515Sergeant3Fixed.t.sol`.
- S2's full-suite (802/0/2) and SDK (142/142) claims were NOT
  independently re-run by this sergeant; only the targeted contracts
  above were re-run. The coordinator should treat S2's full-suite
  number as S2-reported until Closer 14 re-runs it.

## 7. Open items for the coordinator

1. (DONE — §8.) S2's CH-50 re-derivation is complete: D-13 stays C,
   N-CFG-3 stays NP. Adjudicate C12-05 / C14-02 on S2's evidence.
2. Forward Sergeant 1's CH-49/CH-51 branch/commit → re-measure
   paymaster size (§4.3); the CH-49 stipend is the only size-critical
   fix (probe: +5 B, §4.4).
3. Decide whether the P13-03 masking-bound re-measurement on shipped
   code (now the SOLE blocker for any D-13/N-CFG-3 promotion past
   C/NP — see §8.4) is scheduled as its own work item, and whether a
   restated row (D-13r, degraded form) is adopted. It is not part of
   8.5.15 S3 scope and was not attempted.
4. F-S1-1 (a)/(b) and R-23: NOT decided here (out of scope, per the
   task brief).

## 8. Fixed-code re-derivation (S2 branch `8515-s2`, commit `f608452`) — DONE 2026-12-08

Method: separate check worktree `~/workspace/pharos-gaspass-wt-s3-s2check`
at `f608452` (this worktree untouched; S2's worktree untouched).
S2's diff was read in full before running anything: leg (a)
`GasPassRegistry.updatePolicy` — the `maxSpendPerTx` leg of FG-7
loses the DRAFT exemption (zeroing over a nonzero deposit reverts
`CapRemovedWhileFunded`; other caps keep the exemption); leg (b)
`GasPassPaymasterLib.depositToEntryPoint` — a live-bound zero-cap
policy reverts `FundingGateRejected(id, "maxSpendPerTx-zero")`
unconditionally; leg (c) the same check in `rebaselinePrechecks`.
No `validate()` / `activatePolicy` check was added (zero-cap creation
+ activation stay legal per pinned CRIT-2/8.5.13 properties).

### 8.1 The promotion signal: sliver test FAILS on the fixed tree (exact revert)

`Phase8515Sergeant3Test` (my base-tree file, copied unchanged into
the check worktree) on `f608452`:

- `test_8515_D13_CH50_sliverReachableOnBase`: **FAIL —
  `CapRemovedWhileFunded(0xd0cb40c1b55ff58c304a2bbfb6ba3a3983ede1f87af5e4f4b0e632a3f4faee36)`**
  at the DRAFT update step (leg (a) closes the funded path).
  This is the exact failure the base draft predicted.
- `test_8515_D13_FG7_stillBlocksNonDraftZeroing`: PASS (unchanged).

S2's own tests, re-run independently on `f608452`: **8/8 PASS**
(7 in `Phase8515Sergeant2Test` + 1 real-EntryPoint end-to-end).
S2's fail-on-old claim re-run independently on base `a6f0741` (their
test file copied into this worktree as a temporary file, deleted
after): **4 pass / 4 fail** — the 4 positives pass on both trees,
the 4 fix tests fail on base with "next call did not revert as
expected" (3) and "CH-50: DRAFT cap-zeroing over live funds must
revert" (end-to-end). S2's 4/8 fail-on-old is confirmed.

### 8.2 The degraded bound: what S2 proved, and what they did not

S2's commit message says "P-FLOAT-1 re-verified". What the code +
tests actually establish is narrower, and S2's test-file header states
it carefully: the fix closes every transition into
bound + ACTIVE + FUNDED + zero-cap. The STATE
bound + ACTIVE + zero-cap is still reachable — via the zero-deposit
path (bind-nonzero DRAFT → zero the cap over a zero deposit → activate;
S2's own `test_8515_CH50_unfundedDraftZeroingThenLegacyFundReverts`
builds exactly this state, and `test_8515_CH50_draftCapZeroingOverZeroDepositStillAllowed`
pins that the zeroing stays legal). P-FLOAT-1 as literally defined in
`docs/D3_REDERIVATION_8_5_13.md` §9 P13-01 ("`maxSpendPerTx ≠ 0`",
a state invariant over bound policies) is therefore **still false**.

What replaces it is operational: a bound zero-cap policy can never
hold ledger backing (legs (b)/(c): `expectedDeposit()` stays 0), so
any op settling under one is bounded by what check 2b + check 10c
allow. My independent probe (`tests/regression/Phase8515Sergeant3Fixed.t.sol`,
3/3 PASS on `f608452` AND 3/3 PASS on base `a6f0741` — the e = 0
block is the pre-existing check 10c, not part of S2's fix)
confirms the e = 0 case:

- Zero-cap state + direct deposit δ/2 = 0.0005 ether: a small op
  (972,000 gas × 0.5 gwei = 0.000486 ether worst case, a faithful
  EntryPoint prefund) passes check 2b (SHORT_obs = −0.000986 ≥ −δ)
  but reverts `InsufficientAttributableFloat(0.000486 ether, 0)` at
  check 10c — the attributable-float cap (`E_p − R − H`, H =
  0.0406286 ether) is 0 when `E_p = 0`. No settle.
- Same with no direct deposit: same revert. The direct deposit is
  irrelevant to the block — only `E_p` matters.
- Control: the same op shape validates under a funded nonzero-cap
  policy (1 ether legacy-funded) — the revert is the float cap, not
  a malformed op.

So in the e = 0 case (no ledger residue), S2's operational claim
holds: no UserOp settles under a bound zero-cap policy.

### 8.3 Why the δ/2 degraded bound is not proven (the residue term)

The coordinator's forwarding states the degraded bound as
`X_rev ≤ H_halt + δ/2`. Its derivation, reconstructed independently
from the code:

- Check 2b (`_checkFundingLedger`, `GasPassPaymaster.sol:2136`):
  `−δ ≤ E_p − D_live − prefund ≤ H_halt`, δ = 0.001 ether.
- The tail op's charge C satisfies C ≤ prefund (EntryPoint charges
  at most the prefund) and C ≤ D_live at settlement (the deposit
  cannot be charged below zero; validation and settlement are atomic
  inside one `handleOps` call, so no deposit can land between check
  2b and postOp).
- Hence C ≤ min(D_live, E_p − D_live + δ). With E_p = e (residual
  ledger backing in the zero-cap state), max over D_live gives
  C ≤ (e + δ)/2. Only with e = 0 does this reduce to δ/2.

The residue e is the gap. e = E_p in the zero-cap state. Legs (b)/(c)
block NEW backing, but e can be left over from BEFORE the zeroing:
fund nonzero → settle/withdraw so D_live = 0 while a masked-drain
residue keeps E_p = e > 0 → zero the cap (leg (a) passes: deposit
is zero) → activate. Concretely, withdrawing 9.90 of a 10-ether
funding after a 0.06 masked drain leaves D_live = 0.04, E_p = 0.10;
settling 0.04 of ops leaves D_live = 0, E_p = 0.06 = H_halt — all
steps individually legal, each validation inside the halt bound.
Then check 10c admits worstCaseCost ≤ e − H, and the tail bound
becomes (e + δ)/2 ≈ 0.0305 ether for e = 0.06 — 61× the δ/2 claim.
Whether e can reach 0.06 on SHIPPED code is exactly P13-03: the
masking bound (gross ≤ 0.0603, net ≤ H) is carried from U-7 §7.3
test 9 on the R1 fixture and was never re-proven on shipped code.
The δ/2 bound therefore rests on an unproven premise (e ≈ 0), not
on a proof. It is a conjecture with a derived form, not a verified
bound.

### 8.4 Verdicts on the fixed code

**D-13: STAYS C.** The ledger row states the literal bound
`X_rev ≤ H_halt + maxSpendPerTx`. Its proof (L3-code: tail ≤
`maxSpendPerTx`) fails in the reachable zero-cap state, where the
tail is (e + δ)/2, not 0. The degraded form `X_rev ≤ H_halt + δ/2`
is a DIFFERENT statement, and it is unproven (residue term e,
§8.3). Promoting the row to P would assert either the literal
statement (whose proof fails) or the degraded statement (unproven).
Neither is promotable. What the fix DID prove (transition closure
+ the e = 0 operational block, §8.1–§8.2) is real and is recorded
here — it narrows the gap to exactly one open term (e), but a
narrowed gap is not a proof. (Correction: the e = 0 operational
block is pre-existing check 10c, verified on both trees — S2's fix
contributes the transition closure, not the block itself.)

**N-CFG-3: STAYS NP.** Its governing precondition P13-01, as
defined in the derivation doc (§9: "`maxSpendPerTx ≠ 0`", a state
invariant), remains false (§8.2: the state is still reachable).
A conditional on a false precondition cannot stand as C (Closer 13
judgment J-14-01). The degraded operational form would need to be
adopted as a RESTATED precondition (P13-01': tail charge ≤
(e + δ)/2) and proven — including the residue bound — before
N-CFG-3 can return even to C. No such restatement exists yet.

**What would promote them (for Closer 14):** (1) re-measure the
masking-bound interleave on shipped code (P13-03) to bound e in the
zero-cap state; (2) adopt the restated row D-13r
(`X_rev ≤ H_halt + (e + δ)/2`, or `H_halt + δ/2` if e is proven
negligible) with the §8.3 derivation as its proof, and restate
P13-01 in operational form; (3) re-run the §8.1–§8.2 evidence on
the merged tree. Until then D-13 stays C and N-CFG-3 stays NP.

### 8.5 Size watch on the S2 branch: VERIFIED

From `out/` artifacts in the check worktree (same build as the §8.1
runs): paymaster **24,557 B (0 B delta — S2's claim verified)**,
lib 20,846 B (+283 B), registry 20,062 B (+86 B). Paymaster margin
stays 19 B. S1 (CH-49/CH-51) still pending; the CH-49 stipend probe
(§4.4, +5 B) still stands as the prediction for that fix.
