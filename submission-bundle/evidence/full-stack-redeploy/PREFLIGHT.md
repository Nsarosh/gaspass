# GasPass full-stack redeploy — S1 preflight (top-up + dry-run)

Date: 2026-12-12 ~00:53–01:00 Asia/Dhaka. Baseline HEAD `c377a59`,
worktree `~/workspace/8577-nemotron-audit/worktree`.
Owner authorization: full-stack redeploy, cap **0.13 PHRS total outlay**.
S1 phase only: preflight + dry-run + D→A top-up. **No deploy tx sent.**

## Plan (exact, from repo)

- Plan doc: `docs/submission/FULL_STACK_REDEPLOY_PLAN.md` (19-tx table §1,
  funding §3, sequence/abort §4, verification §5).
- Script: `scripts/DeployFullStackUnit.s.sol` (G-1 closed in code);
  rehearsal `tests/security/DeployFullStackUnit.t.sol` (15 tests).
- Sequence: 1 CREATE2 lib, 2 CREATE registry, 3 CREATE ScopedAuthorization,
  4 `registry.setScopedAuthorization`, 5 CREATE defender (previewed
  policyId), 6 CREATE paymaster (streams OFF), 7 CREATE reservation,
  8 `paymaster.setReservation`, 9 `reservation.setReserver`,
  10 `registry.createPolicy` (requiresReservation=true),
  11 `paymaster.setFeeCeiling(5 gwei)`, 12 `defender.setSpendRateWindow(3600)`,
  13 `defender.setGlobalSpendCap` (derived), 14 `defender.setSpendRateThreshold`
  (derived), 15 `paymaster.setPolicyAllowed(policyId,true)`,
  16 transfer 0.1 PHRS → paymaster, 17 `paymaster.fundPolicy` (gated),
  18 `registry.activatePolicy`, 19 `SA.registerAuthorization` **only if a
  sponsor signature is supplied** (separate signing approval — NOT supplied
  for this run, so S2 executes steps 1–18, `grantRegistered=false`).
- Funding: **0.1 PHRS** EntryPoint deposit via `fundPolicy`. No separate
  stake tx. Derived (plan §3): holdback 0.070753 PHRS, defender
  `globalSpendCap` ≈ 0.029247 PHRS, threshold 6,499,333,333,333 wei.
  Locked residual H = 0.0406286 PHRS inside deposit (D-9, sunk).
- Policy params used in dry-run (plan §2 G-3 rehearsal values):
  maxSpendPerTx 0.01 PHRS, perUserCap 0.05 PHRS (default),
  sponsorBudget 1 PHRS (default), maxGasPerTx 500,000 (default),
  feeCeiling 5 gwei, spendRateWindow 3600 (default), validityWindow 900
  (default), guardian address(0) (default), streams OFF.
- Identities used in dry-run (**assumed from proof unit — owner/parent to
  confirm before S2 broadcast**): sponsor = wallet A, reserver = wallet A,
  user = LiveAccount `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`,
  target = ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`,
  selector `run(uint256)` = `0xa444f5e9` (decimal 2755982825).
  Changing identities changes policyId only, not addresses/gas materially.
- Required env (names only): `PHAROS_RPC_URL`, `GASPASS_ENTRYPOINT`,
  `GASPASS_ADMIN`, `GASPASS_OPERATOR_START_NONCE`, `GASPASS_STREAMS_ENABLED`
  (="0"), `GASPASS_FULLSTACK_SPONSOR`, `GASPASS_FULLSTACK_USER`,
  `GASPASS_FULLSTACK_RESERVER`, `GASPASS_FULLSTACK_TARGET`,
  `GASPASS_FULLSTACK_SELECTOR`, `GASPASS_FULLSTACK_FEE_CEILING_WEI`,
  `GASPASS_FULLSTACK_FUND_AMOUNT_WEI`, `GASPASS_FULLSTACK_OUTLAY_CAP_WEI`,
  `GASPASS_FULLSTACK_MAX_SPEND_PER_TX_WEI`; optional defaults:
  `GASPASS_GUARDIAN`, `GASPASS_VALIDITY_WINDOW`,
  `GASPASS_FULLSTACK_MAX_GAS_PER_TX`, `GASPASS_FULLSTACK_PER_USER_CAP_WEI`,
  `GASPASS_FULLSTACK_SPONSOR_BUDGET_WEI`, `GASPASS_FULLSTACK_SPEND_RATE_WINDOW`.
  Wallet A key: existing secure location from prior sessions (cohort_50
  pack, `~/workspace/user/files/cohort_50_0_uwym.env` — never read/printed
  in S1). Wallet D key: `~/workspace/user/files/pharos-wallet-D.txt`
  (mode 600, used in-memory only, never printed/logged).
- Stop conditions: any tx status 0; predicted-address occupied/mismatch;
  wiring read-back mismatch; streams on; unnamed sponsor/user/reserver;
  empty allowlist; funding > outlay cap; admin ≠ operator; partial reuse;
  funding-gate failure; base fee above approved assumption; cumulative
  spend reaching cap; no retries without re-approval.

## Live snapshot (Atlantic, chain 688689, RPC https://atlantic.dplabs-internal.com)

- Base fee **1 gwei** (1,000,000,000 wei) at blocks 34,437,774–34,438,110;
  `eth_gasPrice` suggestion 10 gwei (never use; type-2 maxFee 2 gwei,
  priority 1 wei is the proven shape).
- Wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`:
  14,432,283,942,360,224 wei (0.014432284 PHRS), nonce **74** — matches task.
