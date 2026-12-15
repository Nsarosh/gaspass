# Evaluator Checklist — GasPass (Build Gasless on Pharos)

Current at 2026-12-16 (native proof extended 2026-12-15; supplied-brief recount; Foundry 1,954/0/0, SDK 981/981, app 2,100/2,100,detector 420/420, intelligence 59/59, monitor 72/72; ScopedAuthorization
proof unit live AND full-stack unit live with registered grant, live
scope discrimination, op5 sponsored UserOp, and op6 self-hosted-bundler
UserOp — six live UserOps op1-op6, I1 wei-exact on the op2-op5 successes,
op6 sender spent 0). One-page map: `docs/EVIDENCE_MAP.md`. This page maps each judging criterion to the
exact place its evidence lives — file, transaction hash, or command —
so nothing has to be taken on trust. Repository:
https://github.com/Nsarosh/gaspass (public, `main`, MIT). Chain: Pharos
Atlantic testnet, chain ID 688689. Track: **Track 1 Custom
willPay Policy Contract** (funded — 205 PROS locked 2026-12-13) — see "Track fit" below; the
Preflight Guard / Monitor (SDK or CLI) substance supports it, and
the Track 2 variant is superseded.

**Capital framing — locked is not spent.** The 205 PROS is the
organizer's lock, not money spent: the live proofs consumed
**0.001333252 PROS** cumulative (13 sponsored txs), leaving
**204.998666748 PROS** locked, to
return to the Event Treasury after judging. Quota is *reserved* at
`gasLimit × maxFeePerGas` for the approval check, but settlement
charges only `gasUsed × fee`. Honest concession: the larger lock is
**not** more capital-efficient per transaction (~68,333
maximum-size reserves at 205 PROS / 10 gwei vs ~75,000 at ~45 PROS
/ 2 gwei); it buys a higher per-transaction fee ceiling, not
efficiency. Detail: `docs/BOUNDARY_PROOF.md` §3.

## Site judge path (canonical order)

Site judge path (same order in the site rail, README, form draft
§10 and `docs/EVALUATOR_CHECKLIST.md`): **1 Overview**
https://nsarosh.github.io/gaspass/#/overview → **2 Proof &
Verification / Verify-All** https://nsarosh.github.io/gaspass/#/proof
(17 PASS / 0 FAIL / 1 N/A Op1; +1 gwei tamper flips exactly 3 checks
to FAIL) → **3 Developer Hub**
https://nsarosh.github.io/gaspass/#/developer (SDK quickstart /
preflight).

## 5-minute judge path

Start with the two checks that need no clone and no trust in this
repo, then reproduce offline, then read the limits. Nothing below
needs a wallet, signing, secrets, or a transaction.

1. **Judge Verify-All first** (1 min, browser only):
   https://nsarosh.github.io/gaspass/#/proof — click Verify-All.
   Expected: **17 PASS / 0 FAIL / 1 N/A** (18 checks; the 1 N/A is
   Op1, the historical failed UserOp, disclosed not hidden), then run
   the tamper test: **+1 gwei flips exactly 3 checks to FAIL**, which
   is what makes the PASSes falsifiable rather than decorative.
   Verify-All checks that recorded values agree wei-exactly; it does
   not by itself prove present-day chain state — that is step 2.
