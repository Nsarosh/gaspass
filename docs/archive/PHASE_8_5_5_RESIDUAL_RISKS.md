# Phase 8.5.5 — Residual-Risk Register

**Phase:** 8.5.5, coordinator synthesis.
**Repo:** `~/workspace/pharos-gaspass/`, HEAD `e6c549d`.
**Mode:** Remediation + reproducible testing ONLY. No repo file modified. No deployment, no live transaction, no Mainnet, no private key/seed/PHRS, no paid service. Budget $0.

## Reading key

- **Severity:** Critical (loss of funds or complete loss of the security property) / High (material loss or correlated availability failure) / Medium (bounded loss or single-policy impact) / Low (bounded, acknowledged, or operational).
- **Status:** OPEN (no mitigation shipped) / SPECIFIED (a mitigation is designed, not built) / ACKNOWLEDGED (bounded and accepted by design, with the bound stated) / CLOSED (demonstrated closed — none in this register).
- Nothing in this register is CLOSED. That is the point of the register.

## 1. Stop-condition risks (any one prohibits implementation)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-01 | O-E1: no A1-reachable real-`handleOps` `postOp`-revert trigger demonstrated | Critical | OPEN | The trigger class is real (mid-flight stream cancel/pause, demonstrated twice in real `handleOps` with deposit deltas), but it is owner-gated (A5) and unreachable by A1 in the default deployment. B-DRAIN v2's integration is therefore unproven, and the mechanism as delivered is unimplementable as specified (S1-N2: stored `SHORT_p` unwritable; `resetCap()` cannot clear). The honest path is closer (b): restate the float rule and carry B-DRAIN v2 as defence-in-depth. Until closer (b) is taken in writing or an A1-reachable trigger is produced, any deployment that relies on B-DRAIN v2 for its float bound is relying on an unproven mechanism. |
| R-02 | U-7: B-FUND has no complete closure | Critical | OPEN | Direct `depositTo` inflow is permissionless, unattributed, and spendable (demonstrated). Shared deposit double-counts (`F_p + F_q = 20 ether` vs 10 real). Direct deposit inflates the GATE-HOT allowance by exactly X. Dust-splitting evades any per-event rule. "Masker cannot recover X" is false (arbitrary `to`). `rebaselineDeposit()` as specified launders surplus. The 8.5.4 closer (a) — a count-based detector — is refuted as specified. The enforceable treatment (§7) is specified, not built. |
| R-03 | B2-9: channel enumeration refuted as complete | Critical | OPEN | Three cross-policy channels FAIL under the Option B topology itself (N3 shared reserver, N5 global entitlement-token swap, N6 NFT global pause), plus CH-12–CH-25 from the re-audit. Theorem B-2′ is withdrawn; B-2″ is restated, not proven. Any claim of "complete cross-policy isolation" is false. |

## 2. Mechanism risks (the designs that would close R-01–R-03)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-04 | B-DRAIN v2 D-3 bound omits the direct-deposit term | High | SPECIFIED | D-3 as stated is REFUTED. The restatement (`+ maskedAtMost_p`) is specified, not proven. Any float bound derived from D-3 inherits the omission. S-4 ("48h concern answered") must be re-derived once D-3 is restated. |
| R-05 | B-DRAIN v2 §9b redesign is prototype-only | High | SPECIFIED | The stateless validation-time gap check engages in a disposable prototype (tests 10–11). It has not been implemented in the real paymaster, not been proven in the real EntryPoint path, and not been adversarially tested. The redesign is not the delivered design. |
| R-06 | B-STALE v2 clock contradiction (blocks vs seconds) | High | OPEN | Pharos block time is undocumented. The heartbeat recency, timeout, and stale bound cannot be stated consistently until the clock is fixed to timestamps and the mirror pinned (closer 11). |
| R-07 | B-CONFIGURE v2 schema false vs shipped code | High | OPEN | `maxUsers` doesn't exist; window is `windowSeconds`; `maxSpendPerTx == 0` means unlimited; `feeCeiling` has no field; cap/threshold are global. Any configuration derived from the schema will misconfigure the shipped contracts. Rewrite required (closer 7). |
| R-08 | P-FREEZE-B freeze key unimplementable as specified | High | OPEN | `D_p > 0 OR R_p > 0` cannot be implemented as specified; `fundedPolicyCount` maintainability unproven. The freeze inventory's headline ("105 externally callable") is false (true total 151 / ≈197). |
| R-09 | GATE-HOT: `E_p` defined twice incompatibly | High | OPEN | No consistent `E_p` definition exists; D-1, GATE-HOT, and `SHORT_obs` cannot be re-derived until closer 1 is satisfied. |
| R-10 | Masking bound vs D-4 margin | Medium | OPEN | The proven gross masking bound (~0.0603 ether at R1) is ~15× the margin D-4 claims (0.00403 ether). The net is bounded by H, but D-4's arithmetic must be re-derived against the proven bound before it can be relied on. |

