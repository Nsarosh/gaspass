# Pharos GasPass — Measured Gas Report (Phase 7, Finding 2)

**Date:** 2026-12-07 · **Toolchain:** Foundry 1.10.1, Solidity 0.8.24,
EVM Cancun, optimizer on (200 runs) · **Scope:** local measurement only.
No testnet, no live EntryPoint — there is no local EntryPoint; the
paymaster functions are called by pranking the MockEntryPoint address,
exactly as the rest of the suite does. All numbers below are MEASURED,
from the runs named in each table — none are invented, estimated, or
copied from documentation.

## 1. The problem (Finding 2)

The test harness declared `pmVerificationGasLimit` /
`pmPostOpGasLimit` = **50,000 / 50,000**. Phase 6 local testing showed
both are far below reality:

- Real `validatePaymasterUserOp` needs **>100,000 gas** — declaring
  100,000 reverts with AA33 (empty inner revert).
- Real `postOp` needs **>200,000 gas** — declaring 200,000 includes
  the op but with `success=false` and **no settlement**.
- Working local values are **300,000 / 650,000**.

The 50k/50k declarations therefore made every local test pass with a
gas profile no real UserOp could ever use, and hid Finding 1 (the
postOp gas never recorded in the ledgers). The harness now declares
300k/650k (`HARNESS_PM_VERIFICATION_GAS` /
`HARNESS_PM_POST_OP_GAS` in `tests/helpers/GasPassHarness.sol`), which
are exactly the paymaster's `VALIDATION_GAS_FLOOR` /
`POST_OP_GAS_FLOOR` — an op declaring less is rejected at validation.
(The floor was 600,000 from Phase 8.4 until Phase 8.5.1 raised it to
650,000 — see §12.5. The §3/§10/§11 tables below are the historical
measurements made against the 600,000 floor; every path in them still
fits the 650,000 floor.)

## 2. Method

Two independent methods, both local, both on the CURRENT (post-fix) code:

- **Method A — `gasleft()` deltas** (`tests/gas/GasProfiles.t.sol`):
  `gasleft()` is read before and after the pranked EntryPoint call, so
  the number is the paymaster function's own execution cost as the
  EntryPoint would see it, plus the CALL opcode / calldata cost
  (~2.6k) and the `vm.prank` cheatcode — i.e. slightly conservative.
  Each measurement runs in a fresh `setUp` state (cold storage: first
  SSTOREs to fresh slots, cold SLOADs), which is the conservative
  upper bound — a second op in the same block would be warmer and
  cheaper.