2. **Read-only locked-balance check** (1 min, any Atlantic RPC):
   confirm the organizer lock is still there, live, yourself.
   SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`,
   sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, view
   `lockedBalanceOf(address)` (selector `0x59355736`):
   ```bash
   cast call 0x6971878d08a820dcd2ac83a879752788ade4f6c5 \
     "lockedBalanceOf(address)(uint256)" \
     0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 \
     --rpc-url https://atlantic.dplabs-internal.com
   # no Foundry? the same eth_call with curl (calldata = selector
   # 0x59355736 + 12 zero bytes + the sponsor address):
   DATA="0x59355736000000000000000000000000"
   DATA="${DATA}1f875f066c88ae71d2a1dd69f49babc75cf32db3"
   curl -s -X POST https://atlantic.dplabs-internal.com \
     -H 'content-type: application/json' \
     -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_call\",\"params\":[{\"to\":\"0x6971878d08a820dcd2ac83a879752788ade4f6c5\",\"data\":\"$DATA\"},\"latest\"]}"
   ```
   Expected: `204998666748000000000` wei = **204.998666748 PROS**
   (205 locked 2026-12-13 minus 0.001333252 PROS of cumulative
   proof fees across 13 sponsored txs,
   wei-exact; a lower value is only consistent if later sponsored
   fees are disclosed, and 0 would falsify the funding claim —
   `docs/BOUNDARY_PROOF.md` §3). This is a read (`eth_call`), it
   sends no transaction and spends nothing. While you are on-chain,
   spot-check one proof hash: native boundary `run(0)`
   `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`
   (status 0) or control `run(1)`
   `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`
   (status 1), sender delta 0 on both
   (https://atlantic.pharosscan.xyz).
3. **Run the one-command judge repro** (2 min, pinned Node — see
   `docs/QUICKSTART.md` §0: `.nvmrc` pins Node 22, the SDK floor is
   Node ≥ 20.19, CI runs Node 22; a container path is
   `Dockerfile.judge-repro`; install may need network once, then
   offline):
   ```bash
   ./judge-repro.sh   # quickstart + curated tests + Decision parity
   ```
   Expected: 7/7 steps PASS, `VERDICT: PASS`, exit 0 — exact-edge
   accept (Decision 0), +1-wei over-edge reject (Decision 9,
   shortfall 100,000 wei), boundary/control reconciled wei-exactly,
   and a 1-wei tamper flipping the verdict to `mismatch`. Any
   failure prints FAIL and exits non-zero; nothing is skipped
   silently. Exact expected output and what each step does/does not
   prove: `docs/QUICKSTART.md`. The boundary table behind it:
   `README.md` §"Quota boundaries — proven on-chain
   (ChallengeSponsor)" and `evidence/challenge-sponsor/KATA_EVIDENCE.md`.
4. **Read the limits before scoring depth** (1 min):
   `docs/FAQ.md` §"Hard questions, direct answers" (no public
   bundler, single operator key, no external audit, 13-tx native
   density — each answered in one paragraph), then
   `docs/LIMITATIONS.md` — R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`; fully-configured QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there, streams OFF on old units (ON only on the latched
   closure unit), no public bundler, AI-screen detector
   feed browser-local (10,000-block window, singleton plus unit/proof
   when configured, UNKNOWN on RPC
   failure), agent audits only. No production-ready claim is made.

## 15- and 60-minute paths

- **15 min:** the 5-minute path, then the hosted read-only demo
  (https://nsarosh.github.io/gaspass/ — LIVE-default Atlantic reads,
  UNKNOWN/NOT CONNECTED on RPC failure, DEMO toggle labelled),
  `docs/ARCHITECTURE_OVERVIEW.md`, and README §"Deployment and live
  proof" + §"AI Sponsorship Intelligence Suite" (deterministic, no
  LLM connected).
- **60 min:** the 15-minute path, then the full suites in Criterion 3
  below, the `evidence/` packs (challenge-sponsor, live-target-call,
  native-willpay-adapter, scoped-authorization-deploy,
  full-stack-redeploy, r23-closure), and
  `docs/THREAT_MODEL.md`. Screenshot currency: `docs/SCREENSHOTS.md`
  (which captures match the current royal blue + white UI, which
  are historical/stale).

## Commands and exit codes (judge path)

| Command | Expected | Exit |
|---|---|---|
| `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02` | Decision 0 (accept), offline, sends nothing | 0 |
| `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0` | Decision 9 (quota shortfall) with remediation | 2 |
| `./judge-repro.sh` | PASS verdict: quickstart + curated tests + Decision parity + claims | 0 (non-zero on any failure) |
| `node scripts/verify-claims.mjs` | `claims: 99 pass, 0 fail (20 claims)` | 0 (1 on mismatch) |
| `node scripts/willpay-preview-matrix.mjs` | willPay exact-edge previews, offline | 0 |
| `python3 scripts/check_doc_claims.py` | doc-claims gate PASS (links resolve, no stale counts) | 0 (1 on stale/broken) |

## Verification density — how to score the 13-transaction native proof

