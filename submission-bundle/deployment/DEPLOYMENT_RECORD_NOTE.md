# Deployment Record — Source Note

`atlantic-testnet.json` in this folder is a **copy of the filled
historical deployment record** now on the submission branch
(`deployments/atlantic-testnet.json`), sourced read-only from the main
repo. It is historical evidence (Atlantic 688689, historical commit
`91998ce`, VerifyDeployment 24/0/0, singleton + unit in
`SUBMISSION_README.md`, live proof op2/op3 I1 exact) — **not** a claim
of current RPC health, balances, or connectivity:

- Source: `~/workspace/pharos-gaspass/deployments/atlantic-testnet.json`
- Main repo HEAD at packaging time: `91998ce` (record's `commit` field:
  `91998ce18955f1b12cdc593f8668a50d95ae4fbc`)
- Record status: `"verified": true`, network
  `pharos-atlantic-testnet`, chain ID 688689, streams disabled
  (`streamsEnabled: false`, `streamController: null`).
- It records the singleton deployment (registry, defender, NFT,
  paymaster, reservation, policy ID, 5 ether EntryPoint deposit).
  The per-policy unit deployment addresses are in
  `../SUBMISSION_README.md` (Phase 8.5.74), which is the verified
  source for them; no addresses were invented or filled in by hand
  during packaging.

## Provenance

Until Phase 8.5.87 the worktree held only an unfilled template at
`deployments/atlantic-testnet.json`. In 8.5.87 Session 2 the filled
record was brought onto the submission branch (notes amended only to
label it historical; addresses/IDs unchanged) and this bundle copy
re-synced from it. The main repo was not modified.

Cross-check: the singleton addresses in the copied record match the
verified table in `../SUBMISSION_README.md` (case-insensitive hex).
Deployment verification: VerifyDeployment 24 passed / 0 failed /
0 warnings (see `../SUBMISSION_README.md` and
`../feature-ui/DASHBOARD_GUIDE.md`).

## All records in this folder (A-Z audit S2, 2026-12-13; quota record + native proof state updated 2026-12-14)

Naming, plainly: the repo root folder is `deployments/` (plural);
this bundle folder is `deployment/` (singular). Every JSON here is a
byte-identical copy of the same-named file in repo-root
`deployments/` — verified with `cmp` at packaging:

- `atlantic-testnet.json` — singleton (above).
- `atlantic-scoped-proof-unit.json` — ScopedAuthorization proof unit.
- `atlantic-full-stack-unit.json` — full-stack unit (op5).
- `atlantic-r23-unit.json` — latched R-23 closure unit.
- `atlantic-quota-unit.json` — QuotaEngine maximal quota unit
  `0x73570EC757E9d7a717E1f5B485874C8146299D2A` (2026-12-13; streams OFF;
  full record `../evidence/quota-redeploy/RESULT.md`).
- `native-sponsor.json` — GasPassNativeSponsor
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, deployed 2026-12-12,
  registry cap 10 gwei set, organizer funding received 2026-12-13
  (205 PROS locked), live native type-`0x53` boundary+control proof
  executed with sender delta 0 on both, locked balance
  204.997850804 PROS after cumulative proof fees (21 sponsored
  txs: 2 on 2026-12-13 + 6 M + 5 F on 2026-12-15 + 8 round-3 on 2026-12-16; 204.999772581
  was the 2026-12-13 figure, 204.999166489 the historical M
  end state). This record was missing from
  the bundle until the A-Z audit S2 pass added it.
