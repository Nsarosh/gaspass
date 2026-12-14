# Phase 8.5.6 — Sergeant 2: Value-Out Path Inventory

**Scope:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (8.5.5).
**Question:** by what paths can value leave the paymaster, its EntryPoint
deposit, its stake, or its native balance — who controls the recipient and
the amount, what ledger moves, and what does custody actually bound?
**Method:** enumerated every value-out path from shipped code + canonical
EntryPoint v0.7.0 source; drove 36 adversarial Foundry tests
(`/tmp/s856-s2/tests/S856S2.t.sol` + `tests/TN10.t.sol`, 36 passed, 0
failed); incorporated 8.5.5's O-E1 measurements (real `handleOps` against
etched EntryPoint bytecode) and U-7 falsification tests.
**Verdict: money conservation per path is PROVEN; custody in shipped code
is ABSENT (every discretionary path takes an arbitrary `to`); GATE-HOT
custody as specified would bound withdrawals only, NOT charges — the §6.1
pause-drain bypasses it entirely (PROVEN by 8.5.5 measurement).**
**Status:** DESIGN ONLY. No production contract, test, or SDK file modified.

## 0. Reading key

- **Discretionary** = an actor chooses to move the value (owner/admin
  call). **Protocol** = the EntryPoint moves it as part of `handleOps`.
- **Custody** = a rule constraining the recipient. In shipped code there is
  NO custody rule on any path: every discretionary path takes an arbitrary
  `to` (only a zero-address check). GATE-HOT custody (recipient derived
  live as `sponsor(p)`, `to` parameter removed) is SPECIFIED, not shipped.
- Amounts are in ether unless noted. `D` = paymaster EntryPoint deposit,
  `St` = stake, `B` = paymaster native balance, all per paymaster (not per
  policy — there is no per-policy deposit in shipped code).

## 1. Value-out path table (complete)