**Verification density, honestly:** the live native proof is
**13 sponsored transactions** — boundary `run(0)` (status 0) and
control `run(1)` (status 1) on 2026-12-13, plus 6 M-sequence and 5 F-sequence more on
2026-12-15 — sender delta 0 wei on all 13, 6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1, type 0x53, status 0, sender paid, locked delta 0; Decisions 4/7 remain preview-only), settle operator = wallet A (weak
role separation, accounting-only). It is still not presented as a
long live sequence: a longer multi-step live run — e.g. a
competitor's claimed 15-step, later claimed 46-step, native run
(not rerun by us) — may exercise more distinct live transitions
than 13 transactions do; that gap is conceded, not relabelled.
Around those 13 transactions
sits verification a judge can re-run without trusting this page:
the 4 zero-spend edges (exact-edge approve, +1-wei reject, gas-cap
reject, zero-quota reject), the 6-case kata pack (2 broadcast +
4 read-only, each predicted before the fact), Judge Verify-All
(18 checks, **17 PASS / 0 FAIL / 1 N/A** for the historical failed
Op1; the +1 gwei tamper test flips exactly 3 checks to FAIL, so
the panel is falsifiable, not decorative), claims **99/99**
(`node scripts/verify-claims.mjs`), and `./judge-repro.sh` **7/7**
from a fresh clone. Claims 99/99 and Verify-All 17 PASS / 0 FAIL /
1 N/A are two different check sets — do not add them together.
The ERC-4337 operations op2–op6 are a separate rail and are not
counted as native density, and offline checks do not manufacture
live transitions that never happened. Full accounting:
`docs/BOUNDARY_PROOF.md` §"Boundary density".

## Criterion 1 — Practical usefulness