- **Method B — `forge test --gas-report`** (`forge test
  --match-path "tests/gas/*" --gas-report`): Foundry's own per-function
  table for the same calls (whole test-call gas, including the test
  contract's own execution around the call).

## 3. Measured results (Method A, post-fix code)

| Function | Path | Gas | vs floor |
|---|---|---|---|
| `validatePaymasterUserOp` | base-only (no stream, no entitlement) | **155,790** | 300,000 (1.93× headroom) |
| `validatePaymasterUserOp` | linked stream, 1 h accrued | **188,251** | 300,000 (1.59×) |
| `validatePaymasterUserOp` | worst path: entitlement NFT (`balanceOf` + `tokenExpiry`) + linked stream + 2-call batch allowlist | **213,796** | 300,000 (1.40×) |
| `postOp` | base-only, `opSucceeded` | **361,505** | 600,000 (1.66×) |
| `postOp` | with-stream split, `opSucceeded` | **347,833** | 600,000 (1.72×) |
| `postOp` | base-only, `opReverted` | **361,520** | 600,000 (1.66×) |
| `postOp` | worst path: entitlement policy + stream split (stream absorbs part, base the rest) + defender reporting | **427,431** | 600,000 (1.40×) |

Headroom notes:

- The **validation floor (300,000)** sits 40% above the worst measured
  validation path (213,796). A batch with more than 2 calls adds
  ~5–10k gas per call on the allowlist loop, so the floor tolerates
  roughly 8–10 extra batch calls before it binds.
- The **postOp floor (600,000)** sits 40% above the worst measured
  postOp path (427,431). This is the thinner margin, and it is
  deliberate: 600,000 is the working local value since Phase 8.4
  (raised from 500,000; see §12.1), and the
  gas-profile tests (`tests/gas/GasProfiles.t.sol`) assert measured <
  floor on every path, so any future code change that pushes postOp
  past 600k fails loudly here instead of silently passing with an
  unrealistic declaration. If postOp grows, the floor — and the
  reserve priced into every validation — must be re-measured and
  raised together.

## 4. Measured results (Method B, `forge test --gas-report`)

Same calls, Foundry's table (whole test-call gas):

| Function | Min | Avg | Median | Max | # Calls |
|---|---|---|---|---|---|
| `validatePaymasterUserOp` | 145,240 | 163,970 | 169,642 | 207,391 | 8 |
| `postOp` | 337,182 | 350,854 | 361,304 | 416,780 | 5 |

Method B agrees with Method A within ~3–6% on every path (the
difference is the test contract's own execution around the call).
Both methods put validation at 145k–214k and postOp at 337k–427k —
both far above the old 50k declarations and above the Finding 2
initial targets (validation 150k+, postOp 250k+).

## 5. Pre-fix comparison (same Method A, before the Finding 1 code)

Measured on the pre-fix code during this phase, for the record — the
reserve code adds the context decode of the 5th field, the reserve
multiplication, and the 8th event field:

| Function | Path | Pre-fix | Post-fix | Delta |
|---|---|---|---|---|
| validate | base-only | 155,519 | 155,790 | +271 |
| validate | with-stream | 188,013 | 188,251 | +238 |
| validate | worst path | 213,558 | 213,796 | +238 |
| postOp | base-only | 360,241 | 361,505 | +1,264 |
| postOp | with-stream | 346,583 | 347,833 | +1,250 |
| postOp | opReverted | 360,254 | 361,520 | +1,266 |
| postOp | worst path | 426,181 | 427,431 | +1,250 |

The Finding 1 fix costs ~1.25k gas per postOp (~0.3%) and ~0.25k
per validation — negligible against the floors.

## 6. What the numbers mean for the sponsor budget

At a 1 gwei fee, the default op's worst-case cost is now
(100k call + 100k verification + 20k preVerification + 300k
pmVerification + 650k pmPostOp) × 1 gwei = **1,170,000 gwei
(0.00117 ether)**, of which the 650k postOp reserve is 0.00065 ether.
The settled cost recorded per default op is the actual pre-postOp
cost + the reserve: e.g. actual 0.00032 ether → settled
0.00097 ether. See `SECURITY_REMEDIATION.md` (Finding 1) for the
accounting design and the invariant
(`invariant_settledSpendWithinWorstCasePerOp`): settled spend never
exceeds the worst case validation admitted.

## 7. Deployment cost (reference, local only)

`GasPassPaymaster` deployment: **4,252,480 gas**, **19,822 bytes**
(under the 24,576-byte EIP-170 limit). Measured by
`forge test --gas-report` on this phase's code. Not a live-network
figure — Pharos gas pricing is unverified (see
`docs/PHAROS_COMPATIBILITY.md`).

## 8. Reproducing these numbers

```sh
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-path "tests/gas/*" -vv          # Method A, per-path logs
forge test --match-path "tests/gas/*" --gas-report  # Method B, function table
forge test --match-path "tests/regression/RemediationPostOpGas.t.sol"
```

## 10. Feature 3 — TrustRegistry gas (measured 2026-12-07)

Measured by `forge test --match-path "tests/unit/TrustRegistry.t.sol"
--gas-report"` (Foundry 1.10.1, Solidity 0.8.24, optimizer on, 200
runs). Local numbers only — same caveats as §9.

| Function | Min | Avg | Median | Max | # Calls |
|---|---|---|---|---|---|
| Deployment | — | — | — | 1,432,974 gas, 6,467 bytes | — |
| `explainTrust` (view — no transaction cost) | 33,835 | 33,936 | 33,954 | 34,074 | 1,063 |
| `recordOutcome` | 25,426 | 79,016 | 51,502 | 144,917 | 2,282 |
| `recordViolation` | 27,503 | 63,420 | 43,344 | 97,444 | 13 |
| `setTrustRules` | 25,061 | 72,238 | 76,504 | 116,364 | 819 |
| `setAllowlisted` | 24,685 | 111,555 | 115,806 | 115,806 | 862 |
| `setDenylisted` | 24,752 | 51,116 | 51,202 | 98,761 | 263 |

Notes:

- **Deployment is 6,467 bytes** (under the 24,576-byte EIP-170 limit)
  and 1,432,974 gas — a one-time admin cost, local only.
- **`explainTrust` is a view** (33.8–34.1k gas when called
  off-chain): it costs nothing as a transaction because it is never
  submitted on-chain. If a future step wires `evaluateTrust` into
  paymaster validation, this ~34k gas would be added to the
  validation hot path — that must be re-measured against the
  300,000-gas `VALIDATION_GAS_FLOOR` before wiring (it fits with
  ~266k headroom on current measurements, but the floor exists to
  bound the worst path, and the trust read must be counted in it).
- **Writes are admin/recorder transactions, never on the paymaster
  validation or `postOp` hot path**, so the Finding 1 floors
  (300k/600k) and the postOp reserve are unaffected by this feature.
  Maxima are first-write-to-a-new-target costs (cold SSTORE for the
  target-tracking array); steady-state writes are near the minima
  (~25k gas).
- `evaluateTrust` (the decision-only wrapper) costs the same as
  `explainTrust` plus one internal call; it was not separately
  tabulated because it forwards to `explainTrust`.

## 9. Caveats

- **No live EntryPoint exists locally.** The MockEntryPoint does not
  implement `handleOps` / simulation, so these are the paymaster
  functions' own costs, not end-to-end UserOp inclusion costs. A real
  bundler + EntryPoint adds its own overhead (verification wrapper,
  account execution, refund logic) on top.
- **Cold-path numbers.** Every measurement starts from a fresh
  `setUp` (cold storage). Warmed paths in a busy block will be
  cheaper; the floors are set against the cold worst case.
- **Pharos pricing is unverified.** Gas *amounts* are EVM-determined
  and transferable; gas *prices* on Atlantic and the bundler's
  acceptance behaviour are not (see `docs/BUNDLER.md`,
  `docs/PHAROS_COMPATIBILITY.md`). No claim is made here about
  Atlantic or bundler compatibility.

## 10. Feature 2 — Atomic Sponsorship Reservation overhead (2026-12-07)

Same Method A as §2 (`gasleft()` deltas, fresh `setUp` = cold path,
conservative upper bound). The no-layer baseline is a second paymaster
(same registry / defender / stream, no reservation contract) under an
identical policy, measured in its own test so both sides are cold —
see `tests/gas/ReservationGas.t.sol`.

| Function | Path | Gas | vs floor |
|---|---|---|---|
| `validatePaymasterUserOp` | WITH reservation, base-only | **186,038** | 300,000 (1.61× headroom) |
| `validatePaymasterUserOp` | WITHOUT reservation, base-only | **158,270** | 300,000 |
| `validatePaymasterUserOp` | WITH reservation, with-stream split | **218,488** | 300,000 (1.37×) |
| `postOp` | WITH reservation, base-only | **436,706** | 600,000 (1.37×) |
| `postOp` | WITHOUT reservation, base-only | **361,514** | 600,000 (1.66×) |
| `postOp` | WITH reservation, with-stream split | **427,683** | 600,000 (1.40×) |

Overheads (cold path): validation **+27,768** gas (base-only);
postOp **+75,192** gas (base-only). The postOp overhead is the
`hasReservation` read + `settle()` call (SSTOREs for the status /
amounts / aggregate + `ReservationSettled` event) inside the
paymaster's `postOp`; the validation overhead is the single
`reservedForExcluding` read. Both floors still hold with the layer
enabled — the floors were NOT raised for this feature, and the gas
tests pin them (`assertLt` against `VALIDATION_GAS_FLOOR` /
`POST_OP_GAS_FLOOR`).

Lifecycle calls are separate transactions paid by the reserver/user,
NOT part of the UserOp's gas limits and NOT charged to the sponsor:

| Function | Gas (cold) |
|---|---|
| `reserve` | **276,391** |
| `markValidated` | **30,893** |
| `settle` (direct, paymaster) | **98,143** |
| `release` | **65,166** |

`reserve()` is the expensive one (cold first-writes: the reservation
struct + aggregate + registry/stream reads). At 1 gwei that is
~0.000276 PHRS paid by whoever reserves — the price of closing the
validation-vs-inclusion race for that op. The with-stream postOp
(427,683) reads slightly cheaper than base-only (436,706) because the
stream absorbs the full settled cost, leaving `basePortion = 0` for
the registry record.

Reproduce: `forge test --match-contract ReservationGasTest -vvv`
(Method A logs) or `forge test --match-path "tests/gas/*" --gas-report`
(Method B).

## 11. Phase 8.3 re-measurement — ERC-7562 redesign (R1–R10), design test T9 (2026-12-07)

The figures in §3/§10 above are PRE-redesign (Phase 7 / Feature 2 code).
After the R1–R10 validation redesign the floors were re-proven by design
test T9 (`tests/regression/ERC7562Remediation.t.sol`,
`test_t9_validationAndPostOpGasBelowFloors`, same Method A `gasleft()`
deltas, base policy + 116-byte `paymasterData`, no stream/reservation):

| Function | Gas (T9) | Floor | Headroom |
|---|---|---|---|
| `validatePaymasterUserOp` | **207,742** | 300,000 | 1.44× |
| `postOp` | **381,550** | 600,000 | 1.57× |

Both floors still hold after the redesign — the redesign removes reads
(expiry TIMESTAMP comparisons) and adds reads (token expiry, stream
end-time, stored epoch), net effect small. The T9 test asserts
`validationGas < 300_000` and `postOpGas < 500_000` (a tighter bound
than the 650,000 floor, kept deliberately) and fails loudly if
a floor is ever breached; the SDK floors
(`PAYMASTER_VERIFICATION_GAS_FLOOR = 300_000n` /
`PAYMASTER_POST_OP_GAS_FLOOR = 650_000n`, `sdk/src/config.ts`) mirror
them. Reproduce: `forge test --match-test
test_t9_validationAndPostOpGasBelowFloors -vv` (logs both values).
Note: T9 measures the base path only; the §10 worst paths (with
reservation + stream split) were NOT re-measured in Phase 8.3 — the
pre-redesign worst paths (218,488 / 436,706) remain the standing
worst-path figures until re-measured.

## 12. Phase 8.4 re-measurement — all paths, post-redesign (2026-12-07)

Re-measured by `tests/gas/GasProfilesPhase84.t.sol`
(`GasProfilesPhase84Test`, 13 tests after Phase 8.5.1 added the
revoke-tripwire and settle-revert worst-case paths — see §12.5),
same Method A as §2 (`gasleft()` deltas around a direct pranked
EntryPoint call, fresh `setUp` = cold storage). The P84 `setUp`
deploys the reservation layer (`deployReservation()`), so the
"normal" figures below are the reservation-WIRED figures — the
production default (the SDK pre-reserves by default and the
paymaster is wired to a reservation contract). The §3/§10 figures
were measured with the layer ABSENT and are shown alongside for
comparison; the layer's presence adds ~30k gas to validation (the
`reservedForExcluding` external read, incl. the registry
`currentHour()` call) and ~6k to postOp (the `hasReservation`
gate) even when the op itself carries no reservation. **Tree note
(Phase 8.5.1):** these figures were measured on the combined fix-pass
tree, which also carries the CRIT-2 paymaster allowlist (one extra
cold SLOAD in validation, ~+2.1k on the worst path) and the LOW-4 /
LOW-6 reservation bookkeeping plus the LOW-10 daily-ledger call in
`postOp` (~+19.4k on the worst-case postOp vs §12.2 — see §12.5);
the 650,000 floor absorbs all of it.

| Path | Gas (P84) | Floor | Headroom | Pre-redesign / §3–§10 figure |
|---|---|---|---|---|
| validate — normal sponsorship (base-only) | **193,691** | 300,000 | 1.55× | 155,790 (no layer) |
| validate — stream sponsorship (1 h accrued) | **236,571** | 300,000 | 1.27× | 188,251 (no layer) |
| validate — NFT entitlement | **208,094** | 300,000 | 1.44× | 213,796 worst (no layer) |
| validate — reservation-enabled (base-only) | **196,183** | 300,000 | 1.53× | 186,038 (§10) |
| validate — reservation-enabled (with-stream) | **241,563** | 300,000 | 1.24× | 218,488 (§10) |
| validate — revoked policy (gas-to-revert) | **36,399** | 300,000 | — | — (new) |
| validate — expired entitlement (returns past `validUntil`; EntryPoint AA32 rejects at inclusion, T4) | **205,610** | 300,000 | 1.46× | — (new) |
| postOp — success (base-only, `opSucceeded`) | **383,950** | 650,000 | 1.69× | 361,505 (no layer) |
| postOp — revert, cancelled stream (`opSucceeded`) | **92,764** (to revert) | 650,000 | — | — (new) |
| postOp — revert, cancelled stream (`postOpReverted` retry) | **86,279** (to revert) | 650,000 | — | — (new) |
| validate — worst-case valid path (entitlement + stream + reservation + 2-call batch) | **263,370** | 300,000 | 1.14× | 211,920 (no reservation) |
| postOp — worst-case valid path (entitlement + stream split + reservation settle + defender reporting) | **560,325** (checkpointed; live-accrual / no-checkpoint regimes not re-measured in 8.5.1 — 536,308 / 505,761 in §12.2, both below the checkpointed figure then) | 650,000 | **PASS — 89,675 (16.0%) headroom** | 456,502 (no reservation) |
| postOp — worst-case valid path, `opReverted` mode (same setup + defender failure-feed write) | **590,104** | 650,000 | **PASS — 59,896 (10.1%) headroom — the binding postOp worst case (§12.5)** | — (new) |
| postOp — worst-case valid path, revoke tripwire firing + `opReverted` mode (same setup + policy revoked between validation and inclusion; `SpendSettledAfterRevoke` emitted, spend still recorded in full) | **565,984** | 650,000 | **PASS — 84,016 (14.8%) headroom** | — (new, §12.5) |
| postOp — worst-case valid path, reservation settle reverting (reservation released between validation and inclusion; `ReservationSettleFailed` emitted, spend still recorded in full) | **477,488** | 650,000 | **PASS — 172,512 (36.1%) headroom** | — (new, §12.5) |

### 12.1 F-GAS-1 (HIGH, FIXED in Phase 8.4) — worst-case postOp exceeded the old 500k floor

The combined worst-case postOp — entitlement + stream split +
reservation settle + defender reporting — measures **536,308 gas**
with live accrual, **540,810 gas** with checkpointed accrual (a
checkpoint landed before the op), and **505,761 gas** with NO
checkpoint (the stream split not exercised because `accruedQuota`
reads 0). ALL THREE exceeded the old `POST_OP_GAS_FLOOR`
(500,000): by 36,308 (7.3%), 40,810 (8.2%), and 5,761 (1.2%)
respectively. The two previously measured worst paths were each
under the floor on their own (456,502 without a reservation;
443,766 with reservation + stream but no entitlement); their
combination was never measured before Phase 8.4. The reservation
settle alone costs ~75k gas. (§10: base postOp 452,795 with vs
377,610 without, same method).

**Fix (Phase 8.4, coordinator decision):** the floor was RAISED
from 500,000 to **600,000** in one coordinated change —
`POST_OP_GAS_FLOOR` (paymaster), `PAYMASTER_POST_OP_GAS_FLOOR`
(SDK `config.ts`), `HARNESS_PM_POST_OP_GAS`, every
500k-referencing test assertion (reserve/worst-case/settled values
re-derived: reserve 0.0006 ether, worst case 1,120,000 gwei,
settled 0.00092 ether per default op), and this document. Raising
a minimum floor is a strengthening change, not a weakening: ops
must declare MORE gas, which cannot cause underfunding. The floors
were NEVER lowered to force a pass. 600,000 gives 59,190 gas
(10.9%) headroom over the measured 540,810 checkpointed worst
path (the standing worst case — the P84 worst-case test now
checkpoints the stream after the warp so it measures the true
worst case, not the degraded no-checkpoint path). 550,000 would
have left only 1.7% headroom over 540,810 and was NOT used. The
default worst-case cost rises from 1,020,000 to 1,120,000 gwei at
1 gwei. `test_p84_worstCase_validPath` now passes
(`540,810 < 600,000` checkpointed; `505,761 < 600,000`
uncheckpointed).

Consequence the fix removes: an op on this path declaring
`pmPostOpGasLimit = 500,000` (the old floor, and the SDK's old
fallback) ran OUT OF GAS inside `postOp` at inclusion. The
EntryPoint retried once (`postOpReverted`); the retry ran out of
gas the same way. The spend was then charged to the paymaster
deposit but recorded in NEITHER quota ledger (the Finding 1
residual: a reverting postOp cannot write state), the reservation
was never settled (it stayed Reserved until expiry + sweep,
locking that quota for up to 1 h), and the only on-chain trace was
the EntryPoint's `PostOpReverted` event. Validation did NOT catch
it: the same op validates at 246,683 gas (< 300k) and its
worst-case cost (1,020,000 gwei at 1 gwei under the old floor)
fit quota/budget, so the failure appeared only at inclusion —
after the bundler admitted the op. Mitigation that already
existed (why this was HIGH, not CRITICAL): the floor is a
MINIMUM, not a maximum — an above-floor bundler estimate passes
validation verbatim (SDK clamps UP only), so an op whose bundler
correctly measures ~536k+ postOp gas declares ~536k+, reserves
that amount at validation, and settles.

### 12.2 Phase 8.4 follow-up (Sergeant 2) — re-measurement after the F-8.4-1 / F-DEF-1 fixes

The table above was re-measured after two fixes that add gas to
the measured paths (both verified against the same floors; no
floor was lowered):

- **F-8.4-1** — the defender's `checkQuota` now reads the linked
  stream (`streamOf` + `streamController` + `accruedQuota`, three
  external view calls) so its quota view matches the paymaster's
  base+stream view. Validation paths cost ~4–8k more than the
  Phase 8.4 figures; the worst-case validation is now **260,170**
  (was 252,511), still 39,830 gas under the 300,000 floor.
- **F-DEF-1** — `postOp` now records an included-but-reverted op
  in the defender's failure ledger (`recordFailure`: one cold
  bucket write + event, `opReverted` mode only). The worst-case
  `opReverted` postOp measures **570,717** gas — the new binding
  postOp worst case, with **29,283 gas (4.9%) headroom** under the
  600,000 floor. The `opSucceeded` worst case is essentially
  unchanged (**540,960**, was 540,810). The new path is measured by
  `test_p84_postOp_worstCase_opReverted` (same setup as the
  worst-case test, mode `opReverted`); it also asserts the failure
  feed records the op. Method A values vary ±~100 gas run to run;
  the table shows the latest run.

