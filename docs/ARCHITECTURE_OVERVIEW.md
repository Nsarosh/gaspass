# GasPass — Architecture Overview

Current-state overview for evaluators. The long-form design/threat model
is `docs/ARCHITECTURE.md` (Phase 2 design, since implemented and
hardened); deployment and live-proof figures are in
`SUBMISSION_README.md`; every claim below is indexed in
`EVIDENCE_PACK_INDEX.md`. Network: Pharos Atlantic testnet, chain ID
**688689**, canonical ERC-4337 EntryPoint v0.7.0 at
`0x0000000071727De22E5E9d8BAf0edAc6f37da032`.

## The one design driver

Quota/budget is *reserved* by declared `gasLimit × maxFeePerGas`,
while the fee actually settled is `gasUsed × fee` (measured on
Atlantic, `docs/BOUNDARY_PROOF.md` §1/§3; the documented
charge-by-limit claim in `docs/ARCHITECTURE.md` §0 is not restated
as measured fact). A sponsor's quota exposure for a UserOp is
therefore fixed by the limits the UserOp *declares*, before execution
— a huge declared limit locks up that much quota/budget at approval
time, and an approved-then-reverted native transaction keeps its
quota reserve consumed while the fee stays gasUsed-based. GasPass is
shaped around that fact: the paymaster never trusts declared limits —
it enforces a hard per-policy bound on them at validation time, which
is the last point at which an oversized reserve can be refused.
`postOp` records and settles the gasUsed fee.

## System diagram

```mermaid
flowchart TB
    subgraph sponsor["Sponsor"]
        SP["Sponsor / admin<br/>funds deposit, owns policy"]
    end

    subgraph sdkapp["Client side (this repo)"]
        SDK["TypeScript SDK<br/>init / activate / execute<br/>simulatePolicy · reconcileReceipt"]
        APP["Dashboard (read-only)<br/>Sponsor Intelligence · policy simulator<br/>trust / provenance UI"]
        DET["Detector + monitor (Python, read-only)<br/>never transacts · operator-run daemon"]
    end

    subgraph chain["Pharos Atlantic 688689 — GasPass contracts"]
        REG["GasPassRegistry<br/>policies · authorization · quota/budget ledgers"]
        QE["QuotaEngine<br/>15 quota dimensions · reservations · freeze"]
        SA["ScopedAuthorization (EIP-712)<br/>scoped signed authorizations"]
        PM["GasPassPaymaster (+ library)<br/>validatePaymasterUserOp · postOp settlement"]
        DEF["SelfDefendingController<br/>rate limits · global caps · circuit breaker"]
        RES["SponsorshipReservation<br/>pre-reservation · settle / release"]
        NFT["GasPassNFT (ERC-1155)<br/>entitlement — necessary, never sufficient"]
        STR["GasStreamController<br/>time-accrued quota · streams OFF live"]
        TR["TrustRegistry"]
    end

    EP["EntryPoint v0.7.0 (canonical)<br/>deposit + stake · handleOps"]
    USER["User smart account<br/>UserOp sender"]
    TARGET["Allowlisted target<br/>contract + selector"]

    SP -->|"create / activate policy,<br/>fund EntryPoint deposit"| REG
    SP --> EP
    SDK -->|"activate (authorize user)"| REG
    SDK -->|"build + sign UserOp,<br/>pre-reserve worst-case cost"| RES
    USER -->|"UserOp (paymasterAndData:<br/>policyId + validUntil)"| EP
    EP -->|"validatePaymasterUserOp"| PM
    PM -->|"policy active? authorized?<br/>entitlement? quota/budget?"| REG
    PM -->|"quota dimensions"| QE
    PM -->|"rate / caps / breaker"| DEF
    PM -->|"reservation check"| RES
    REG -->|"entitlement re-check"| NFT
    REG -.->|"accrued quota (streams OFF)"| STR
    SA -.->|"scoped authorization"| REG
    EP -->|"execute callData"| TARGET
    EP -->|"postOp: settle actual +<br/>postOp reserve (I1 identity)"| PM
    PM -->|"recordSpend · settle reservation"| REG
    PM --> RES
    APP -->|"read-only inspection,<br/>provenance-labelled"| REG
    APP --> PM
    DET -.->|"read-only observation;<br/>app wires live eth_getLogs feed"| PM
    SDK -->|"offline: simulate before sending,<br/>reconcile receipt after"| SDK
```