| Claim | Evidence location |
|---|---|
| A sponsor can dry-run a sponsorship decision before sending, including the exact quota edge and the +1-wei over-edge, with remediation | `sdk/src/simulate.ts`, `sdk/SIMULATION.md`; quickstart steps 1–2 (`sdk/examples/quickstart.ts`, pinned by `sdk/test/quickstart.test.ts`); pinned rows in `sdk/test/simulate.test.ts` |
| Decisions are explained as structured boundary/current/limit/remaining/remediation records; undocumented codes stay explicitly inconclusive | `sdk/EXPLAINABILITY.md` |
| After inclusion, settlement is verified wei-exactly instead of trusting an SDK/bundler success claim; missing evidence is `inconclusive`, never success | `sdk/src/reconcile.ts`, `sdk/RECONCILE.md`, `sdk/test/reconcile.test.ts`; quickstart steps 3–5 |
| Integration surface: SDK init/activate/execute, templates, example DApp; never takes a raw private key | `sdk/README.md`, `sdk/INTEGRATION_GUIDE.md`, `sdk/templates/`, `sdk/examples/gasless-dapp/`; constraints stated in `docs/QUICKSTART.md` §2 (self-hosted bundler required — see Limitations) |
| Read-only monitoring that never transacts and never renders unverified state as healthy | `detector/` (Python detector + monitor); dashboard trust model in `README.md` §Solution; live-feed status honestly stated in `docs/LIMITATIONS.md` |
| Underlying sponsorship system: per-policy caps, 15-dimension quotas, reservations, self-defending controller, declared-gas bound (quota *reserved* at `gasLimit × maxFeePerGas` for the approval check; sponsor *settled* on actual `gasUsed × fee` only — reserve is not the charge; approved-then-reverted native tx keeps its quota reserve consumed, fee still `gasUsed × fee`) | `contracts/`; `README.md` §Problem and judge-box "Reserve vs settlement"; `docs/BOUNDARY_PROOF.md` §1/§3 (measured: reserve 0.00015 PROS, settled 34,233-gas kata fee / 113,693- and 113,726-gas Track 1 fees) |
| Preflight-guard CLI: accept/reject/limited verdict + Decision code + remediation, `--json` mode, exit codes 0/2/3/1; preflight only, no transaction | `sdk/PREFLIGHT_CLI.md`, `sdk/examples/preflight-cli.ts`, pinned by `sdk/test/preflight-cli.test.ts`; parity cases re-run by `./judge-repro.sh` step 5 |
| Native willPay policy adapter (deployed policy ledger, parity only): GasPass quota discipline for the native type-`0x53` path, Decision 0/8/9 parity | `contracts/native/GasPassWillPayPolicy.sol` deployed `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`, `docs/NATIVE_WILLPAY_ADAPTER.md`, `evidence/native-willpay-adapter/`, `tests/unit/GasPassWillPayPolicy.t.sol` (35 tests) — own-funded ledger, holds no funds, pays no gas, ABI differs from ChallengeSponsor's, no live-native claim for the ledger (funded sponsor below) |
| Registration-ready native sponsor (Gap 4): `ISponsor.willPay(PaymentContext)` ABI-compatible `GasPassNativeSponsor` +34 tests | `contracts/native/GasPassNativeSponsor.sol`, `contracts/native/ISponsor.sol`, `docs/NATIVE_WILLPAY_ADAPTER.md` — **deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei set, source verified; organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 13 sponsored txs, sender delta 0 on all 13; locked 204.998666748 PROS after cumulative proof fees, wei-exact)**; deployed ledger above remains parity-only |
| R-23 hardening + bundler transport (Gaps 2–3): exposure-bound fuzz, recorded pause/revoke/cancel cycle, defender-cap pin, stream-settled I1 wei-exact **locally**; SDK bundler error taxonomy/backoff over a local mock bundler (+32 tests); `execute()` end to end vs a local bundler shim with real `UserOperationEvent` receipts (+5 tests, incl. estimate branch; caught an SDK check that refused genuine receipts) | `docs/R23_STREAMS_HARDENING.md`, `tests/regression/Phase8518R23PauseFix.t.sol`, `sdk/test/bundler-transport.test.ts`, `sdk/test/bundler-execute-proof.test.ts`, `docs/BUNDLER.md` §9–§10 — **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool** |
| Real target call live (Option A): ReferenceApp `run(1)` through the unit paymaster, direct `handleOps`, I1 wei-exact | `evidence/live-target-call/` (handleOps tx `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168`, block 34,421,761) — no bundler claim |
| Full-stack unit live: scope enforcement + defender + reservation, grant, op5 | Paymaster `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` (registry `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`, ScopedAuthorization `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`, defender `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`, reservation `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`, EP deposit 0.1 PHRS pre-op5, isLive=true, streams OFF, verification 67/67); grant tx `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f` (block 34,439,906), live in/out-of-scope discrimination, op5 sponsored `run(1)` via direct `handleOps` tx `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` (block 34,440,348, success=true, actualGasCost 680,425 gwei, settled 923,845 = 273,845 + 650,000, I1 wei-exact; bundler unproven) — `evidence/full-stack-redeploy/` |
| ScopedAuthorization scope enforcement live on proof unit | Paymaster `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` (registry `0x45fE53C26ded609f1F8d240270d303e99555096e`, ScopedAuthorization `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f`, EP deposit 0.045 PHRS, defender/stream/reservation = 0, no sponsored UserOp claimed; singleton/unit scope-blind; S1-02/03/04 in repo, not live on proof unit) — `evidence/scoped-authorization-deploy/RESULT.md`, `docs/LIMITATIONS.md` #13/#14 |
| AI Sponsorship Intelligence Suite (deterministic, advisory-only, no LLM) | `detector/intelligence/` (risk predictor + attack patterns, score transparency: rule-based score, not a probability), `app/src/copilot.ts`, `app/src/aiIntelligence.ts`, `docs/AI_SAFETY_BOUNDARIES.md`; live detector feed browser-local 10,000-block window (singleton plus unit/proof when configured) |
| Published SDK | npm `gaspass-sdk` v0.1.32 — https://www.npmjs.com/package/gaspass-sdk (`npm install gaspass-sdk`; preflight CLI `npx gaspass-sdk`); name/version/bin cross-checked offline by `node scripts/verify-claims.mjs` against `sdk/package.json` |
| Claims verifier | `evidence/claims.json` + `node scripts/verify-claims.mjs` (offline; prediction→receipt→wei identities, kata cross-check vs `evidence/challenge-sponsor/results.json`, npm + organizer-email status claims; exit 1 on any mismatch) |
| Demo | Current demo v13 (predates the 13-tx native proof and the 2026-12-16 decline broadcasts): https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 — 2:51 (171 s), 7,912,987 bytes, English voiceover + captions, current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL, no public ERC-4337 bundler / no external audit disclosed; script record `docs/DEMO_SCRIPT.md` (v9-era flow, not a v13 transcript). Superseded v9 states recording-time counts (claims 77/77, SDK 856/856, app 1,744/1,744, npm `gaspass-sdk` v0.1.30) and predates native funding — history, not current. Hosted demo: https://nsarosh.github.io/gaspass/ |

