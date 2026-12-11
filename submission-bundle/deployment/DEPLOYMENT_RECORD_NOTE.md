# Deployment Record — Source Note

`atlantic-testnet.json` in this folder is a **copy of the filled,
verified deployment record** from the main repo:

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

## Why the copy did not come from the worktree

The packaging worktree (`~/workspace/8577-nemotron-audit/worktree`,
branch `phase-8577-nemotron-audit`) contains only the **unfilled
template** at `deployments/atlantic-testnet.json`
(`"verified": false`, contract addresses null, with a note saying it
is not the deployment record). Copying that template into a
submission bundle would have been misleading, so the filled record
was copied read-only from the main repo instead and labelled here.
The main repo was not modified.

Cross-check: the singleton addresses in the copied record match the
verified table in `../SUBMISSION_README.md` (case-insensitive hex).
Deployment verification: VerifyDeployment 24 passed / 0 failed /
0 warnings (see `../SUBMISSION_README.md` and
`../feature-ui/DASHBOARD_GUIDE.md`).
