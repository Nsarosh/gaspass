# Phase 8.5 — Deployment Verdict

**Project:** Pharos GasPass (Pharos Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Repository state audited:** HEAD `bc61aed` (Phase 8.4.1 fix pass)
**Auditors:** Independent auditor-sergeants, coordinated independently of the implementation team.

## Verdict: FAIL

The audit found **two unresolved Critical vulnerabilities** (8.5-CRIT-1, 8.5-CRIT-2) and **one unresolved High** (8.5-HIGH-1), plus three Mediums, twelve Lows, and eight Informationals. Under the verdict rules, any unresolved Critical or High finding means **FAIL**.

## Why FAIL (not Conditional Pass)

- **8.5-CRIT-1 — `validUntil = 0` bypasses every expiry clamp.** Proven empirically against the real EntryPoint v0.7.0 bytecode. Every expiry guarantee built in Phases 8.3–8.4.1 is defeated by a single input value the contract never rejects. The fix is small, but it is not yet made, and no deployment may proceed with an expiry bypass live in the paymaster.
- **8.5-CRIT-2 — Anyone can self-create a policy bound to the live paymaster and drain its shared EntryPoint deposit.** Proven empirically. The deposit is a single shared pool with no per-policy funding, no allowlist, and no admin gate on policy creation. A deployment with real PHRS in the deposit would be drainable by any address. The fix requires a design decision first.
- **8.5-HIGH-1 — PostOp gas floor headroom is inadequate (4.9%).** The measured worst-case `opReverted` postOp (570,717) leaves 29,283 gas under the 600,000 floor, and the unmeasured revoke-tripwire / settle-revert variants eat further into it. The failure mode is silent-ish accounting loss (deposit charged, ledgers unrecorded, reservation locked ≤ 1 h).

A Conditional Pass requires no unresolved Critical or High findings. That condition is not met.

## What this verdict does and does not mean

- **It does not mean the project is worthless.** The local test evidence is genuine and was reproduced exactly (558/0/2 forge, 136/136 SDK, dashboard clean). The Phase 8.4 / 8.4.1 remediation work is real: mandatory reservation enforcement, the stream checkpoint design, the SDK P0 gas fix, and the 116-byte `paymasterData` format all hold under independent inspection.
- **It does not prove live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration.** Nothing in this audit does — those require the still-blocked T13 live verification, and this verdict is a FAIL regardless.
- **It does not authorize deployment.** Do not deploy. Do not fund the paymaster with real PHRS. Do not run a live UserOperation against these contracts until the Criticals are fixed and re-audited.

## Conditions for a re-audit to pass

1. **Close 8.5-CRIT-1:** reject `callerValidUntil == 0` on the 116-byte path in `_parseUserOp`; add regression tests driving `validUntil = 0` through real `handleOps` for each clamp (policy/auth/token/stream/reservation). Do not "fix" by treating 0 as `now + window`.
2. **Close 8.5-CRIT-2:** make and implement the design decision — admin-gated `createPolicy` and/or per-policy funding/escrow before activation and/or paymaster-side policy allowlist defaulting to deny; enable the defender's `globalSpendCap` / `spendRateThreshold` as a backstop. Add regression tests proving a non-admin cannot create a policy that spends the deposit.
3. **Close 8.5-HIGH-1:** raise `POST_OP_GAS_FLOOR` to 650,000 in one coordinated change (contract + SDK + harness + tests + docs); add gas-profile coverage for the revoke-tripwire and settle-revert postOp paths. Never lower a floor.
4. **Address the three Mediums:** 8.5-MED-1 (stake enforcement/documentation + legacy-flag flip plan + T13), 8.5-MED-2 (defender/registry liveness single point of failure), 8.5-MED-3 (registry rotation revoking old spender rights).
5. **Address or explicitly accept the twelve Lows and eight Informationals** with a recorded decision for each.
6. **Re-run the full regression** (forge + fuzz 1000, SDK, dashboard, ABI reconciliation, TIMESTAMP scan) and **obtain a fresh independent verdict**. A fix pass by the implementation team alone is not sufficient — the Criticals must be re-proven closed by an independent audit.

## External blockers (unchanged, still gate any live deployment)

- T13 live safe-mode verdict — **BLOCKED** (needs a Debug-API endpoint).
- Testnet deployer wallet — **BLOCKED** (needs the user, via a secure channel, never chat).
- PHRS funding — **BLOCKED** (needs the user).
- Alternate Atlantic RPC account key with Debug API + block-hash-object support — **BLOCKED** (needs the user).
- Official competition link/source, or standalone-build confirmation — **BLOCKED** (needs the user).
- Git remote URL — **BLOCKED** (needs the user).
- Per-transaction gas limit — **UNMEASURED** (needs live verification).
- Legacy 84-byte paymasterData flag flip — requires an on-chain owner transaction after deployment.

## Evidence

- Full audit: `PHASE_8_5_INDEPENDENT_AUDIT.md`
- Findings register: `PHASE_8_5_FINDINGS.md`
- Independent test results: `PHASE_8_5_TEST_RESULTS.md`
- Prior reports verified (not trusted): `PHASE_8_4_IMPLEMENTATION_REPORT.md`, `PHASE_8_4_TEST_RESULTS.md`, `PHASE_8_4_SECURITY_AUDIT.md`, `PHASE_8_4_RESERVATION_THREAT_MODEL.md`, `PHASE_8_4_STREAM_CHECKPOINT_DESIGN.md`, `PHASE_8_4_TIMESTAMP_SCAN.md`, `PHASE_8_4_GAS_REPORT.md`, `PHASE_8_4_OPEN_BLOCKERS.md`, `PHASE_8_4_1_FIX_REPORT.md`