## Criterion 2 — Boundary verification

All six cases are in kata format in
`evidence/challenge-sponsor/KATA_EVIDENCE.md`; predictions were
pre-registered in `evidence/challenge-sponsor/TX_PLAN.md` before
execution, and receipts/state were verified independently by direct RPC
(`evidence/challenge-sponsor/scripts/verify-receipts.mjs` →
`evidence/challenge-sponsor/verification.json`).

| Boundary | Result | Primary record |
|---|---|---|
| A `run(0)` approved-then-revert (broadcast) | Status 0, `QuotaReserved` present, quota 20,000,000,000,000,000 → 19,850,000,000,000,000 wei, sender delta 0, block 34,405,531, tx `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d` | `evidence/challenge-sponsor/boundary1-a-run0.json`, `evidence/challenge-sponsor/RESULTS.md` |
| B `run(1)` clean control (broadcast) | Status 1, quota 10,000,000,000,000,000 → 9,850,000,000,000,000 wei, sender delta 0, block 34,405,552, tx `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61` | `evidence/challenge-sponsor/control-b-run1.json`, `evidence/challenge-sponsor/RESULTS.md` |
| Exact edge, reserve == quota (zero-spend) | 100,000 × 200 gwei = 20,000,000,000,000,000 wei → Decision 0 Approved, block 34,405,378 | `evidence/challenge-sponsor/STEP0_GATE.md`, `evidence/challenge-sponsor/step0-results.json`, `evidence/challenge-sponsor/results.json` |
| Over edge, +1 wei of fee (zero-spend) | Reserve 20,000,000,000,100,000 wei → Decision 9 InsufficientBudget, shortfall 100,000 wei | same |
| Gas bound (zero-spend) | `gasLimit` 300,001 → Decision 8 GasLimitTooHigh (cap 300,000 read on-chain; exactly-300,000 passing is simulator-pinned, labelled as such in the kata pack) | same; `sdk/SIMULATION.md` |
| Zero quota, wallet C (zero-spend) | Quota 0, not granted → Decision 9; C was never broadcast | same |
| Simulator/explainability parity with every row above | Offline reproduction incl. exact/over-edge pair | `sdk/SIMULATION.md`, `sdk/EXPLAINABILITY.md`, `sdk/test/simulate.test.ts` |
| Receipt reconciliation is tamper-evident | Boundary 23/0/0, control 21/0/0; 1-wei tamper → `mismatch` | `sdk/RECONCILE.md`, `docs/QUICKSTART.md` steps 3–5 |

Note: `ChallengeSponsor`
(`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`) and `ReferenceApp`
(`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`) are the challenge's
contracts, not GasPass contracts. The evidence proves the boundary
behaviour and that GasPass's guard/monitor layers reproduce and verify
it exactly; it is not presented as GasPass contract execution.

## Criterion 3 — Independent reproducibility