The original two topologies (historical record, commit `91998ce`)
are a **singleton** paymaster serving allowlisted policies, and a
**per-policy unit** paymaster (the B-1:1 topology — a compromised
sponsor is bounded to its own policy's deposit; accepted by owner
decision for MED-1, see `SUBMISSION_README.md`). Four more units
have since been deployed (scoped proof, full-stack, R-23 closure,
quota); the canonical six-topology matrix is
`docs/TOPOLOGY_MATRIX.md`.

## How a sponsored call flows

1. **Policy setup (sponsor).** An admin creates a policy in the
   registry (caps, budgets, allowlists, expiry); the sponsor funds the
   paymaster's EntryPoint deposit. A policy can spend the deposit only
   while it is *also* allowlisted on the paymaster (default deny,
   owner-only) — two independent gates.
2. **Activation (once).** The sponsor/admin authorizes the user's smart
   account under the policy (`GasPass.activate()` in the SDK, or the
   templates in `sdk/templates/`). After that, repeated sponsored calls
   need no further sponsor action.
3. **Pre-reservation (SDK default).** Before signing, the SDK reserves
   the worst-case cost (`sum of gas limits × maxFeePerGas`) against the
   UserOp hash in `SponsorshipReservation`. With pre-reservation the
   validation-to-inclusion overshoot is exactly 0; without it, N
   concurrently validated ops can overshoot by (N−1) × `maxSpendPerTx`
   (documented race, `docs/ARCHITECTURE.md` §2.6/§4).
4. **Validation (paymaster).** `validatePaymasterUserOp` checks, in
   order: liveness/pause and circuit breaker, caller is the EntryPoint,
   policy active and paymaster-allowlisted, user authorized, entitlement
   re-checked in the registry (NFT balance alone never authorizes),
   target/selector allowlist (cross-product; empty = deny), the
   Pharos-critical gas bound
   (`callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx`,
   plus per-component caps and paymaster gas floors), worst-case cost
   against `maxSpendPerTx`, per-user quota and daily limits, sponsor
   budget and global caps, rate limits, and reservation validity.
   `validUntil` is clamped down to policy/authorization/token/stream
   expiries; the EntryPoint enforces the clamp at inclusion (AA32).
5. **Execution + settlement.** The EntryPoint executes the call and
   charges the paymaster deposit. `postOp` settles reserve-inclusively:
   the ledgers record `actualGasCost + postOpGasReserveCost`, split
   between stream and base portions (`SpendSettled` event). The **I1
   identity** — realised cost + unspent reserve = settled cost — held
   wei-exactly on the successful direct-`handleOps` live UserOps (op2–op5, see README); op6 settled through a self-hosted bundler with sender spent 0.
   A reverted inner call still settles: the sponsor paid for the gas,
   and the spend is recorded, never silently dropped. A stream
   cancelled between validation and inclusion makes `postOp` revert
   rather than fall back to the base ledger (R-1, fail-closed).

## How sponsor funds are protected

- **Bounded exposure per op:** gas-limit bound + `maxSpendPerTx` +
  fee ceiling, enforced at validation against *declared* limits.
- **Bounded exposure per user/policy:** per-user cap, daily spend/tx
  limits, window rate limits, sponsor budget, defender global spend
  cap and spend-rate circuit breaker, emergency pause.
- **Quota dimensions:** the QuotaEngine adds 15 hierarchical quota
  dimensions with reservations and freeze on top of the base ledgers.
  The maximal fully-configured configuration exceeds the validation
  stipends on the live units; the deadlock is **fixed in-repo
  (2026-12-13); QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13; legacy/dashboard-read units unchanged, maximal config advisory-only there; full record: `../evidence/quota-redeploy/RESULT.md`) (documented
  limitation); realistic configurations work end-to-end
  (`check()` 57,109 / 60,000 gas).