| # | Path | Caller / trigger | Amount bound (shipped) | Recipient control | Ledger effect (shipped) | Cross-policy impact |
|---|---|---|---|---|---|---|
| OUT-1 | `paymaster.withdrawFromEntryPoint(to, amount)` → `entryPoint.withdrawTo(to, amount)` | `onlyOwner` | None (`amount ≤ D` only); whole `D` withdrawable in one call | **Arbitrary `to`** (zero-check only) | None (no ledger is decremented) | Total for that paymaster: `D` is shared by all its policies (CH-37/N1); one withdrawal empties every policy's backing |
| OUT-2 | `paymaster.withdrawStake(to)` → `entryPoint.withdrawStake(to)` | `onlyOwner` | **Whole stake** (no `amount` parameter) | **Arbitrary `to`** (zero-check only) | None in any GasPass ledger (stake is outside `D_p`/`F_p`) | Per-paymaster (all its policies' liveness: stake stranded during unlock delay); no money crosses policies (stake is per-paymaster, keyed by `msg.sender`) |
| OUT-3 | `paymaster.withdrawNative(to, amount)` → `to.call{value: amount}("")` | `onlyOwner` | None (`amount ≤ B` only) | **Arbitrary `to`** (zero-check only); the only raw `.call{value:}` in the repo | None | Per-paymaster `B` (shared across its policies; `B` is unattributed to any policy) |
| OUT-4 | Settlement charges (successful + reverted `postOp`) | EntryPoint (`_postExecution`) | `actualGasCost` + 10% unused-gas penalty, capped at prefund | **Bundler beneficiary** (`_compensate`); never the operator, never the sponsor | Settled costs recorded in registry/defender ledgers IFF `postOp` succeeds; **unrecorded** if `postOp` reverts (O-E1) | Per-op; the charge consumes the shared `D` |
| OUT-5 | Low-prefund charge (`INNER_REVERT_LOW_PREFUND`) | EntryPoint | **Full prefund consumed** | Bundler beneficiary (charge) | None: no `postOp`, no settlement bookkeeping, reservation stranded | Per-op; unreachable on this binary (8.5.5 O-E1 T-9: floor 650k vs max postOp try 431k) but the semantics stand if reached |
| OUT-6 | Direct `entryPoint.withdrawTo` / `withdrawStake` by anyone | Caller (own account only) | Caller's own `D`/`St` only | Caller-chosen (own funds) | None | None (CH-5, CLOSED — `msg.sender` keying) |
| OUT-7 | `_compensate` (bundler payment) | EntryPoint (`handleOps`) | `collected` per bundle | **Bundler-chosen beneficiary** (any address the bundler passes) | None | Per-op; attacker-as-bundler recovers part of reverted-`postOp` charges (S2-N12) |
| OUT-8 | **§6.1 pause-drain (charge path via operator pause + self-bundled ops)** | Stream owner (A5c) pauses/cancels the stream; operator-bundler includes the victim op | Up to `W′` per in-flight op (prefund); repeatable per op | **EntryPoint beneficiary = the bundler** (operator-chosen) — NOT `sponsor(p)` | **Zero ledger recording** (execution rolled back; `SpendSettled` never emitted; `userSpent`/`policySpent`/`totalSpent`/defender total/stream spent all Δ 0) | Per-op drain of the shared `D`; repeatable across every in-flight op; bypasses GATE-HOT custody entirely (see §4) |
| OUT-9 | `withdrawEscrow` / `creditEscrowFromFloat` / `drainToSponsor` | — | — | — | — | **DO NOT EXIST** (zero hits in `contracts/`; TESTED — call reverts) |
| OUT-10 | Reservation `settle` (ledger-only, no value) | Paymaster (`onlyPaymaster`) via `postOp` | `settledAmount` (any uint; shortfall/release computed from it) | No value moves | `R_p` decremented by full `reservedAmount`; `settledAmount`/`releasedAmount`/`shortfall` recorded | Per-reservation; a re-pointed paymaster (CH-27) settles arbitrary amounts |
| OUT-11 | `spendFromStream` (quota-only, no value) | Any authorised spender | `amount ≤ accruedQuota` | No value moves | `stream.spent += amount` | Per-stream quota exhaustion without spending money (CH-25/CH-36) |
| OUT-12 | EntryPoint raw native surplus (selfdestruct inflow) | — | — | — | — | **Stuck**: the surplus can never leave except via `withdrawTo`/`withdrawStake`/`_compensate`, which all key on `deposits[]`/`stakes[]` — the surplus is in the raw balance, not in any account's deposit. It is unattributed AND unspendable (quarantine by construction). |

**Theorem (conservation, PROVEN):** for every shipped value-out path
OUT-1–OUT-8, the amount leaving (`D`/`St`/`B`) equals exactly the amount
delivered to the recipient (or burned as gas / paid to the bundler). No
path creates or destroys value except gas burn. **No path is gated by any
float, cap, ledger, or custody rule in shipped code** — OUT-1/OUT-2/OUT-3
are gated only by `onlyOwner` (+ `nonReentrant` except OUT-2, which lacks
it — see §5).

## 2. Per-path records (discretionary paths)

### OUT-1 — `withdrawFromEntryPoint` (the primary drain primitive)
- Source/destination: `D` → arbitrary `to`.
- Caller authority: paymaster `onlyOwner`. No timelock, no freeze, no
  float check, no reservation check, no `to` restriction in shipped code.
- Amount: any `amount ≤ D`, including the whole deposit in one call.
- Attack scenario (8.5.5 U-7 test 7, PROVEN live): owner (or
  attacker-controlled owner path) calls
  `withdrawFromEntryPoint(attacker, 1 ether)` → attacker recovers a
  directly-deposited mask exactly. The claim "the masker cannot recover
  their X" is FALSE in shipped code; CONDITIONAL PASS only if GATE-HOT
  custody ships.
- Mitigation (SPECIFIED): custody (`to == sponsor(p)` derived live, `to`
  parameter removed — W-7) + `amount ≤ D − funded_reserve` (ledger `min`
  gate, BFUND §6.2) + timelock + freeze while `D > 0` or `R > 0`.
- Evidence: TESTED — `test_VALUEOUT_withdrawFromEntryPointToArbitraryAddress`
  (this harness); 8.5.5 U-7 test 7.

### OUT-2 — `withdrawStake` (whole-stake, unguarded)
- Source/destination: `St` → arbitrary `to`.
- Caller authority: paymaster `onlyOwner`. No `nonReentrant` (unlike its
  siblings — deviation from V-1/V-3).
- Amount: the WHOLE stake (no `amount` parameter).
- Reentrancy (T-N10, RUN this phase, 3 tests, canonical EntryPoint etched
  and codehash-pinned): a re-entrant second withdrawal during the stake
  transfer FAILS (canonical EntryPoint zeroes the stake before the
  transfer, `StakeManager.sol:112-127`; `onlyOwner` independently blocks
  the non-owner re-entry); the legitimate withdrawal completes exactly
  once. Cross-function re-entrancy IS possible when the owner itself is a
  re-entrant contract (re-entrant `withdrawFromEntryPoint` succeeds inside
  the unguarded `withdrawStake`), but that attacker IS the owner, who could
  call it directly — no added power. **Verdict: NOT EXPLOITABLE by a
  non-owner attacker.** The missing guard remains a defence-in-depth
  deviation; add `nonReentrant` (one line).
- Mitigation (SPECIFIED): timelock-only drain procedure; NO float gate
  (stake is not in `F_p` — S2-N3 resolved in favour of the §6 V-2 / P-15
  form); add `nonReentrant`.
- Evidence: TESTED — `test_VALUEOUT_stakeLifecycleWholeStakeToArbitraryAddress`
  (mock EntryPoint) + T-N10 (canonical EntryPoint).

### OUT-3 — `withdrawNative` (raw call to arbitrary `to`)
- Source/destination: `B` → arbitrary `to` via `to.call{value: amount}("")`
  (the only raw value call in the repo, `GasPassPaymaster.sol:1022`).
- Caller authority: paymaster `onlyOwner` + `nonReentrant`.
- Amount: any `amount ≤ B`.
- Attack scenario: `B` is unattributed (anyone can top it up via
  `receive()`; selfdestruct can force value into it) and the owner can
  move all of it to any address. The recipient's fallback runs during the
  call; the `nonReentrant` guard blocks re-entry into guarded siblings,
  but OUT-2 (`withdrawStake`) is unguarded — a re-entrant call from the
  recipient into `withdrawStake` would be blocked only by `onlyOwner`
  (fails unless the recipient IS the owner — possible when the owner is a
  contract; same analysis as T-N10).
- Mitigation (SPECIFIED): custody + `amount ≤ B` only (P-16 form; the
  "native-adjusted float" is abandoned as undefined — S2-N4).
- Evidence: TESTED — `test_VALUEOUT_withdrawNativeToArbitraryAddress`.

## 3. Per-path records (protocol paths)

### OUT-4 — Settlement charges (incl. reverted `postOp`)
- Source/destination: `D` → bundler beneficiary (`_compensate`) / gas burn.
- Trigger: every included UserOp, success or revert.
- Amount: `actualGasCost` + 10% unused-gas penalty, capped at prefund.
  Measured (8.5.5 O-E1, real `handleOps`): a reverted-`postOp` op charges
  406,483 gwei (base-exhausted) / 406,679 gwei (base-covered); the
  beneficiary is paid exactly the charge.
- Ledger: settled costs recorded IFF `postOp` succeeds. On a reverted
  `postOp`, the charge is permanent (nonce consumed, no retry — the
  `postOpReverted` retry does not happen in canonical v0.7.0, 8.5.5
  F-RETRY, measured: `postOp` called exactly once) and NO ledger records
  it (O-E1). The `SHORT_p` recorder cannot run inside the reverting frame
  (S3-N2).
- Cross-policy impact: each charge consumes the shared `D`; repeated
  reverted-`postOp` charges (8.5.5 O-E1 test 8) each charge exactly their
  actual gas cost with no accumulation beyond per-op charges.

### OUT-5 — Low-prefund charge
- Source/destination: `D` → bundler beneficiary; full prefund consumed.
- Ledger: none — no `postOp` runs, no settlement bookkeeping, reservation
  stranded (CH-16).
- Status: **unreachable on this binary** (8.5.5 O-E1 T-9: floor 650k vs
  max postOp try 431k; a postOp burning its whole 650k limit still charges
  only its `actualGasCost`). The path remains the charge semantics if
  reached (e.g. after a floor change); do not delete it from the inventory.

### OUT-7 — `_compensate` (bundler payment)
- Source/destination: `D`-funded charges → bundler-chosen beneficiary.
- The beneficiary is an arbitrary address supplied by the bundler per
  `handleOps` call. An attacker who is their own bundler recovers part of
  reverted-`postOp` charges (S2-N12) — this is the recovery leg that makes
  the 1:1 masking bound a deposit-balance statement, not a net-cost
  statement, and it is the receipt leg of the pause-drain (§4).

## 4. OUT-8 — The §6.1 pause-drain (NEW: custody does not bound charges)

**Mechanism (8.5.5 O-E1 evidence §5c + CHANNEL_INVENTORY §3.2, adopted;
measurements from real `handleOps` against etched canonical EntryPoint):**

1. A victim UserOp is validated (simulation) against a live stream: the
   paymaster admits it against stream quota.
2. Between simulation and inclusion, the stream owner (A5c, `onlyOwner`)
   calls `pauseStream` (or `cancelStream`). The paymaster's protected
   targets (`_isAllowedTarget`) hard-deny the stream controller as a UserOp
   target, so a sponsored op can never do this itself — the trigger is
   owner-gated, not A1-reachable (8.5.5 O-E1 T-3/T-4).
3. The bundler includes the op. Execution runs; `postOp` calls
   `_debitStream`, which reverts (`StreamDebitFailed` — paused/cancelled
   stream). The EntryPoint catches the revert (`PostOpReverted`), the
   execution rolls back, and `_postExecution` charges the deposit:
   **406,483 gwei (base-exhausted) / 406,679 gwei (base-covered)**.
4. **Zero ledger recording:** `SpendSettled` never emitted;
   `userSpent`/`policySpent`/`totalSpent`/defender total/stream spent all
   Δ 0. The value leaves `D` with no record anywhere.
5. **The beneficiary is paid exactly the charge** — and the beneficiary is
   whoever the bundler names. An operator who also runs the self-hosted
   bundler (the only bundler that exists for Atlantic — no public bundler)
   names itself and **drains the deposit to its own address, one in-flight
   op at a time**, through an owner-only `pauseStream` + self-bundled ops.

**Why GATE-HOT custody does not stop it.** Custody (W-7: recipient
derived live as `sponsor(p)`, `to` parameter removed) constrains
**withdrawals** (OUT-1/OUT-2/OUT-3). The pause-drain moves value through
a **charge** (OUT-4/OUT-8), whose recipient is the EntryPoint beneficiary
— a parameter of `handleOps`, not of any paymaster function, and not
constrained by any custody rule in the design. C-F1/C-F2 as stated
("operator can only move funds to the policy's own sponsor") are therefore
FALSE for charge paths even if GATE-HOT custody ships in full. The custody
claim must be restated: "operator *withdrawals* go only to `sponsor(p)`;
operator-caused *charges* go to the bundler beneficiary and are bounded
only by B-DRAIN v2" — and B-DRAIN v2 is NOT PROVEN (O-E1 trigger
demonstrated but owner-gated; the halt is unimplementable as specified,
S3-N2). **Custody bounds withdrawals, not charges.**

