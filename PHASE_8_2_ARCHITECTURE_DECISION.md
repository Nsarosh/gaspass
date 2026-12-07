# Phase 8.2 — Architecture Decision

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07. **Phase:** 8.2, Phase 6.
**Mode:** Research, architecture analysis, local experiments, read-only RPC. No deployment, no transactions, no private keys, no Mainnet.
**Status key:** VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED.

**Mission question:** can GasPass achieve genuine, secure ERC-4337 sponsorship on Pharos Atlantic Testnet using a safe-mode bundler?

**Answer: NO — not today. BLOCKED.** Two independent gates block it, and neither is a matter of opinion:

1. **External gate (infrastructure):** no endpoint known to this phase answers `debug_traceCall` with a JavaScript tracer on Atlantic. Public RPC: −32012, re-proven live with both `callTracer` and JS-tracer variants. Pharos docs: `callTracer`-only. GetBlock: `callTracer`-only by its own statement. ZAN and Alchemy are unprobed leads that require credentials the project does not have.
2. **Internal gate (code):** GasPass validation is not ERC-7562-clean even if an endpoint appeared tomorrow. `TIMESTAMP` executes directly in the paymaster frame (`GasPassPaymaster.sol:979,1142`) and transitively in every registry/defender/stream/reservation read, and staking does not lift opcode bans. A safe-mode bundler would reject GasPass UserOps on the first trace.

This document compares the three candidate approaches, selects the safest viable architecture, and lists exactly what must change before the first live UserOperation.

Evidence base: `PHASE_8_2_BUNDLER_FEASIBILITY_REPORT.md` (Phase 1 reproduction + Phase 2 infrastructure research), `ERC7562_REMEDIATION_DESIGN.md` (Phase 3), `UNSAFE_MODE_THREAT_MODEL.md` (Phase 4), `SDK_GAS_ESTIMATION_P0_ANALYSIS.md` (Phase 5).

---

## 1. The three approaches

### A. Safe-mode self-hosted bundler with compatible Debug API

Self-host Rundler (v0.10.1, or v0.11.0 — re-decide at install time) or Alto against an Atlantic RPC endpoint that serves `debug_traceCall` with a JavaScript tracer, with the paymaster staked (≥1 PHRS, 1-day unstake delay) and full ERC-7562 simulation enforcement.

### B. Protocol-compatible redesign of GasPass validation

Implement the redesign in `ERC7562_REMEDIATION_DESIGN.md` (R1–R10): caller-supplied `validUntil` in 116-byte `paymasterData`, `validUntil` clamping to policy/auth/token/stream-end expiries, stored-epoch bucketing for daily/window counters and reservation expiry, staking mandatory, pre-validation reservation as the default SDK path, `postOp` detection event. Stream accrual remains the single TIMESTAMP residue, isolated behind the end-time clamp + staking + a specified checkpoint-accrual fallback.

### C. Restricted unsafe/private-mempool architecture with independent sponsor protections

Self-host Rundler with `ENABLE_UNSAFE_FALLBACK=true` (or `--unsafe`) or Alto with `--safe-mode false`, bundler reachable only from the trusted app (localhost / firewall / private network), nonzero policy caps, small deposit and builder float, bundler-log monitoring and deposit reconciliation. On-chain paymaster checks remain the only enforcement layer; there is no tracer policing.

**B and A are not alternatives — B is a prerequisite for A.** A safe-mode bundler enforces ERC-7562; GasPass validation currently violates it. Approach A without B fails at the first simulation. Approach B without A has no transport to prove itself against (T13 live verdict). The decision is therefore about sequencing and about what, if anything, may run before both are in place.

---

## 2. Comparison

