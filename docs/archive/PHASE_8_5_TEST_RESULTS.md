# Phase 8.5 — Independent Test Results

**Project:** Pharos GasPass (Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state:** HEAD `bc61aed`, working tree clean.

All numbers below were produced by the auditors themselves in this phase. **No test count was copied from a prior report.** Three independent runs of the Foundry suite were performed (one per auditor-sergeant); all three agree exactly on the counts.

## 1. Foundry

| Check | Command | Result |
|---|---|---|
| Foundry version | `forge --version` | 1.10.1, exit 0 |
| Build | `forge build` | exit 0 (pre-existing `vm.warp` lint warnings only) |
| Full suite, fuzz 1000 | `forge test --fuzz-runs 1000` | **558 passed, 0 failed, 2 skipped (560 total), 32 suites, exit 0** — run 1: 427 s; run 2: 314 s; run 3: 478 s (wall time varies on the shared-CPU box; counts identical) |
| Attack Arena | `forge test --match-contract "^AttackArenaTest$"` | **10/10, exit 0** |
| Adversarial | `forge test --match-contract "^RemediationAdversarialTest$"` | **17/17, exit 0** |
| Reservation race | `forge test --match-contract "^ReservationRaceTest$"` | **9/9, exit 0** |
| Reservation griefing | `forge test --match-contract "^ReservationGriefingTest$"` | **4/4, exit 0** |
| Stream checkpoint | `forge test --match-contract "^StreamCheckpointTest$"` | **18/18, exit 0** |
| Mandatory reservation | `forge test --match-contract "^MandatoryReservationTest$"` | **23/23, exit 0** (incl. 4 F-EPOCH-1 tests) |
| Phase 8.4 follow-ups | `forge test --match-contract "^Phase84FollowUpFixesTest$"` | **8/8, exit 0** |
| EntryPoint inclusion (real bytecode) | `forge test --match-contract "^EntryPointInclusionTest$"` | **18/18, exit 0** (incl. stale-epoch AA32 test) |
| Gas profiles Phase 8.4 | `forge test --match-contract "^GasProfilesPhase84Test$"` | **11/11, exit 0** |
| Context decode | `forge test --match-contract "^ContextDecodeFallthroughTest$"` | **2/2, exit 0** |
| Cross-feature | `forge test --match-contract "^CrossFeatureTest$"` | **8/8, exit 0** |
| Invariants | `forge test --match-contract "^GasPassInvariantTest$" --fuzz-runs 1000` | **9/9 invariants pass** (incl. `invariant_streamNeverExceedsCap`, `invariant_replayNeverDoubleCounts`) |

The 2 skipped forge tests are the live-gate tests requiring `GASPASS_LIVE_GATE_TEST=1` — correctly not run locally.

## 2. Gas measurements (reproduced)

| Path | Measured gas | Floor | Headroom |
|---|---|---|---|
| Validate, worst-case valid path | 260,170 | 300,000 | 39,830 (13.3%) |
| postOp, worst-case success | 540,960 | 600,000 | 59,040 (9.8%) |
| postOp, worst-case `opReverted` | **570,717** | 600,000 | **29,283 (4.9%)** |

The 570,717 figure is confirmed (reproduced exactly by two auditors). The measured `opReverted` path does **not** include the `_detectRevocation` tripwire firing (`SpendSettledAfterRevoke`, ~5k gas), a reservation-settle revert path, or a defender-report failure path. See finding 8.5-HIGH-1 in `PHASE_8_5_FINDINGS.md`.

## 3. ERC-7562 opcode scan

| Check | Command | Result |
|---|---|---|
| TIMESTAMP scan | `python3 scripts/erc7562_timestamp_scan.py` | exit 0 — **35 occurrences, all classified, bytecode counts match**; only validation-path residue is the legacy 84-byte path (`GasPassPaymaster.sol:1432`, flag-gated) |

The scan is necessary but not sufficient for safe-mode compliance — see finding 8.5-MED-1. No live bundler/tracer proof exists (T13 still blocked).

## 4. SDK

| Check | Command | Result |
|---|---|---|
| Typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | exit 0 |
| Vitest | `cd sdk && npx vitest run` | **136 passed, 0 failed, 10 files, exit 0** (incl. F-STREAM-1 3/3 with negative control) |

## 5. Dashboard

| Check | Command | Result |
|---|---|---|
| Typecheck | `cd app && npm run typecheck` | exit 0 |
| Production build | `cd app && npm run build` | exit 0 (chunk-size warning only, pre-existing) |
| Rejection tests | `cd app && npm run test:rejections` | **7/7, exit 0** |
| Optimizer tests | `cd app && npm run test:optimizer` | **19/19, exit 0** |

## 6. ABI consistency

| Check | Result |
|---|---|
| 4 ABI generators re-run + `md5sum -c` | **OK ×4, byte-identical**; `git status` clean afterwards |
| `SpendSettled` event | exactly 8 fields incl. `postOpGasReserveCost` in the contract event (`GasPassPaymaster.sol:473–489`) and both generated ABIs |
| `FailedOp` / `FailedOpWithRevert` | present in both generated ABIs (SDK inspection + app) and in viem's `entryPoint07Abi` |
| 116-byte `paymasterAndData` | `encodePaymasterAndData` / 64-byte `encodePaymasterData` half / `decodePaymasterData` (rejects non-64-byte input) matches the contract's `PAYMASTER_AND_DATA_LENGTH = 116` |

## 7. Secret and Git repository safety scan

| Check | Result |
|---|---|
| `git log`, `git remote -v`, `git ls-files` | HEAD `bc61aed`; **no remote configured**; working tree clean before and after the audit |
| `git grep` key/mnemonic patterns, `.env` search | **Clean** — no tracked `.env`/`.pem`/`.key`/mnemonic; only hit is the empty `PRIVATE_KEY=` placeholder in `.env.example` plus forge-std library code; no `.env` file on disk; no anvil default key in TS sources |
| `.gitignore` coverage | covers `.env`, `*.pem`, `*.key`, `*seed*phrase*`, `*.mnemonic` |

## 8. EntryPoint fixture verification (independent)

The inclusion tests etch the canonical EntryPoint v0.7.0 runtime from `tests/fixtures/entrypoint-v07-runtime.hex`. The codehash was independently verified with `cast keccak`:

```
0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58
```

This exactly matches the pinned codehash. The mock EntryPoint explicitly refuses `handleOps`.

## 9. Probe tests for the two Criticals (disposable copy only)

The two Critical findings (8.5-CRIT-1, 8.5-CRIT-2) were proven empirically with probe tests written **only in a disposable copy under `/tmp/gaspass-probe/`**, driven through the real canonical EntryPoint v0.7.0 bytecode. The repository working tree is untouched. Probes:

- `test_probe_validUntilZero_executes` — **PASSED** (op executed with `validUntil = 0`).
- `test_probe_validUntilZero_bypassesPolicyExpiry` — **PASSED** (op executed after `vm.warp(now+1000)` against a policy expired at `now+100`).
- `test_probe_attackerCreatesOwnPolicyAndDrainsDeposit` — **PASSED** (non-admin address created, authorized, and activated its own policy and executed a sponsored op, reducing `entryPoint.balanceOf(paymaster)`).

The probes are not committed to the repository (this phase is read-only by design). Reproducing them requires re-creating the probe harness in a disposable copy.

## 10. NOT RUN

- **Live Atlantic tests** (live-gate tests requiring `GASPASS_LIVE_GATE_TEST=1`, live EntryPoint round-trip, live bundler/tracer verification T13, per-transaction gas limit measurement): **NOT RUN** — they require a live network, a testnet wallet, PHRS, and a Debug-API endpoint, none of which this audit had or requested. These remain externally blocked, as stated in prior reports.
- **Live browser dashboard UI check:** **NOT RUN** — dashboard findings are from source inspection and the passing dashboard test suites.
