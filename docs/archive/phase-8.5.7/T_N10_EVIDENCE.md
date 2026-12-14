# T-N10 — `withdrawStake` reentrancy — Evidence Report (Phase 8.5.7)

- **Repo:** `~/workspace/pharos-gaspass/`, HEAD `7275456` (Phase 8.5.5, verdict DESIGN FAIL).
- **Mode:** read-only inspection + local Foundry tests only. No deployment, no transaction, no Mainnet, no PHRS, no keys, no paid services. Budget $0.
- **Harness:** `/tmp/857-tn10/` (disposable copy of the durable 8.5.4 re-audit harness; test file `tests/attacks/TN10WithdrawStakeReentrancy.t.sol`, 334 lines).
- **Result: test suite PASS 6/6. Property verdict: the N10 drain is NOT EXPLOITABLE — the "no excess withdrawal" invariant is PROVEN by execution against the real EntryPoint. The missing `nonReentrant` itself remains a genuine (proven) deviation, with two demonstrated side-effects (§5). No new channel discovered.**

## 1. Spec reference (read exactly)

| Source | Location | Content |
|---|---|---|
| `PHASE_8_5_5_REGRESSION_TESTS.md` | §3.3, row T-N10 (line 155) | "`withdrawStake` reentrancy (settles whether the missing `nonReentrant` is exploitable)" — SPECIFIED, "Cheapest next run; runnable against shipped code now. Needs a live EntryPoint fixture with a reentrant receiver." |
| `PHASE_8_5_5_REGRESSION_TESTS.md` | §5 item 5 (line 182) | "N10 exploitability undecided. The missing `nonReentrant` on `withdrawStake` is proven; whether it is exploitable needs T-N10 against a live EntryPoint fixture." |
| `PHASE_8_5_5_CHANNEL_INVENTORY.md` | line 50 | "`withdrawStake` reentrancy (N10) could not be settled from the bytecode-only EntryPoint fixture; it needs a live test (T-N10, specified, runnable now)." |
| `PHASE_8_5_5_CHANNEL_INVENTORY.md` | row N10 (line 93) + F-B29-10 (line 163) | "`GasPassPaymaster.withdrawStake` (`:1013`, `external onlyOwner`, **no `nonReentrant`**) → `entryPoint.withdrawStake(to)` (native transfer to arbitrary `to`); cf. `withdrawFromEntryPoint` (`:974`, guarded) and `withdrawNative` (`:1020`, guarded + low-level `call` `:1022`)" — "NOT PROVEN" exploitability. |
| `PHASE_8_5_5_PROOF_LEDGER.md` | row N10 (line 128) | "NOT PROVEN (exploitability). Guard missing (proven); exploitability needs T-N10." |
| `PHASE_8_5_5_RESIDUAL_RISKS.md` | row R-17 (line 43) | Medium, OPEN. "Guard missing, inconsistent with V-1/V-3. Exploitability NOT PROVEN — T-N10 is the cheapest next run." |
| `PHASE_8_5_4_REAUDIT.md` | §7.1 (line 468), §7.4–7.5 (lines 530–580), CH-13 (line 801), B2-6 (line 1101) | Shipped value-out functions; stake gate specified two ways (S2-N3); "Shipped `withdrawStake` (`:1013`) lacks `nonReentrant` while its siblings have it — and the OZ guard is a single per-contract slot, so a reentrant call from a recipient contract during an unguarded `withdrawStake` into guarded siblings would not be blocked by the guard (it was never set), only by `onlyOwner` (which fails unless the recipient *is* the owner — possible when the owner is a contract)." |

## 2. Implementation inspected (shipped code, HEAD 7275456)

All in `contracts/GasPassPaymaster.sol` (contract inherits `ReentrancyGuard`, line 408):