- Wallet D `0xa072c6113B684208d13Fa257b9a732d4a710d0cD`:
  1,944,978,999,999,979,000 wei (1.944979 PHRS), nonce **1** — matches task.
- Singleton `0x1CD0503bacfa3De01239C38987308c718A67e50E`: code 23,520 B,
  `getDeposit()` 4,999,355,403,000,000,000 wei, `isLive()=true`, feeCeiling 5 gwei.
- Unit `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`: code 23,520 B,
  `getDeposit()` 1,998,788,892,000,000,000 wei, `isLive()=true`, feeCeiling 5 gwei.
- Proof paymaster `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4`: code 23,719 B,
  `getDeposit()` 45,000,000,000,000,000 wei (0.045 PHRS), `isLive()=true`,
  feeCeiling 5 gwei.
  (Baseline for post-deploy unchanged-check.)

## Dry-run

Atlantic public RPC rejects block-identifier objects
(`PARAM_VERIFY_ERROR`), so anvil/forge forking against it fails at genesis
(known, runbook §2). Established method used instead (same as proof unit):
local anvil, chain-id 688689, base fee 1 gwei, real Atlantic EntryPoint +
SenderCreator + ReferenceApp runtime code etched (fetched read-only via
`eth_getCode`), wallet A impersonated with nonce 74 / balance 0.2 PHRS,
`DeployFullStackUnit` broadcast to the local anvil only.

Result: **18/18 tx status 1**, gate PASSED, predictions enforced and matched.

| # | Tx | gasUsed |
|---|---|---:|
| 1 | CREATE2 GasPassPaymasterLib | 5,090,900 |
| 2 | CREATE GasPassRegistry | 3,990,142 |
| 3 | CREATE ScopedAuthorization | 2,145,470 |
| 4 | registry.setScopedAuthorization | 50,590 |
| 5 | CREATE SelfDefendingController | 2,558,766 |
| 6 | CREATE GasPassPaymaster | 5,324,697 |
| 7 | CREATE SponsorshipReservation | 2,323,848 |
| 8 | paymaster.setReservation | 52,508 |
| 9 | reservation.setReserver | 47,914 |
| 10 | registry.createPolicy | 393,986 |
| 11 | paymaster.setFeeCeiling | 49,327 |
| 12 | defender.setSpendRateWindow | 49,560 |
| 13 | defender.setGlobalSpendCap | 49,586 |
| 14 | defender.setSpendRateThreshold | 73,944 |
| 15 | paymaster.setPolicyAllowed | 150,615 |
| 16 | transfer 0.1 PHRS → paymaster | 21,055 |
| 17 | paymaster.fundPolicy | 204,787 |
| 18 | registry.activatePolicy | 96,586 |
| | **Total gas** | **22,674,281** |

