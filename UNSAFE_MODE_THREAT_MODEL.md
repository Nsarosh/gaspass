# Unsafe / Private-Mempool Mode — Threat Model

**Project:** GasPass — Pharos Atlantic Testnet (chain 688689) only.
**Date:** 2026-12-07. **Phase:** 8.2, Phase 4.
**Mode:** Threat modeling + local code inspection only. No deployment, no transactions, no private keys, no Mainnet.
**Status key:** VERIFIED / PARTIALLY VERIFIED / BLOCKED / NOT TESTED.

All evidence is from the repo as read this phase, plus Rundler/Alto public docs for bundler-side behaviour (flagged as such where the repo cannot prove it). This document does **not** recommend unsafe mode merely because it can submit transactions — see §A.7 for the verdict.

---

## A.1 Assets

| # | Asset | Where it lives | What losing it means |
|---|---|---|---|
| A1 | Paymaster EntryPoint deposit (PHRS) | EntryPoint deposit for the paymaster address | Direct sponsor money; every sponsored UserOp draws on it |
| A2 | Sponsor budget / per-user quota accounting | `GasPassRegistry` spent ledgers + `GasStreamController` | If accounting under-records, later ops over-spend the deposit |
| A3 | Builder key + builder PHRS float | Bundler host env (`BUILDER_PRIVATE_KEY`) | Pays bundle gas up front; theft = loss of the float only |
| A4 | User account signing keys (trusted-app clients) | Users' wallets | Whoever holds one can author sponsored UserOps as that user |
| A5 | Policy/authorization state | Registry (owner/admin-controlled) | Whoever can write it can widen or narrow sponsorship |
| A6 | Liveness of sponsored execution | Bundler instance (single, private mempool) | If it is down or censoring, no UserOp is included at all |
| A7 | Reservation commitments | `SponsorshipReservation` aggregates | Stale/unswept reservations understate availability (fail-closed) |

## A.2 Trust boundaries

1. **Bundler JSON-RPC boundary (port 3000) — UNPROTECTED BY DESIGN.** Rundler/Alto serve `eth_sendUserOperation` / `eth_estimateUserOperationGas` as plain JSON-RPC with no API key, token, or allowlist. Evidence: `sdk/src/bundler.ts` `request()` sends a bare `POST` with only a `Content-Type: application/json` header — no auth field exists anywhere in the SDK; a repo-wide grep finds no API-key, bearer-token, or proxy/auth config for the bundler; the documented compose (`docs/BUNDLER.md` §5.2, `BUNDLER_COMPATIBILITY_MATRIX.md` §5) publishes `3000:3000` with no reverse proxy. "Trusted-app only" is therefore **a network-topology property (localhost / firewall / private network), not a protocol property**. Nothing in the repo enforces it. If the port is reachable, anyone can submit.
2. **Rundler's `X-Rundler-Trusted` permission is the opposite of authentication.** Per Rundler docs (secondary source, corroborated by the repo's own matrix), the `trusted` permission *skips* ERC-7562 simulation for that connection. It must never be enabled on a public listener: it would let an unauthenticated caller bypass the one remaining simulation check. The repo does not configure it — keep it that way.
3. **On-chain boundary (EntryPoint → paymaster) — STRONG.** `validatePaymasterUserOp` enforces `msg.sender == entryPoint` (`GasPassPaymaster.sol`, check 2) and all 11 checks execute on-chain inside `handleOps` whether or not any bundler simulated the op. Simulation is a *prediction*; the paymaster is the *enforcement*.
4. **Policy-admin boundary — STRONG but human.** Policy creation, authorization, stream linking, reservation-reserver grants, and paymaster config are owner/admin-only (`Ownable`, registry sponsor/admin roles). Compromise here is out of scope for the bundler threat model but is the highest-impact single failure (it can widen `maxSpendPerTx`, allowlist arbitrary targets, or authorize arbitrary users).

## A.3 Threat actors

