# GasPass — Canonical Topology Matrix (Pharos Atlantic, chain 688689)

One page for "what is live where". Six ERC-4337 topologies are deployed
on Atlantic testnet; the native type-`0x53` sponsor and the parity
ledger are **not** ERC-4337 topologies and are listed separately
below. Addresses are copied from the deployment records named in the
last column; those records are historical deployment evidence, not a
claim of current RPC health or balances (LIVE values are read by the
hosted dashboard, UNKNOWN on RPC failure). Limits:
[`LIMITATIONS.md`](LIMITATIONS.md). Every hash/address:
[`VERIFY_EVERY_CLAIM.md`](VERIFY_EVERY_CLAIM.md).

| # | Topology | Paymaster | Streams | Scoped-auth enforcement | QuotaEngine maximal | Live proof | Record |
|---|---|---|---|---|---|---|---|
| 1 | Singleton | `0x1CD0503bacfa3De01239C38987308c718A67e50E` | OFF | No — scope-blind (disclosed) | Advisory-only (legacy stipends) | op1 FAILED (AA95, disclosed), op3 success, I1 wei-exact | `deployments/atlantic-testnet.json` (HISTORICAL, commit `91998ce`) |
| 2 | Per-policy unit (B-1:1) | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` | OFF | No — scope-blind (disclosed) | Advisory-only (legacy stipends) | op2 success, op4 real `run(1)` target call, I1 wei-exact | `deployments/atlantic-testnet.json`; `evidence/live-target-call/` |
| 3 | Scoped-enforcement proof unit (minimal; defender/stream/reservation absent by design) | `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` | OFF (no controller) | **Yes** — registered grant, in/out-of-scope discrimination | No engine wired | No sponsored UserOp claimed through this unit | `deployments/atlantic-scoped-proof-unit.json`; `evidence/scoped-authorization-deploy/` |
| 4 | Full-stack unit (defender + reservation, HEAD contracts at deploy) | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` | OFF | **Yes** — registered grant | Advisory-only (not the maximal unit) | op5 real `run(1)` via direct `handleOps`, I1 wei-exact; op6 via self-hosted loopback bundler, sender spent 0 | `deployments/atlantic-full-stack-unit.json`; `evidence/full-stack-redeploy/`; `evidence/bundler-live/RESULT.md` |
| 5 | R-23 closure unit (stream-bounds latch ON) | `0x810E992D7ED36b8F39C9e1896259A7fBe792454b` | **ON — this unit only** (controller `0xC4BEA0629FE24b7d04C597F978745420d0801043`) | Present, grant registered | Advisory-only | Stream-settled I1 + pause-fallback via direct `handleOps`; R-23 CLOSED here only, residual on legacy/unlatched units | `deployments/atlantic-r23-unit.json`; `evidence/r23-closure/RESULT.md` |
| 6 | Quota unit (QuotaEngine maximal, every cap level) | `0x73570EC757E9d7a717E1f5B485874C8146299D2A` | OFF | Present, grant registered | **Live here only** (engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, deposit 0.09 PHRS at proof) | Proof op via direct `handleOps`, success, consumed 1,018,738,000,000,000 wei | `deployments/atlantic-quota-unit.json`; `evidence/quota-redeploy/RESULT.md` |

Reading rules (do not generalise across rows):

- **Streams:** ON only on row 5. Rows 1–4 and 6 keep streams OFF;
  enabling streams on a legacy/unlatched unit re-opens the R-23
  residual (`LIMITATIONS.md` item 1).
- **Scope enforcement:** live on rows 3–4 (registered grants); rows
  1–2 remain scope-blind. Rows 5–6 carry the contract and a
  registered grant; their headline proofs are the stream/quota
  proofs above.
- **QuotaEngine maximal:** live on row 6 only; maximal configuration
  on rows 1–5 is advisory-only against the old stipends.
- **Transport:** op1–op5 used direct `EntryPoint.handleOps`; op6
  proved a self-hosted loopback bundler. No public Atlantic bundler
  exists; no ERC-7562/mempool claim.
- **Funding figures** in the records are at-deployment/proof values
  (HISTORICAL), not current balances.

## Fragmentation, stated plainly

No single deployed unit combines every protection. Per-operation
scoped grants are live on rows 3–4 (present with registered grants on
rows 5–6), streams with R-23 closed exist only on row 5, and
QuotaEngine maximal is live only on row 6; rows 1–2 remain
scope-blind and row 3 has no defender/reservation by design. The
full-stack unit (row 4) is the closest to a combined unit — scoped
grants plus defender plus reservation — but its streams are OFF and
its QuotaEngine configuration is advisory-only. A unified topology
carrying all of these at once would be a future redeploy with its own
deployment record and proof; it is not claimed here, and no row's
protection should be read onto another row. The dashboard renders
this same matrix on the Security Center (`TopologyMatrix`), labelled
as dated records, with present-day wiring UNKNOWN there.

## Native path (separate from the six topologies)

| Contract | Address | State |
|---|---|---|
| `GasPassNativeSponsor` (`ISponsor.willPay`) | `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` | Deployed 2026-12-12, SponsorRegistry cap 10 gwei, source verified; **organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` proof, 21 sponsored txs (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16), sender delta 0 on all 21, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); locked 204.997850804 PROS after cumulative proof fees, wei-exact, budgets 0/0, config restored)**. Record: `deployments/native-sponsor.json`; proof `docs/BOUNDARY_PROOF.md` §3. |
| `GasPassWillPayPolicy` (parity ledger) | `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA` | Deployed 2026-12-11; Decision 0/8/9 parity only, holds no funds, pays no gas, ABI differs from `ISponsor` (disclosed). Evidence: `evidence/native-willpay-adapter/`. |
| `TrustRegistry` | — (not deployed) | Dormant; zero on-chain callers. Implemented-and-tested only. |
| Timelock | — (not deployed) | No signers; single-operator interim disclosed (`LIMITATIONS.md` item 9). |