- Gas cost @ effective 1.000000001 gwei: **0.022674281 PHRS**.
- Total outlay incl. 0.1 PHRS funding: **0.122674281 PHRS ≤ 0.13 cap** ✓
  (headroom 0.007326 PHRS; even adding step-19 grant ≈259k gas ≈0.122933).
- Forge script estimate (with multiplier): 30,055,392 gas — estimate only,
  actual anvil receipts above are the costing basis; plan estimate was
  0.1234–0.1242 PHRS for 19 tx, consistent.
- `depositAfter = 100000000000000000` wei, `grantRegistered = false`.

### Predicted addresses (operator A, start nonce 74; verified empty on live Atlantic)

- Lib (CREATE2): `0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9`
- Registry (nonce 75): `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878`
- ScopedAuthorization (nonce 76): `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1`
- Defender (nonce 78): `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E`
- Paymaster (nonce 79): `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7`
- Reservation (nonce 80): `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6`
- policyId (dry-run identities): `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
- S2 consumes A nonces 74–91 (18 tx).

## Top-up (executed)

Sizing: outlay 0.122674 + floor 0.012 − A balance 0.014432 = 0.120242 PHRS
minimum; sent **0.125 PHRS** (buffer 0.004758) so A ends ≈0.016758 PHRS
after deploy at dry-run gas (≥0.012 floor ✓), and ≥0.0152 even at plan's
upper estimate.

- Tx: `0xe1b867270595c7939aa9b8c86651e76e75f090b531e2687baf9e569318c55c3d`
- D → A 0.125 PHRS, block 34,438,124, **status 1**, gasUsed 21,000,
  effective gas price 1,000,000,001 wei; transfer gas cost 0.000021 PHRS
  paid by D (disclosed separately, outside deploy outlay cap).
- Type-2, maxFee 2 gwei, priority 1 wei, signed locally, key in-memory only.
- Post: A **139,432,283,942,360,224 wei (0.139432284 PHRS), nonce 74**;
  D **1,819,957,999,999,958,000 wei (1.819958 PHRS), nonce 2**.

## Execution command for S2

⚠️ `forge script --broadcast` **cannot run against the public Atlantic RPC**
(block-identifier-object rejection, runbook §2 — reproduced in S1).
S2 must either (a) use an alternate Atlantic RPC that accepts block-hash
objects (e.g. Alchemy/ZAN account endpoint, set as both `PHAROS_RPC_URL`
and `--rpc-url`), or (b) execute the identical 18-tx sequence as signed
raw transactions against the public RPC (the method used for the proof
unit), checking each receipt status 1 and predicted addresses above.
Do not hand-type different parameters.

Forge form (option a), from worktree root, key via Foundry account flow
for wallet A (never in env/file/chat):

```sh
export PATH=$HOME/.foundry/bin:$PATH
env -u PAYMASTER_ADDRESS \
PHAROS_RPC_URL=<alternate-atlantic-rpc> \
GASPASS_ENTRYPOINT=0x0000000071727De22E5E9d8BAf0edAc6f37da032 \
GASPASS_ADMIN=0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 \
GASPASS_OPERATOR_START_NONCE=74 \
GASPASS_STREAMS_ENABLED=0 \
GASPASS_FULLSTACK_SPONSOR=0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 \
GASPASS_FULLSTACK_USER=0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa \
GASPASS_FULLSTACK_RESERVER=0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 \
GASPASS_FULLSTACK_TARGET=0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 \
GASPASS_FULLSTACK_SELECTOR=2755982825 \
GASPASS_FULLSTACK_FEE_CEILING_WEI=5000000000 \
GASPASS_FULLSTACK_FUND_AMOUNT_WEI=100000000000000000 \
GASPASS_FULLSTACK_OUTLAY_CAP_WEI=130000000000000000 \
GASPASS_FULLSTACK_MAX_SPEND_PER_TX_WEI=10000000000000000 \
forge script scripts/DeployFullStackUnit.s.sol:DeployFullStackUnit \
  --rpc-url <alternate-atlantic-rpc> \
  --sender 0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54 \
  --broadcast --account <wallet-A-keystore> -vv
```

Before broadcasting S2 must re-verify: A nonce still 74, A balance
0.139432284 PHRS, base fee ~1 gwei, predicted addresses still empty,
identities above confirmed. Abort on any mismatch / status 0 / cap reach.