| Step | Command / location | Expected |
|---|---|---|
| Clone | `git clone --recursive https://github.com/Nsarosh/gaspass` (submodule needed only for the contract path) | Public repo, `main`, MIT |
| Offline quickstart | `npm --prefix sdk install && npm --prefix sdk run example:quickstart` | Exact output in `docs/QUICKSTART.md` §1; exits non-zero if any asserted value drifts |
| SDK suite | `forge build` first (artifacts in `out/`; Anvil on PATH), then `npm --prefix sdk test` — order in `docs/QUICKSTART.md` §3 | 981/981 |
| Dashboard suite | `npm --prefix app install && npm --prefix app test` (Node ≥ 22.18) | 2,100/2,100 |
| Contract suite | `forge test` | 1,954 passed / 0 failed / 0 skipped (124 suites), exit 0 |
| Detector suites | `python3 -m unittest discover -s detector/tests`, `python3 -m unittest discover -s detector/intelligence/tests`, and `python3 -m unittest discover -s detector/monitor/tests` | 420/420, 59/59, and 72/72 (adversarial 83/85, 2 honest expected-fails F3/F7) |
| On-chain re-check | `eth_getTransactionReceipt` for the two hashes above; `remainingBudgetWei`/balance at block−1 vs receipt block | Wei-exact match with `evidence/challenge-sponsor/verification.json` |
| Deployment record | `deployments/atlantic-testnet.json` (historical, commit `91998ce`, `verified: true`); `scripts/VerifyDeployment.s.sol` (historical result 24/0/0) | Historical evidence — not a claim of current RPC health or balances |
| CI | `.github/workflows/ci.yml` (7 jobs: 6 gating — SDK, judge repro, app, clone-smoke, detector+monitor+adversarial, Foundry — + 1 report-only) | Foundry job is an exact green gate (passed ≥ 1,954, failed = 0, skipped = 0); SDK job also gates ABI drift (`scripts/check-abi-drift.mjs`), app job gates the built-shell CSP (`scripts/check-csp.mjs`), detector job gates the adversarial suite at its 83/85 F3/F7 baseline (`scripts/check_adversarial_gate.py`); all actions SHA-pinned; badge in `README.md` reflects latest `main` |
| Evidence index | `EVIDENCE_PACK_INDEX.md`, `SUBMISSION_README.md`, `TEST_EVIDENCE.md` | Full claim-to-source mapping |

Reconciliation caveat, stated rather than papered over: reconciliation
proves the supplied pieces agree wei-exactly; chain truth requires a
receipt source the evaluator trusts (`sdk/RECONCILE.md`).

## Track fit — Track 1 Custom willPay Policy Contract (funded)

- GasPass's deployed core is an ERC-4337 paymaster system plus the
  funded native sponsor: `GasPassNativeSponsor` (Track 1) is
  organizer-funded 205 PROS 2026-12-13 with live type-`0x53`
  native proof, 13 sponsored txs (sender delta 0 on all 13, locked 204.998666748 PROS
  wei-exact, budgets 0 fail-closed). The older willPay policy ledger
  (`contracts/native/GasPassWillPayPolicy.sol`) remains parity-only
  (holds no funds, pays no gas, ABI differs from ChallengeSponsor's).
  Entered label: `Custom willPay Policy Contract` (Track 1).
- Supporting the entered Track 1 sponsor is the guard/monitor substance:
  offline policy simulation (`sdk/SIMULATION.md`), the preflight-guard
  CLI (`sdk/PREFLIGHT_CLI.md`), quota explainability
  (`sdk/EXPLAINABILITY.md`), wei-exact receipt reconciliation
  (`sdk/RECONCILE.md`), and the read-only detector/monitor
  (`detector/`) — with the ChallengeSponsor boundary evidence above
  demonstrating exactly the guard behaviour (exact-edge approve,
  +1-wei reject, gas-limit reject, zero-quota reject,
  approved-then-revert reserve accounting).
- Track confirmation: Track 1 funded 2026-12-13 (205 PROS locked); final proof-pack form due before Dec 19 23:59 UTC+8 — Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native proof executed (13 sponsored txs: boundary+control + 6 M + 5 F on 2026-12-15, 6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1; 4/7 preview-only)), sender delta 0 on all 13, locked 204.998666748 PROS wei-exact, budgets 0/0 fail-closed, config restored (Track 1 live-funded)
  (`docs/submission/FINAL_FORM_DRAFT.md` track note). If
  directed to another track, the mechanism description above does not
  change.

## What is not claimed

No production-ready or fully-secure claim; no independent external
audit (in-repo audits are agent/model audits — `docs/archive/FINAL_AUDIT_REPORT.md`,
`docs/archive/SECURITY_REPORT.md`); real target calls are proven live via direct
`handleOps` only — op4 (unit) and op5 (full-stack, scoped grant) —
(op1 AA95 and the op4 gasLimit deviation disclosed);
no public bundler; bundler transport live-proven 2026-12-13 via
self-hosted loopback shim only (op6 — `docs/BUNDLER.md` §11), no
public/production bundler; R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units — see `docs/LIMITATIONS.md` item 1 and `evidence/r23-closure/RESULT.md`; live native sponsorship proven 2026-12-13 under the funded Track 1
sponsor (205 PROS locked 2026-12-13, funding review, not an external
audit; deployed willPay adapter is a parity-only policy ledger). Full
list with impact and mitigation: `docs/LIMITATIONS.md`.
