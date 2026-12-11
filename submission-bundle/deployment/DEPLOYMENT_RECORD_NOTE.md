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