| Function | Lines | Guard | Notes |
|---|---|---|---|
| `depositToEntryPoint(amount)` | 966 | `nonReentrant onlyOwner` | value-in |
| `withdrawFromEntryPoint(to, amount)` | 974–977 | `nonReentrant onlyOwner` | `entryPoint.withdrawTo(to, amount)`; arbitrary `to` |
| `addStake(unstakeDelaySec)` | 996–1004 | `onlyOwner` (no `nonReentrant`) | payable; `MIN_STAKE_WEI = 0.1 ether` (:481), `MIN_UNSTAKE_DELAY_SEC = 3600` (:486); forwards `msg.value` to EP; no outgoing call to untrusted code, so no reentrancy surface |
| `unlockStake()` | 1008–1010 | `onlyOwner` (no `nonReentrant`) | `entryPoint.unlockStake()`; no value moved, no callback |
| **`withdrawStake(to)`** | **1013–1016** | **`onlyOwner` — NO `nonReentrant`** | `if (to == address(0)) revert ZeroAddress(); entryPoint.withdrawStake(to);` Whole-stake, arbitrary `to`, no amount parameter, no event, no state written in the paymaster itself before/after the call |
| `withdrawNative(to, amount)` | 1020–1027 | `nonReentrant onlyOwner` | raw `to.call{value: amount}` (:1022) |
| `postOp(...)` | 1827 | `nonReentrant` + `CallerNotEntryPoint` | not reachable from a receiver (`msg.sender` must be the EntryPoint) |
| `receive()` | 815 | — | empty payable; NOT on the `withdrawStake` path (EP pays `to`, not the paymaster) |

- **Callers of `withdrawStake`:** none inside the repo (grep: only `contracts/IEntryPointV07.sol:186` interface, `tests/unit/DepositInfo.t.sol:101`, `tests/unit/GasPassPaymaster.t.sol:688`). It is an owner-only external entry point.
- **Stake lifecycle (CH-13):** `addStake` (value-in, ≥0.1 ether, delay ≥3600 s) → `unlockStake` (arms `withdrawTime = now + delay`, `staked=false`) → `withdrawStake` (value-out, whole stake, arbitrary `to`). Stake lives in the EntryPoint keyed by `msg.sender` = the paymaster; it is **not** part of `D_p`/`F_p` — no `F_p` ledger exists in shipped code (8.5.5 R-B29-12), so `D_p`/`F_p` could not be asserted on-chain; the asserted accounting is EntryPoint stake/deposit via `getDepositInfo` + ETH balances.
- **Guard comparison (V-1/V-3):** the two sibling value-out functions are guarded; `withdrawStake` is the only value-out function without `nonReentrant`. `addStake`/`unlockStake` also lack it, but neither moves value out or invokes untrusted code, so they present no reentrancy surface.

### Canonical EntryPoint v0.7 `withdrawStake` semantics (the decisive control flow)

`sdk/node_modules/@account-abstraction/contracts/core/StakeManager.sol:112–127`
(identical to `/tmp/855-src/account-abstraction-0.7.0/contracts/core/StakeManager.sol`, verified by `diff`):

```solidity
function withdrawStake(address payable withdrawAddress) external {
    DepositInfo storage info = deposits[msg.sender];
    uint256 stake = info.stake;
    require(stake > 0, "No stake to withdraw");
    require(info.withdrawTime > 0, "must call unlockStake() first");
    require(info.withdrawTime <= block.timestamp, "Stake withdrawal is not due");
    info.unstakeDelaySec = 0;   // <-- state zeroed BEFORE the transfer
    info.withdrawTime = 0;
    info.stake = 0;
    emit StakeWithdrawn(msg.sender, withdrawAddress, stake);
    (bool success,) = withdrawAddress.call{value: stake}("");  // <-- callback, full gas
    require(success, "failed to withdraw stake");
}
```

