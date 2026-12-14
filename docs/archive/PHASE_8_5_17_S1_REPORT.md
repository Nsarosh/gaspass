# Phase 8.5.17 — Sergeant 1 Report (Closer 15, Fresh Independent Adversarial Re-Audit)

**Auditor:** Sergeant 1 (Closer 15). **Scope:** items (a)–(g) of the task brief —
CH-49, CH-50, CH-51 validation, CH-51 postOp artifact claim, the 688,393
forge-direct window+burning-defender worst case, contract sizes / EIP-170
margin, the warming dependency, and the full suite.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in
the repo was modified by this auditor, except this report file itself (the
task's deliverable). No deployment, transactions, PHRS, Mainnet, private
keys, or paid services. Local only, $0.

**Audited commit:** `110c7b9ad1e5e45f88c64f124afb2682085aca17`
(Phase 8.5.16 Closer 14, verdict CONDITIONAL PASS), branch `master`, repo
`~/workspace/pharos-gaspass/`. Verified with `git rev-parse HEAD`.
Working tree was clean at audit start except one untracked file belonging
to a fellow sergeant (`tests/regression/Phase8517Sergeant2.t.sol`, 11
tests, not created or touched by this auditor).

**Tree-state check (own verification):** `git diff --name-only 9bc8e97 HEAD`
returns exactly 7 files, all audit reports
(`PHASE_8_5_16_*`). **Nothing in contracts, tests, SDK, scripts, or
`foundry.toml` changed between the Closer 14 audit (9bc8e97) and HEAD.**
This audit is therefore a re-confirmation on the same code, as briefed.

**Toolchain:** `forge 1.10.1` (`~/.foundry/bin`), solc 0.8.24, optimizer
on, runs 200, evm Cancun (per `foundry.toml`, which pins all three).

**Prior reports treated as CLAIMS, not proof.** `PHASE_8_5_16_S1_REPORT.md`,
`PHASE_8_5_15_FIX_REPORT.md`, and the 8.5.15/8.5.16 test files were read
only to learn what was claimed; every number below was re-measured with
my own harness (different parameters throughout) or reproduced on a
pristine old-code worktree.

## Verdicts at a glance

| Item | Verdict |
|---|---|
| (a) CH-49 stipend, burn bounded | **CLOSED — VERIFIED** (window unit, burn 150k vs 700k, delta 9) |
| (b) CH-50, 19/19 attack paths + 0.307-ether scenario | **CLOSED — VERIFIED** (19/19 re-run + 5 own variants + own real-EP 250-gwei control) |
| (c) CH-51 validation, window M2 284,416 / plain 278,846 | **CLOSED — VERIFIED** (180s/2 fixture; wording correction re-confirmed) |
| (c) CH-51 postOp artifact claim | **CLOSED — VERIFIED** (trace-level, cold + warm; 220k/50k raise rejected at exactly 691,027) |
| (d) 688,393 worst case + 650k floor | **CORRECTED + ADEQUATE UNDER CONDITIONS** — 649,123 is the worst case only among plain-shape pointer tests; the 650k floor is adequate, governed by the real-EP basis (see §(d)) |
| (e) Paymaster 24,562 B, 14 B margin; size test | **CLOSED (size) — VERIFIED**; size test adequate as a hard gate, no tripwire; does not block a PASS (see §(e)) |
| (f) Warming dependency | **STRUCTURAL + UNPINNED — ACCEPTABLE DOCUMENTED RESIDUAL**, does not block a PASS provided the re-run rule is recorded (see §(f)) |
| (g) Full suite | **840 passed / 0 failed / 2 skipped, 64 suites**; SDK vitest **142/142** |
| 700k floor | **NOT REQUIRED — VERIFIED** (third independent confirmation) |

No finding is re-opened by this audit. The thin numbers are the same thin
numbers as before (877 gas cold postOp headroom, 14 B size margin), plus
one refinement: the warming dependency is now pinned down to a single
load-bearing step (the full-struct `getPolicy` read in validation check
3–5), which sharpens — and narrows — the re-run rule.

---

## (a) CH-49 — CLOSED (VERIFIED)

### Code check (source, not the fix report)

`contracts/GasPassPaymaster.sol:3244`, inside `_boundStreamId`:

```solidity
try streamController.isStreamCancelled{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (bool cancelled) {
```

`VALIDATION_STREAM_CALL_GAS = 50_000` (`GasPassPaymaster.sol:534`).
The twin stipended call in the lib's `_streamWiringStatus`
(`GasPassPaymasterLib.sol:241`, same constant, same 50,000) is unchanged.
The stipend is present and correctly valued: the honest cost of the call
is ~26k gas as a view (per the lib's sizing note), so 50,000 leaves ~24k
of headroom for a cold or wrapper-forwarded controller while still
bounding any burn.

### Independent re-measurement (own harness, different parameters)

Harness: `tests/regression/Phase8517Sergeant1.t.sol` (temporary; durable
copy at `~/workspace/8517-backup/s1/Phase8517Sergeant1.t.sol`),
`test_8517_ch49_burnDelta_windowUnit`. Differences from both prior
audits: burn levels **150k vs 700k** (not 60k/200k, not 100k/500k), on
the **window** unit (not plain), window 180 s / maxTx 2.

Command:

```
forge test --match-contract "Phase8517Sergeant1Test" -vv
```

Result:

```
8517 CH49 M2 burn=150k: 388029
8517 CH49 M2 burn=700k: 388038
```

Delta **9 gas** for 550,000 gas of extra burn — the burn above the stipend
does not reach validation. (The residual 9 is frame noise; the test bound
is ≤ 5,000.)

**Why the level is 388,029, not ~284,416:** under burn, each of the two
stipended `isStreamCancelled` sites consumes its full 50,000 stipend
(the burn exhausts it and the `try/catch` continues), so the burning M2
is honestly ~100k above the clean window M2 (284,416) by construction,
plus ~3.6k of wrapper-forwarding overhead. The CH-49 claim is the
DELTA (bounded), not the absolute burning M2 — my first version of this
test wrongly asserted the burning M2 under 300k and failed on exactly
this arithmetic; the assertion was removed and the reasoning recorded in
the harness. The clean window M2 is asserted separately (§(b)).

### Old-behaviour reproduction (pristine old tree)

Method: `git worktree add /tmp/8517-old a6f0741`, copy my harness into
that worktree, run the three tests. Worktree removed afterwards; main
repo untouched.

```
forge test --match-test "test_8517_ch49_burnDelta_windowUnit|test_8517_window_validateM2|test_8517_plain_validateM2" -vv
```

Result on `a6f0741`:

```
8517 CH49 M2 burn=150k: 513570
8517 CH49 M2 burn=700k: 1063833
```

Delta **550,263** — essentially 1:1 pass-through of the 550k extra burn
(the unstipended `_boundStreamId` call). The test fails on old code and
passes on fixed code. Fail-on-old / pass-on-fixed is reproduced with my
own parameters, not merely asserted.

**Verdict (a): CLOSED.** Stipend present, correctly valued at 50,000,
delta 9 on a window unit at wider burn levels than either prior audit;
old delta 550,263 reproduced.

---

## (b) CH-50 — CLOSED (VERIFIED)

### Code check (source)

All three CH-50 gates verified present in current source:

| Leg | Location | Gate |
|---|---|---|
| (a) FG-7, DRAFT cap-zeroing | `GasPassRegistry.sol:1245`, `_requirePaymasterDepositZero` | `if (deposit != 0) revert CapRemovedWhileFunded(policyId)`; unreadable deposit fails closed with `PaymasterDepositReadFailed` |
| (b) legacy funding | `GasPassPaymasterLib.sol:630`, `depositToEntryPoint` path | `revert FundingGateRejected(boundPolicy, "maxSpendPerTx-zero")` |
| (c) rebaseline | `GasPassPaymasterLib.sol:794`, `rebaselinePrechecks` | same `FundingGateRejected(..., "maxSpendPerTx-zero")` |

The `_derive` reason string (`lib:1635`, `"maxSpendPerTx-zero"`) matches
the gate reverts. No gate is conditional on the defender being configured.

### Re-attack (three independent legs)

1. **Closer 14's 19-test harness re-run as-is** (copied from
   `~/workspace/8516-backup/s2/Phase8516Sergeant2CH50.t.sol` into
   `tests/regression/` temporarily, run, deleted afterwards):
   `Phase8516Sergeant2CH50Test`, **19/19 PASS** (17 attack paths + 2
   positive controls).
2. **8.5.15 S2 in-suite tests re-run:** `Phase8515Sergeant2Test` 7/7
   PASS + `Phase8515Sergeant2EntryPointTest` 1/1 PASS — the latter is
   the **exact 0.307-ether scenario** on the real EntryPoint
   (`test_8515_CH50_sliverEndToEndNowReverts`, 500 gwei, 0.01-ether cap,
   true charge 0.307068 ether on old code): DRAFT zeroing reverts, the
   control op reverts `MaxSpendPerTxExceeded(0.585 ether, 0.01 ether)`,
   nothing executes or moves.
3. **My own variants at new parameters** (5 ether funding, 0.02-ether
   cap — vs 10 ether / 0.01 ether before), all PASS:
   - pre-funded DRAFT zeroing reverts `CapRemovedWhileFunded`;
   - unfunded DRAFT zeroing then legacy fund of 5 ether reverts
     `FundingGateRejected("maxSpendPerTx-zero")`, no deposit lands;
   - rebaseline under zero-cap with a 0.001-ether direct deposit
     reverts the same gate, no ledger backing adopted;
   - zero-cap + 0.0005-ether direct deposit + op at 0.3 gwei
     (worstCase 0.000351 ether) blocked at check 10c
     (`InsufficientAttributableFloat(351000000000000, 0)`);
   - positive control: legit DRAFT fund / activate / validate / settle
     still works at 5 ether / 0.02 cap / 0.5 gwei.
4. **My own real-EntryPoint control at new parameters**
   (`Phase8517Sergeant1CH50RealEPTest`, cap 0.02 ether, op at 250 gwei,
   worstCase 1,170,000 × 250 gwei = **0.2925 ether**, 14.6× the cap):
   DRAFT zeroing reverts, direct validation reverts
   `MaxSpendPerTxExceeded(0.2925 ether, 0.02 ether)`, `handleOps`
   reverts, `target.value() == 0`, deposit untouched at 10 ether,
   `settledSpent == 0`. PASS.

**Harness-bug note (transparency):** my first version of variant (4)
used a 0.002-ether direct deposit, which tripped check 2b first
(`UnaccountedSurplus(-0.002 ether, 0.001 ether)`) instead of check 10c
— the deposit exceeded the 0.001-ether funding delta. That is the
system working as designed (an earlier gate firing), not a code bug;
the deposit was corrected to 0.0005 ether so check 10c is the gate
under test. The check-2b behaviour itself is a block either way.

**Verdict (b): CLOSED.** All 19 prior attack paths re-verified, the exact
0.307-ether scenario re-verified on the real EntryPoint, and five new
parameterisations (plus a new real-EP control) all behave as designed.


---

## (c) CH-51 validation — CLOSED (VERIFIED, wording correction re-confirmed)

### Code check (source + storage layout)

`git diff a6f0741 9bc8e97 -- contracts/GasPassRegistry.sol` (re-read for
this audit) confirms all six getters changed from a full-struct copy to
direct field reads. Re-read in current source:

| Getter | Policy slots read | Other slots read |
|---|---|---|
| `getRemainingQuota` | `perUserCap` (1) | `_userSpent` (1) |
| `getRemainingBudget` | `sponsorBudget` (1) | `_policySpent` (1) |
| `getRemainingDailySpend` | `dailySpendLimit` (1) | `_dailySpent` (1) |
| `getRemainingDailyTx` | `dailyTxLimit` (1) | `_dailyTxCount` (1) |
| `getRemainingWindowTx` | `maxTxPerWindow` **+ `windowSeconds` (2)** | `_currentWindowEpoch`, `_windowTxCount` (2) |
| `getWindowTxCount` | `windowSeconds` (1) | `_currentWindowEpoch`, `_windowTxCount` (2) |

**Wording correction (re-confirmed, still stands):** the claim "six
single-slot reads" is imprecise. Five getters read one policy slot;
`getRemainingWindowTx` reads **two** (`maxTxPerWindow` and
`windowSeconds`) — its own comment says so ("reads ONLY the two cap
slots"). No behavioural impact; the phrasing should still not be
repeated as stated.

Behaviour preservation: each getter's early-return semantics are
unchanged (missing policy reads cap `== 0` → unlimited / 0, exactly as
the old struct copy read). No struct-layout or ABI change.

### Independent re-measurement (own fixture, different parameters)

Harness `test_8517_window_validateM2` / `test_8517_plain_validateM2`:
window **180 s / maxTx 2** (not 60 s / 5, not 120 s / 3), warp +200
(not +70 / +130), warp +15 in the worst-case context (not +10), stream
rate 5e11 wei/s (not 1e12), same worst-case op shape (entitlement +
stream split + reservation + 2-call batch).

```
forge test --match-contract "Phase8517Sergeant1Test" -vv
```

| Shape | M2 (mine) | M2 (prior claims) | Floor | Headroom |
|---|---|---|---|---|
| Window first-op | **284,416** | 284,416 | 300,000 | **15,584 (5.19%)** |
| Plain worst-case | **278,846** | 278,846 | 300,000 | 21,154 (7.05%) |

Both reproduce **exactly** on a third, differently-parameterised
fixture — the window M2 is a deterministic function of the code path,
not of the window parameters. The 8.5.15 S1 tests were also re-run
directly and reproduce identically (window 284,416; plain 278,846).

Old numbers reproduced on the `a6f0741` worktree (same command as §(a)):

| Shape | M2 on `a6f0741` | Claimed old |
|---|---|---|
| Window first-op | **304,564** | 304,564 |
| Plain worst-case | **294,973** | 294,973 |

The window test fails on old code (`304564 >= 300000`) and passes on
fixed code. The validation saving is **20,148 gas** on the window shape
and 16,127 on the plain shape.

**Verdict (c-validation): CLOSED.** Six getters slimmed (five read one
policy slot, one reads two); window M2 284,416 and plain M2 278,846
reproduced exactly on an independent fixture; old numbers reproduced
exactly; 5.19% headroom on the window shape.

---

## (c) CH-51 postOp artifact claim — CLOSED (VERIFIED, trace-level)

### 1. The forge-direct failure is real *as a measurement*

My harness, `test_8517_forgeDirect_windowPostOpHonest` (window 180 s / 2,
forge-direct `postOp` as a separate top-level call after a separate
validation staticcall, actual 0.06 ether — vs 0.05 ether before):

```
8517 forge-direct window postOp honest: 671024
8517 forge-direct window userTxCount after postOp: 0
8517 forge-direct window userSpent after postOp: 0
```

PostOp costs **671,024** (> 650k floor) and **both records are lost**.
(The 24-gas difference vs Closer 14's 671,048 is the 0.06-ether actual
amount; the shape is identical.)

Forge-direct trace (`forge test --match-test
test_8517_forgeDirect_windowPostOpHonest -vvvv`, saved at
`/tmp/8517-trace-cold.txt`):

```
[196000] GasPassRegistry::recordSpend(...)
    └─ ← [OutOfGas] EvmError: OutOfGas
    ├─ emit SpendRecordFailed(...)
[30000]  GasPassRegistry::recordStreamDailySpend(...)
    └─ ← [OutOfGas] EvmError: OutOfGas
    ├─ emit StreamDailySpendRecordFailed(...)
[53979]  SelfDefendingController::recordSpend(...)   (fits its 60,000 stipend)
```

`recordSpend` consumes the **entire 196,000 stipend** and
`recordStreamDailySpend` the **entire 30,000 stipend** — the OOG
signature, confirmed directly in the trace, with the failure events
emitted. **New trace detail (not in the Closer 14 report):** the
defender's `recordAttempt` also fails in the cold case — its nested
`registry.getPolicy()` (full struct copy) OOGs at 41,090 gas inside
the 47,000 stipend (`[46384] ... recordAttempt` → nested `getPolicy`
`← [OutOfGas]` → `DefenderReportFailed("recordAttempt")`). The cold
case therefore fails in **three** places, all for the same cold-access
reason (a full-struct read that costs ~41k cold). This is best-effort
feed loss, not money loss, and it is consistent with the artifact
explanation.

### 2. In production (`handleOps`, one shared transaction) both records fit

Real-EntryPoint trace (my W1'' test, `forge test --match-test
test_8517_realEP_windowFirstOp_combined300k650k -vvvv`, etched canonical
EntryPoint v0.7.0, codehash pinned
`0x8db5ff69…582fc58`, saved at `/tmp/8517-trace-warm.txt`):

```
[160077] GasPassRegistry::recordSpend(...)          (stipend 196,000 → margin 35,923)
[7899]   GasPassRegistry::recordStreamDailySpend(...) (stipend 30,000 → margin 22,101)
[53979]  SelfDefendingController::recordSpend(...)   (stipend 60,000 → margin 6,021)
```

Same calls, same window first-op state — but inside `handleOps` they
cost **52,000+ gas less** for `recordSpend` (196,000-OOG cold vs
160,077 warm) and **~19,900 less** for `recordStreamDailySpend`.
The numbers are **identical** to Closer 14's warm trace (160,077 /
7,899 / 53,979) despite different window parameters and 3 gwei fees
(vs 2 gwei) — the warming effect is a property of the code, not of the
fixture. The difference is the cold-access cost: in `handleOps`,
validation has already read exactly the slots `recordSpend` writes, so
those slots are warm when postOp writes them. In the forge-direct
harness, validation and postOp are separate top-level calls with fresh
EIP-2929 access lists, so postOp pays cold access on every slot.
**That is the artifact, measured, not inferred — for the third time,
on a third fixture.**

### 3. Independent real-EP confirmation (own harness, own fixture)

`Phase8517Sergeant1RealEPTest` — window 180 s / maxTx 2, 3 gwei fees,
combined **300k validation + 650k postOp** declaration:

| Test | handleOps gas | Records |
|---|---|---|
| W1'' window first-op, combined 300k/650k | **901,078** | userTxCount 1, remainingWindowTx 1, userSpent > 0, dailySpent > 0 |
| W3'' window + burning defender (300k burn), succeeded | **924,207** | same, both records land |
| W4'' window + burning defender (300k burn), reverted | **973,560** | same, both records land, `DefenderReportFailed` ×3 |

All three handleOps gas figures are **identical** to Closer 14's W1'/W3/W4
(901,078 / 924,207 / 973,560) even though my defender burn is 300k
(vs 200k) — because the defender stipends cap the burn, the burn level
above the stipend is irrelevant to the measured gas. Both records land
in every case — `recordSpend` AND `recordStreamDailySpend` (asserted
via `getDailySpent`). W4'' proves the burn fired on the defender path
(three `DefenderReportFailed` events) while the money records still
landed. `failureRate == 0` in W4'' is the expected best-effort
degradation (the failure feed is reporting, not money accounting).

### 4. The 220k/50k stipend raise was tested and is correctly rejected

Method: `/tmp/8517-head` worktree at `9bc8e97`, only the two lib
constants changed (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196,000 →
220,000; `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` 30,000 →
50,000), CH-48 burning-registry test re-run. Worktree removed after.

```
[FAIL: burning-registry postOp must fit the 650k floor: 691027 >= 650000]
```

**691,027** — exactly as claimed, for the second time. The raise breaks
the proven CH-48 bound by 41,027. The rejection is verified, not just
reported.

**Verdict (c-postOp): CLOSED.** Artifact claim proven at trace level on
a third independent fixture; shipped stipends suffice in production,
including under a burning defender in both postOp modes; 220k/50k raise
correctly rejected at exactly 691,027.


---

## (d) The 688,393 worst case and the 650k floor — CORRECTED + ADEQUATE UNDER CONDITIONS

### Re-measured (my harness, forge-direct, opReverted mode)

| Shape | PostOp gas | Floor | Headroom |
|---|---|---|---|
| Honest worst-case (CH-48, plain) | **626,543** | 650,000 | 23,457 |
| Burning registry (CH-48, plain) | **647,172** | 650,000 | 2,828 |
| Burning defender (CH-48, plain) | **649,123** | 650,000 | **877** |
| Window first-op, honest (mine) | **671,024** | 650,000 | −21,024 (records lost) |
| Window first-op + burning defender (mine, 300k burn) | **688,393** | 650,000 | −38,393 (records lost) |

All three CH-48 numbers reproduce the fix report exactly (re-run, §7).
The two window numbers are forge-direct (cold access list).

**The 688,393 figure reproduces exactly** — with a 300k defender burn
(vs Closer 14's 200k), on a 180 s / 2 window (vs 120 s / 3), at 0.06
ether actual (vs 0.05). The figure is insensitive to all three
parameters because the defender stipends cap the burn: any burn above
the stipends costs the same. It is the true forge-direct worst case.

### Correction to the "worst case" reading

**649,123 is the worst case only among plain-shape pointer tests.**
The fix report does not claim it covers the window shape, but the
"PostOp (unchanged…)" table invites that reading, and Closer 14 already
flagged it. I confirm the correction on fresh measurements: the window
shape is worse forge-direct (671,024 honest; 688,393 with a burning
defender), and only the production (real-EP) evidence in §(c) bounds
it. The 649,123 / 877-gas figure must always be quoted with the
"plain-shape, forge-direct, cold" qualifier.

### Is the 650k floor adequate? — judgment

**Yes, under the conditions below. The governing measurement basis is
the real-EntryPoint `handleOps` measurement, not the forge-direct
measurement, and the reasons are structural, not conventional:**

1. **Production executes validation, execution, and postOp in one
   transaction with one EIP-2929 access list.** That is ERC-4337
   `handleOps` semantics, enforced by the EntryPoint, not a property
   of our code that could silently change. The forge-direct harness
   splits validation and postOp into separate top-level calls with
   fresh access lists — a shape that **cannot occur in production**.
   The forge-direct numbers (671,024 / 688,393) therefore measure a
   non-production shape, and failing against them is not a production
   failure.
2. **Production fits at 650k on every shape constructed in three
   independent audits**, including window first-op + burning defender
   in both postOp modes (W3''/W4'' here, W3/W4 in Closer 14, W1/W2 in
   8.5.15), with both money records landing. No production shape
   measured in any audit needs more than the 650k declaration.
3. **The production margin is not 877 gas.** The forge-direct→production
   gap on the heaviest shape is **≥ 38,393 gas** (688,393 forge-direct
   vs fitting inside the 650k declaration in W3''/W4'' with records
   landing). 877 gas is the margin of the cold, plain-shape,
   forge-direct measurement — a bound on a measurement, not the
   production cliff. Quoting 877 as "the margin" understates the
   production margin by at least 38,393 gas.
4. **The all-pointers-burning aggregate (~696,990) is unreachable in a
   single postOp.** Verified by code read (§(f) of the 700k analysis
   below): `settlePostOpLedgers` runs `debitStream` **first**, and a
   burning stream reverts `StreamDebitFailed` before any
   registry/defender/reservation reporting call runs. The stipend sum
   was re-verified arithmetically (565,500; see §(f)).

**Exact conditions under which the floor adequacy holds:**

- (C1) Validation runs in the same transaction before postOp (guaranteed
  by `handleOps`; if the paymaster were ever called outside `handleOps`
  with a cold access list, the forge-direct numbers would govern instead).
- (C2) Validation performs the full-struct `getPolicy` read in check
  3–5 (the load-bearing warming step — see §(f)). If that read is
  removed or narrowed, the forge-direct failure becomes a production
  failure and the floor must be re-derived.
- (C3) PostOp call order keeps `recordSpend` before
  `recordStreamDailySpend` (the latter's `_dailySpent` write is warmed
  by the former when daily limits are 0).
- (C4) The Foundry Cancun gas schedule approximates Pharos Atlantic's
  actual schedule (assumption A5, unverified since Phase 1). If Atlantic
  prices any step on the postOp path higher, the margins shrink; the
  877-gas cold figure would evaporate first, the ≥38,393 production
  gap second.
- (C5) No postOp-affecting change (stipend constants, registry slot
  layout, defender logic, stream leg order) without re-running the
  real-EP window tests (W1/W2/W1'/W3/W4 and their successors).

**Verdict (d): the 649,123 worst-case claim is CORRECTED to plain-shape
only; the 650k floor is ADEQUATE under conditions C1–C5.** The
forge-direct 688,393 does not change the floor adequacy because the
forge-direct basis does not govern the floor — but it does change what
may be claimed: 649,123 must never again be quoted as a global worst
case.

---

## (e) Contract sizes and the 14 B EIP-170 margin — CLOSED (size VERIFIED)

### Re-measurement

Two independent methods agree. Method 1: `forge build --sizes`
(the table tail confirms SelfDefendingController 10,893 B,
SponsorshipReservation 11,154 B, TrustRegistry 6,253 B). Method 2:
deployed-bytecode length from the build artifacts
(`out/<Contract>.sol/<Contract>.json`, `(len(hex)-2)/2`):

| Contract | Runtime size | EIP-170 limit | Margin |
|---|---|---|---|
| `GasPassPaymaster` | **24,562 B** | 24,576 B | **14 B** |
| `GasPassPaymasterLib` | 20,846 B | 24,576 B | 3,730 B |
| `GasPassRegistry` | **16,937 B** | 24,576 B | 7,639 B |
| `SelfDefendingController` | 10,893 B | 24,576 B | 13,683 B |
| `GasStreamController` | 5,694 B | 24,576 B | 18,882 B |
| `SponsorshipReservation` | 11,154 B | 24,576 B | 13,422 B |
| `GasPassNFT` | 7,716 B | 24,576 B | 16,860 B |
| `TrustRegistry` | 6,253 B | 24,576 B | 18,323 B |

All match the fix report (paymaster 24,562 / registry 16,937 / lib
20,846). Unchanged since 9bc8e97, as expected (no code changes).

### Is the size test adequate, and does it block a PASS?

`tests/regression/Phase859SizeLimit.t.sol` (4 tests, green in the full
suite) asserts:

1. deployed paymaster `code.length ≤ 24,576` — the exact EIP-170
   quantity, measured on deployed runtime code, not the artifact
   estimate;
2. same for the library;
3. init/creation code ≤ EIP-3860 49,152 B;
4. linked-library codehash matches the artifact.

A grep over the file confirms **no warning band and no margin
assertion** — it is a cliff test, exactly as Closer 14 found. A change
adding 15 B passes review silently and only fails in CI (or at deploy
time if the suite is skipped). With 14 B of margin, there is no room
for a "warn at 24,500 B" band to be meaningful without blocking
ordinary work.

**Judgment — does this block a PASS? No, for two reasons:**

- The safety property that matters is *no over-limit paymaster can go
  live while the suite is green*, and that property holds: the gate is
  a hard `assertLe` on the exact deployed quantity, in the suite.
- The failure mode of the gap is a **loud failure, not a silent
  unsafe deployment**: a +15 B change turns the suite red, and even if
  the suite were skipped, EIP-170 is consensus-enforced — a
  >24,576-byte runtime cannot be deployed on any EIP-170 chain, so
  the outcome would be a failed deployment, not a live oversized
  contract. The cost of the gap is a late discovery, not a security
  hole.

Recommendation (not a change — read-only audit): add a
margin-reporting assertion or a comment-pinned budget (e.g. fail if the
paymaster exceeds 24,570 B, a 6 B tripwire) so the next addition is a
deliberate decision, and re-measure size on any solc or optimizer
change before merging it. `foundry.toml` pins `solc = "0.8.24"` and
`optimizer_runs = 200`, so drift requires a config change — but a
future solc upgrade can move code size by far more than 14 B in either
direction (the report's own data point stands: optimizer 200 → 1000
gives 26,909 B, over the limit).

**Verdict (e): CLOSED on the size (24,562 B, 14 B margin).** Size test:
**ADEQUATE as a gate, INADEQUATE as early warning — not blocking.**

---

## (f) The warming dependency — STRUCTURAL + UNPINNED, ACCEPTABLE RESIDUAL

### The structural map (verified by code read + traces)

`recordSpend` writes these registry slots; validation warms them as
follows (all verified against `contracts/GasPassPaymaster.sol`,
`contracts/GasPassPaymasterLib.sol`, `contracts/GasPassRegistry.sol`,
and the cold/warm traces):

| Slot written by `recordSpend` | Warmed by validation? | Condition |
|---|---|---|
| Policy struct fields (`_policies[policyId]`, all ~17 slots + 2 arrays) | **YES — full-struct `getPolicy` in check 3–5** (`GasPassPaymaster.sol:2603-2612`, gas-capped 100k) | Unconditional on the validation path |
| `_userSpent` | `getRemainingQuota` (lib:1871) | Only if `perUserCap != 0` (getter early-returns otherwise) |
| `_policySpent` | `getRemainingBudget` (lib:1216/1819) | Only if `sponsorBudget != 0` |
| `_dailySpent[day]` | `getRemainingDailySpend` (lib:1304) | Only if `dailySpendLimit != 0`; **otherwise warmed by `recordSpend` itself running before `recordStreamDailySpend` in postOp** |
| `_dailyTxCount[day]` | `getRemainingDailyTx` (lib:1334) | Only if `dailyTxLimit != 0` |
| `_userTxCount` | `getUserTxCount` (lib:1333; defender `checkRateLimit`, `SelfDefendingController.sol:345`) | Only if `txCountCap != 0` |
| `_windowTxCount` + `_currentWindowEpoch` | `getRemainingWindowTx` (lib:1335); defender `getWindowTxCount` (`SelfDefendingController.sol:352`) | Only if `maxTxPerWindow != 0` / window configured |
| `_totalSpent` (registry global) | **NO** — never read on the validation path | Cold write in postOp |

### The refinement this audit adds

The warming dependency is **partial, not total** — and the earlier
phrasing "validation warms exactly the slots postOp writes" is
overstated in both directions:

1. **Some slots are never warmed by validation** (`_totalSpent`
   always; `_userTxCount` when `txCountCap == 0`;
   `_dailySpent`/`_dailyTxCount` when the daily limits are 0). Their
   cold-write costs are **already inside** the measured warm
   `recordSpend` figure of 160,077 (a cold zero→nonzero SSTORE is
   22,100 vs 20,000 warm — the delta is only the 2,100 cold-access
   cost per slot). The floor verdict therefore does not depend on
   those slots being warm.
2. **The load-bearing warming step is singular:** the full-struct
   `getPolicy` read in validation check 3–5. A cold full-struct read
   costs ~41,090 gas (measured directly: the nested `getPolicy` OOG
   inside cold `recordAttempt`, §(c)); warm it costs ~2–3k. If that
   read were removed or narrowed (e.g. a "cheaper validation" refactor
   replacing it with single-field reads), `recordSpend` would cost
   roughly 160,077 + ~38,000 ≈ 198,000 — **over the 196,000 stipend**
   — and the forge-direct failure would become a production failure.
   The individual getters' warming, by contrast, is worth only
   ~2,100 gas per slot; losing all of it at once (~4,200–6,300 for a
   zero-cap policy) stays inside the 35,923 margin of the 196k
   stipend. **The `getPolicy` read is the cliff; the getters are
   not.**

### What exact validation-path change requires re-running the real-EP window tests?

Any of these, with no exceptions:

- removing, narrowing, or gas-capping-down the full-struct `getPolicy`
  read in check 3–5 (or in `_derive`, lib:1624, which warms the same
  slots on funding paths);
- changing the postOp call order (`recordSpend` must run before
  `recordStreamDailySpend`; the latter relies on the former to warm
  `_dailySpent` when daily limits are 0);
- changing any postOp stipend constant, the registry slot layout, the
  defender logic, or the stream-leg order in `settlePostOpLedgers`;
- any change to the validation gas caps (`VALIDATION_REGISTRY_CALL_GAS`
  = 100,000) that could make a warming read fail closed.

No test pins "validation warms `recordSpend`'s slots" as an invariant —
the real-EP window tests (W1/W2/W1'/W3/W4 and their successors) are the
pin, indirectly. That is the unpinned part, and it is unchanged from
Closer 14.

**Judgment — does it block a PASS? No.** The dependency is structural
(it follows from ERC-4337 single-transaction semantics plus one
identified code step), the load-bearing step is now precisely
identified rather than vaguely gestured at, the blast radius of losing
the non-load-bearing warming is quantified (~2.1k/slot, inside margin),
and the re-run rule is exact. What would block a PASS is a validation
refactor that touches the `getPolicy` read without re-running the
real-EP window tests — a process rule, not a code defect.

**Verdict (f): structural and unpinned, but an ACCEPTABLE DOCUMENTED
RESIDUAL — not blocking,** provided the re-run rule above is recorded
and followed.

---

## 700k floor — NOT REQUIRED (VERIFIED, third confirmation)

Three independent legs, all measured in this audit:

1. **The window failure was never a floor problem.** The forge-direct
   window postOp fails at 671,024 because `recordSpend` OOGs at its
   196k stipend on a cold access list — not because 650k is too small
   a postOp budget. In production the same calls cost 160,077 /
   7,899 and fit inside 650k declared (W1'', W3'', W4'', §(c)).
   Raising the floor would not fix the cold-access structure; warming
   does.
2. **Production fits at 650k on every shape constructed in three
   audits**, including window first-op + burning defender in both
   postOp modes, with both records landing. No production shape
   measured needs more than 650k.
3. **The one thing 700k would buy is already unreachable.** The
   all-pointers-burning aggregate (~696,990 < 700,000, margin 3,010)
   is the only arithmetic that favours 700k — but it cannot complete
   in a single postOp because the stream leg is fail-closed and runs
   first: `settlePostOpLedgers` calls `debitStream` first
   (`GasPassPaymasterLib.sol:971`), and a burning stream reverts
   `StreamDebitFailed` (lib:912) before any registry/defender/
   reservation reporting call runs. The stipend sum was re-verified
   arithmetically (28+6+48+196+30+3.5+85+60+47+35+3+6+18 = 565.5k;
   base ~131,490 + 565,500 = ~696,990), and the fail-closed stream
   leg is covered by the in-suite test
   `test_8513_CH48_burningStreamRevertsBounded` (passed in the
   40-test re-run). A 700k floor would buy 3,010 gas of cover for a
   case that cannot occur, at the cost of every op declaring and
   prefunding against 50k more postOp gas.

**Verdict: NOT REQUIRED.** Floor stays 650k.

---

## Remaining risks in scope

1. **Forge-direct window postOp still fails (671,024 honest; 688,393
   with burning defender) and no forge-direct postOp assertion for
   the window shape is in the suite.** Deliberate (the real-EP tests
   are the production coverage), but it means the suite's postOp
   coverage for the window shape rests entirely on the real-EP tests.
   If those tests are ever dropped or weakened, the regression has no
   backstop.
2. **The warming dependency is structural, not pinned** (§(f)). The
   load-bearing step is now identified (full-struct `getPolicy` in
   check 3–5); the re-run rule is exact.
3. **877 gas postOp headroom (plain burning-defender, cold) and 14 B
   size margin are both critically thin.** Either can be consumed by
   one ordinary future change. Both must be re-measured on any change
   touching postOp or the paymaster. (The production postOp margin is
   larger — ≥38,393 on the heaviest shape — but the cold 877 is the
   number that binds the forge-direct suite.)
4. **All gas floors are measured on Foundry's Cancun schedule.**
   Pharos Atlantic's actual gas pricing is unverified (A5). A
   differently-priced opcode on the postOp path could erase the 877
   gas margin first and the production gap second. Pre-existing,
   out of 8.5.15 scope, but it qualifies every postOp verdict in
   this report.
5. **Failure-feed loss under a burning defender is silent by design.**
   W4'' shows `failureRate == 0` while money records land and three
   `DefenderReportFailed` events fire. Any monitoring that reads the
   defender feed as "no failures" will misread a burning-defender op.
   Monitor the events.
6. **Wording:** "six single-slot reads" overstates the getter
   slimming (`getRemainingWindowTx` reads two policy slots). No
   behavioural impact. Re-confirmed in this audit.
7. **Cold-case `recordAttempt` failure (new detail):** in the cold
   forge-direct case the defender's attempt feed also fails (nested
   `getPolicy` OOG at 41,090 inside the 47,000 stipend). Best-effort
   feed loss only; in production the same call is warm. Worth one
   line in the warming map, not a finding.

**Out of scope for this sergeant (not re-adjudicated):** B2-9r clean
re-enumeration count (Closer 14: 1 of 2 — this audit ran no Gate D
re-enumeration), D-13 / N-CFG-3 promotion, R-23. No claim is made here
about any of them.

## Test results (this audit)

- Own harness, **14 tests, all PASS** (`Phase8517Sergeant1Test` 10/10,
  `Phase8517Sergeant1RealEPTest` 3/3,
  `Phase8517Sergeant1CH50RealEPTest` 1/1):
  `forge test --match-contract "Phase8517Sergeant1Test|Phase8517Sergeant1RealEPTest|Phase8517Sergeant1CH50RealEPTest" -vv`
  - CH-49 window unit, burn 150k vs 700k: 388,029 vs 388,038 (delta 9)
  - Window M2 (180 s / 2): 284,416; plain M2: 278,846
  - Forge-direct window postOp honest: 671,024, records lost
  - Forge-direct window + burning defender (300k burn): 688,393, records lost
  - Real-EP W1'' (300k/650k, 3 gwei): handleOps 901,078, records land, both ledgers
  - Real-EP W3'' (window + burning defender, succeeded): handleOps 924,207, records land
  - Real-EP W4'' (window + burning defender, reverted): handleOps 973,560, records land, `DefenderReportFailed` ×3
  - CH-50 own variants (5 ether / 0.02 cap): all 5 PASS, including real-EP 250-gwei control (0.2925 ether)
- Closer 14 CH-50 harness re-run as-is, **19/19 PASS**
  (`Phase8516Sergeant2CH50Test`, file copied in temporarily, deleted after).
- 8.5.15 S1 tests re-run, 5/5 PASS (CH-49 delta; window 284,416;
  plain 278,846; W1/W2 pass). 8.5.15 S2 tests re-run, 8/8 PASS
  (including the exact 0.307-ether real-EP scenario).
- CH-48 postOp tests re-run, 8/8 PASS (honest 626,543; burning
  registry 647,172; burning defender 649,123).
- Old-code worktree (`a6f0741`): CH-49 delta 550,263 (513,570 →
  1,063,833, fails); window M2 304,564 (fails); plain M2 294,973 —
  all exactly as claimed; CH-49 and window tests fail there as predicted.
- Stipend-raise worktree (`9bc8e97`, 220k/50k): burning-registry
  postOp **691,027** — exactly as claimed; correctly rejected.
- Full suite on the audited tree: **840 passed / 0 failed / 2 skipped,
  64 suites** (`forge test`, 289.20 s). Reconciliation: the 8.5.15
  claim is 816/0/2 over 59 suites. On the pristine tree (excluding
  sergeant files) I count 814 test functions + 2 skipped = 816, which
  reconciles the baseline. The run adds my 14 tests and the
  concurrently-present untracked fellow-sergeant file
  `tests/regression/Phase8517Sergeant2.t.sol` (11 tests): 814 + 14 +
  11 = 839 test functions; the suite's 842 total executions exceed
  that by 3, a listing-count artifact (14 invariant functions exist
  in the tree and `forge test --list` shows 855 entries) that I could
  not pin to a single test by counting alone. It does not affect the
  verdict: **zero failures** is unambiguous, and every sergeant-file
  test is accounted for by name in this report.
- SDK vitest re-run: **142 passed / 142, 11 files** (`cd sdk &&
  npx vitest run`, 12.86 s).
- `forge build --sizes` + artifact bytecode lengths: paymaster
  24,562 B (14 B margin); lib 20,846 B; registry 16,937 B.

### Commands run (exact)

```
git rev-parse HEAD  # 110c7b9ad1e5e45f88c64f124afb2682085aca17
git diff --name-only 9bc8e97 HEAD  # 7 files, all PHASE_8_5_16_* reports
forge test --match-contract "Phase8517Sergeant1Test|Phase8517Sergeant1RealEPTest|Phase8517Sergeant1CH50RealEPTest" -vv
forge test --match-contract "Phase8516Sergeant2CH50Test|Phase8515Sergeant1CH49CH51Test|Phase8515Sergeant1RealEPTest|Phase8515Sergeant2Test|Phase8515Sergeant2EntryPointTest|Phase8513Sergeant1CH48Test"
forge test --match-test "test_8513_CH48_honestPostOpUnchanged|test_8513_CH48_burningRegistryBounded|test_8513_CH48_burningDefenderBounded" -vv
forge test --match-test "test_8517_forgeDirect_windowPostOpHonest" -vvvv   # cold trace, /tmp/8517-trace-cold.txt
forge test --match-test "test_8517_realEP_windowFirstOp_combined300k650k" -vvvv  # warm trace, /tmp/8517-trace-warm.txt
forge build --sizes
forge test   # full suite, 289.20 s
cd sdk && npx vitest run
git worktree add /tmp/8517-old a6f0741  # + my harness; 3 tests; removed after
git worktree add /tmp/8517-head 9bc8e97  # + 220k/50k constants; CH-48 burning-registry; removed after
```

## Harness

Durable copy: `~/workspace/8517-backup/s1/Phase8517Sergeant1.t.sol`
(14 tests; temporarily placed in `tests/regression/` for execution,
then deleted — `git status --short` shows no leftover of mine after
cleanup, only this report file and the pre-existing untracked fellow
sergeant's file). The two scratch worktrees (`/tmp/8517-old` at
`a6f0741`, `/tmp/8517-head` at `9bc8e97` with 220k/50k constants) were
removed with `git worktree remove --force` after their runs.

## Overall

Within the assigned scope (a)–(g), the 8.5.15 fix claims and the Closer
14 re-confirmations survive a third independent re-measurement with
different parameters throughout: every headline number reproduced
exactly on the fixed tree and on the old tree, the postOp artifact
claim is proven at trace level in both directions (cold OOG signatures
plus warm fits), the 688,393 forge-direct worst case is confirmed and
correctly scoped (it does not govern the floor), and the 700k floor is
not required. CH-49, CH-50, and CH-51 stay closed on the evidence in
this report. The two numbers that deserve continued attention are the
ones that were thin before and are still thin now — 877 gas of cold
postOp headroom and 14 bytes of EIP-170 margin — plus the unpinned
warming dependency, now narrowed to its single load-bearing step (the
full-struct `getPolicy` read in validation check 3–5), and the
unverified Pharos gas schedule. None of those re-opens any finding in
this scope.