| Actor | Capability | Cannot do (by construction) |
|---|---|---|
| T1 — Unauthenticated network attacker (can reach :3000) | Submit arbitrary UserOps to the bundler; flood it; probe estimation | Forge signatures; pass registry authorization/entitlement/allowlist checks; alter a signed UserOp (any field change invalidates the signature over the userOpHash) |
| T2 — Authorized but malicious/careless user (holds an authorized account key) | Submit any UserOp the paymaster will accept under their policy | Exceed per-op/per-user/policy caps (see §A.6); call non-allowlisted targets; spend another user's quota |
| T3 — Compromised trusted-app client (T2's keys + app logic) | Same as T2, automated, at machine speed | Same caps as T2 — the compromise does not widen the caps, it only automates hitting them |
| T4 — Compromised bundler host / malicious bundler operator | See, drop, delay, reorder, and selectively include UserOps; read the builder key; extract MEV around bundles | Forge or alter signed UserOps; redirect the paymaster deposit; withdraw the deposit (owner-only `withdrawFromEntryPoint`); authorize users; change policy state |
| T5 — Compromised builder key only | Submit bundle transactions, pay gas | Withdraw the paymaster deposit; the key holds no paymaster/registry role |
| T6 — Concurrent legitimate user / state changer | Change shared state between another op's simulation and inclusion (spend shared budget, transfer an entitlement, trigger a pause) | Change state that is not theirs to change (cannot revoke another user's authorization, cannot edit policy) |

## A.4 Attack scenarios (likelihood / impact)

| # | Scenario | Likelihood | Impact | Notes |
|---|---|---|---|---|
| S1 | **Open-RPC flood / mempool DoS.** Attacker reaches :3000 and spams invalid UserOps. In safe mode the JS-tracer simulation rejects them pre-inclusion at near-zero cost. In unsafe mode the bundler's only pre-admission signal is the unsafe simulation (see §A.5): deterministically-invalid ops are still rejected, but state-dependent ones are not, and every op that reaches inclusion burns bundle gas. Failed-validation gas is not reimbursed by the paymaster (standard ERC-4337: it falls on the sender's prefund or, if none, on the builder). | **High if the port is exposed; Low if localhost/firewalled** | Medium — builder gas griefing + liveness degradation; sponsor deposit is *not* the payer for failed validation | The single most likely unsafe-mode incident, and entirely a deployment-topology failure |
| S2 | **Validation→inclusion race exploitation.** Op validates, then depended-on state changes before inclusion: entitlement transferred away (Invariant V window), shared budget drained by a concurrent op, policy paused, stream cancelled, daily bucket rolls over. In safe mode ERC-7562's associated-storage rules make this race reachable only by the sender themself; in unsafe mode *any* state change can invalidate the op, and the bundler cannot distinguish. | Medium (needs timing + a second actor or a boundary event) | Bounded — one `maxSpendPerTx` per op for quota/budget overshoot (Invariants I/II); otherwise a failed inclusion (AA32 expiry / AA33) | The race is **not created** by unsafe mode — it exists in safe mode too — but unsafe mode removes the rule set that bounds *who* can trigger it |
| S3 | **Compromised trusted client drains the sponsor.** Attacker automates submission of valid, allowlisted, reverting-or-not UserOps at max gas/fee until caps bind. | Low (requires client-key compromise) | High in absolute PHRS, **but strictly bounded** — see §A.6 | The caps are the entire defence here; a `0 = unlimited` policy removes it (see §A.6 caveat) |
| S4 | **Compromised bundler censors / delays.** Drops or delays UserOps past `validUntil` (default 900 s) so they fail AA32; selectively includes only favoured senders. | Low | Medium — liveness / fairness; no direct fund loss | No redundancy exists: the private mempool is a single point of failure (`docs/BUNDLER.md` §6.5) |
| S5 | **Compromised bundler griefs via reverting ops.** Includes already-signed ops whose execution reverts. Per Invariant VIII the sponsor is still charged (validation + execution gas up to the revert, plus postOp settlement). | Low (needs valid signed ops to include — the bundler cannot mint them) | Medium — each op costs up to `maxSpendPerTx`; bounded by the same caps as S3 | The bundler can only grief with ops users actually signed |
| S6 | **Bundler MEV / reordering.** Builder orders ops inside a bundle and its own transactions around it; front-runs a visible sponsored call (e.g. a DEX swap) with its own transaction. | Medium (visible mempool = visible intent) | Low–Medium — value extraction from the *user's* call, not from the sponsor | Private mempool limits visibility to the bundler host itself; there is no P2P gossip to leak further |
| S7 | **Builder-key theft.** Key exfiltrated from the bundler host. | Low | Low–Medium — loss bounded by the builder EOA's PHRS balance; the key confers no paymaster/registry authority | Keep the builder float small and faucet-funded |
| S8 | **Deposit-vs-budget misconfiguration.** `sponsorBudget` set above the EntryPoint deposit (ops fail AA31 — fail-safe, not a drain) or deposit far above budget with stale accounting (see §A.5, postOp-revert corner). | Medium (ops error, not attacker action) | Medium | Reconcile deposit ≤ budget discipline in the runbook; the deposit is the physical backstop, the budget is the accounting cap — whichever is smaller binds |