## 3. Channel risks (from the inventory)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-11 | N1: shared EntryPoint deposit (singleton topology) | Critical | OPEN | Any allowlisted policy spends any other policy's funding. Demonstrated. Closed only by a per-policy deployment that has no procedure. |
| R-12 | N2: shared defender breaker + spend buckets | High | OPEN | One policy's spend trips the breaker for all; one policy's spend blocks another's validation via the global cap. Demonstrated. Closed only by per-policy defenders (no procedure). |
| R-13 | N3: shared reserver | High | OPEN | One key `markFailed`s any policy's reservations. FAILS under both topologies — the design never scopes the reserver per policy. |
| R-14 | N5: global entitlement-token swap | High | OPEN | One admin call changes the entitlement gate for every token-gated policy, or unwires them all (`address(0)`). FAILS under both topologies. |
| R-15 | N6: NFT global pause | Medium | OPEN | One admin call blocks mints + transfers for every tokenId. FAILS under both topologies. |
| R-16 | N8: `postOp` failure-swallow → global-total divergence | Medium | OPEN | A failed `recordSpend` inside `postOp` is swallowed; the global total understates spend; other policies' caps admit spend that should be refused. Trigger: paymaster re-point while funded. Conditional on the M-A rewire under B. |
| R-17 | N10: `withdrawStake` without `nonReentrant` | Medium | OPEN | Guard missing, inconsistent with V-1/V-3. Exploitability NOT PROVEN — T-N10 is the cheapest next run. |
| R-18 | N4: stream controller global spender set (latent) | Medium | OPEN | `authorizedSpenders` is global per controller; `setRegistry` auto-authorises the new registry. No caller today — latent, not exercised. |
| R-19 | N7: paymaster pointer re-pointing | High | OPEN | `setRegistry`/`setDefender`/`setStreamController`/`setReservation` are owner-mutable (0 allowed for three of them). Conditional on P-FREEZE-B, which has no freeze in code. |
| R-20 | N11: ERC-1155 receiver callback | Low | ACKNOWLEDGED | Hook can call permissionless functions mid-transfer only. Bounded. |
| R-21 | N9/N12: shared clock + bundle atomicity | Low | ACKNOWLEDGED | Day-boundary simultaneity; rejection + re-bundle. No money effect. |
| R-22 | N13/N15: unattributed native/EntryPoint inflows | High | OPEN | Both inflow paths are permissionless and unattributed; see R-02. |

## 4. Custody / operator risks (new qualification from this phase)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-23 | **Pause-drain bypasses GATE-HOT custody** | Critical | OPEN | The §6.1 pause-drain moves deposit value to the EntryPoint beneficiary (the bundler), NOT to `sponsor(p)`. Custody bounds *withdrawals*; it does not bound *charges*. An operator who also runs the self-hosted bundler (the only bundler that exists for Atlantic) drains the deposit to its own beneficiary address through an owner-only `pauseStream` + self-bundled ops. This qualifies the weakened funds-flow claims C-F1/C-F2: they survive only if GATE-HOT + custody ship as specified, **and** they do not cover the pause-drain path at all. |
| R-24 | A5 is a monolith (≥8 key-holders conflated) | High | OPEN | The threat model treats "the operator" as one adversary. The deploy script uses one `GASPASS_OWNER` / `GASPASS_ADMIN` / `GASPASS_GUARDIAN` for everything and does not renounce the deployer's role. Until A5 is split by key-holder and keys are split at deployment, every per-policy isolation claim that depends on independent owners is an assumption. |
| R-25 | 8.5.1-MED-1 (per-policy escrow missing) — user-ordered MUST-FIX before final submission | Critical | OPEN | A single allowlisted (compromised or mistakenly approved) sponsor can still drain the entire shared deposit; the only bound (defender caps) defaults to OFF. Design work has proceeded through Option B (8.5.3–8.5.6) but no implementation is authorised and no fix has shipped. |
| R-26 | Timelock does not exist | High | OPEN | The design invokes a TimelockController that is not in the repo. Any claim that depends on timelocked administration is vacuous. Instantiate it or remove it as a primitive (closer 10). |