**Blast radius.** Per in-flight op: up to `W′` (prefund). Repeatable per
op, per bundle, with no ledger trace — the only on-chain signals are the
`UserOperationEvent` (success=false) and the deposit delta. The attacker
needs two keys that the deployment makes likely to coincide: the stream
owner key and the bundler key (single self-hosted bundler, single SDK
reserver key shape — N14). In the default deployment the stream owner IS
the deployer/admin key (§1 of the theorem doc), so the pause-drain needs
only that key plus bundler control.

**Mitigations (SPECIFIED, none shipped):**
- B-DRAIN v2 §9b redesign (stateless validation-time gap check, proven to
  engage in a disposable prototype — 8.5.5 O-E1 tests 10–11, not the
  delivered design): bounds the per-op charge, does not prevent it.
- Restrict the bundler beneficiary: no mechanism exists on-chain (the
  beneficiary is a `handleOps` parameter); the mitigation is operational
  (do not let the stream owner run the bundler) or architectural (per-op
  beneficiary allowlist is not an EntryPoint feature — cannot be enforced
  from the paymaster).
- Freeze `pauseStream`/`cancelStream` while in-flight ops exist: no
  on-chain notion of "in-flight" exists (validation and inclusion are
  separate transactions); unimplementable as a freeze condition. The honest
  mitigation is the B-DRAIN bound + key separation (stream owner ≠ bundler).