## A.5 Controls that still hold vs. controls that fail in unsafe mode

**Still hold (all enforced on-chain at inclusion, independent of the bundler):**

- The paymaster's 11 ordered validation checks (`GasPassPaymaster.sol` `validatePaymasterUserOp`): pause/defender halt, EntryPoint-only caller, policy active + bound to this paymaster, user authorized + not expired, entitlement re-checked live via `registry.checkEntitlement`, allowlist (SimpleAccount `execute`/`executeBatch` only; value-only calls rejected; paymaster/registry/EntryPoint/stream are protected targets), gas bound `call + verification + preVerification ≤ maxGasPerTx` with per-component caps, **paymaster gas floors** (`VALIDATION_GAS_FLOOR` 300,000 / `POST_OP_GAS_FLOOR` 500,000, enforced at lines 1053–1058), `worstCaseCost ≤ maxSpendPerTx`, quota, daily spend, defender quota check, budget, defender global caps, rate limits.
- Worst-case pricing on **declared limits, not estimates** (`_checkGasBoundAndCost`) — decisive on Pharos, where the sponsor is charged by `gas_limit`.
- `postOp` settlement: stream split with pinned stream + explicit `isStreamCancelled` (R-1 — a stream cancelled between validation and inclusion reverts settlement instead of silently falling back to base), `settled[userOpHash]` idempotency, reservation `settle()` reconciliation, `SpendSettled` with the postOp gas reserve.
- Replay/duplicate prevention — **unaffected by unsafe mode**: EntryPoint account nonce (AA25 on reuse; `sdk/src/errors.ts:598` decodes it), paymaster `settled` mapping (retry-safe), reservation hash-once-ever (`SponsorshipReservation.sol`: `reserve()` reverts on any non-`None` status including terminal ones; `settle()` reverts on second call), bundler mempool dedup by userOpHash, SDK hash-mismatch guard and "same nonce = replay" receipt-timeout warning (`sdk/src/bundler.ts`, `sdk/src/userOp.ts`).
- `validationData.validUntil` clamping (`_packValidationData`): `min(now + validityWindow, policy.expiry, authExpiry)`; deploy default 900 s, range 60–3600 s (`scripts/DeployGasPass.s.sol:203`). Rundler additionally rejects ops with `validUntil` < 60 s away.
- **Unsafe simulation still executes validation.** Per `ERC7562_COMPATIBILITY_REPORT.md` §6 and the Rundler docs, `ENABLE_UNSAFE_FALLBACK` falls back to an unsafe simulation when the tracer fails: the validation path executes fully and deterministic reverts (e.g. `PmVerificationGasTooLow`, `UserNotAuthorized`, `TargetNotAllowed`) are still rejected pre-inclusion. What is skipped is the *policing* — opcode and storage-access rules — not the execution.

**Fail (or are weakened) in unsafe mode:**