| Dimension | A. Safe-mode bundler | B. Validation redesign | C. Unsafe / private mempool |
|---|---|---|---|
| **Security** | Highest — full ERC-7562 simulation enforcement (opcode + storage policing, reputation/stake gate, pre-admission DoS filter) | Preserves all money protections (DP-1: quota, budget, `maxSpendPerTx`, gas bound, allowlist, policy/auth/entitlement, stream wiring, reservation deduction stay in validation); expiry enforcement moves to EntryPoint-enforced `validUntil` (AA32); closes the token-expiry gap (V-GAP-1) | On-chain paymaster checks still bind; no pre-admission filter; flood risk if :3000 is ever exposed; single point of failure; stake gate disabled as documented for the smoke test |
| **Feasibility on Atlantic** | **BLOCKED today.** No JS-tracer `debug_traceCall` on any known endpoint. Leads: ZAN (debug_traceCall not blocked, Atlantic served — probe first once x402 credits exist), Alchemy (Debug API claimed, JS tracer unstated — probe once an API key exists). GetBlock ruled out for safe mode (callTracer-only). EntryPointSimulations deployment on Atlantic unknown (open check) | **Feasible — code work, fully specified.** R1–R10 are local contract + SDK changes with a 13-test verification plan (T1–T12 local, T13 live). No external dependency for implementation; the live verdict (T13) needs the same endpoint as A | **Feasible in principle, untested.** The flags exist and the ordinary `eth_*` surface is live, but no bundler instance was run in this phase (correctly — running an untrusted bundler on a live network was out of scope, and no Debug-API endpoint exists to point one at) |
| **Engineering effort** | Low once the endpoint exists: self-host Rundler or Alto, chain-spec from measured values (1,000,000,000 block gas limit; per-tx limit still UNMEASURED), stake paymaster, run T13 | Medium: one change set for R1+R2+R3 (paymaster + registry, shared `_packValidationData`), one for R5+R6 (stored epoch), R8 SDK default, R4 clamp, R9 event; plus SDK 116-byte `paymasterData` (breaking change, must ship with the SDK gas-floor fix, §4) | Lowest to first UserOp: self-host, firewall, nonzero caps, small deposit/float, monitoring |
| **Infrastructure requirements** | Bundler host + Debug-API RPC credentials + PHRS for deposit (≥ budget) + stake (≥1 PHRS) + builder float | None new (same contracts, redeployed); adds a stored-epoch `rollover()` as an ops dependency (monitor liveness) | Bundler host + firewall + small float/deposit + bundler-log monitoring + deposit reconciliation |
| **Sponsor-loss risk** | Lowest (tracer + staking + on-chain caps) | Unchanged or slightly better: token-expiry clamp closes V-GAP-1; N-op race bound made explicit ((N−1) × `maxSpendPerTx`, corrected from the pairwise bound); pre-reservation closes it exactly for reserved ops | Bounded by caps — pairwise `sponsorBudget + 1 × maxSpendPerTx` per policy; N-op (N−1) × `maxSpendPerTx`; wider race + griefing + flood exposure; `0 = unlimited` config on any axis voids that axis's bound entirely |
| **ERC-7562 compliance** | Full, **but only together with B** — A alone does not fix TIMESTAMP in validation | Near-clean after redesign; only the stream-accrual TIMESTAMP residue remains, with a specified checkpoint-accrual fallback if the live tracer rejects | None — no simulation enforcement by design |
| **Maintainability** | Standard ERC-4337 stack, well-understood; version pins must be re-decided at install (Rundler v0.10.1 vs v0.11.0; Alto version conflict 0.0.19 vs 0.0.21 vs "1.2.8" unresolved) | Adds stored-epoch rollover as an ops dependency and a time-boxed 84→116-byte `paymasterData` migration; removes the TIMESTAMP debt permanently | Documented time-boxed deviation; must be retired the day a Debug-API endpoint answers; risk of the deviation becoming the steady state if nobody re-tests safe mode |

---

## 3. Decision

### Selected architecture: **B + A, in that order — with C permitted only as a time-boxed testnet integration test**