### 12.3 T9 methodology note — T9 overstates validation by ~23k

Design test T9 (`tests/regression/ERC7562Remediation.t.sol`,
`test_t9_validationAndPostOpGasBelowFloors`) measures validation
via a low-level `address(paymaster).call(abi.encodeCall(...))`:
the `abi.encodeCall` that builds the call data executes INSIDE
the measured `gasleft()` window and charges ~23k gas (encoding
the `PackedUserOperation`). T9 reports 207,742 for the base path;
the same path on Method A with the same reservation-wired setup
measures 184,984. T9 remains a valid floor-guard (207,742 <
300,000), but its figure is not comparable to the §3/§10/§12
Method A figures. Any future gas test must use direct calls
(Method A), not `abi.encodeCall` inside the window.

### 12.4 Reproduce (Phase 8.4)

```sh
export PATH="$HOME/.foundry/bin:$PATH"
forge test --match-contract GasProfilesPhase84Test -vv   # all 13 P84 paths, per-path logs
forge test --match-path "tests/gas/*" -vv                # P84 + GasProfiles + ReservationGas
forge test --match-test test_t9_validationAndPostOpGasBelowFloors -vv  # T9 floor guard
```

### 12.5 Phase 8.5.1 (8.5-HIGH-1) — floor raised 600,000 → 650,000; tripwire + settle-revert measured

