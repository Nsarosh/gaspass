# Phase 8.5.16 — Sergeant 1 Report (Closer 14, Fresh Independent Adversarial Re-Audit)

**Auditor:** Sergeant 1 (Closer 14). **Scope:** items (a)–(f) of the task brief —
CH-49, CH-51 validation, CH-51 postOp artifact claim, postOp floors vs
adversarial pointers, the 14 B EIP-170 margin, and the 700k floor question.
**Mode:** READ-ONLY audit. No contract, test, SDK, script, or document in
the repo was modified by this auditor, except this report file itself (the
task's deliverable). No deployment, transactions, PHRS, Mainnet, private
keys, or paid services. Local only, $0.

**Audited commit:** `9bc8e975d5de0019f3cb8b3e0ff67594073ae61b`
(Phase 8.5.15 fix phase). Verified with `git rev-parse HEAD`.
Working tree was clean at audit start (`git status --short` empty).
Toolchain: `forge 1.10.1` (`~/.foundry/bin`, `export
PATH="$HOME/.foundry/bin:$PATH"`), solc 0.8.24, optimizer on, runs 200,
evm Cancun (per `foundry.toml`).

**Note on tree state during the run:** two untracked files belonging to a
fellow sergeant appeared in the repo during this audit
(`PHASE_8_5_16_S3_REPORT.md`,
`tests/regression/Phase8516Sergeant2CH50.t.sol`, and later
`tests/regression/Phase8516Sergeant2Masking.t.sol`). They were not created
or touched by this auditor. The full-suite count in §7 is reconciled
against them explicitly. My own harness was deleted from the repo after
its runs; its durable copy is at
`~/workspace/8516-backup/s1/Phase8516Sergeant1.t.sol`.

**Prior reports treated as CLAIMS, not proof.** `PHASE_8_5_15_FIX_REPORT.md`
and the 8.5.15 S1 test file were read only to learn what was claimed;
every number below was re-measured with my own harness (different
parameters throughout) or reproduced on a pristine old-code worktree.

## Verdicts at a glance

| Item | Claim | Verdict |
|---|---|---|
| (a) CH-49 stipend, burn delta ~9 (vs 140,123 old) | Fixed by `{gas: 50,000}` in `_boundStreamId` | **VERIFIED** |
| (b) CH-51 validation: window M2 284,416, plain 278,846, 5.2% headroom, 0.89% flag cleared | Fixed by six slimmed getters | **VERIFIED** (with a wording correction: one getter reads two policy slots, not one) |
| (c) CH-51 postOp: forge-direct 671k is a measurement artifact; shipped 196k/30k stipends suffice in production | Artifact, no code change | **VERIFIED** (trace-level proof; forge-direct failure does not matter for production — see the stated caveat) |
| (d) PostOp worst case burning-defender 649,123, 877 headroom | 877 gas is enough | **VERIFIED with reservations** — adequate as a cold-case bound given production warming evidence; not comfortable; depends on the unverified Pharos gas schedule |
| (e) Paymaster 24,562 B, 14 B margin; size test adequate | Size as claimed | **VERIFIED** (size); size test **ADEQUATE as a hard gate, INADEQUATE as early warning** |
| (f) 700k floor NOT required | No floor raise needed | **VERIFIED** |

---

## (a) CH-49 — VERIFIED

### Code check (source, not the fix report)

`contracts/GasPassPaymaster.sol:3244`, inside `_boundStreamId`:

```solidity
try streamController.isStreamCancelled{gas: VALIDATION_STREAM_CALL_GAS}(streamId) returns (bool cancelled) {
```

`VALIDATION_STREAM_CALL_GAS = 50_000` (`GasPassPaymaster.sol:534`).
The stipend is present and its value is correct: it matches the twin
stipended call in the lib's `_streamWiringStatus`
(`GasPassPaymasterLib.sol:1943`, same constant, same 50,000), and it
matches the honest cost of the call (the lib's own sizing note records
`isStreamCancelled` at 26,095 gas as a view — 50,000 leaves ~24k of
headroom for a cold, slow, or wrapper-forwarded controller while still
bounding any burn).

The pre-fix code was confirmed by direct read of the old tree
(`git show a6f0741:contracts/GasPassPaymaster.sol`, same function):
`try streamController.isStreamCancelled(streamId)` — **no stipend**.
The hole was real.

### Independent re-measurement (own harness, different parameters)

Harness: `tests/regression/Phase8516Sergeant1.t.sol` (temporary; durable
copy at `~/workspace/8516-backup/s1/Phase8516Sergeant1.t.sol`),
`test_8516_ch49_burnDelta_widerLevels`. Differences from the 8.5.15 S1
test: burn levels **100k vs 500k** (not 60k/200k), plain (non-window)
unit, same burn-wrapper pattern re-implemented independently.

Command:

```
forge test --match-contract "Phase8516Sergeant1Test" -vv
```

Result:

```
8516 CH49 M2 burn=100k: 382459
8516 CH49 M2 burn=500k: 382468
```

Delta **9 gas** for 400,000 gas of extra burn — the burn above the
stipend does not reach validation. (The residual 9 is frame noise: the
two measurements take different branches through the burn loop's
`gasleft()` checks. The test bound is ≤ 5,000; 9 is far inside it.)

### Old-behaviour reproduction (pristine old tree)

Method: `git worktree add /tmp/8516-old a6f0741`, copy the 8.5.15 S1
test file into that worktree (it does not exist at that commit), run the
three S1 tests there. Worktree removed afterwards; main repo untouched.

```
forge test --match-test "test_8515_ch49_burnBoundedByStipend|test_8515_window_validateM2UnderFloor|test_8515_plain_validateM2UnderFloor" -vv
```

Result on `a6f0741`:

```
8515 CH49 M2 burn=60k: 413986
8515 CH49 M2 burn=200k: 554109
```

Delta **140,123** — exactly as claimed. The test fails on old code
(`554109 > 418986`) and passes on fixed code. Fail-on-old /
pass-on-fixed is reproduced, not merely asserted.

**Verdict (a): VERIFIED.** Stipend present, correctly valued at 50,000,
delta 9 (wider burn range than the original test), old delta 140,123
reproduced exactly.

---

## (b) CH-51 validation — VERIFIED (with a wording correction)

### Code check (source + diff)

`git diff a6f0741 9bc8e97 -- contracts/GasPassRegistry.sol` confirms all
six getters changed from a full-struct copy
(`SponsorshipPolicy memory policy = _policies[policyId]`) to direct
field reads. Read in current source:

| Getter | Policy slots read | Other slots read |
|---|---|---|
| `getRemainingQuota` | `perUserCap` (1) | `_userSpent` (1) |
| `getRemainingBudget` | `sponsorBudget` (1) | `_policySpent` (1) |
| `getRemainingDailySpend` | `dailySpendLimit` (1) | `_dailySpent` (1) |
| `getRemainingDailyTx` | `dailyTxLimit` (1) | `_dailyTxCount` (1) |
| `getRemainingWindowTx` | `maxTxPerWindow` **+ `windowSeconds` (2)** | `_currentWindowEpoch`, `_windowTxCount` (2) |
| `getWindowTxCount` | `windowSeconds` (1) | `_currentWindowEpoch`, `_windowTxCount` (2) |

**Wording correction:** the claim "six single-slot reads" is imprecise.
Five getters read one policy slot; `getRemainingWindowTx` reads **two**
(`maxTxPerWindow` and `windowSeconds`). This is still a large saving
vs the full-struct copy (which read ~17 value slots plus the two
dynamic-array copies), and it has no behavioural impact — but the
"single-slot" phrasing should not be repeated as stated.

Single-slot-per-field was verified against the struct layout
(`contracts/SponsorshipPolicy.sol` field order + `forge inspect
GasPassRegistry storage-layout`: `_policies` is mapping slot 1; every
cap field is a full 32-byte `uint256` in its own slot — no packing
across the cap fields; the two `address` fields `sponsor`/`paymaster`
cannot pack into one slot at 40 bytes total).

Behaviour preservation: each getter's early-return semantics are
unchanged (missing policy reads cap `== 0` → unlimited / 0, exactly as
the old struct copy read). No struct-layout or ABI change.

All six getters are genuinely on the validation hot path (verified by
grep over `contracts/`): the lib calls `getRemainingBudget` (2 sites),
`getRemainingDailySpend`, `getRemainingDailyTx`,
`getRemainingWindowTx`, `getRemainingQuota` during validation, and the
defender's `checkRateLimit` calls `getWindowTxCount`
(`SelfDefendingController.sol:352`). The saving is therefore real
validation-path saving, not dead code.

### Independent re-measurement (own fixture, different parameters)

Harness `test_8516_window_validateM2` / `test_8516_plain_validateM2`:
window **120 s / maxTx 3** (not 60 s / 5), warp +130 (not +70), same
worst-case op shape (entitlement + stream split + reservation +
2-call batch).

```
forge test --match-contract "Phase8516Sergeant1Test" -vv
```

| Shape | M2 (mine) | M2 (8.5.15 claim) | Floor | Headroom |
|---|---|---|---|---|
| Window first-op | **284,416** | 284,416 | 300,000 | **15,584 (5.19%)** |
| Plain worst-case | **278,846** | 278,846 | 300,000 | 21,154 (7.05%) |

Both reproduce exactly, including on a differently-parameterised window
(the 120 s / 3 window gives the identical 284,416, as expected: the
window code path is the same). The 8.5.15 S1 tests were also re-run
directly and reproduce identically (window 284,416; plain 278,846).

Old numbers reproduced on the `a6f0741` worktree (same command as §(a)):

| Shape | M2 on `a6f0741` | Claimed old |
|---|---|---|
| Window first-op | **304,564** | 304,564 |
| Plain worst-case | **294,973** | 294,973 |

The window test fails on old code (`304564 >= 300000`) and passes on
fixed code. The validation saving is **20,148 gas** on the window shape
and 16,127 on the plain shape.

The "0.89% flag": the pre-fix CH-48-suite worst M2 of 297,329 carried
2,671 gas of headroom over the 300k floor (2,671 / 300,000 = 0.89% —
sub-1% headroom). I did not independently re-derive the 297,329 figure
itself (it is a pre-fix number from the 8.5.13 report, and the old tree
I measured gives 304,564 / 294,973 for the two shapes I ran). What I
did verify is the substance: post-fix headroom is 5.19% (window) and
7.05% (plain) — the sub-1% regime is genuinely gone.

**Verdict (b): VERIFIED.** Six getters slimmed (five read one policy
slot, one reads two — wording correction noted); window M2 284,416 and
plain M2 278,846 reproduced exactly on an independent fixture; old
numbers reproduced exactly; 5.19% headroom on the window shape; the
0.89% flag is genuinely cleared.

---

## (c) CH-51 postOp artifact claim — VERIFIED (trace-level proof)

This was the highest-stakes adjudication: is the forge-direct window
postOp failure (~671k, `SpendRecordFailed`) a measurement artifact, or
do the shipped 196k/30k stipends actually fail in production?

### 1. The forge-direct failure is real *as a measurement*

My harness, `test_8516_forgeDirect_windowPostOpHonest` (window 120 s /
3, forge-direct `postOp` as a separate top-level call after a separate
validation staticcall):

```
8516 forge-direct window postOp honest: 671048
8516 forge-direct window userTxCount after postOp: 0
8516 forge-direct window userSpent after postOp: 0
```

PostOp costs **671,048** (> 650k floor) and **both records are lost**
(`userTxCount 0`, `userSpent 0` — the `SpendRecordFailed` path). The
671k figure reproduces the claim (671k).

Forge-direct trace (`forge test --match-test
test_8516_forgeDirect_windowPostOpHonest -vvvv`):

```
[196000] GasPassRegistry::recordSpend(...)
[30000]  GasPassRegistry::recordStreamDailySpend(...)
[53979]  SelfDefendingController::recordSpend(...)
```

The bracket is gas *consumed* by the subcall. `recordSpend` consumes
the **entire 196,000 stipend** — the signature of an out-of-gas
revert inside the call. `recordStreamDailySpend` likewise consumes its
entire 30,000 stipend. So in the forge-direct (cold access list) shape,
*both* registry records OOG against their stipends. The 212,077 gross
figure quoted in the lib comment for `recordSpend` is consistent with
this (196,000 stipend + 16,077 shortfall); I confirmed the OOG
signature directly but did not independently re-derive the 212,077
gross number itself — it is not needed for the verdict, and I flag it
as not-re-derived rather than confirmed.

### 2. In production (`handleOps`, one shared transaction) both records fit

Real-EntryPoint trace (my W1' test, `forge test --match-test
test_8516_realEP_windowFirstOp_combined300k650k -vvvv`, etched
canonical EntryPoint v0.7.0, codehash pinned
`0x8db5ff69…582fc58`):

```
[160077] GasPassRegistry::recordSpend(...)          (stipend 196,000 → margin 35,923)
[7899]   GasPassRegistry::recordStreamDailySpend(...) (stipend 30,000 → margin 22,101)
[53979]  SelfDefendingController::recordSpend(...)   (stipend 60,000 → margin 6,021)
```

Same calls, same window first-op state — but inside `handleOps` they
cost **52,000 gas less** for `recordSpend` (212,077 → 160,077) and
**~19,900 less** for `recordStreamDailySpend`. The difference is the
cold-access cost: in `handleOps`, validation has already read
(`getRemainingQuota` / `getRemainingBudget` / `getRemainingDailySpend`
/ `getRemainingWindowTx` / `getWindowTxCount`) exactly the slots
`recordSpend` writes (`_userSpent`, `_policySpent`, `_dailySpent`,
`_windowTxCount`), so those slots are warm when postOp writes them.
In the forge-direct harness, validation and postOp are separate
top-level calls with fresh EIP-2929 access lists, so postOp pays cold
access on every slot. **That is the artifact, measured, not inferred.**

### 3. Independent real-EP confirmation (own harness, own fixture)

`Phase8516Sergeant1RealEPTest` — window 120 s / maxTx 3, 2 gwei fees
(not 1 gwei), combined **300k validation + 650k postOp** declaration
(the production floor pair, not the 400k-isolated W1):

```
test_8516_realEP_windowFirstOp_combined300k650k (W1'):
  handleOps gas: 901078
  userTxCount: 1, remainingWindowTx: 2, userSpent: 1892470000000000 (>0),
  dailySpent: 2032470000000000 (>0)
```

Both records land — `recordSpend` AND `recordStreamDailySpend`
(the second record is what the 8.5.15 coordinator probe added; my W1'
asserts it directly). The 8.5.15 W1/W2 tests were also re-run and pass
(W1 `userSpent: 936235000000000`).

### 4. New shapes 8.5.15 never ran: window + burning defender in production

**W3** — window first-op + burning defender (200k burn on
`recordSpend`/`recordAttempt`/`recordFailure`), opSucceeded, 300k/650k:

```
handleOps gas: 924207 (vs W1' 901078: +23,129)
userTxCount: 1, remainingWindowTx: 2, userSpent: 1910482000000000 (>0),
dailySpent: 2050482000000000 (>0)
```

The +23,129 delta matches the forge-direct burning-defender delta
(+22,580, see §(d)) — corroboration that the burn genuinely fired on
the defender path in production and was absorbed inside the 650k
declaration.

**W4** — same, but the target call reverts (opReverted mode, so postOp
also pays the `recordFailure` leg — the heaviest defender path).
Two harness bugs of my own were found and fixed while building this
test, and are recorded here for transparency: (i) my first version used
an un-allowlisted selector, which correctly failed validation with
`FailedOpWithRevert(0, "AA33 reverted", …)` — the paymaster's selector
allowlist working as designed; (ii) my first assertion expected the
defender failure feed to record under burn, which is wrong — see below.

```
handleOps gas: 973560
DefenderReportFailed count: 3
userTxCount: 1, userSpent: 1931976000000000 (>0),
dailySpent: 2071976000000000 (>0)
failureRate: 0
```

All three defender legs (`recordSpend`, `recordAttempt`,
`recordFailure`) hit the burn cap and emitted `DefenderReportFailed` —
proof the burn fired on the defender path — while the money records
still landed. `failureRate == 0` is the **expected** best-effort
degradation (the failure feed is best-effort reporting, not money
accounting; the CH-48 burning-defender test likewise deliberately does
not assert the feed). Monitoring must treat `DefenderReportFailed` as
the signal, not the feed.

### 5. The 220k/50k stipend raise was tested and is correctly rejected

Method: `/tmp/8516-head` worktree at `9bc8e97`, only the two lib
constants changed (`POSTOP_REGISTRY_RECORD_SPEND_CALL_GAS` 196,000 →
220,000; `POSTOP_REGISTRY_RECORD_STREAM_DAILY_CALL_GAS` 30,000 →
50,000), CH-48 burning-registry test re-run. Worktree removed after.

```
[FAIL: burning-registry postOp must fit the 650k floor: 691027 >= 650000]
```

**691,027** — exactly as claimed. The raise breaks the proven CH-48
bound by 41,027. The rejection is verified, not just reported.

### Decision: does the forge-direct failure matter for production safety?

**No — for production safety, with one stated caveat.**

The forge-direct failure is a genuine artifact of the harness's
access-list structure, proven by the paired traces (same calls:
196,000-OOG cold vs 160,077 warm). In production, ERC-4337 `handleOps`
executes validation, execution, and postOp in a single transaction
with a single EIP-2929 access list, so validation warms exactly the
slots postOp writes — and the real-EntryPoint evidence (W1', W3, W4,
all at the shipped 300k/650k floors, all with both records landing)
shows the shipped stipends suffice, including under a burning defender
in both postOp modes.

**Caveat (the honest residual):** the forge-direct failure still
matters as a *canary*. The 196k stipend has no margin for any
production shape in which validation does **not** warm `recordSpend`'s
slots. I verified the warming structurally (every mapping slot
`recordSpend` writes is read by a validation-path getter), but no test
pins "validation warms recordSpend's slots" as an invariant — the
real-EP window tests are the pin, indirectly. If a future
validation-path change stops reading one of those getters (e.g. a
"cheaper validation" refactor that drops a getter call), the warming
could silently disappear and the forge-direct failure would become a
production failure. Any future validation-path change must re-run the
real-EP window tests (W1/W2/W1'), not just the forge-direct suite.

**Verdict (c): VERIFIED.** Artifact claim proven at trace level;
shipped stipends suffice in production; 220k/50k raise correctly
rejected at exactly 691,027.

---

## (d) PostOp floors vs adversarial pointers — VERIFIED with reservations

### Re-measured (CH-48 suite, forge-direct, opReverted mode)

```
forge test --match-test "test_8513_CH48_burningDefenderBounded|test_8513_CH48_burningRegistryBounded|test_8513_CH48_honestPostOpUnchanged" -vv
```

| Shape | PostOp gas | Floor | Headroom |
|---|---|---|---|
| Honest worst-case | **626,543** | 650,000 | 23,457 |
| Burning registry | **647,172** | 650,000 | 2,828 |
| Burning defender | **649,123** | 650,000 | **877** |

All three reproduce the fix report's numbers exactly. (Note: the
burning tests' validation M2 reads 286,807 / 289,226 — inflated by the
forwarding-wrapper overhead, as the CH-48 test comments acknowledge;
the floor assertion in those tests is on postOp, not validation.)

### New worst case found by this audit (forge-direct)

My harness, `test_8516_forgeDirect_windowBurningDefenderPostOp`
(window first-op **+** burning defender, forge-direct):

```
8516 forge-direct window+BURNING-defender postOp: 688393
8516 window+burndef userTxCount after postOp: 0
8516 window+burndef userSpent after postOp: 0
```

**688,393** — 38,393 over the floor, records lost. This is the true
forge-direct worst case, worse than the 649,123 quoted as "worst case"
in the fix report (which is the *plain-shape* worst case). The fix
report does not claim 649,123 covers the window shape, but the
"PostOp (unchanged…)" table invites that reading — so I state it
plainly here: **649,123 is the worst case only among plain-shape
pointer tests; the window shape is worse forge-direct, and only the
production (real-EP) evidence in §(c) bounds it.**

### Is 877 gas of headroom enough? — judgment

**As a cold-measurement margin, yes — but it is not comfortable, and
it is not the production margin.**

For the 877 figure:

- The 649,123 measurement is forge-direct, i.e. **cold access list**.
  Production postOp is warmer by a demonstrated ≥ 38,393 gas (the
  forge-direct→production gap on the window+burning-defender shape:
  688,393 forge-direct vs fitting inside 650k declared in W3/W4 with
  records landing). The production margin on the heaviest shape I could
  construct is therefore large, not 877.
- The measurement is in opReverted mode (the most expensive defender
  path — it pays `recordFailure` too). opSucceeded mode is cheaper.
- First-op cold costs and SSTORE first-write costs are *included* in
  the forge-direct number (that is precisely why it is the cold case),
  not missing from it. There is no unmeasured cold cost hiding behind
  649,123 on the plain shape.

Against the 877 figure:

- 877 gas is **0.13%** of the floor. Any unmeasured overhead — a new
  SSTORE first-write from a future registry change, one extra cold
  slot read, a wrapper, a compiler codegen change — consumes it.
- The margin rests on the **unverified Pharos gas schedule**: every
  floor in this project is measured on Foundry's Cancun schedule.
  Pharos Atlantic's actual gas pricing for the opcodes on this path is
  unverified (the A5 assumption, flagged since Phase 1/2). If Atlantic
  prices any step on the postOp path even slightly higher, 877 gas
  evaporates. This is a pre-existing project-level risk, not an 8.5.15
  regression — but it directly bears on whether 877 is "enough", and
  the honest answer is that it is enough *on the measured schedule
  only*.
- The all-pointers-burning aggregate (base ~131,490 + stipends
  565,500 = ~696,990, per the lib comment) exceeds the floor. I
  verified the stipend sum arithmetically
  (28+6+48+196+30+3.5+85+60+47+35+3+6+18 = 565.5k) and I verified the
  structural reason it cannot complete: `settlePostOpLedgers` runs
  `debitStream` **first** (fail-closed — a burning stream reverts
  `StreamNotFound`/`StreamDebitFailed` before any registry/defender
  reporting call runs), so the aggregate is unreachable in a single
  postOp. The floor therefore binds against any *single* malicious
  pointer (the realistic CH-48 threat), not against all five at once.
  That is a sound design argument, but it is a design argument, not a
  measurement — and it means a burning stream fails the op outright
  (fail-closed, sponsor still charged for the included op's gas) rather
  than degrading gracefully.

**Judgment:** 877 gas is adequate as the stated cold-case bound, given
the production warming evidence in §(c) (W3/W4). It is not a margin I
would call comfortable, and it must be re-measured on any
postOp-affecting change. No floor raise follows from it (see §(f)).

**Verdict (d): VERIFIED with reservations** as stated above.

---

## (e) The 14 B EIP-170 margin — VERIFIED (size); size test adequate as a gate, not as early warning

### Re-measurement

```
forge build --sizes
```

| Contract | Runtime size | EIP-170 limit | Margin |
|---|---|---|---|
| `GasPassPaymaster` | **24,562 B** | 24,576 B | **14 B** |
| `GasPassPaymasterLib` | 20,846 B | 24,576 B | 3,730 B |
| `GasPassRegistry` | **16,937 B** | 24,576 B | 7,639 B |
| `SelfDefendingController` | 10,893 B | 24,576 B | 13,683 B |
| `GasStreamController` | 5,694 B | 24,576 B | 18,882 B |

All match the fix report (paymaster 24,562 / registry 16,937 / lib
20,846). The CH-49 stipend cost exactly +5 B (24,557 → 24,562),
consistent with the report.

### Realistic paths over the limit

- **Any paymaster addition > 14 B.** A single `require` with a
  reason string, a new custom error used on the hot path, or one more
  one-line stipend like CH-49's (+5 B) fits — but three such fixes
  would not. There is no dead public API left to cut (the fix report's
  claim was spot-checked: the paymaster's public functions are
  interface-required overrides or referenced in-repo; NatSpec and
  unused error declarations cost ~0 bytes).
- **Compiler / optimizer drift.** `foundry.toml` pins `solc = "0.8.24"`
  and `optimizer_runs = 200`, so drift requires a config change — but
  a future solc upgrade (e.g. for a security fix) can move code size by
  far more than 14 B in either direction. The report's own data point
  stands: optimizer 200 → 1000 gives 26,909 B (over the limit). The
  14 B margin is therefore one toolchain decision away from gone.
- **The DELEGATECALL fallback** (move a cold admin body to the lib,
  the 8.5.9 pattern) exists as an idea, but is **unmeasured** — no
  byte count is claimed for it, and I did not measure it (read-only
  audit; measuring it would require a code change).

### Is the size-regression test adequate?

`tests/regression/Phase859SizeLimit.t.sol` (`Phase859SizeLimitTest`,
4 tests, green in the full suite) asserts:

1. deployed paymaster `code.length ≤ 24,576` — the exact EIP-170
   quantity, measured on deployed runtime code, not the artifact
   estimate;
2. same for the library (it must itself be deployable);
3. init/creation code ≤ EIP-3860 49,152 B (paymaster incl. 7
   constructor args);
4. linked-library codehash matches the artifact.

That is **adequate as a hard gate**: any change that pushes the
paymaster over the limit goes red in the suite before deployment.
It is **inadequate as early warning**: it is a cliff test. A change
adding 15 B passes review silently and only fails in CI (or worse,
fails at deploy time if the suite is skipped). With 14 B of margin,
there is no room for a "warn at 24,500 B" band to be meaningful
without blocking ordinary work — but the absence of any margin
assertion means the next +15 B change will be discovered only by a
red suite, not by a reviewer noticing a shrinking number.

**Verdict (e): VERIFIED** on the size (24,562 B, 14 B margin).
Size test: **ADEQUATE as a gate, INADEQUATE as early warning.**
Recommendation (not a change — read-only audit): add a
margin-reporting assertion or a comment-pinned budget (e.g. fail if
paymaster exceeds 24,570 B, i.e. a 6 B tripwire) so the next addition
is a deliberate decision, and re-measure size on any solc or
optimizer change before merging it.

---

## (f) The 700k floor is genuinely NOT required — VERIFIED

Three independent legs, all measured in this audit:

1. **The window failure was never a floor problem.** The forge-direct
   window postOp fails at 671,048 because `recordSpend` OOGs at its
   196k stipend on a cold access list — not because 650k is too small
   a postOp budget. In production the same calls cost 160,077 /
   7,899 and fit inside 650k declared (W1', W3, W4, §(c)). Raising
   the floor would not fix the cold-access structure; warming does.
2. **Production fits at 650k on every shape I could construct**,
   including window first-op + burning defender in both postOp modes
   (W3 opSucceeded, W4 opReverted), with both records landing.
   No production shape measured in this audit needs more than 650k.
3. **The one thing 700k would buy is already unreachable.** The
   all-pointers-burning aggregate (~696,990 < 700,000, margin 3,010)
   is the only arithmetic that favours 700k — but it cannot complete
   in a single postOp because the stream leg is fail-closed and runs
   first (§(d)). A 700k floor would buy 3,010 gas of cover for a case
   that cannot occur, at the cost of every op declaring and prefunding
   against 50k more postOp gas.

**Verdict (f): VERIFIED.** The 700k floor is not required. Floor stays
650k.

---

## Remaining risks in scope

1. **Forge-direct window postOp still fails (671,048 honest; 688,393
   with burning defender) and no forge-direct postOp assertion for
   the window shape is in the suite.** Deliberate (the real-EP tests
   are the production coverage), but it means the suite's postOp
   coverage for the window shape rests entirely on the real-EP tests.
   If those tests are ever dropped or weakened, the regression has no
   backstop.
2. **The warming dependency is structural, not pinned.** If a future
   validation-path change stops reading one of the getters that warm
   `recordSpend`'s slots, the forge-direct failure becomes a
   production failure. Re-run the real-EP window tests on any
   validation-path change.
3. **877 gas postOp headroom (plain burning-defender, cold) and 14 B
   size margin are both critically thin.** Either can be consumed by
   one ordinary future change. Both must be re-measured on any change
   touching postOp or the paymaster.
4. **All gas floors are measured on Foundry's Cancun schedule.**
   Pharos Atlantic's actual gas pricing is unverified (A5). A
   differently-priced opcode on the postOp path could erase the 877
   gas margin. Pre-existing, out of 8.5.15 scope, but it qualifies
   every postOp verdict in this report.
5. **Failure-feed loss under a burning defender is silent by design.**
   W4 shows `failureRate == 0` while money records land and three
   `DefenderReportFailed` events fire. Any monitoring that reads the
   defender feed as "no failures" will misread a burning-defender op.
   Monitor the events.
6. **Wording:** "six single-slot reads" overstates the getter
   slimming (`getRemainingWindowTx` reads two policy slots). No
   behavioural impact.
7. **Not independently re-derived (flagged, not assumed):** the 212,077
   gross `recordSpend` figure from the lib comment (OOG signature
   confirmed; gross number not re-derived) and the pre-fix CH-48
   worst M2 of 297,329 (the 0.89% baseline; the old window/plain
   numbers bracketing it were reproduced exactly).

## Test results (this audit)

- Own harness, 8 tests, all PASS (`Phase8516Sergeant1Test` 5/5,
  `Phase8516Sergeant1RealEPTest` 3/3):
  `forge test --match-contract "Phase8516Sergeant1Test|Phase8516Sergeant1RealEPTest" -vv`
  - CH-49 wider burn levels: 382,459 vs 382,468 (delta 9)
  - Window M2 (120 s / 3): 284,416; plain M2: 278,846
  - Forge-direct window postOp honest: 671,048, records lost
  - Forge-direct window + burning defender postOp: 688,393, records lost
  - Real-EP W1' (300k/650k): records land, both ledgers
  - Real-EP W3 (window + burning defender, succeeded): records land
  - Real-EP W4 (window + burning defender, reverted): records land,
    `DefenderReportFailed` ×3
- 8.5.15 S1 tests re-run, 5/5 PASS (CH-49 delta 9; window 284,416;
  plain 278,846; W1/W2 pass).
- CH-48 postOp tests re-run, 3/3 PASS (honest 626,543; burning
  registry 647,172; burning defender 649,123).
- Old-code worktree (`a6f0741`): CH-49 delta 140,123 (413,986 →
  554,109); window M2 304,564; plain M2 294,973 — all exactly as
  claimed; CH-49 and window tests fail there as predicted.
- Stipend-raise worktree (`9bc8e97`, 220k/50k): burning-registry
  postOp **691,027** — exactly as claimed; correctly rejected.
- Full suite on the audited tree: **835 passed / 0 failed / 2 skipped,
  60 suites** (`forge test`, 181.92 s). Reconciliation: the 8.5.15
  claim is 816/0/2 over 59 suites; the +19 tests / +1 suite are the
  concurrently-present untracked fellow-sergeant file
  `tests/regression/Phase8516Sergeant2CH50.t.sol` (19 `test` functions,
  not mine, untouched). A second fellow-sergeant file
  (`Phase8516Sergeant2Masking.t.sol`, 4 tests) appeared after the run
  started and is not included in the 835.
- SDK vitest re-run: **142 passed / 142, 11 files** (`cd sdk &&
  npx vitest run`).
- `forge build --sizes`: paymaster 24,562 B (14 B margin); lib
  20,846 B; registry 16,937 B.

## Harness

Durable copy: `~/workspace/8516-backup/s1/Phase8516Sergeant1.t.sol`
(8 tests; temporarily placed in `tests/regression/` for execution,
then deleted — `git status --short` shows no leftover of mine).
The two scratch worktrees (`/tmp/8516-old` at `a6f0741`,
`/tmp/8516-head` at `9bc8e97` with 220k/50k constants) were removed
with `git worktree remove --force` after their runs.

## Overall

Within the assigned scope (a)–(f), the 8.5.15 fix claims survive
independent re-measurement: every headline number reproduced exactly
on the fixed tree and on the old tree, the postOp artifact claim is
proven at trace level, and the 700k floor is not required. The two
numbers that deserve continued attention are the ones that were thin
before and are still thin now — 877 gas of postOp headroom and 14
bytes of EIP-170 margin — plus the unpinned warming dependency in
§(c) caveat and the unverified Pharos gas schedule. None of those
re-opens CH-49, CH-50, or CH-51 as findings; all three stay closed on
the evidence in this report.