1. **Implement B first.** The protocol-compatible validation redesign (`ERC7562_REMEDIATION_DESIGN.md` R1–R10, verification T1–T12) is the required code path. It is the only approach that makes GasPass *capable* of safe-mode sponsorship, and its fixes (token-expiry clamp, stored-epoch bucketing, explicit race bounds) improve correctness in every mode, including unsafe mode.
2. **Target A as the transport.** Once B is implemented and a Debug-API endpoint is secured (ZAN probe first, Alchemy second), self-host Rundler (safe mode) and run the T13 live verdict: stake the paymaster, submit a GasPass UserOp in each configuration (base / +entitlement / +stream / +reservation / +defender), and record the exact verdict per configuration. If the tracer rejects on the stream-accrual residue, implement the specified checkpoint-accrual fallback (R4) — do not document the residue away.
3. **C is approved ONLY as a time-boxed testnet integration-test mode**, under all six conditions in `UNSAFE_MODE_THREAT_MODEL.md` §A.7 (firewalled :3000; testnet-only key, small float, small deposit sized to the demo; nonzero caps on every axis; stake restored before any repeated use; bundler-log monitoring + deposit-vs-`SpendSettled`+`PostOpReverted` reconciliation; safe mode re-tested the day any endpoint answers `debug_traceCall` with a JS tracer). It is explicitly **not** the steady state, not a production design, and must never be presented as one. The mode buys the ability to submit transactions today; the price is that the mempool's safety properties rest entirely on firewall rules and policy caps, with no second layer.

### What is NOT selected

- **A alone** — impossible: the bundler would reject GasPass ops on TIMESTAMP before any other check matters.
- **C as the architecture** — rejected: it abandons ERC-7562 enforcement by design, and its safety rests on firewall rules the repo does not enforce (nothing in the repo protects port 3000; "trusted-app only" is a topology property, not a protocol property).
- **Removing checks to pass simulation** — rejected (unchanged from Phase 8.1): the checks are the product.

### If none is currently viable — explicit statement

**For genuine, secure ERC-4337 sponsorship in safe mode on Atlantic, no approach is currently viable: BLOCKED.** The blockers are external (no JS-tracer Debug-API endpoint; needs user credentials to probe) and internal (validation not yet ERC-7562-clean; needs the B implementation). The B + A path above is the viable *route* to viability, not viability itself. The first live UserOperation must not be attempted until §4 is complete.

---

## 4. What must change before the first live UserOperation

Ordered by dependency. Items 1–5 are code/docs work requiring no user input; items 6–8 need the user; item 9 is the live proof.

