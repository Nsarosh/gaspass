# GasPass Phase 8.5.84 — Technical Architecture Map

Baseline verified by coordinator: branch `phase-8577-nemotron-audit`, HEAD `c5ca41e767ce5220f470d1e3f1ebe9ad6b2ed24b`. Uncommitted packaging leftover was present at start and is preserved separately; it is not part of the baseline.

## System boundary

GasPass is ERC-4337 v0.7 gas-sponsorship infrastructure for Pharos Atlantic testnet (chain ID 688689). Historical deployment evidence is at commit `91998ce`, VerifyDeployment 24/0/0. That evidence is historical; it does not prove a currently connected RPC, a new deployment, a live detector feed, or a public bundler.

## On-chain components (`contracts/`)

- `GasPassPaymaster.sol` — ERC-4337 paymaster entry surface; validation/postOp orchestration, pause/ownership/reentrancy controls.
- `GasPassPaymasterLib.sol` — linked library containing substantial validation/accounting logic and external-call interfaces.
- `GasPassRegistry.sol` — policy/sponsor registry and settled-spend accounting; forwards quota consumption.
- `SelfDefendingController.sol` — defender checks, quota consultation, trip/latch behavior.
- `SponsorshipReservation.sol` — reservation lifecycle and commitment accounting.
- `GasStreamController.sol` — stream funding/accrual/checkpoint/settlement state. Streams are currently OFF in the live posture.
- `QuotaEngine.sol` — hierarchical quota reservations/consumption; fully-configured maximal configuration is advisory-only by owner decision because stipends cannot safely carry it.
- `ScopedAuthorization.sol` — EIP-712 scoped sponsorship grants, nonce/revocation/subset checks.
- `SponsorshipPolicy.sol` — policy encoding/limits library.
- `GasPassNFT.sol` — ERC-1155 entitlement token with access control.
- `TrustRegistry.sol` — trust/reputation records.
- `S3F1CodehashPin.sol` — codehash pinning helpers; production pin remains a deployment-specific concern, rig pin is rehearsal-only.
- `IEntryPointV07.sol`, `ISponsorshipAdapter.sol` — protocol/integration interfaces.

Primary value/accounting path: sponsor/policy configuration in registry → optional reservation/quota checks → EntryPoint calls paymaster validation → defender/policy/quota/stream checks → UserOp execution → paymaster postOp → registry settled-spend record → optional quota consume and stream checkpoint. Financial invariants must hold across validation failure, execution failure, postOp failure, expiry, duplicate submission, and concurrent operations.

## SDK (`sdk/`)

TypeScript/viem package `@pharos-gaspass/sdk`:

- `client.ts` — `GasPass.init`, activation, sponsored execution.
- `userOp.ts` — build/pack/sign UserOps, paymaster data, worst-case cost and caps.
- `bundler.ts` — bundler JSON-RPC client/receipt handling. No public Atlantic bundler is claimed; a self-hosted bundler is required.
- `reservation.ts`, `stream.ts`, `activation.ts` — reservation, linked-stream checkpoint, one-time activation/templates/discovery.
- `inspection.ts`, `status.ts` — read-only policy/quota/stream/entitlement/paymaster/defender inspection, UserOp wait and spend settlement.
- `config.ts`, `validation.ts`, `errors.ts`, `types.ts` — chain/address/config validation, typed errors, public types.
- Generated ABI modules are integration surfaces and must stay synchronized with contracts.

## Frontend (`app/`)

React/TypeScript/Vite hash-routed dashboard. Routes include Overview, Sponsorship, Policy Engine, Gas Streams, Entitlements, Transactions, Reservations, Security Center, Trust & Reputation, Analytics, Sponsor Intelligence, Policy Optimizer, Accounting, Developer Hub, Proof & Verification, Settings, Attack Replay, and honest Not Found.

Data/trust layers:

- `adapters/demoAdapter.ts` — explicitly labelled sample data.
- `adapters/liveAdapter.ts` — chain reads when configured; live adapter was not exercised against Atlantic in the overhaul phase.
- `adapter.ts`, `query.ts`, `hooks.ts` — adapter selection/query/cache/state plumbing.
- `trust.ts`, `components/TrustStatus.tsx`, `components/StatusBar.tsx` — four trust axes (environment, RPC, configured-address check, historical deployment record), explicit HEALTHY/DEGRADED/CRITICAL/UNKNOWN/NOT CONNECTED semantics, provenance.
- `data/liveEvidence.ts`, `data/proofEvidence.ts` — historical/live-proof evidence presentation; must not be presented as current RPC health.
- Screen modules under `app/src/screens/`; charts/visualizations under `app/src/components/`.

## Detector and monitor (`detector/`)

Python detector and monitor service/tests. Detector code and historical snapshot exist, but D2/detector live feed is not wired into the dashboard; unavailable live alerts must remain unavailable, not simulated. Monitor/detector tests are separate from Foundry/app/SDK suites.

## Scripts, deployment, configuration

- `scripts/` — Foundry deployment/configuration/verification/recovery scripts. Deployment scripts are sensitive operational code; this phase does not run broadcasts or modify real deployment configuration.
- `deployments/` — deployment records/templates. Worktree record state must be distinguished from the filled historical/main-repo record.
- `foundry.toml` — Solidity 0.8.24, Cancun target, optimizer 200, scoped filesystem permissions, public Atlantic RPC endpoint. No secrets belong in it.
- `app/package-lock.json`, `sdk/package-lock.json`, `foundry.lock` — dependency locks. No root package.json and no `.github` CI workflow were present at baseline inspection.

## Test/validation inventory

- Foundry: `tests/unit`, `integration`, `invariants`, `attacks`, `quota-proof`, `regression`, `security`, `gas`, `detector`; 111 files under `tests/` at baseline listing.
- SDK: Vitest suite plus typecheck, examples typecheck, build.
- App: node-run test files for optimizer, rejections, sponsor intelligence, live evidence, proof evidence; typecheck and Vite production build.
- Detector: Python tests under `detector/tests`, `detector/tests_adversarial`, monitor tests.
- Prior claimed results requiring independent final-gate rerun: Foundry 1,443/56/2, SDK 156/156, app 235/235, detector/monitor 377/377 + 38/38, WCAG 2.2 AA.

## Known trust boundaries / residual risks at baseline

R-23 OPEN; detector/D2 live feed unwired; streams OFF; QuotaEngine fully-configured advisory-only; MED-1 accepted B-1:1 bound; no public bundler; live adapter unexercised against Atlantic; no real screen-reader session; timelock undeployed; D-9 stranded 0.0406286 ether/unit; rig controller pin rehearsal-only; no git remote; competition route/deadline unverified.
