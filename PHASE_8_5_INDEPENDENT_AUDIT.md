# Phase 8.5 — Independent Security Audit

**Project:** Pharos GasPass (Pharos Atlantic Testnet only, chain ID 688689)
**Audit date:** 2026-12-07
**Auditors:** Three independent auditor-sergeants, coordinated by an independent coordinator. None of the auditors wrote the implementation, the Phase 8.4 remediation, or the Phase 8.4.1 fix pass.
**Repository state audited:** HEAD `bc61aed` (Phase 8.4.1 fix pass), working tree clean before and after the audit.
**Scope:** Entire repository, including all Phase 8.4 and Phase 8.4.1 changes.

## 1. Auditor independence and method

This audit was performed by agents who did not implement any GasPass code. No source file, configuration, test, or deployment script was modified during the audit. No contract was deployed, no transaction was broadcast, no wallet was connected or imported, no private key or seed phrase was requested, read, or exposed. No Mainnet access was used.

Method:

- Read all Phase 8.4 deliverables, the Phase 8.4.1 fix report, the Phase 8.3 security audit, the ERC-7562 remediation design, and the Phase 8.2 architecture decision — then verified every important claim against the actual source code and reproducible test evidence. Prior reports were treated as claims, not facts.
- Read the contracts (`GasPassPaymaster.sol`, `GasPassRegistry.sol`, `SponsorshipPolicy.sol`, `GasStreamController.sol`, `SponsorshipReservation.sol`, `GasPassNFT.sol`, `SelfDefendingController.sol`, `IEntryPointV07.sol`), the SDK (`sdk/src/`), and the dashboard (`app/src/`) directly.
- Ran the full local test suites independently (three separate runs of the Foundry suite, SDK Vitest, dashboard typecheck/build, ABI regeneration, secret/Git scan, TIMESTAMP opcode scan). No test count was copied from a prior report.
- Probed two suspected vulnerabilities empirically against the real canonical EntryPoint v0.7.0 bytecode (etched from `tests/fixtures/entrypoint-v07-runtime.hex`, codehash independently verified with `cast keccak` = `0x8db5ff695839d655407cc8490bb7a5d82337a86a6b39c3f0258aa6c3b582fc58`). Probe tests were written only in a disposable copy under `/tmp/gaspass-probe/`; the repository working tree is untouched.

## 2. Executive summary

**Verdict: FAIL.** Two confirmed Critical vulnerabilities, one High, three Mediums, twelve Lows, and eight Informationals. See `PHASE_8_5_DEPLOYMENT_VERDICT.md` for the formal verdict.

The Phase 8.4 / 8.4.1 remediation work is real and largely holds: the test suite passes exactly as claimed (558/0/2, fuzz 1000), the mandatory-reservation enforcement, the stream checkpoint design, the SDK P0 gas fix, and the 116-byte `paymasterData` format were all independently confirmed in code and in tests. The audit does not dispute the local test evidence.

What the audit refutes is the claim that no Critical or High findings remained:

- **8.5-CRIT-1 (validUntil = 0 bypass):** `_packValidationData` clamps only downward. A caller-supplied `validUntil = 0` passes every expiry clamp (policy, authorization, token, stream-end, reservation), and the EntryPoint treats `validUntil == 0` as "no expiry". Every expiry guarantee built in Phases 8.3–8.4.1 (R2/R3/R4, F-EPOCH-1) is defeated for this one input. Proven empirically: an op with `validUntil = 0` executed against a policy expired 900 seconds earlier, via the real EntryPoint bytecode. The fix is small (reject `callerValidUntil == 0` on the 116-byte path), but it must be made and regression-tested before any deployment.
- **8.5-CRIT-2 (self-created-policy deposit drain):** `createPolicy` allows any address to create a policy naming itself as sponsor; the sponsor can activate it and authorize their own account; the paymaster validates any ACTIVE policy whose `paymaster` field points at it, with no allowlist and no funding/escrow check. An attacker can drain the paymaster's entire shared EntryPoint deposit (all sponsors' funds) with no victim sponsor involved. Proven empirically. The fix is a design decision (admin-gated policy creation and/or per-policy funding and/or a paymaster-side policy allowlist, plus enabling the defender's global caps as a backstop), not a one-line patch.

Additional findings: the postOp gas floor headroom is inadequate (570,717 measured vs 600,000 floor = 4.9%, and the unmeasured revoke-tripwire / settle-revert variants eat further into it) — **8.5-HIGH-1**, recommend raising the floor to 650,000. ERC-7562 safe-mode compliance is **not established** (non-associated storage reads, unenforced stake, live legacy TIMESTAMP path, foreign entitlement token code on the validation path, no live tracer proof) — **8.5-MED-1**. Validation has no try/catch around defender/registry reads — a reverting defender bricks all sponsorship — **8.5-MED-2**. A rotated-out registry keeps `authorizedSpenders` rights on the stream controller — **8.5-MED-3**.

Twelve Low findings (reservation-client cache staleness, per-reservation grief bound correction, arbitrary `streamId` at `reserve()`, reservation ignoring sponsor budget/daily spend, fail-open `_reservationExpiry` degradation, split postOp settlement, cross-product allowlist, stream spend outside the daily ledger, legacy context fallback, entitlement-token admin surface) and eight Informational items (including the two documented 8.4.1 incidentals: missing `RESERVATION_ERROR` README row, missing dashboard `ZeroAddress` mapping).

## 3. What was confirmed

- Forge suite: **558 passed, 0 failed, 2 skipped (560 total), 32 suites, fuzz 1000** — reproduced exactly by three independent runs.
- SDK Vitest: **136 passed, 0 failed, 10 files**. Dashboard typecheck + production build clean. Rejection tests 7/7, optimizer tests 19/19.
- ABI regeneration deterministic (4/4 byte-identical). Secret/Git scan clean (no remote, no tracked secrets).
- TIMESTAMP scan: 35 occurrences, all classified, bytecode counts match.
- F-STREAM-1, F-8.4-1, F-DEF-1, F-GUARD-1, F-OWN-1, F-SDK-RES-1, F-RES-GRIEF-1 mitigations: confirmed in code and tests.
- F-EPOCH-1 clamp mechanism: confirmed **for non-zero anchors only** (see §4).
- Gas numbers reproduced to the digit: validate worst 260,170; postOp worst success 540,960; postOp worst `opReverted` 570,717.
- EntryPoint fixture codehash independently verified.
- SDK cannot bypass mandatory reservation at the contract level; no security property depends on the SDK; demo/live dashboard separation is sound.

## 4. What was refuted or corrected

| Prior claim | Audit verdict |
|---|---|
| "No unresolved CRITICAL/HIGH/MEDIUM" (Phase 8.4/8.4.1) | **Refuted** — 2 Critical, 1 High, 3 Medium found |
| F-EPOCH-1 "enforcement is proven at admission level" (general) | **Refuted as a general claim** — holds for anchors > 0 only; `callerValidUntil = 0` defeats the clamp entirely (8.5-CRIT-1). The literal test (`hasValidReservation` returns false on a stale epoch) still fails by design |
| F-RES-GRIEF-1 bound "≤ maxSpendPerTx" | **Corrected** — the bound is per-reservation, not per-user; a reserver can lock a victim's full available quota via multiple hashes (8.5-LOW-4) |
| SDK README "FailedOp omitted from forge ABIs; SDK carries hardcoded fragment" | **Refuted (doc-only)** — generated ABIs contain `FailedOp`/`FailedOpWithRevert`; `errors.ts` composes the ABI, no hardcoded fragment (8.5-INFO-3) |
| Safe-mode (ERC-7562) compliance | **Could not verify — BLOCKED** (T13: no Debug-API tracer, no live bundler proof; non-associated storage reads + unenforced stake remain open) |
| Live Atlantic behaviour (per-tx gas limit, ERC-1155 on Atlantic, bundler acceptance) | **Could not verify — BLOCKED** (external, as stated in prior reports) |

## 5. Findings summary

Full register in `PHASE_8_5_FINDINGS.md`. Counts by severity:

| Severity | Count | IDs |
|---|---|---|
| Critical (confirmed) | 2 | 8.5-CRIT-1, 8.5-CRIT-2 |
| High | 1 | 8.5-HIGH-1 |
| Medium | 3 | 8.5-MED-1, 8.5-MED-2, 8.5-MED-3 |
| Low | 12 | 8.5-LOW-1 … 8.5-LOW-12 |
| Informational | 8 | 8.5-INFO-1 … 8.5-INFO-8 |

## 6. What must happen before any deployment

1. Close 8.5-CRIT-1: reject `callerValidUntil == 0` on the 116-byte path; add regression tests driving `validUntil = 0` through real `handleOps` for each clamp (policy/auth/token/stream/reservation). Do not "fix" by treating 0 as `now + window` — that would reintroduce TIMESTAMP on the new path.
2. Close 8.5-CRIT-2: make the design decision (admin-gated `createPolicy` and/or per-policy funding/escrow before activation and/or paymaster-side policy allowlist defaulting to deny; enable the defender's `globalSpendCap` / `spendRateThreshold` as a backstop). Re-audit after the change.
3. Close 8.5-HIGH-1: raise `POST_OP_GAS_FLOOR` to 650,000 in one coordinated change (contract + SDK + harness + tests + docs); add gas-profile coverage for the revoke-tripwire and settle-revert postOp paths. Never lower a floor.
4. Address the three Mediums (stake enforcement/documentation + legacy-flag flip plan + T13; defender/registry liveness single point of failure; registry rotation revoking old spender rights).
5. Re-run the full regression and obtain a fresh independent verdict. The external blockers (T13 live tracer verdict, Debug-API endpoint, testnet wallet + PHRS, competition link, git remote, per-tx gas limit) remain unchanged and still gate any live deployment.

## 7. Limitations

- Local audit only. Nothing in this report proves live ERC-7562 safe-mode compliance, live bundler compatibility, or successful Atlantic Testnet integration — those require the still-blocked T13 live verification.
- Probe tests for the two Criticals were run in a disposable `/tmp` copy against the real EntryPoint bytecode; the probes are described in `PHASE_8_5_FINDINGS.md` but are not committed to the repository (audit is read-only by design). Reproducing them requires re-creating the probe harness.
- The audit did not re-run the dashboard UI in a live browser; dashboard findings are from source inspection and the passing dashboard test suites.