## 5. Custody analysis — what custody bounds, per path

| Path | Custody in shipped code | Custody if GATE-HOT ships | Residual |
|---|---|---|---|
| OUT-1 `withdrawFromEntryPoint` | None (arbitrary `to`) | `to == sponsor(p)` derived live | Owner-attacker case needs timelock (CH-22) |
| OUT-2 `withdrawStake` | None (arbitrary `to`) | Timelock-only drain (no float gate) | Same |
| OUT-3 `withdrawNative` | None (arbitrary `to`) | Custody + `amount ≤ B` | `B` unattributed; forced inflow (selfdestruct) increasable by anyone |
| OUT-4 settlement charges | None (beneficiary = bundler) | **None — custody does not apply** | Bounded only by B-DRAIN v2 (NOT PROVEN) |
| OUT-5 low-prefund | None | **None** | Unreachable on this binary; semantics stand |
| OUT-7 `_compensate` | None (bundler-chosen) | **None** | Bundler-beneficiary recovery (S2-N12) |
| OUT-8 pause-drain | None | **None — bypasses custody entirely** | Key separation (stream owner ≠ bundler) + B-DRAIN bound |
| OUT-10/OUT-11 | No value moves | — | Ledger-only; re-point risk is CH-27/CH-25/CH-36 |