- **ERC-7562 opcode policing — FAILS.** F1 (HIGH, `ERC7562_COMPATIBILITY_REPORT.md`): `TIMESTAMP` in validation, directly (auth-expiry check, `validUntil`) and transitively in every registry/defender/stream/reservation read. Staking does not lift opcode bans. In unsafe mode this is moot for *admission* (nothing checks it) but the underlying time-dependence remains: validity now rests entirely on `validUntil` clamping.
- **ERC-7562 storage policing — FAILS.** F2: validation reads extensive non-associated external storage (policy structs, global budget/spent, day/window buckets, stream structs, reservation aggregates). In safe mode an unstaked paymaster is rejected for this; in unsafe mode it is accepted unexamined — which is exactly why S2's race widens from "sender-only" to "any state changer".
- **Stake/reputation gate — DISABLED AS DOCUMENTED.** The recommended compose sets `MIN_STAKE_VALUE=0` / `MIN_UNSTAKE_DELAY=0` (`BUNDLER_COMPATIBILITY_MATRIX.md` §5, carried from the Jovay tutorial, labelled test-only). With those set, the paymaster need not be staked at all. This is acceptable for a first private-mempool smoke test and must be removed (restoring Rundler defaults: ≥1 ETH-equivalent stake, ≥1-day unstake delay) before any use beyond that.
- **Pre-admission DoS gate — FAILS.** This is the core loss of unsafe mode: without tracer simulation, the bundler cannot cheaply distinguish "validates now, will validate at inclusion" from "validates now, will fail at inclusion". S1/S2 are the consequences.
- **Reservation race-closing — DORMANT, not failed.** The reservation layer is on-chain sound (pre-reservation deducted via `reservedForExcluding` from quota, daily spend *and* budget; `settle()` reconciles; expiry ≤ 1 h; `releaseExpired()` permissionless), but: (i) it is opt-in per op and disabled when the paymaster's reservation address is `address(0)`; (ii) **the SDK has no reservation client** (repo grep: zero `reservation` references in `sdk/src` outside generated ABIs; Phase 8.1 lists this as a known MEDIUM) — so every SDK-built UserOp skips pre-reservation and races exactly as before, bounded by one `maxSpendPerTx`; (iii) a reservation created *after* the bundler simulated the op arrives too late for that validation. The layer binds the paymaster's validation — it is not advisory — but nothing in the current SDK ever invokes it.
- **Validation-failure visibility — GAP (pre-existing, worsened by unsafe mode).** The paymaster cannot record failed validations on-chain (EntryPoint wraps each op in try/catch; header decision 6). Failure floods are visible only in bundler logs. In unsafe mode, where more invalid ops reach the bundler, that off-chain monitoring is the *only* tripwire — and the repo documents no bundler-log monitoring.
- **Token-expiry backstop gap (pre-existing).** Token expiry is **not** reflected in `validUntil` (only policy/auth expiry are clamped — `ERC7562_COMPATIBILITY_REPORT.md` §3). The in-code TIMESTAMP check is its only backstop; that check still executes on-chain in unsafe mode, so the gap does not widen — but it must never be "fixed" by removing the check.

## A.6 Residual sponsor-loss bound (worst case, per policy, assuming nonzero caps)

Per UserOp, the sponsor's exposure is capped at `maxSpendPerTx`: validation reverts `MaxSpendPerTxExceeded` when `worstCaseCost = max((call+verif+preVerif+pmVerif+pmPostOp) × maxFeePerGas, EntryPoint maxCost)` exceeds it, and the settled cost is ≤ worst-case by construction (`postOp` comment, `GasPassPaymaster.sol`). Therefore, for a policy with nonzero caps:

- **Per op:** ≤ `maxSpendPerTx` (including reverting ops — Invariant VIII; the sponsor pays for reverts too).
- **Per user:** ≤ `perUserCap + 1 × maxSpendPerTx` (the +1 is the accepted validation-vs-inclusion race overshoot, Invariant I; a second concurrent op can settle before the first's spend lands).
- **Per policy (all users):** ≤ `sponsorBudget + 1 × maxSpendPerTx` (Invariant II race overshoot), further bounded above by the EntryPoint deposit (physical backstop — the EntryPoint cannot charge more than the deposit holds; ops beyond it fail AA31).
- **Per user per day:** ≤ `dailySpendLimit + 1 × maxSpendPerTx`, plus defender rate limits / tx-count caps and global caps as a second, independent check.
- **Compromised trusted client (T3):** the same bounds as any user — the compromise buys *speed and automation*, not a higher ceiling. It cannot exceed `perUserCap + maxSpendPerTx` for its own account, cannot touch other users' quota, cannot call non-allowlisted targets, and cannot move the deposit. Cross-user drain requires compromising *many* authorized accounts, in which case the per-policy bound `sponsorBudget + maxSpendPerTx` is the ceiling.
- **Compromised bundler (T4):** cannot drain the deposit at all (no withdrawal authority, no ability to forge/alter UserOps). Its fund-relevant damage is griefing via S5, bounded by the caps above for ops users actually signed, plus theft of the builder float (S7).

**Correction (from `ERC7562_REMEDIATION_DESIGN.md` §4, RISK-4):** the "bounded by one `maxSpendPerTx`" bound above is the **pairwise** bound (two ops validated against the same quota snapshot). Validation writes nothing, so N ops validated against the same snapshot can overshoot by up to **(N−1) × `maxSpendPerTx`** in the worst case. The 900 s validity window, per-user/per-policy rate limits, pre-reservation (exact for reserved ops), the EntryPoint deposit, and the defender spend-rate circuit breaker bound this in practice — but the docs (`ARCHITECTURE.md` §4, Invariants I/II) must state the pairwise bound and the N-op generalisation, not "bounded by one `maxSpendPerTx`" unconditionally.

**Two caveats that void the bound if ignored:**

1. **`0 = unlimited` semantics.** Registry: `perUserCap == 0` → unlimited quota, `sponsorBudget == 0` → unlimited budget, `dailySpendLimit == 0` → unlimited (`GasPassRegistry.sol:371–401`); paymaster: `maxSpendPerTx == 0` → no per-tx spend cap. A policy created with any of these at zero has **no bound on that axis** — the worst case is then the whole EntryPoint deposit. The bound in this section holds only for explicitly nonzero caps. This is a configuration discipline item, not a code bug.
2. **Double-`postOp`-revert corner.** If `postOp` reverts in both modes (validation + the EntryPoint's one `postOpReverted` retry), the spend is recorded in *neither* ledger (loud via `PostOpReverted` + `StreamDebitFailed`, but unrecorded). A subsequent op can then validate against stale quota, overshooting by more than one `maxSpendPerTx` until monitoring reconciles deposit vs `SpendSettled` + `PostOpReverted`. Monitoring must reconcile on that basis, never on `SpendSettled` alone (paymaster header decision 11c).

## A.7 Verdict — do NOT recommend unsafe mode merely because it can submit transactions

Unsafe/private-mempool mode is **technically feasible and acceptable only as a testnet integration-test / demo mode, under all of the following conditions**; it is not a production design and must never be presented as one:

1. Bundler reachable only from the trusted app (localhost / private network / firewall). The moment :3000 is public, S1 is a matter of time, and there is no in-repo mechanism that will save it.
2. Testnet-only builder key, small PHRS float, small paymaster deposit sized to the demo (deposit ≈ budget, never far above it).
3. Policies created with **nonzero** `maxSpendPerTx`, `perUserCap`, `sponsorBudget`, `dailySpendLimit`, and tight `maxGasPerTx` / allowlists. A zero on any axis removes that axis's bound.
4. `MIN_STAKE_VALUE=0` / `MIN_UNSTAKE_DELAY=0` retained only for the first smoke test; restore Rundler defaults (stake ≥ 1 ETH-equivalent, 1-day unstake delay) and stake the paymaster before any repeated use — the stake gate is the only reputation backstop once a tracer exists.
5. Bundler-log monitoring for validation-failure floods (the only visibility for S1), plus deposit-vs-`SpendSettled`+`PostOpReverted` reconciliation (the only visibility for the §A.6 corner).
6. Safe mode re-tested the day any endpoint answers `debug_traceCall` with a JS tracer; unsafe mode is a *documented, time-boxed deviation*, recorded in the deployment record as such — not the steady state.

**Plain statement of the risk:** in unsafe mode the sponsor's money is still protected by the on-chain paymaster checks and the caps above — no attacker can forge sponsorship or exceed `sponsorBudget + one maxSpendPerTx` per policy (pairwise; (N−1) × `maxSpendPerTx` for N concurrent ops) through the bundler. What the sponsor *loses* is the cheap pre-admission filter: invalid and race-vulnerable ops reach inclusion instead of being rejected at the door, so the operator pays for that in builder gas, failed inclusions, and a wider validation-vs-inclusion race — and if the bundler RPC is ever exposed, in a trivially executable flood. The mode buys the ability to submit transactions today; the price is that the mempool's safety properties rest entirely on firewall rules and policy caps, with no second layer.

---

## Open items / what this report does not settle

- Whether Rundler's unsafe simulation executes `simulateValidation` via `eth_call` or skips simulation entirely in `--unsafe` (vs `ENABLE_UNSAFE_FALLBACK`): the repo's own ERC-7562 report states the validation path "executes fully" under the fallback; the distinction matters and should be confirmed against the Rundler v0.10.1 source at install time, not assumed.
- The exact party that pays failed-validation gas when the sender has no deposit (builder vs. EntryPoint accounting) — stated qualitatively in §A.4/S1; a live-bundle measurement settles it.
- No live bundler exists to test any of this against; every bundler-behaviour statement above is predicted from docs/spec, as in Phase 8.1.
