# GasPass — Evidence Map (one page)

Every headline claim → where it is proven → how to re-check it.
State as of 2026-12-13. Full index: `EVIDENCE_PACK_INDEX.md`;
boundary proof: `docs/BOUNDARY_PROOF.md`; criterion detail: `docs/EVALUATOR_CHECKLIST.md`; limits:
`docs/LIMITATIONS.md`. Deployment/live records are historical
evidence (Atlantic, chain 688689), not current RPC health.

| Claim | Evidence | Re-check |
|---|---|---|
| ChallengeSponsor boundaries predicted pre-broadcast (exact-edge 0, +1 wei 9, gas-cap 8, zero-quota 9; A status 0 quota 0.02→0.01985, B status 1 quota 0.01→0.00985, sender delta 0) | `evidence/challenge-sponsor/KATA_EVIDENCE.md`, `RESULTS.md` | `./judge-repro.sh`; `node scripts/verify-claims.mjs` |
| Six live UserOps op1–op6; op1 AA95 failed/disclosed, op2–op5 I1 wei-exact via direct `handleOps`, op6 self-hosted bundler sender spent 0 (tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`) | `evidence/live-target-call/`, `evidence/full-stack-redeploy/`, `evidence/bundler-live/RESULT.md` | Fetch tx receipts from any Atlantic RPC; `sdk/RECONCILE.md` |
| Scoped-authorization target/selector enforcement live, registered grant, in/out-of-scope discrimination | `evidence/scoped-authorization-deploy/`, `evidence/full-stack-redeploy/` | Records + verify scripts in those folders |
| R-23 stream bounds closed on latched closure unit only; residual on legacy units, streams OFF there | `evidence/r23-closure/RESULT.md`, `docs/LIMITATIONS.md` #1 | Read both; do not generalise to legacy units |
| QuotaEngine maximal config live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only; advisory-only on legacy units | `evidence/quota-redeploy/RESULT.md`, `deployments/atlantic-quota-unit.json` | Deployment record vs Atlantic RPC |
| Native sponsor deployed `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, registry cap 10 gwei, **locked balance 0, organizer funding pending** — no live native `0x53` sponsorship claimed | `evidence/native-sponsor-deploy/RESULT.md`, `docs/NATIVE_WILLPAY_ADAPTER.md` | SponsorRegistry read on Atlantic RPC at check time |
| Native parity ledger deployed (Decision 0/8/9, holds no funds, pays no gas, ABI differs — disclosed) | `evidence/native-willpay-adapter/` | `node scripts/willpay-preview-matrix.mjs` |
| SDK published, preflight guard predicts accept/reject offline | npm `gaspass-sdk` v0.1.30, `sdk/PREFLIGHT_CLI.md` | `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02` → Decision 0; `--quota-pros 0` → Decision 9 |
| Test counts Foundry 1,954/0/0 · SDK 856/856 · app 1,744/1,744 · detector 420/420 · intelligence 59/59 · monitor 72/72 | CI badge in `README.md`, `docs/QUICKSTART.md` §3 | Full suites per `docs/QUICKSTART.md` §3 (Node floors stated there) |
| Every judge-facing tx hash/address recorded + listed | `docs/VERIFY_EVERY_CLAIM.md` (27 hashes incl. policyId/userOpHash/codehash labelled not-transactions, 32 addresses, explorer links) | `node scripts/verify-claims.mjs` (76 pass, 16 claims; fails on any missing hash/address) |
| Hosted dashboard live-read, UNKNOWN on RPC failure, DEMO labelled | https://nsarosh.github.io/gaspass/ · proof https://nsarosh.github.io/gaspass/#/proof · tx lookup https://nsarosh.github.io/gaspass/#/transactions | Open it; disconnect RPC mentally — posture must read NOT CONNECTED / UNKNOWN, never HEALTHY |
| Test counts Foundry 1,954/0/0 · SDK 856/856 · app 1,744/1,744 · detector 420/420 · intelligence 59/59 · monitor 72/72 | CI badge in `README.md`, `docs/QUICKSTART.md` §3 | Full suites per `docs/QUICKSTART.md` §3 (Node floors stated there) |
| Hosted dashboard live-read, UNKNOWN on RPC failure, DEMO labelled | https://nsarosh.github.io/gaspass/ | Open it; disconnect RPC mentally — posture must read NOT CONNECTED / UNKNOWN, never HEALTHY || Demo video v8 (2:47); recording-time counts 1,942/808/1,696 at `23c0949`, **not** current counts | https://github.com/Nsarosh/gaspass/releases/tag/demo-v8, `docs/DEMO_SCRIPT.md` | Compare against headline counts in `README.md` |

Not claimed: live native type-`0x53` sponsorship, public bundler,
ERC-7562/mempool simulation, production readiness, independent
external audit, screen-reader session. See `docs/LIMITATIONS.md`.