- **Scoped authorization:** EIP-712 `ScopedAuthorization` binds an
  authorization to its scope instead of a blanket approval: subset-
  checked at registration and enforced per operation in repo
  contracts (2026-12-11 fix — every decoded call must match the
  grant's signed target+selector; live with registered grants on
  the scoped proof unit and the full-stack unit, while the
  singleton/per-policy unit remain scope-blind;
  `docs/LIMITATIONS.md` #13).
- **Topology bound (MED-1, B-1:1):** in the unit topology a compromised
  sponsor can reach only its own policy's deposit.
- **Fail-closed defaults:** empty allowlist denies; unavailable data
  renders as unavailable, never as zero or healthy; validation read
  failures revert rather than overstate quota.

Known residual: **R-23 is CLOSED on the R-23 closure unit only**
(2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on
old units (streams OFF), residual on legacy/unlatched units. It is
disclosed, not hidden (`docs/LIMITATIONS.md` item 1,
`evidence/r23-closure/RESULT.md`).

## ChallengeSponsor evidence path (separate from GasPass contracts)

The challenge's official `ChallengeSponsor`
(`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`) is **not** a GasPass
contract. GasPass verified its quota boundaries directly, because
sponsorship boundary behaviour is the thing being judged:

- boundary A `run(0)` — approved, target reverted (status 0), quota
  reserve kept: tx
  `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`,
  quota 0.02 → 0.01985 PROS, sender delta 0;
- control B `run(1)` — clean success (status 1): tx
  `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`,
  quota 0.01 → 0.00985 PROS, sender delta 0;
- zero-spend read-only boundaries: C zero-quota Decision 9, exact-edge
  Approved vs over-edge Decision 9, `gasLimit` 300,001 Decision 8.

Full records: `evidence/challenge-sponsor/RESULTS.md` + JSON beside
it. The SDK's simulator reproduces these decisions offline
(`sdk/SIMULATION.md`) and the receipt verifier reconciles both
transactions wei-exactly (`sdk/RECONCILE.md`); `docs/QUICKSTART.md`
runs both in one command.

## SDK, dashboard, detector

- **SDK** (`sdk/`, `@pharos-gaspass/sdk`): core client
  (init/activate/execute), read-only inspector, reservation client,
  one-time activation + templates + example DApp, policy simulation
  (`simulatePolicy`), and receipt reconciliation (`reconcileReceipt`).
  It never takes a raw private key. There is **no public bundler** for
  Atlantic: `execute()` submits through a self-hosted bundler the
  operator runs (`docs/BUNDLER.md`); live UserOps were submitted via
  direct `handleOps`. Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool.
- **Dashboard** (`app/`): read-only. Sponsor Intelligence, policy
  engine + simulator panel, proof/evidence screens. Trust model:
  environment, RPC connection, configured-address check, and the
  historical verified-deployment record are separate axes; HEALTHY is
  impossible in demo/disconnected/unverified states; every metric
  carries provenance (kind, snapshot age, last sync, unavailable
  reason). Demo data is visually distinct and never mixed with live.
- **Detector** (`detector/`): read-only Python detector + monitor; it
  never transacts. The AI/Sponsor Intelligence screens wire a
  browser-local live detector feed (bounded 10,000-block window across
  singleton/unit/proof paymasters, UNKNOWN on RPC failure/empty
  window; no hosted service); other monitor figures remain a dated
  snapshot (pinned block 34,357,252).

## Trust and provenance

- Deployment evidence is **historical**: VerifyDeployment 24/0/0 at
  commit `91998ce`, bytecode provenance B2 P3 PASS / P4 9/9 MATCH,
  paymaster 23,520 B (1,056 B under EIP-170). It does not claim current
  RPC health or balances.
- Live proof is six UserOps (op1–op6): op1 failed (AA95 out of gas,
  diagnosed and fixed in the runbook), op2 (unit) and op3 (singleton)
  succeeded with I1 exact. op2/op3 were empty-batch no-ops under
  empty allowlists; op4 (2026-12-11) proved a real target call
  (ReferenceApp `run(1)`, unit paymaster, direct `handleOps`, I1
  wei-exact; `evidence/live-target-call/`); op5 (2026-12-12) proved
  the same call through the full-stack unit under a registered scoped
  grant (direct `handleOps`, I1 wei-exact;
  `evidence/full-stack-redeploy/`); op6 (2026-12-13) proved bundler
  transport via a self-hosted loopback shim (sender spent 0;
  `evidence/bundler-live/RESULT.md`) — no public Atlantic bundler
  exists.
- Audits in this repo (Nemotron Phase 8.5.77, elite hardening
  8.5.84) are **agent/model audits, not an independent external
  audit**. No external-audit claim is made anywhere.
- Receipt reconciliation proves supplied evidence pieces agree
  wei-exactly; chain truth still requires fetching the receipt from an
  RPC/explorer the evaluator trusts (`sdk/RECONCILE.md`).