**Conclusion:** custody is a withdrawal-side property. Four of the eight
value-moving paths (OUT-4/OUT-5/OUT-7/OUT-8) are charge paths whose
recipient the paymaster never chooses and no custody rule can constrain.
Any claim of the form "the operator cannot move funds except to the
sponsor" is false unless it is explicitly restricted to withdrawals.

## 6. Required inequalities per value-out path — status

| Inequality | Path(s) | Status |
|---|---|---|
| `amount ≤ D` | OUT-1 | PROVEN (EntryPoint reverts otherwise — `withdrawTo` underflow) |
| `amount ≤ B` | OUT-3 | PROVEN (call reverts on insufficient balance) |
| `amount == whole St` | OUT-2 | PROVEN (no `amount` parameter; whole-stake by construction) |
| `charge ≤ prefund` | OUT-4/OUT-5 | PROVEN (canonical EntryPoint caps at prefund, `:733-736`) |
| `charge == actualGasCost + penalty` | OUT-4 | PROVEN (measured 406,483 / 406,679 gwei, 8.5.5 O-E1) |
| `to == sponsor(p)` | OUT-1/OUT-2/OUT-3 | **NOT PROVEN** (no custody in shipped code; SPECIFIED as W-7) |
| `amount ≤ D − funded_reserve` | OUT-1 | **NOT PROVEN** (ledger `min` gate SPECIFIED, BFUND §6.2; `funded_reserve` does not exist) |
| `charge ≤ H_halt + maxSpendPerTx + μ·C_p` (DRAIN-BOUND) | OUT-4/OUT-8 | **NOT PROVEN as stated** (D-3 proof omits withdrawals/credits/low-prefund charges — S3 §5.1; halt unimplementable — S3-N2) |
| `gross masked drain ≤ ~0.0603 ether at R1; net ≤ H` | OUT-8 (masking form) | **PROVEN under the §7 treatment** (8.5.5 U-7 §7.3; test 9 interleave 0.0591 ether) / NOT PROVEN for shipped code |
| Re-entrant second withdrawal impossible | OUT-2 | **PROVEN (T-N10, this phase, canonical EntryPoint)** |

## 7. Findings register (this document)

| ID | Finding | Status |
|---|---|---|
| S856-V1 | Money conservation per value-out path PROVEN (OUT-1–OUT-8); no path gated by any float/cap/ledger/custody in shipped code | PROVEN |
| S856-V2 | Every discretionary path takes an arbitrary `to` in shipped code (OUT-1/OUT-2/OUT-3) — custody is ABSENT, not merely weak | PROVEN (test) |
| S856-V3 | Pause-drain (OUT-8) bypasses GATE-HOT custody entirely: deposit value goes to the EntryPoint beneficiary (bundler), not `sponsor(p)` | PROVEN (8.5.5 O-E1 measurement: 406,483 / 406,679 gwei, zero ledger recording) |
| S856-V4 | C-F1/C-F2 as stated are FALSE for charge paths even if GATE-HOT custody ships — custody bounds withdrawals, not charges | REFUTED (as stated) / SPECIFIED (restatement in §4) |
| S856-V5 | `withdrawEscrow` / `creditEscrowFromFloat` / `drainToSponsor` do not exist — GATE-HOT's V-4/V-5/V-6 paths are specifications of nonexistent functions | PROVEN (test: call reverts) |
| S856-V6 | T-N10 settles `withdrawStake` reentrancy: NOT EXPLOITABLE by a non-owner attacker (canonical EntryPoint, 3 tests PASS) | PROVEN |
| S856-V7 | EntryPoint raw native surplus (selfdestruct inflow) is stuck AND unspendable — quarantined by construction (OUT-12) | PROVEN (8.5.5 U-7 tests 3–4 + EntryPoint keying) |
| S856-V8 | DRAIN-BOUND as stated NOT PROVEN (D-3 omits withdrawals/credits/low-prefund; halt unimplementable); masking bound PROVEN only under the specified §7 treatment | NOT PROVEN / PROVEN (conditional) |
| S856-V9 | Low-prefund charge path unreachable on this binary (8.5.5 O-E1 T-9) but retained in the inventory as charge semantics | ACKNOWLEDGED |
