# Phase 8.5 Re-Audit — Independent Test Results

**Project:** Pharos GasPass (Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state:** HEAD `7305845`, working tree clean before and after all runs.

Every count below was run by the re-audit sergeants themselves. No fix-team count was copied. Three separate full-suite runs matched exactly.

## 1. Foundry — full suite (all three sergeants, independently)

| Check | Command | Result |
|---|---|---|
| Foundry version | `forge --version` | 1.10.1, exit 0 |
| Build | `forge build` | **exit 0** (pre-existing `vm.warp` lint warnings only) |
| Full suite, fuzz 1000 | `forge test --fuzz-runs 1000` | **601 passed, 0 failed, 2 skipped (603 total), 34 suites, exit 0** (~346–499 s across runs) |
| Invariants | `forge test --match-contract "^GasPassInvariantTest$" --fuzz-runs 1000` | **9/9 pass** (256 runs, 128,000 calls, 0 reverts) |
| Attack Arena | `forge test --match-contract "^AttackArenaTest$"` | **10/10**, exit 0 |
| Adversarial | `forge test --match-contract "^RemediationAdversarialTest$"` | **17/17**, exit 0 |
| Reservation race | `forge test --match-contract "^ReservationRaceTest$"` | **9/9**, exit 0 |
| Gas profiles | `forge test --match-contract "^GasProfilesPhase84Test$" -vv` | **13/13**, exit 0 |
| CRIT-1 targeted | `forge test --match-test "test_crit1"` | **7/7**, exit 0 |
| CRIT-2 allowlist | `forge test --match-contract "^PolicyAllowlistTest$"` | **10/10**, exit 0 |
| Phase85Sergeant3Test + PolicyAllowlistTest | (Sergeant 2 batch) | **33/33**, exit 0 |
| Sergeant-3 regressions | `forge test --match-contract Phase85Sergeant3Test` | **23/23**, exit 0 |

Baseline comparison: Phase 8.5 reported 558 passed / 0 failed / 2 skipped (32 suites). This re-audit: **601 passed / 0 failed / 2 skipped (34 suites)** — the +43 tests are the Phase 8.5.1 fix-pass additions. The 2 skipped are the live-gate tests requiring `GASPASS_LIVE_GATE_TEST=1` — correctly not run locally.

## 2. Independent probes (Sergeant 1, disposable `/tmp` copy only)

16 fresh probe tests in `/tmp/gaspass-reaudit85/tests/probe/Reaudit85.t.sol`, driven through the real canonical EntryPoint v0.7.0 bytecode (etched fixture, codehash asserted in probe `setUp` == `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`).

| Probe set | Command | Result |
|---|---|---|
| CRIT-1 + CRIT-2 probes | `forge test --match-contract Reaudit85ProbeTest` (in `/tmp` copy) | **16 passed, 0 failed** (8 CRIT-1 + 8 CRIT-2) |
| CRIT-1 sensitivity | Fix line `:1448` disabled in `/tmp` copy only | **6/8 C1 probes fail** (ops execute) — probes are load-bearing; paymaster restored byte-identical (`diff` clean) |
| CRIT-2 sensitivity (allowlist) | Enforcement `:1491` disabled in `/tmp` copy only | **3/8 C2 probes fail** (ops execute); restored byte-identical |
| CRIT-2 sensitivity (admin gate) | `NotAdmin` gate disabled in `/tmp` copy only | Self-create probe fails; restored byte-identical |

Repo untouched by all probes (`git status` clean, HEAD `7305845`).

### Infrastructure note (Sergeant 1, reported honestly)
`/tmp` is a 512 MB tmpfs. The full repo copy (436 MB, mostly `app/` + `sdk/` `node_modules`) filled it, and the first TIMESTAMP scan run failed with `No space left on device (os error 28)` on `forge build`. `node_modules`/`out`/`cache` were deleted from the `/tmp` copy only (freed to 344 MB available), the scan then passed. The 16 probes had already run successfully before the disk filled. No repo files were touched.

## 3. Gas measurements (re-run independently)

### Sergeant 2 (`GasProfilesPhase84Test`, 13/13)

| Path | Measured | vs floor | Headroom |
|---|---|---|---|
| Validate worst-case valid | 263,370 | floor 300,000 | 36,630 (13.9%) |
| postOp success base | 383,950 | — | — |
| postOp worst-case valid | 560,325 | 89,675 | 16.0% |
| **postOp worst-case `opReverted` (binding)** | **590,104** | **59,896** | **10.1% over measured / 9.2% of floor** |
| postOp revoke-tripwire + `opReverted` (new test 11) | 565,984 | 84,016 | 14.8% |
| postOp settle-revert (new test 12) | 477,488 | 172,512 | 36.1% |
| postOp cancelled-stream revert / retry | 92,764 / 86,279 | — | — |

### Sergeant 2's probe (disposable `/tmp` copy)
Combined settle-revert + tripwire + `opReverted` (the one combination neither test 11 nor 12 measures): **489,646 gas** (headroom 160,354 / 32.7%), spend still recorded in full. Cheaper than plain `opReverted` because the tripwire early-returns, skipping the entitlement re-reads. Binding worst case remains plain `opReverted` at 590,104.

### Sergeant 3 (independent confirmation)
`forge test --match-contract GasProfilesPhase84Test -vv` (13/13, exit 0): worst-case `opReverted` **590,104** exactly as reported; tripwire+`opReverted` 565,984; settle-revert 477,488; worst success 560,325; validate worst 263,370.

### Sergeant 1 (independent confirmation)
`forge test --match-contract "^GasProfilesPhase84Test$" -vv` (13/13): validate worst 263,370; postOp worst valid 560,325; postOp worst `opReverted` **590,104** vs floor 650,000 → 59,896 (10.1%) headroom; settle-revert 477,488. Floor `POST_OP_GAS_FLOOR = 650_000` confirmed at `GasPassPaymaster.sol:471`.

### Floor coordination (verified by Sergeant 2)
`POST_OP_GAS_FLOOR = 650_000` at `contracts/GasPassPaymaster.sol:471` (history 500k → 600k → 650k, never lowered — confirmed via `git log -S`). Mirrored at `sdk/src/config.ts:74` (`650_000n`), `tests/helpers/GasPassHarness.sol:303`, `sdk/test/userop.test.ts:461`, `app/src/rejections.ts:164`, `app/src/policyOptimizer/engine.ts:39,371`, `docs/ARCHITECTURE.md:674`, `docs/GAS_REPORT.md` §12.5. Repo-wide grep for `600_000/600000` in live code returns only unrelated values; `GAS_REPORT.md` §3/§10/§11 tables still show 600,000 but are explicitly labeled historical (§12.5 note).

## 4. SDK

| Check | Command | Result |
|---|---|---|
| SDK typecheck | `cd sdk && npx tsc -p tsconfig.json --noEmit` | **exit 0** |
| SDK Vitest | `cd sdk && npx vitest run` | **exit 0 — 142 passed, 0 failed, 11 files** |

## 5. Dashboard

| Check | Command | Result |
|---|---|---|
| Dashboard typecheck | `cd app && npm run typecheck` | **exit 0** |
| Dashboard production build | `cd app && npm run build` | **exit 0** (pre-existing chunk-size warning only) |
| Dashboard rejections | `npm run test:rejections` | **exit 0 — 7/7** |
| Dashboard optimizer | `npm run test:optimizer` | **exit 0 — 19/19** |

## 6. ABI, opcode, secret and Git scans

| Check | Command / method | Result |
|---|---|---|
| ABI consistency | All 4 generators re-run in place + `md5sum -c` on the 3 tracked files | **OK ×3, byte-identical; `git status` clean afterwards** |
| ERC-7562 TIMESTAMP scan | `python3 scripts/erc7562_timestamp_scan.py` | **exit 0 — 35 occurrences, all classified, bytecode counts match**; only validation-path residue is the legacy `:1715` |
| Secret scan | `git grep` key/mnemonic/private-key patterns over tracked files; `git ls-files` secret filenames; `.env` search | **Clean** — only documentation mentions + `.gitignore` entries; empty `PRIVATE_KEY=` placeholder in `.env.example`; no `.env` file; anvil well-known test keys only in `sdk/examples/local-deploy.ts`, header-documented local-only |
| Git safety | `git status`, `git remote -v`, `git log` | **Working tree clean before and after; HEAD `7305845`; no remote configured** |

## 7. NOT RUN (with reasons)

| Check | Reason |
|---|---|
| Live Atlantic tests (live-gate tests, live EntryPoint round-trip, T13 tracer, per-tx gas limit) | Require a live network, testnet wallet, PHRS, and a Debug-API endpoint — none of which any auditor had or requested. Same external blockers as Phase 8.5. |
| Live-browser dashboard check | Requires live deployment + wallet; externally blocked, unchanged. |
| Live-accrual / no-checkpoint postOp regimes re-measurement | Not re-measured in 8.5.1 (GAS_REPORT §12.5 admits this); 8.4 numbers 536,308 / 505,761 + ~19k growth ≈ 555k / 525k, still under the floor, but that is arithmetic, not measurement. Recommend re-measuring both regimes before any deployment. |

## 8. Stop conditions

None triggered in any sergeant session. No test broadcast a transaction, no wallet or private key was requested or used, no source file was modified (all probes in disposable `/tmp` copies, deleted after use).