| # | Change | Why / evidence | Status |
|---|---|---|---|
| 1 | **SDK P0 gas-estimation fix** (`SDK_GAS_ESTIMATION_P0_ANALYSIS.md` §4 + 10 regression tests) | Without it the default SDK path throws `PmVerificationGasTooLow(100000, 300000)` at estimation — before anything is signed. Blocks the first live UserOp in *every* mode, safe or unsafe. Root cause: 100k/50k placeholders predate the 300k/500k paymaster floors and were never updated. | BLOCKED (fix proposed, not implemented — no production code changes were permitted in this phase) |
| 2 | **ERC-7562 redesign R1–R10** (`ERC7562_REMEDIATION_DESIGN.md`) + tests T1–T12 | Required for safe mode; improves correctness in all modes. Implementation order: R7 (ops — stake, no code) → R1+R2+R3 → R5+R6 → R8 → R4 clamp → R9 → T1–T12. Ship the 116-byte `paymasterData` change together with the §4 fix above (both touch `encodePaymasterAndData` / `_parseUserOp`). | BLOCKED (design complete, not implemented) |
| 3 | **SDK reservation client** (R8) | Without it, pre-reservation is dormant (zero `reservation` references in `sdk/src` outside generated ABIs) and every op races, bounded only by (N−1) × `maxSpendPerTx`. | BLOCKED (known MEDIUM since Phase 8.1) |
| 4 | **`IEntryPointV07.sol`: add `getDepositInfo`** | Needed to verify stake/deposit on-chain before any safe-mode submission; the local interface lacks it (verified by grep). | BLOCKED (not implemented) |
| 5 | **Doc corrections** | `docs/BUNDLER.md:115` Rundler licence is LGPL-3.0/GPL-3.0, not Apache-2.0; `docs/BUNDLER.md` §5.1 still carries the contradicted 80M/16.7M chain-spec placeholders (measured: block gas limit 1,000,000,000; per-tx limit UNMEASURED); "12 selectors" is a miscount, it is 11; Rundler v0.10.1 supports EP v0.6/v0.7 only; `ARCHITECTURE.md` §4 Invariants I/II must state the pairwise bound and the N-op generalisation. | DONE (Phase 8.3, Sergeant 3 — all applied; see also the AA22→AA32 correction and the T4 inclusion-time-validation corrections to `ARCHITECTURE.md` §4 V/VII, §5.1, §5.2, and the reservation-client + token-expiry-gap updates to `UNSAFE_MODE_THREAT_MODEL.md` §A.5) |
| 6 | **Debug-API endpoint probe** (ZAN x402 credits first, Alchemy API key second) | The external gate for safe mode. Probe must answer: does `debug_traceCall` work, and does it accept a JavaScript tracer? GetBlock is already ruled out for safe mode (callTracer-only). Same key also unblocks the `forge script` environment blocker (block-hash objects rejected on the public RPC). | BLOCKED (needs user credentials) |
| 7 | **Testnet deployer wallet + PHRS funding** | Wallet via a secure channel, never chat. Funding covers: 7 contracts ≈ 0.0165 PHRS at the measured 1 gwei base fee, plus paymaster deposit (≥ budget), plus ≥1 PHRS stake (1-day unstake delay; faucet-limited accumulation is itself a multi-day task — verify the faucet before promising a date), plus a small builder float. | BLOCKED (needs user) |
| 8 | **Competition link/source, or standalone confirmation; git remote URL** | B1 unchanged: no official "Gasless Sponsorship competition" exists in any source searched. B14 residual: 3 local commits, no remote, nothing pushed. | BLOCKED (needs user) |
| 9 | **T13 live safe-mode verdict** | Stake the paymaster, run Rundler in safe mode against a JS-tracer endpoint, submit a GasPass UserOp in each configuration, record the exact verdict per configuration. Expected after B: acceptance in all configurations except possibly the stream-accrual residue — which the test will confirm or refute. Then decide: checkpoint-accrual fallback (R4) vs. documented deviation. | NOT TESTED (blocked on items 2, 6, 7) |

**Unsafe-mode interim test (only if the user wants a first UserOp before items 6–9):** items 1, 3 (partial — reservation client not strictly required for a single-op smoke test, but the race bound then applies), 5 (caps discipline, not docs), and 7 (wallet + funding, small amounts) are required; items 2 and 6 are not. All six §A.7 conditions apply, the run is recorded as a documented, time-boxed deviation, and safe mode is re-tested the day an endpoint answers.

---

## 5. Status summary

| Item | Status |
|---|---|
| Safe-mode bundling on any known Atlantic endpoint | **BLOCKED** (no JS-tracer `debug_traceCall`; ZAN/Alchemy unprobed leads) |
| GasPass validation ERC-7562-clean | **BLOCKED** (TIMESTAMP in validation; redesign B specified, not implemented) |
| ERC-7562 remediation design | **VERIFIED** (complete, with file/line evidence, equivalence table, residual bounds, T1–T13 verification plan) |
| Unsafe-mode threat model | **VERIFIED** (assets, boundaries, actors, 8 scenarios, controls, sponsor-loss bound with N-op correction, 6-condition verdict) |
| SDK P0 gas-estimation root cause | **VERIFIED** (100k/50k placeholders predate the 300k/500k floors; 3 failure paths traced; fix proposal + 10 regression tests) |
| Unsafe-mode feasibility | **PARTIALLY VERIFIED** (flags exist, ordinary `eth_*` surface live — but no bundler instance was run; "feasible" is predicted, not tested) |
| First live UserOperation | **BLOCKED** (see §4) |
| Production readiness | **BLOCKED** (unchanged — local tests passing does not imply it) |

No live Pharos testnet evidence exists beyond the read-only RPC probes documented in `PHASE_8_2_BUNDLER_FEASIBILITY_REPORT.md`. No deployment, no transactions, no private keys were used in this phase. No production code was modified.