The audit (Phase 8.5, 8.5-HIGH-1) found the worst-case `opReverted`
postOp at **570,717** gas — only 29,283 gas (**4.9%**) under the
600,000 floor — and the revoke-tripwire and settle-revert variants
unmeasured. The failure mode if a legitimate path exceeds the floor
is the Finding-1 residual the floor exists to prevent: the sponsor
is still charged from the deposit but the spend is recorded in
neither ledger, the reservation never settles (quota locked up to
1 h), and the only trace is `PostOpReverted`.

**Fix (Phase 8.5.1, coordinator decision):** the floor was RAISED
from 600,000 to **650,000** in one coordinated change —
`POST_OP_GAS_FLOOR` (paymaster), `PAYMASTER_POST_OP_GAS_FLOOR`
(SDK `config.ts`), `HARNESS_PM_POST_OP_GAS`, every
600k-referencing test assertion (reserve/worst-case/settled values
re-derived: reserve 0.00065 ether, worst case 1,170,000 gwei,
settled 0.00097 ether per default op), and this document. Raising
a minimum floor is a strengthening change, not a weakening: ops
must declare MORE gas, which cannot cause underfunding. The floors
were NEVER lowered to force a pass. The default worst-case cost
rises from 1,120,000 to 1,170,000 gwei at 1 gwei.