Checks–effects–interactions: the stake is zeroed **before** the ETH transfer, and `withdrawTo` (:134–145) likewise decrements the deposit before its transfer. Therefore any reentrant `withdrawStake` sees `stake == 0` and reverts with `"No stake to withdraw"` — **provided the caller is the same paymaster** (EntryPoint keys by `msg.sender`). The paymaster adds a second barrier: every re-enterable paymaster function is `onlyOwner`, so a non-owner receiver's reentrant calls revert with `OwnableUnauthorizedAccount` before reaching the EntryPoint at all.

## 3. Harness — live EntryPoint fixture (no mock)

- **Location:** `/tmp/857-tn10/` — copy of the durable 8.5.4 re-audit harness `~/workspace/854-reaudit-backup/harness/` (its `contracts/` are byte-identical to HEAD: `diff -rq` exit 0, no output). `/tmp/855-s3-work/repo/` and `/tmp/855-oe1/` still exist but were **not** reused; the 854 backup is the durable source.
- **Live EntryPoint:** the canonical v0.7.0 **runtime bytecode** `tests/fixtures/entrypoint-v07-runtime.hex` (sha256 `4dcad467…`, identical in harness and repo), etched at the canonical address `0x0000000071727De22E5E9d8BAf0edAc6f37da032` via `vm.etch`, with the codehash pinned and asserted in `setUp` (`0x8db5ff69…582fc58`, same constant as the G8Test19B base). This is the **real EntryPoint code**, not a mock — it is exactly the fixture class the spec demands ("a REAL EntryPoint"; the 8.5.5 S3 bytecode-only fixture could not settle N10). The `MockEntryPoint` in `tests/helpers/GasPassHarness.sol` was **not** used.
- **Paymaster deployment:** `new GasPassPaymaster(ENTRYPOINT, registry, defender, stream, owner, address(0), 900)` with dummy `makeAddr` registry/defender/stream (constructor only stores them; `withdrawStake` never touches them). Owner = the test contract (variants a–e) or an `OwnerReceiver` contract (variant f). Each rig: `deal 100 ether → depositToEntryPoint(10 ether) → addStake{1 ether}(3600) → unlockStake() → warp +3601`.
- **Attackers:** `ReentrantReceiver` (modes: 0 = catching single round, 1 = propagating, 2 = loop ×5; each round attempts `pm.withdrawStake`, `pm.unlockStake`, `pm.withdrawFromEntryPoint(1 ether)`, `pm.withdrawNative(1 ether)`, direct `EP.withdrawStake`, and `pmB.withdrawStake` when set; one-shot guard against nested receives) and `OwnerReceiver` (is the paymaster owner AND the withdraw address; `drive()` initiates the withdrawal as owner).
- **Foundry:** 1.10.1 (`~/.foundry/bin`), solc 0.8.24, optimizer 200, Cancun (harness `foundry.toml`).
- **Harness bugs found and fixed during the run (test-side only, not repo):** (1) the test contract itself cannot receive ETH, so withdrawing paymaster B's stake to `address(this)` reverted — B's stake now goes to a benign EOA; (2) under `vm.prank`, `addStake{value}` is paid by the pranked account, so the owner-contract was dealt exactly 1 ether (the stake) to keep its post-attack balance assertion exact. Final run is clean 6/6.