## 5. Gas risks

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-27 | Validation floor margin ~1,031 gas (10.34%) | Medium | OPEN | CONDITIONAL PASS. The margin depends on unmeasured coefficients (`CALL_OVERHEAD` ≈ 1,000 ± 500, `EP_OVERHEAD` ≤ 5,000 estimated; tests 15B/16B unmeasured). A measurement that moves either coefficient by >1,031 gas breaks the floor. |
| R-28 | FRAME 6,545–6,644 vs ≤5,000 bound | Medium | OPEN | The bound is refuted. Every derivation that used FRAME ≤ 5,000 must be re-derived (the 8.5.3-B re-audit recomputed `W′` → ~1,310,600, `H_p` → ~0.04063). |
| R-29 | 650k floor is conditional | Medium | ACKNOWLEDGED | Passes on true-frame basis, fails on design basis. The 700k floor is the only floor proven on every basis. Never lower a floor. |
| R-30 | 14B–22B measurement program not executed | Medium | OPEN | The full program on the shipping binary (O-E2) has not run. Gas claims rest on 19B (11/11, reproduced) plus estimated coefficients. |

## 6. Deployment / live-integration blockers (unchanged from prior phases)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-31 | No safe-mode bundling path (no free JS-tracer Debug API) | Critical | OPEN | Public RPC: `debug_traceCall` −32012. ZAN probe (user-supplied key, transient): JS tracer rejected. No public bundler for Pharos. Safe-mode sponsorship is BLOCKED today. |
| R-32 | No official competition link/source verified | High | OPEN | Needs the user, or standalone-build confirmation. The only official competition (Pharos Agent Arena) is CLOSED. |
| R-33 | No testnet deployer wallet / PHRS funding provided | High | OPEN | Deploy ≈0.0165 PHRS + deposit + ≥1 PHRS stake + builder float. Never in chat; secure channel only. |
| R-34 | Public RPC rejects `forge script` (block-hash objects, −32602) | Medium | OPEN | Deployment procedure must work around this (8.5.1 runbook). |
| R-35 | No live EntryPoint round-trip; ERC-1155 live mint/transfer/burn unproven | High | OPEN | T13 live safe-mode verdict BLOCKED. |
| R-36 | No git remote | Low | OPEN | Local commits only; nothing ever pushed. |
| R-37 | Legacy 84-byte flag flip needs an on-chain owner tx after deploy | Low | OPEN | — |

## 7. Process risks (this phase's own limitations)

| ID | Risk | Severity | Status | Detail |
|---|---|---|---|---|
| R-38 | 8.5.5 harnesses are ephemeral (`/tmp`) | Medium | OPEN | All sergeant harnesses live in `/tmp` and will not survive a clear. The durable evidence is the drafts + this document set. Only the re-audit probe is preserved durably (`~/workspace/854-reaudit-backup/harness/tests/gas/S1Oe1Probe.t.sol`). Future work that needs to re-run S1/S2/S3 must rebuild from the drafts. |
| R-39 | Phase 8.5.6 runs in parallel in the same repo | Low | ACKNOWLEDGED | Separate files, separate scope. If a git commit transiently conflicts, re-check status and retry — do not force-push, reset, or touch the other agent's files. |
| R-40 | Proof-obligation counting has no stated rule | Low | OPEN | The 8.5.4 summary (78) does not reproduce its own tables (89 rows). This ledger adopts the re-audit recount and states the rule problem explicitly (closer 9), but the underlying tables are not rewritten here. |

## 8. Risks explicitly NOT in this register (accepted or out of scope)

- **A4 shared-code faults** (canonical EntryPoint, OZ libraries, shared defender/stream logic): no claim is made; a bug there affects all policies. Accepted as a stated assumption, not a residual risk to mitigate in this design.
- **A6 infrastructure failure** (monitor, bundler, RPC, chain down): solvency is isolated; liveness fails correlatedly by design (fail-closed). Accepted.
- **Sponsor credit risk** (a sponsor underfunds its own policy): out of scope; the design bounds spend, it does not guarantee funding.
- **Validator timestamp manipulation** bounded to seconds: accepted per the registry comment.