**New coverage** (`tests/gas/GasProfilesPhase84.t.sol`, tests 11–12,
worst-case setup: entitlement + stream split + reservation +
2-call batch):

- **(11) revoke tripwire** (`test_p84_postOp_worstCase_revokeTripwire_opReverted`):
  policy revoked between validation and inclusion, mode
  `opReverted` (failure feed + tripwire together — the combined
  variant). Measures **565,984** gas, 84,016 gas (14.8%) under the
  650,000 floor. `SpendSettledAfterRevoke` fires (asserted via
  `expectEmit`); the spend is still recorded in full and the
  failure feed records the op. Note the tripwire variant is
  CHEAPER than the plain `opReverted` worst case (590,104): the
  tripwire early-returns on the first failing check (policy
  inactive), skipping the authorization + entitlement re-reads
  (incl. the NFT `balanceOf`/`tokenExpiry` calls) that the
  no-change path performs — the event costs less than the reads
  it replaces.
- **(12) settle revert** (`test_p84_postOp_worstCase_settleRevert`):
  reservation released between validation and inclusion, so
  `hasReservation` still reads true (terminal statuses count as
  "exists") while `settle` reverts `InvalidReservationStatus`;
  the revert is caught and `ReservationSettleFailed` emitted.
  Measures **477,488** gas, 172,512 gas (36.1%) under the floor.
  The spend is still recorded in full (stream 0.01 ether, base
  0.04065 ether); the reservation stays Released and the aggregate
  is freed.