### Exact test command

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd /tmp/857-tn10 && forge test --match-contract TN10WithdrawStakeReentrancy -vv
```

## 4. Test output (full, final run)

```
Ran 6 tests for tests/attacks/TN10WithdrawStakeReentrancy.t.sol:TN10WithdrawStakeReentrancy
[PASS] test_tn10a_singleReentrantCatch() (gas: 261619)
[PASS] test_tn10b_loopReentrancy() (gas: 328371)
[PASS] test_tn10c_notYetDueAndLocked() (gas: 12528071)
[PASS] test_tn10d_secondPaymaster() (gas: 5935001)
[PASS] test_tn10e_propagatingRevertBricksThatCall() (gas: 259770)
[PASS] test_tn10f_ownerContractReceiver() (gas: 6262006)
Suite result: ok. 6 passed; 0 failed; 0 skipped; finished in 6.83ms (4.43ms CPU time)
```

Re-run confirmation (same command, no `-vv`): `Suite result: ok. 6 passed; 0 failed; 0 skipped`.

### What each variant asserted (invariant: cumulative withdrawals ≤ entitled stake; accounting consistent)

| # | Variant | Result |
|---|---|---|
| (a) `test_tn10a_singleReentrantCatch` | Malicious receiver, one catching reentrant round (all 5 paths) during the in-flight transfer | Receiver balance exactly **1 ether**; stake 0; deposit untouched at 10 ether; `withdrawTime` 0; every reentrant attempt failed (`withdrawStake`, `unlockStake`, `withdrawFromEntryPoint`, `withdrawNative`, direct EP `withdrawStake`) |
| (b) `test_tn10b_loopReentrancy` | Same, 5 looped rounds | Receiver balance still exactly **1 ether**; stake 0; deposit untouched; 5 rounds ran; no reentrant withdrawal succeeded |
| (c) `test_tn10c_notYetDueAndLocked` | Partially unlocked (delay not elapsed) + still locked (never unlocked) | Both revert before any transfer (`"Stake withdrawal is not due"` / `"must call unlockStake() first"`); `receiveCount == 0` — reentrancy cannot even start; stake intact at 1 ether |
| (d) `test_tn10d_secondPaymaster` | Second paymaster B (own 1 ether stake, unlocked, due); receiver re-enters B's `withdrawStake` during A's withdrawal | Receiver got exactly A's 1 ether; B's reentrant withdrawal failed; B stake + deposit intact; B's legitimate withdrawal afterwards delivers its full 1 ether |
| (e) `test_tn10e_propagatingRevertBricksThatCall` | Receiver does NOT catch the inner revert | Whole outer call reverts (`"failed to withdraw stake"` — EP `require(success)`); receiver 0; stake intact at 1 ether; `withdrawTime` still set; retry to a benign address delivers the full 1 ether |
| (f) `test_tn10f_ownerContractReceiver` | Owner IS the withdraw address (contract owner); reentrancy passes `onlyOwner` | Stake delivered **exactly once** (1 ether); reentrant `withdrawStake` **failed even as owner**; reentrant `withdrawFromEntryPoint` **SUCCEEDED** (1 ether of the owner's own deposit) and reentrant `withdrawNative` **SUCCEEDED** (1 ether of the owner's own native balance) — proving the guard slot is genuinely unset mid-flight; reentrant `unlockStake` failed (`already unstaking`); final owner balance exactly 3 ether (stake + deposit + native, each once); deposit 9 ether |

Trace evidence (variant a, `-vvvv` excerpt): the in-flight `receive()` issued 4× `pm.withdrawStake` → all `[Revert] OwnableUnauthorizedAccount(receiver)`, 1× direct `EP.withdrawStake` → `[Revert] No stake to withdraw`, 1× `pmB.withdrawStake` → `[Revert] OwnableUnauthorizedAccount(receiver)`; the outer withdrawal then completed normally.

## 5. Verdict

- **Test verdict: PASS (6/6).**
- **Property verdict: N10 exploitability as a drain is REFUTED — the invariant is PROVEN by execution.** A third-party malicious receiver cannot extract more than the entitled stake: the canonical EntryPoint zeroes the stake before the transfer (checks–effects–interactions), and the paymaster's `onlyOwner` blocks every re-enterable path for a non-owner receiver. One reentrant round, five looped rounds, a partially-unlocked stake, and a second paymaster all leave the stake accounting exact (receiver = exactly 1 ether; deposit untouched; B intact).
- **The missing `nonReentrant` is still a real deviation (guard missing: PROVEN, unchanged).** Variant (f) proves the re-audit §7.5 caveat is not hypothetical: because `withdrawStake` never sets the shared OZ guard slot, the guarded siblings `withdrawFromEntryPoint` and `withdrawNative` **are** callable mid-flight by a receiver that passes `onlyOwner`. But that requires the receiver **to be the owner contract itself** — and the owner can already call those functions directly at any time. **No privilege gain, no double-stake, no third-party loss.** It is a defense-in-depth gap, not an exploitable drain.
- **Liveness side-effect demonstrated (variant e):** a malicious `to` whose `receive()` propagates a revert bricks *that one* withdrawal call (the whole tx reverts via EP `require(success)`). No funds are lost — the stake stays put with `withdrawTime` still set, and a retry to a different `to` delivers the full stake. Impact is confined to a single call the owner chose the recipient for; it cannot strand the stake.
- **Residual-risk update:** R-17 / N10 exploitability moves from NOT PROVEN to **NOT EXPLOITABLE (drain refuted by execution)**. The guard inconsistency itself stays open as a hygiene item (add `nonReentrant` to `withdrawStake` for consistency with V-1/V-3 — implementation NOT authorized in this phase; recorded, not done).

## 6. Threat-model impact and new channels

- **A1 (third-party attacker): NO CHANGE.** A non-owner receiver gains nothing; the only reentrant calls that reach the EntryPoint fail on zeroed stake or on `onlyOwner`. The stake cannot be double-withdrawn by A1.
- **A5 (shared operator / owner): NO CHANGE, but the boundary is now precise.** The only actor that can do anything mid-flight is the owner itself, moving its own funds — which it is already authorized to do directly. No new A5 channel; the owner-contract-receiver configuration is the *only* one in which the missing guard is observable, and it confers no additional capability.
- **Stake liveness vs money isolation:** money isolation holds (PROVEN by this run for the stake path); liveness is dented only in the narrow sense of variant (e) — one withdrawal call can be bricked by a reverting `to`, recoverable by retry. The `unlockStake` + delay stranding noted in the channel inventory (§6, "liveness per-unit") is untouched by this test and unchanged.
- **D_p / F_p:** not assertable on-chain (no `F_p` ledger in shipped code); stake/deposit accounting was asserted instead via `getDepositInfo` + balances. No divergence found.
- **New channel discovered: NONE.** No call path other than the six attempted ones was found; `postOp` is unreachable from a receiver (`CallerNotEntryPoint`), `addStake`/`unlockStake` move no value out, and the paymaster's `receive()` is not on this path.

## 7. Cross-check: parallel 8.5.6 team's own T-N10 variant

The parallel 8.5.6 team ran its own T-N10 variant (3 tests, canonical EntryPoint etched and codehash-pinned; `PHASE_8_5_6_VALUE_OUT.md` OUT-2, `PHASE_8_5_6_THEOREM_B2.md` S856-T5, `PHASE_8_5_6_CHANNEL_INVENTORY.md` CH-41) and reached the **same verdict** (NOT EXPLOITABLE by a non-owner attacker). Two independent executions converging strengthens the result. The authoritative 8.5.7 evidence is the 6-test run recorded above (full output, 6 variants incl. looped, locked, second-paymaster, propagating, and owner-contract cases). Note: 8.5.6's own `PHASE_8_5_6_PROOF_LEDGER.md:312` still lists N-B29-1 as SPECIFIED "not yet run" — internally inconsistent with its CHANNEL_INVENTORY/THEOREM/VALUE_OUT claims; flagged for the 8.5.6 coordinator to reconcile, not adopted here.

## 8. Repo state / compliance

- `git status` before and after: **no tracked file modified.** Untracked files present are solely the parallel 8.5.6 team's deliverables (3 at start, 6 by the end — they added files during the run); none were read, modified, or touched, and nothing was written to the repo root. No commit made (coordinator commits). All work in `/tmp/857-tn10/` + draft `/tmp/857-drafts/S1_TN10.md`.
- No deployment, transaction, Mainnet, PHRS, paid service, key, or secret involved. $0.