**Binding worst case after the raise:** the plain `opReverted`
worst case, **590,104** gas — 59,896 gas (**10.1%**) under the
650,000 floor. That clears the ≥10% bar the project itself
required in Phase 8.4 (when it rejected 550k for 1.7% headroom),
but only just. **Watch item:** the worst case grew +19,387 gas
(570,717 → 590,104) during this pass from concurrent fix-pass
work on the same tree (LOW-4 live-reservation-count + LOW-6
policy-aggregate bookkeeping in `settle()`, LOW-10 daily-ledger
call in `postOp`, CRIT-2 allowlist read in validation) — none of
it from this finding's own change, which adds no gas to `postOp`
(the floor constant does not execute). If `postOp` gets more
expensive again, the floor and the reserve must rise together —
never lower the floor to force a pass. A 700,000 floor would
restore ~18.6% headroom; that decision is the coordinator's, not
this pass's (the task specified 650,000).

Reproduce: `forge test --match-contract GasProfilesPhase84Test -vv`
(13 tests; per-path logs) — the two new tests log
`P84 postOp worst-case (revoke tripwire, opReverted)` and
`P84 postOp worst-case (settle revert)`. Method A values vary
±~100 gas run to run; the table shows the latest run.

Per-transaction gas limit: still UNMEASURED (see §11 note in
Phase 8.3 / `docs/BUNDLER.md` — the chain-spec
`transaction_gas_limit` remains unset until measured on Atlantic;
no local measurement can establish it).
