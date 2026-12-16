# GasPass — Submission Proof

> **Native-proof update (2026-12-15 M + F sequences; round-3 + decline broadcasts 2026-12-16):** the live native proof is now **21 sponsored transactions** (2 on 2026-12-13 + 6 Dec-15 M sequence, 18/18 landed + 5 Dec-15 F sequence, 18 landed of 20 attempts + 8 Dec-16 round-3), sender delta **0 wei on all 21**, cumulative proof fees **0.002149196 PROS** (0.000227419 + 0.000606092 + 0.000499741 + 0.000815944 round-3), locked **204.997850804 PROS**, budgets **0/0 fail-closed**, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7). Disclosed F incidents: two FC10 attempts rejected pre-landing (TX_OVER_SIZE, not on-chain, no nonce consumed) and a runner crash in post-verify after FC3 had landed (verdict recovered read-only from receipt + post-state, step not retried); F owner config cost 0.000545279 PROS paid by the owner, not from the lock. F sponsored hashes are listed in `docs/submission/FORM_TRACK1_FROZEN.md` (amendment) and `docs/submission/FINAL_FORM_DRAFT.md` §9. Evidence: `evidence/native-proof-extended/RESULT.md` (M sequence), `evidence/native-proof-extended-f/RESULT.md` (F sequence), `evidence/native-decline-broadcasts/RESULT.md` (decline 8/8 landed + 6 config, separate from extended 38 attempts / 36 landed). Figures below dated 2026-12-13 are that day's historical record.

**Track 1 native sponsorship funded + live-proven (2026-12-13):** organizer locked 205 PROS (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573, from `0xad03fe9b8b61a5b8a840f092e993370e214cec6b`); grant tx `0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`; boundary A `run(0)` type-0x53 status 0 tx `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`; control B `run(1)` status 1 tx `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`; sender delta 0 wei both (locked then 204.999772581 PROS on 2026-12-13, cap 10 gwei); extended 2026-12-15 by 6 more sponsored transactions (M sequence, 18/18 steps PASS, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid, locked delta 0)) then 5 more in the F sequence (20 attempts, 18 landed; FC10 pre-landing rejects + FC3 post-verify runner crash disclosed in the banner above), then 8 more in round-3 on 2026-12-16 — **21 sponsored cumulative, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact (≈99.99895% returnable), budgets 0/0 fail-closed** (hashes: `docs/BOUNDARY_PROOF.md` §3). Evidence `evidence/native-sponsor-live/RESULT.md` + `docs/BOUNDARY_PROOF.md` §3. Demo v9 predates the funding and demo v13 (https://github.com/Nsarosh/gaspass/releases/tag/demo-v13) was recorded before the 2026-12-15 extension and shows the first 2 sponsored transactions; the current total is 21 and counts spoken in v13 are recording-time counts.

**Capital framing — locked is not spent.** The 205 PROS is the
organizer's lock, not money spent: the 21 sponsored proof transactions consumed **0.002149196 PROS** cumulative (0.000227419 on 2026-12-13 + 0.000606092 Dec-15 M + 0.000499741 Dec-15 F + 0.000815944 Dec-16 round-3), leaving **204.997850804 PROS** (≈99.99895% of the lock) locked, to
return to the Event Treasury after judging. Quota is *reserved* at
`gasLimit × maxFeePerGas` for the approval check, but settlement
charges only `gasUsed × fee`. Honest concession: the larger lock is
**not** more capital-efficient per transaction (~68,333
maximum-size reserves at 205 PROS / 10 gwei vs ~75,000 at ~45 PROS
/ 2 gwei); it buys a higher per-transaction fee ceiling, not
efficiency. Detail: `docs/BOUNDARY_PROOF.md` §3.

One page that maps every headline claim to the recorded evidence for it.
Every address, transaction hash, block, and wei figure below is copied
character-exact from the cited file in this repository; nothing here is
a new measurement, and no transaction was sent to produce this page.
Where a prediction did **not** match the outcome, that is stated, not
smoothed over. Full limitation list: `docs/LIMITATIONS.md`. Claim
index with an offline verifier: `evidence/claims.json` +
`node scripts/verify-claims.mjs`.

Counts on this page: SDK **1,091/1,091** (58 files, 357 exports; published npm `gaspass-sdk@0.1.35` suite 1,030/1,030; `npm --prefix sdk test`,
exit 0), dashboard app **1,931/1,931** (sum of the 34 suites in
`npm --prefix app test`, exit 0 — see the recount note in §6), Foundry
**1,954/0/0** as recorded in `README.md` / `SUBMISSION_README.md`
(re-run: `forge test`, see §5).

## 1. Network

| Fact | Value | Source |
|---|---|---|
| Network | Pharos Atlantic Testnet | `deployments/atlantic-testnet.json` |
| Chain ID | `688689` | `deployments/atlantic-testnet.json`, `evidence/claims.json` |
| Public RPC (read-only inspection default) | `https://atlantic.dplabs-internal.com` | `app/src/config.ts` |
| Explorer | `https://atlantic.pharosscan.xyz` | `app/src/config.ts`, `evidence/challenge-sponsor/RESULTS.md` |
| EntryPoint (ERC-4337 v0.7.0) | `0x0000000071727De22E5E9d8BAf0edAc6f37da032` | `deployments/atlantic-full-stack-unit.json` |
| Streams | OFF on singleton/unit/proof/full-stack units (`streamsEnabled: false`); ON only on the latched R-23 closure unit | `deployments/*.json` |

This is a **testnet** submission. No production-ready, fully-secure,
or external-audit claim is made anywhere in this repository
(`docs/LIMITATIONS.md`).

## 2. Contracts

### 2.1 Singleton + per-policy unit (first live deployment)

Record: `deployments/atlantic-testnet.json` (singleton; verified at
deployment time, VerifyDeployment 24 passed / 0 failed / 0 warnings)
and `app/src/data/liveEvidence.ts` (unit + live-op addresses,
cross-checked against the deployment record).

| Contract | Address |
|---|---|
| Registry | `0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e` |
| Defender | `0x11b6d8c46f3ea863bd29415f96f19d58d59fc68b` |
| Singleton paymaster | `0x1CD0503bacfa3De01239C38987308c718A67e50E` |
| Singleton reservation | `0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493` |
| Singleton policy | `0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3` |
| Unit paymaster | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` |
| Unit reservation | `0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92` |
| Unit policy | `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e` |
| Entitlement NFT | `0xe87176463ce09285a129d05a7eacca053b15d739` |
| Live smart account (UserOp sender) | `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa` |

Singleton funded with a 5 PHRS EntryPoint deposit + 1 PHRS stake;
unit funded with a 2 PHRS deposit (`deployments/atlantic-testnet.json`
notes). Both units are **scope-blind** for scoped grants — see §7.

### 2.2 Scoped-enforcement proof unit (minimal stack)

Record: `deployments/atlantic-scoped-proof-unit.json`, evidence
`evidence/scoped-authorization-deploy/RESULT.md` (read-only verify
25/25). Defender/stream/reservation are `address(0)`,
`requiresReservation=false`; **no sponsored UserOp through this unit
is claimed**.

| Contract | Address |
|---|---|
| Registry | `0x45fE53C26ded609f1F8d240270d303e99555096e` |
| ScopedAuthorization | `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f` |
| Paymaster | `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` |
| Policy | `0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f` |

### 2.3 Full-stack unit (HEAD contracts, registered scoped grant, op5)

Record: `deployments/atlantic-full-stack-unit.json`, evidence
`evidence/full-stack-redeploy/` (read-only verification 67/67
pre-grant; grant + op5 in `GRANT_STEP19_S1.md` / `HANDLEOPS_S2.md`).
Grant target is the ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`, selector `0xa444f5e9`
(`run(uint256)`); grant tx
`0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f`
(block 34,439,906).

| Contract | Address |
|---|---|
| Registry | `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878` |
| ScopedAuthorization | `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1` |
| Defender | `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E` |
| Paymaster | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` |
| Reservation | `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6` |
| Policy | `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3` |

EntryPoint deposit 0.1 PHRS before op5,
`99319575000000000` wei after op5
(`deployments/atlantic-full-stack-unit.json`).

### 2.4 Native willPay adapter (parity-only ledger — read the boundary)

`GasPassWillPayPolicy` at `0x044636D5c9C8c1d8061FACBBa4722183f3242DfA`,
deploy tx
`0xec7dd2426b6024189063290e5fea39c63e149254ace9d0cb5289cb3557ebcb9c`
(block 34,422,035), evidence `evidence/native-willpay-adapter/`.
It is an own-funded policy **ledger**: it holds no funds and pays no
gas. It demonstrates Decision 0/8/9 parity of policy behaviour only.
Live native type-`0x53` sponsorship runs through `GasPassNativeSponsor`
(deployed 2026-12-12 at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`,
SponsorRegistry cap 10 gwei, source verified; organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` boundary+control proof 2026-12-13, sender delta 0 both, locked then 204.999772581 PROS; extended 2026-12-15 (M + F) to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored cumulative, sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7)); lock tx
[`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), boundary [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992) status 0, control [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) status 1,
grant [`0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740`](https://atlantic.pharosscan.xyz/tx/0x0a17a6d3be1e61e3894f1ba7b7427ad9be1c8b238f5235fb7b3f660b7a534740); `docs/BOUNDARY_PROOF.md` §3,
`docs/LIMITATIONS.md` item 11).

## 3. ChallengeSponsor boundary + control (native type `0x53`)

Evidence: `evidence/challenge-sponsor/results.json` +
`RESULTS.md` (receipts re-verified independently via direct RPC;
raw records `boundary1-a-run0.json` / `control-b-run1.json`).
Payer (ChallengeSponsor, not a GasPass contract):
`0xfa219F1493D5ee63cEbC266327E40F0A299D431B`; target ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`; SponsorRegistry
`0x6971878d08a820dcd2ac83a879752788ade4f6c5`. Common shape: type
`0x53`, value 0, gasLimit 150,000, maxFeePerGas 1 gwei, reserve
150,000 × 1 gwei = `150000000000000` wei (0.00015 PROS) per tx.
Exactly 2 broadcasts; sender funds spent: **0 wei** in both.

| Case | Expected | Actual | Tx |
|---|---|---|---|
| Boundary A `run(0)` | Decision 0, quota reserved, inner call reverts, sender pays 0 | Receipt status **0** (target reverted), quota delta `150000000000000` wei kept despite revert, sender delta `0`, gasUsed 34,233, fee `34233000000000` wei paid from sponsor vault (locked delta `-34233000000000` wei), block 34,405,531 | `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d` |
| Control B `run(1)` | Decision 0, call succeeds, sender pays 0 | Receipt status **1**, quota delta `150000000000000` wei, sender delta `0`, gasUsed 34,266, fee `34266000000000` wei, vault locked delta `-34266000000000` wei, block 34,405,552 | `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61` |

Read-only boundaries at block 34,405,378 (zero spend,
`evidence/challenge-sponsor/STEP0_GATE.md`): exact edge
100,000 gas × 200 gwei = 0.02 PROS reserve against 0.02 PROS quota →
Decision **0**; +1 wei of fee (reserve `20000000000100000` wei,
shortfall `100000` wei) → Decision **9 InsufficientBudget**;
gasLimit 300,001 → Decision **8 GasLimitTooHigh**; zero-quota sender
→ Decision **9**. The SDK simulation and preflight CLI reproduce
these cases offline (`docs/QUICKSTART.md` §0–§1).

Expected vs actual: **every step matched the plan exactly** — no
failures, no retries, no improvised transactions
(`evidence/challenge-sponsor/RESULTS.md`). Total quota reserve
consumed `300000000000000` wei; total sponsor fee paid
`68499000000000` wei.

## 4. The six live UserOps (op1–op5 direct `handleOps`; op6 self-hosted bundler)

Evidence: `app/src/data/liveEvidence.ts` (op1–op5, I1 computed, never
hardcoded), `evidence/live-target-call/` (op4),
`evidence/full-stack-redeploy/HANDLEOPS_S2.md` (op5),
`evidence/claims.json` (prediction → receipt → wei index);
`evidence/bundler-live/RESULT.md` (op6).
**Transport honesty:** op1–op5 were submitted via direct EntryPoint
`handleOps`; op6 (2026-12-13) went through a self-hosted loopback
bundler shim (bundle tx
`0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`,
block 34,537,038, success=true, sender spent 0, net 0.000310968
PHRS). No public ERC-4337 bundler exists for Pharos Atlantic, and
the shim is not Rundler/Alto (no mempool/ERC-7562 simulation)
(`docs/BUNDLER.md` §10 local, §11 live; `docs/LIMITATIONS.md`
item 6). Worst-case reservation
per op: 1,170,000 gwei. Settlement identity **I1**:
realised + unspent reserve = settled cost, exact to the gwei/wei on
every settled op.

| Op | Expected | Actual | handleOps tx (block, status) |
|---|---|---|---|
| op1 singleton | Sponsored, settles | **FAILED** — bundle reverted `FailedOp(0, "AA95 out of gas")`: bundle gas limit below the op's declared 1,170,000 total. Diagnosed by `eth_call` replay; disclosed, not counted as a success. No settlement exists to reconcile. | `0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda` (34,355,831, status 0) |
| op2 unit | Sponsored, I1 exact | Success. Realised 677,057 + unspent 241,184 = settled 918,241 gwei; deposit `2000000000000000000` → `1999322943000000000` wei | `0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084` (34,356,572, status 1) |
| op3 singleton | Sponsored, I1 exact | Success. Realised 644,597 + unspent 256,574 = settled 901,171 gwei; deposit `5000000000000000000` → `4999355403000000000` wei | `0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195` (34,356,647, status 1) |
| op4 unit, real target `execute(ReferenceApp, 0, run(1))` | Sponsored real target call, I1 exact | Success, `success=true`. Realised 534,051 + unspent 378,071 = settled 912,122 gwei; deposit `1999322943000000000` → `1998788892000000000` wei | `0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168` (34,421,761, status 1) |
| op5 full-stack, registered scoped grant, real target `run(1)` | Sponsored under scoped grant, I1 exact | Success, `success=true`. Realised 680,425 + unspent 243,420 = settled 923,845 gwei; deposit `100000000000000000` → `99319575000000000` wei | `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1` (34,440,348, status 1) |

Reserve transactions (worst-case reservation committed before each
`handleOps`): op1
`0x55c59e0c84397eb83bc5aa72ec7f5f4f00d633a99986d12cdcc1ca612d3bccfc`
(block 34,355,830), op2
`0xf2bc41621b4bfba4b42d77a7f1ee38bba57535f13f7d5ba82e357a92033b0263`
(block 34,356,572), op3
`0x5975a862bb4595c42914da54a1815c59cb44eb887d5a5e5ff691e074094fa1a1`
(block 34,356,647), op4
`0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d`
(block 34,421,726), op5
`0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f`
(block 34,440,315). UserOp hashes and per-op settlement splits are in
`app/src/data/liveEvidence.ts`; op2/op3 were empty-batch calls under
empty allowlists, op4/op5 executed the real ReferenceApp target —
that distinction is labelled wherever the ops are cited.

## 5. Reproduce it

Offline, no wallet/signing/secrets (install steps may need network;
the runs after install do not). Full guide: `docs/QUICKSTART.md`.

```bash
./judge-repro.sh                 # one-command judge repro, PASS/FAIL per step
node scripts/verify-claims.mjs   # recomputes every wei identity in evidence/claims.json
npm --prefix sdk run example:quickstart   # simulation boundary + receipt reconciliation, asserted
npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
```

Full suites (prerequisites and exact order in `docs/QUICKSTART.md`
§3 — SDK tests need Anvil on PATH and `forge build` artifacts in
`out/`; the app declares Node ≥ 22.18):

```bash
export PATH="$HOME/.foundry/bin:$PATH"
git submodule update --init --recursive
forge build
forge test                       # Foundry 1,954 passed / 0 failed / 0 skipped
npm --prefix sdk test            # SDK 1,091/1,091 (58 files)
npm --prefix sdk run typecheck && npm --prefix sdk run typecheck:examples
npm --prefix app test            # app 1,931/1,931 (34 suites)
python3 -m unittest discover -s detector/tests            # 404
python3 -m unittest discover -s detector/monitor/tests       # 76
```

Cross-check any hash above on the explorer
(`https://atlantic.pharosscan.xyz`) or against a receipt fetched
from an RPC you trust — reconciliation proves the supplied evidence
is mutually consistent, not that a supplied receipt is genuine
(`sdk/RECONCILE.md`).

## 6. Count recount note (app 1,931, SDK 1,091, detector 404, monitor 76)

A-Z fix integration recount (2026-12-16): SDK **1,091** (58
files) = 1,083 + 8 A-Z fix regression tests in 1 new file
(agent-grant typedData tamper-check, CLI numeric bounds,
forecast/doctor self-reject); published npm v0.1.35 suite stays
1,030/1,030 (+61 repo-only, publish is a separate owner
decision). App **1,931** (34 suites) = 1,911 + 20 detector
checkpoint fail-closed regression checks (a corrupt checkpoint
entry discards the whole candidate and rescans from RPC;
aged-out entries still filter). Detector **404** and monitor
**76** unchanged. The recount-chain arithmetic itself was
corrected in the same round (dropped +8 reconcile / +6
improvement-session / +4 round-2 steps restored) and is now
sum-gated by `scripts/check-counts-manifest.mjs` (170 checks).

Improvement-session recount (2026-12-16): SDK **1,083** (57
files) = 1,077 + 6 improvement-session DX regression tests (CLI
--version/help/typo suggestions, fresh-clone bin hint); published
npm v0.1.35 suite stayed 1,030/1,030 (gap was +53 then, publish
is a separate owner decision). App **1,911** (34 suites),
detector **404** and monitor **76** unchanged by that session.

Bug-hunt round-2 recount (2026-12-16): SDK **1,077** (57 files) =
1,050 + 27 round-2 regression tests (1 new file: wallet-error
credential sanitization, bundler hex-quantity bound, SVG icon
bypass, ERC-7677 bounds, format tamper guards); published npm
v0.1.35 suite stayed 1,030/1,030 (47 tests above the
published suite then). App
**1,911** (34 suites) = 1,907 + 4 round-2 a11y/audit-script
checks; detector **404** = 403 + 1 future-window fail-closed
test; monitor **76** unchanged.

A-Z bug-hunt recount (2026-12-16): SDK **1,050** (56 files) = 1,030
+ 20 A-Z regression tests (1 new file: sanitizeErrorText leak paths,
reconcile unknown-key fail-open, simulate value-cap unknown, bundler
408/429 ambiguous, secure-URL path key); published npm v0.1.35 suite
stays 1,030/1,030 (gap was +20 then). App **1,907** (34 suites) =
1,897 + 10 A-Z checks; detector **403** = 397 + 6 A-Z tests;
monitor **76** unchanged.

Bug-hunt integration recount (2026-12-16): SDK **1,030** (55 files) = 999
+ 14 Sergeant-1 bug-hunt regression tests (1 new file: bundler zero-hash
rejection, null-never-defaults validation) + 17 integration residual
regression tests (1 new file: sanitizeErrorText leaks, classifyBundlerError
throwing getters, forecast uint256 derived overflow, activation
template/users null, format* tamper guards); published npm v0.1.35 suite
1,030/1,030 = repo suite then — the fixes shipped in the
owner-approved v0.1.35 publish (2026-12-16). App/detector/monitor counts
unchanged by that round.

Fix-all recount (2026-12-16, history): SDK **999** (53 files) = 991
(10:30) + 8 reconcile fail-closed regressions; published npm
v0.1.33 suite 999/999, repo suite 999/999 then (the +18 gap vs
v0.1.32 closed by that publish; repo has since grown to 1,030,
shipped in v0.1.35); app **1,897** (34 suites) =
1,895 + 2 (StatusBar UNKNOWN wording, chart segment sanitize);
detector **397** = 396 + 1 (hex-whitespace strictness); monitor
**76** unchanged. SDK 1,091 / app 1,931 / detector 404 / monitor 76
are the current headline counts (A-Z fix integration recount
above). The dated recount steps below
are history and are not rewritten.

Bug-hunt recount (2026-12-16 10:30 round): SDK **991** (53 files)
= 986 (08:30) + 5 regressions (eth_getCode non-hex in client +
userOp, explain non-quota shortfall, decodePaymasterData zero
anchor, packUserOperation zero paymaster gas); published npm
v0.1.32 suite was then 981/981, so the +10 was repo-only until
the v0.1.33 publish above; app **1,895** (34 suites) = 1,892
(08:30) + 3 (scope/grammar/label checks); detector **396** =
395 + 1 (chain_id/max_block_age validation; inverted-range test
updated in place); monitor **76** = 72 + 4 (storm-clear only on
HEALTHY, null config, explicit max_log_span 0, rpc_url
redaction).

Bug-hunt recount (2026-12-16 08:30 round): SDK **986** (53 files)
= 981 published + 1 execute() call-validation + 4 validation
regressions (simulate uint256/zero-target, doctor CLI flags,
config null rejection); published npm v0.1.32 suite was then
981/981, so the +5 was repo-only until a future publish; app
**1,892** (34 suites) = 1,880 + 7 (06:30 round) + 5 (08:30
Overview honest-label/Settings copy checks). SDK 986 / app
1,892 were the then-current headline counts.

Improve2 integration recount (2026-12-16): app **2,100**
(34 suites) = 2,090 + 10 improve2 palette/a11y regression checks
(command-palette Inspector/Verify-All actions, dead dark CSS
removal, aria-label/focus/table-scroll
fixes); SDK **981** (53 files) unchanged. SDK 981 / app 1,880 were
the then-current headline counts.

Website-improve integration recount (2026-12-16): app **2,090**
(34 suites) = 2,083 + 7 website regression checks (Inspector
stale sub-line/copy, Explorer UNKNOWN, Reservations
Failed/Released, DEMO contrast/touch-target/aria/dvh); SDK
**981** (53 files) unchanged. The dated recount steps below are
history and are not rewritten.

Supplied-brief integration recount (2026-12-16): app **2,083**
(34 suites) = 2,078 + 5 supplied-brief S2 regression checks
(claim-search keyword derive, Inspector Reading hero, table
landmarks, health-gauge final-value); SDK **981** (53 files)
unchanged. The dated recount steps below are history and are not rewritten.

npm 0.1.32 sync (2026-12-16): published npm `gaspass-sdk` v0.1.32
carries the same SDK suite as the repo, **981/981** (53 files,
357 exports), closing the +115 gap against v0.1.31 (suite 866).
No count moved in this sync; the dated recount steps below are
history and are not rewritten.

Audit-fix S3 recount (2026-12-15): SDK **981**
(53 files) = 976 + 5 audit-fix S3 gate/script regression tests in
1 new file (`sdk/test/auditfix-s3-scripts-20261215.test.ts`:
encodePaymasterData zero anchor, willpay live-matrix exit code,
CSP script-src allowlist); app **2,078** (34 suites) = 2,071 + 7
audit-fix S3 RPC-persistence hardening checks
(`app/src/hardening.test.ts`: key-bearing RPC URLs session-only,
never localStorage). Full SDK chain:
884 + 27 + 8 + 20 + 22 + 7 + 5 + 3 + 5 = 981. Published npm
v0.1.31 suite was 866, so the +115 were repo-only until the
v0.1.32 publish (2026-12-16).

Top-1 improvement recount (2026-12-15): SDK **976**
(52 files) = 968 + 5 sponsor-audit CLI tests + 3 doctor preview-parity tests
(`sdk/test/native-doctor.test.ts`: sponsor-address-alone parsing,
water-level/paused warnings never silent passes, supplied-level
healthy, named blocked declines, unknown on missing reads); app
**2,071** (34 suites) = 2,050 + 21 sponsorInspector checks (new
36th suite, `app/src/sponsorInspector.test.ts`). Full SDK chain:
884 + 27 + 8 + 20 + 22 + 7 + 5 + 3 = 976. Published npm v0.1.31 suite
was 866, so the +110 were repo-only until the next publish. SDK 976
/ app 2,071 were the then-current headline counts.

Three-branch union recount (2026-12-15): SDK **968** (52 files)
= 961 + 7 native-doctor water-level tests (3 warn-status +
4 supplied-level verify; `sdk/test/native-doctor.test.ts`: locked
>= reserve with the registry water level unreadable warns instead
of silently passing, and a supplied level must be exceeded).
The 961 step before it was 939 + 22 deep bug-hunt regression tests
in 1 new file (`sdk/test/bughunt-s1-deep-20261215.test.ts`).
Full chain:
884 + 27 + 8 + 20 + 22 + 7 = 968. Published npm v0.1.31 suite was 866, so
the +102 were repo-only until the next publish. SDK 968 / app 2,050
were the then-current headline counts.

Bug-hunt recount (2026-12-15): SDK **939** (51 files)
= 919 + 20 regression tests in 1 new file
(`sdk/test/bughunt-s1-code-20261215.test.ts`). Published npm
v0.1.31 suite was 866, so the +73 were repo-only until the next
publish. SDK 939 / app 2,050 were the then-current headline counts.

Health-gauge recount (2026-12-15): app **2,050** (35 suites)
= 2,002 + 48 new healthScore checks (new 35th suite: Sponsor Safety
Score heuristic, one conservative number, critical cap 39, UNKNOWN
gate, DEMO watermark). SDK 919 / app 2,050 were the then-current
headline counts.

A-Z bug-fix recount (2026-12-15): SDK **919** (50 files)
= 911 + 8 regression tests (native-doctor block pinning / provenance /
malformed-RPC / timeout, CLI credential-echo, paymaster-template
streaming body cap, colon-no-space secret redaction, polling-timeout
bound). Published npm v0.1.31 suite was 866, so the +53 were repo-only
until the next publish. SDK 919 / app 2,002 were the then-current
headline counts.

Doctor/verify recount (2026-12-15): SDK **911** (50 files)
= 884 + 27 native doctor/verify tests (`sdk/test/native-doctor.test.ts`
+ `sdk/test/native-verify.test.ts`, 2 new files); SDK 911 / app 2,002
were the then-current headline counts.

Integration merge recount (2026-12-14): app **2,002** (34 suites)
= 1,996 + 6 new liveFreshness checks for the fast RPC-recovery
recheck (the not-connected banner clears promptly when the RPC
answers again; liveFreshness 21 -> 27). SDK 884 / app 2,002 were
the then-current headline counts.

Reservation Monitor + topology/analytics merge recount (2026-12-14):
app **1,996** (34 suites) = 1,958 + 33 new reservationLive checks
(new 34th suite, bounded-window live Reservation Monitor) + 5
topology-matrix / analytics-UNKNOWN checks in analyticsS1
(32 -> 37). SDK 884 / app 1,996 were the then-current headline
counts.

Countsync recount (2026-12-14): app **1,958** (33 suites) =
1,905 + 53 checks added since the azfix recount below (polish +
bughunt shell/console/mobile suites' checks; the uxRound5
bundle-budget pin moved 169k -> 171k with the measured budget raise
at `aff94f0`, so the battery was 1,958). SDK 884 / app 1,958
were the then-current headline counts.

Azfix integration recount (2026-12-14, exit 0): SDK **884**
(48 files) = 866 + 13 preflight allowlist/tx-data/proof-bundle tests
(preflight-cli 17 -> 30) + 5 slim-example drift-guard tests (new
file `sdk/test/examples-0x53.test.ts`); published npm v0.1.31 suite
was 866, so the +18 are repo-only until the next publish. App
**1,905** (33 suites) = 1,900 + 5 static-proof-snapshot /
uxA11yPerf checks. The slim example's own 6 Foundry boundary tests
(`examples/pharos-gaspass-0x53/`) are counted separately and are
NOT part of the root Foundry 1,954. SDK 884 / app 1,905 were the
then-current headline counts. The dated recount steps below are history
and are not rewritten.

A-Z integration recount (2026-12-14): app **1,900** (33 suites) =
1,860 + 35 Judge Verify-All checks (new 33rd suite, `verifyAll`) + 5
keccak pad-edge differential lengths in the existing hex suite.
SDK 866 / app 1,900 were the then-current headline counts.

Season recount (2026-12-13, improvement season, exit 0): SDK
**866** (47 files) = 856 + 10 season-S3 hardening tests; app
**1,761** (31 suites) = 1,744 + 17 season-S2 UI checks (new 31st
suite). Demo v9 states the recording-time 856/1,744 counts;
SDK 866 / app count 1,761 were the then-current headline counts.

Manual-review recount (2026-12-13, branch `100x-s3-code`, exit 0):
SDK **856** (46 files) = 814 + 4 topology/deprecation tests
(fixall S3, already on main but never recounted) + 37
error-taxonomy tests + 1 SpendSettled topic0 pin (this pass);
app **1,744** (30 suites) = 1,727 + 13 rpcProbe checks (new 30th
suite, fixall S3) + 4 net checks across existing suites since the
1,727 headline (suite-sum measured: 21+7+49+151+77+120+20+100+124
+140+21+12+38+54+36+109+45+21+21+44+38+61+171+48+50+48+37+32+36
+13 = 1,744). The historical chain below is unchanged.
**Correction 2026-12-13 (manual-review pass):** the app headline read
1,727 (29 suites), but re-running `npm --prefix app test` and summing
the printed suite totals gives **1,744 across 30 suites** (exit 0):
21+7+49+151+77+120+20+100+124+140+21+12+38+54+36+109+45+21+21+44+38+61+171+48+50+48+37+32+36+13 = 1,744.
The 1,727 headline missed the rpcProbe suite (+13) and suite growth
in liveEvidence (145→151), judgePath (19→21) and top1Overview
(40→48), partly offset by the +12 live-proofs strip already counted
(1,715+12=1,727; 1,715+6+2+8+13=1,744). Headline corrected to
1,744/1,744 (30 suites) in judge docs, form draft and bundle mirrors;
historical phase reports keep their dated counts.

The app battery total is the arithmetic sum of its suites as run
(2026-12-13 recount, exit 0; historical chain below): 21 + 7 + 49 + 145 + 77 + 93 + 19 (411
baseline) + 89 + 124 + 104 + 19 + 12 + 54 + 19 (uxAudit) = 832,
+ 88 playground (Round 4 Developer Playground, labelled simulation)
= 920 (Round 4), + 87 Round 5 (hex 45 + liveFreshness 21 +
uxRound5 21) = 1,007, + 31 sponsorRisk (Round 6) = 1,038,
+ 27 Round 7 (playground 88 -> 106, sponsorRisk 31 -> 40) = 1,065,
+ 34 judgeGuide (Round 8) = 1,099, + 4 judgeGuide security-sweep checks (Round 9, judgeGuide 34 -> 38) = 1,103, + 2 uxAudit shortcuts-dialog Tab-trap checks (Round 11) = 1,105, + 2 uxAudit search-popup checks (Round 12) = 1,107, + 3 uxAudit modal focus-trap checks (Round 13) = 1,110, + 3 (Round 14)
= 1,113, + 6 (Round 15) = 1,119 (Rounds 16–23 headline unchanged),
+ 7 measured suite-sum (Round 24, incl. +1 recount correction) = 1,126,
+ 4 sponsor-risk mirror checks (Round 25, sponsorRisk 40 -> 44) =
1,130 (Round 25), + 38 aro-improve S2 Sponsor Runway Planner + jump
nav = **1,168** (20 suites), + 61 improve2 S2 uxImprove2 checks =
**1,229** (21 suites), + 172 UI/UX overhaul checks (designSystem 93 +
uxRoutes 34 + uxA11yPerf 45) = **1,401**, + 44 Premium/Exchange
design-system checks (designSystem 93 -> 137) = 1,445, + 1 S2 integrity typo-guard check (policySimulation 19 -> 20) = **1,446** (25 suites,
exit 0, re-measured 2026-12-12 daily improve round; the earlier
"24 suites" label undercounted the 25 `test:*` scripts already
present at the 1,401 headline); + 4 A-Z audit S2 formatWeiShort checks = **1,450** (25 suites, exit 0, re-measured 2026-12-12 A-Z audit integration); + 20 S2 app integrity checks (detectorFeed +12, aiIntelligence +5, hardening +3) = **1,470** (25 suites, exit 0, 2026-12-12 S2 integrity-hunt integration); + 22 bug-hunt app checks (aiIntelligence +6, detectorFeed +5, playground +3, hardening +8) = **1,492** (25 suites, exit 0, 2026-12-12 bug hunt); + 3 modern-redesign designSystem checks = 1,495; + 28 cinematic-editorial designSystem checks (140 -> 168) = **1,523** (25 suites, exit 0, 2026-12-13 cinematic redesign); + 160 Taostats-quality/top1/analytics/table-tools checks (top1Overview 40 + top1S2 37 + analyticsS1 32 + tableTools 34 = 143 new suites, designSystem 168 -> 171, plus 14 net checks across existing suites) = **1,696** (29 suites, exit 0, 2026-12-13 audit-fix headline); + 19 detectorFeed checkpoint/indexer-seam checks (121 -> 140, Sergeant 2b) = **1,715** (29 suites, exit 0, re-measured 2026-12-13 integration recount, suite-sum: 21+7+49+145+77+120+20+100+124+140+19+12+38+54+36+109+45+21+21+44+38+61+171+48+50+40+37+32+36 = 1,715; the earlier printed suite list summed to 1,683 because hardening 116->120, uxRoutes 41->48 and tableTools 34->36 had already been counted in the 1,696 headline — list corrected here, headline delta is the +19). Foundry 1,954 = 1,942 + 12 QuotaMaximalConfig maximal-configuration tests (Sergeant 2b, 2026-12-13, 124 suites); 1,942 = 1,912 + 30 native-sponsor lifecycle tests (SponsorRegistry setMaxGasPrice/withdraw/claim/receive wiring, 2026-12-12); 1,912 = 1,908 + 4 bug-hunt contract tests (paused-stream quota readers, unlimited-policy scoped grant, local-script chain guard); Foundry 1,908 = 1,896 + 12 improve2 native-prep tests (willPay caller-binding, deploy script, ERC-165/batch grants); 1,896 = 1,891 + 5 net A-Z audit S1 tests (guardian freeze-only, stream accrual saturation, local-script chain guards, size gate; 123 suites, `docs/AZ_AUDIT_S1_CONTRACTS.md`); 1,891 = 1,830 + 26 Round 4
contracts-deepening tests (25 adversarial/fuzz pins + 1 invariant suite
of 4 invariants counted as forge counts them; `docs/ROUND4_CONTRACTS_SECURITY.md`)
+ 13 Round 6 quota-retroactive + 22 Round 8 defender/allowlist/
timelock-readiness (119 suites, `docs/ROUND8_S1_CONTRACTS.md`).
Earlier figures: 747 used a hardening count of 83 where the suite
runs 93 checks (−10), and 811 predated the uxAudit suite (+19) and
the optimizer recount 19 → 21 (+2). The suite outputs themselves
were green throughout; only headline sums lagged. Current-facing
docs then cited 1,715; dated/historical reports and
the demo-v4 recording (app 747) are left as recorded, with
staleness disclosed.
SDK prior 814 = 808 + 6 bundler execute() proof / receipt-fix tests (2026-12-13); 808 = 780 + 28 bug-hunt SDK regressions (signUnsignedUserOp hash binding, receipt/settlement contradiction, ambiguous 5xx submission, credential-leak sanitizer, ERC-7677 clock/typo guards, paymasterData strictness); 780 = 766 + 14 S2 SDK integrity-hunt regressions (odd-hex bytes32/selector/initCode/code, credential leakage in paymaster/RPC URLs, typo guards, forged agent identity revalidation, bundler receipt contradiction, template allowlist aliasing); 766 = 757 + 9 A-Z audit S2 regressions (init/execute typo guards, URL credential redaction); 757 = 748 + 9 S2 integrity regressions (zero-policyId activation/registration refusal, simulatePolicy typo-key guard); 748 = 706 (aro-improve) + 42 improve2 S1 standalone reservation/stream write chain-identity regressions; 706 = 649 (Round 25) + 57 aro-improve S1 reservation/stream-checkpoint integrity regressions; 649 = 636 (Round 24) + 13 Round 25 decision-input integrity regressions (typo optional keys in forecast/optimizer/sponsor-risk refused, above-uint256 evidence refused, balance-above-budget utilization unknown never clamped 0, contradictory risk evidence disclosed critical, tampered format objects refused); app count 1,761 = 1,744 + 17 season-S2 UI checks; 1,744 = 1,727 + 13 rpcProbe checks + 4 net existing-suite checks; 1,727 = 1,715 + 12 live-proofs strip checks; 1,715 = 1,696 + 19 detectorFeed checkpoint/indexer-seam checks; 1,696 headline = 1,523 + 173 (160 itemised: 143 new top1/analytics/table suites + 17 net existing-suite checks; the remaining 13 are not itemised in the dated recount); 1,523 = 1,492 + 3 modern + 28 cinematic designSystem checks; 1,492 = 1,470 + 22 bug-hunt app checks; 1,470 = 1,450 + 20 S2 app integrity checks; 1,450 = 1,446 + 4 A-Z audit S2 formatWeiShort checks; 1,446 = 1,445 + 1 S2 integrity typo-guard check; 1,445 = 1,401 (UI/UX overhaul) + 44 Premium/Exchange designSystem checks; 1,401 = 1,168 (aro-improve) + 61 improve2 S2 uxImprove2 + 172 UI/UX overhaul checks; 1,168 = 1,130 (Round 25) + 38 aro-improve S2 runway/jump-nav checks; 1,130 = 1,126 (Round 24) + 4 app sponsor-risk mirror checks (sponsorRisk 40 -> 44); 636 = 616 (Round 23) + 20 Round 24 inspection read-integrity regressions (paused stream contributes 0 spendable quota in SDK + dashboard, foreign policy/stream/paymaster-wiring identity refusal, struct creation-invariant refusal, truthy-boolean/negative-uint scalar refusal, active-but-expired / cancelled-but-funded / live-but-paused / halted-contradiction refusal, foreign adapter paymasterData and negative live gas price refusal, config typo/zero-address refusal); app 1,126 = suite-sum measured Round 24 (20 suites, exit 0; +6 new hardening checks for paused-stream quota resolution, remainder is a +1 suite-sum recount correction against the Round 23 headline); 616 = 596 (Round 22) + 20 Round 23 activation read-integrity regressions (truthy non-boolean exists/allowed/authorized/active refusal, garbage defender/fee-ceiling/deposit/bound-policy refusal, PAUSED/REVOKED refused before any write or funding, foreign-emitter/wrong-paymaster/conflicting/zero PolicyCreated refusal, above-uint256 config refusal); 596 = 579 (Round 21) + 17 Round 22 mined-receipt integrity regressions (garbage/pending/missing/raw-hex status refusal, foreign-hash/foreign-target/contract-creation receipt refusal, non-bigint/negative gas-field refusal, malformed wallet-write hash refusal, stream-checkpoint end-to-end refusal); 579 = 572 (Round 20) + 7 Round 21 settlement/inclusion record-integrity regressions (non-reconciling split refusal, removed/foreign/pending settlement refusal, negative/above-uint256/short-policyId refusal, distinct-duplicate refusal with identical dedupe, mismatched-hash/removed/negative inclusion refusal, paymaster+sender settlement attachment, unknown wait-option refusal); 572 = 566 (Round 19) + 6 Round 20 agent-grant record-integrity regressions (digest-tamper refusal, negative-cap rejection, mismatched-policy refusal, paused/expired/out-of-allowlist ceiling zeroing, truthy-boolean/unknown-caller rejection, malformed policySpentWei); 566 = 562 (Round 18) + 4 Round 19 quota-cap-guard integrity regressions (contradictory live/committed unknown, no-change verdict, unknown-key/attestation/uint256 rejection, loosening contradiction warning); 562 = 525 (Round 11) + 5 Round 12 EIP-5792 regressions (wallet_showCallsStatus, batch-id spec bound, atomic-unsupported warning); 525 = 523 + 2 Round 11 chain-key-normalization regressions; 523 = 521 (Round 9) + 2 Round 10 EIP-5792 regressions (6xx partial terminal state, hung status-poll deadline); 521 = 517 (Round 8) + 4 Round 9 security-sweep regressions (paymaster-RPC error redaction, secure paymaster-service URL, bounded bundler response); 517 = 426 (315 + 4 scoped-grant + 32 bundler-transport mock + 21
SDK 866 = 856 + 10 season-S3 hardening tests; 856 = 818 + 37 error-taxonomy tests + 1 SpendSettled topic0 pin (manual-review pass, above); 818 = 814 + 4 topology/deprecation; 814 = 808 + 6 bundler execute() proof / receipt-fix tests (2026-12-13); 808 = 780 + 28 bug-hunt SDK regressions (signUnsignedUserOp hash binding, receipt/settlement contradiction, ambiguous 5xx submission, credential-leak sanitizer, ERC-7677 clock/typo guards, paymasterData strictness); 780 = 766 + 14 S2 SDK integrity-hunt regressions (odd-hex bytes32/selector/initCode/code, credential leakage in paymaster/RPC URLs, typo guards, forged agent identity revalidation, bundler receipt contradiction, template allowlist aliasing); 766 = 757 + 9 A-Z audit S2 regressions (init/execute typo guards, URL credential redaction); 757 = 748 + 9 S2 integrity regressions (zero-policyId activation/registration refusal, simulatePolicy typo-key guard); 748 = 706 (aro-improve) + 42 improve2 S1 standalone reservation/stream write chain-identity regressions; 706 = 649 (Round 25) + 57 aro-improve S1 reservation/stream-checkpoint integrity regressions; 649 = 636 (Round 24) + 13 Round 25 decision-input integrity regressions (typo optional keys in forecast/optimizer/sponsor-risk refused, above-uint256 evidence refused, balance-above-budget utilization unknown never clamped 0, contradictory risk evidence disclosed critical, tampered format objects refused); app count 1,761 = 1,744 + 17 season-S2 UI checks; 1,744 = 1,727 + 13 rpcProbe checks + 4 net existing-suite checks (manual-review recount, above); 1,727 = 1,715 + 12 live-proofs strip checks; 1,715 = 1,696 + 19 detectorFeed checkpoint/indexer-seam checks; 1,696 headline = 1,523 + 173 (160 itemised: 143 new top1/analytics/table suites + 17 net existing-suite checks; the remaining 13 are not itemised in the dated recount); 1,523 = 1,492 + 3 modern + 28 cinematic designSystem checks; 1,492 = 1,470 + 22 bug-hunt app checks; 1,470 = 1,450 + 20 S2 app integrity checks; 1,450 = 1,446 + 4 A-Z audit S2 formatWeiShort checks; 1,446 = 1,445 + 1 S2 integrity typo-guard check; 1,445 = 1,401 (UI/UX overhaul) + 44 Premium/Exchange designSystem checks; 1,401 = 1,168 (aro-improve) + 61 improve2 S2 uxImprove2 + 172 UI/UX overhaul checks; 1,168 = 1,130 (Round 25) + 38 aro-improve S2 runway/jump-nav checks; 1,130 = 1,126 (Round 24) + 4 app sponsor-risk mirror checks (sponsorRisk 40 -> 44); 636 = 616 (Round 23) + 20 Round 24 inspection read-integrity regressions (paused stream contributes 0 spendable quota in SDK + dashboard, foreign policy/stream/paymaster-wiring identity refusal, struct creation-invariant refusal, truthy-boolean/negative-uint scalar refusal, active-but-expired / cancelled-but-funded / live-but-paused / halted-contradiction refusal, foreign adapter paymasterData and negative live gas price refusal, config typo/zero-address refusal); app 1,126 = suite-sum measured Round 24 (20 suites, exit 0; +6 new hardening checks for paused-stream quota resolution, remainder is a +1 suite-sum recount correction against the Round 23 headline); 616 = 596 (Round 22) + 20 Round 23 activation read-integrity regressions (truthy non-boolean exists/allowed/authorized/active refusal, garbage defender/fee-ceiling/deposit/bound-policy refusal, PAUSED/REVOKED refused before any write or funding, foreign-emitter/wrong-paymaster/conflicting/zero PolicyCreated refusal, above-uint256 config refusal); 596 = 579 (Round 21) + 17 Round 22 mined-receipt integrity regressions (garbage/pending/missing/raw-hex status refusal, foreign-hash/foreign-target/contract-creation receipt refusal, non-bigint/negative gas-field refusal, malformed wallet-write hash refusal, stream-checkpoint end-to-end refusal); 579 = 572 (Round 20) + 7 Round 21 settlement/inclusion record-integrity regressions (non-reconciling split refusal, removed/foreign/pending settlement refusal, negative/above-uint256/short-policyId refusal, distinct-duplicate refusal with identical dedupe, mismatched-hash/removed/negative inclusion refusal, paymaster+sender settlement attachment, unknown wait-option refusal); 572 = 566 (Round 19) + 6 Round 20 agent-grant record-integrity regressions (digest-tamper refusal, negative-cap rejection, mismatched-policy refusal, paused/expired/out-of-allowlist ceiling zeroing, truthy-boolean/unknown-caller rejection, malformed policySpentWei); 566 = 562 (Round 18) + 4 Round 19 quota-cap-guard integrity regressions (contradictory live/committed unknown, no-change verdict, unknown-key/attestation/uint256 rejection, loosening contradiction warning); 562 = 525 (Round 11) + 5 Round 12 EIP-5792 regressions (wallet_showCallsStatus, batch-id spec bound, atomic-unsupported warning); 525 = 523 + 2 Round 11 chain-key-normalization regressions; 523 = 521 (Round 9) + 2 Round 10 EIP-5792 regressions (6xx partial terminal state, hung status-poll deadline); 521 = 517 (Round 8) + 4 Round 9 security-sweep regressions (paymaster-RPC error redaction, secure paymaster-service URL, bounded bundler response); 517 = 426 (315 + 4 scoped-grant + 32 bundler-transport mock + 21agent-scoped + 23 runway-forecast + 28 policy-optimizer + 3
stream-checkpoint) + 9 ERC-7677 paymaster-RPC + 10 ERC-7769
bundler-identity + 18 sponsor-risk + 9 quota-cap-guard (Round 6)
+ 16 property-invariants (Round 7) + 20 wallet-send-calls + 9
paymaster-rpc-server (Round 8) (31 files, exit 0, 2026-12-12).
Intelligence 59 = 40 + 19 Round 7 adversarial; monitor 72 = 60
+ 11 Round 7 alert-dedupe + 1 Round 9 bounded batch-RPC read; detector 395 unchanged.

## 7. Limitations (summary — full list in `docs/LIMITATIONS.md`)

- **R-23 CLOSED on the R-23 closure unit (2026-12-12, latch on, streams ON there only); OPEN-but-unarmed on old units (streams OFF), residual on legacy/unlatched units.** On legacy/unlatched units the stream
  pause/cancel/revoke fallback can repeat without limit relative to
  stream accrual; bounded only by policy caps, deposit, and the
  defender cap when configured. Closure evidence:
  `evidence/r23-closure/RESULT.md` (net outlay 0.126337 PHRS ≤ 0.15
  cap); see `docs/LIMITATIONS.md` item 1.
- **Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool:** no public bundler for
  Atlantic; live UserOps used direct `handleOps`; `execute()` needs a
  self-hosted bundler.
- **Live native `0x53` sponsorship through GasPass's funded sponsor (Track 1), bounded:** parity ledger stays parity-only; budgets 0 fail-closed, single-operator owner key, vault remainder returns to Event Treasury after judging. Organizer reply RECEIVED 2026-12-12 (cohort_50 active; Track 1 path: wire SponsorRegistry lifecycle, deploy, set registry cap, verify, reply with address before 16 Dec 23:59 UTC+8). GasPassNativeSponsor deployed 2026-12-12 at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3, cap 10 gwei set, source verified; address/funding-request reply email SENT 2026-12-12 22:42 Asia/Dhaka (210-220 PROS requested); organizer review passed (funding review, not an external audit) and 205 PROS locked 2026-12-13 (lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), block 34,574,573); live native boundary+control proof executed 2026-12-13 (sender delta 0 both, locked then 204.999772581 PROS wei-exact), extended 2026-12-15 (M + F) to 13 sponsored, then 2026-12-16 round-3 to 21 sponsored cumulative (sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7); Track 1 live-funded).
- **Singleton/unit scope-blind:** scoped-grant per-operation
  enforcement is live on the proof and full-stack units only; on the
  singleton/unit a scoped grant still authorizes the whole policy
  allowlist up to maxCost.
- **MED-1 bound accepted:** a compromised sponsor can drain its own
  policy's deposit (per-policy topology confines the blast radius);
  defender caps default OFF.
- **QuotaEngine maximal configuration live on quota unit only; legacy advisory-only**
  (2026-12-13 sentinel warm-up/reservations-never/stipend raises,
  `tests/regression/QuotaMaximalConfig.t.sol`; live units remain
  advisory-only for maximal config on legacy units (QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there); validation
  stipend deadlock if wired as enforcing); realistic configurations
  work end-to-end.
- **No independent external audit** — agent/model audits plus a real
  Slither run, triaged (`docs/STATIC_ANALYSIS_REPORT.md`); a green
  suite is not a proof of absence of bugs.
- **Single-operator interim:** timelock undeployed, no signers;
  D-9 residual 0.0406286 ether/unit stranded by accepted design;
  `PostOpRevertReason` live decoding unproven (no live instance);
  stream-settled I1 proven live on the closure unit only (direct
  `handleOps` for that proof; bundler transport separately
  live-proven via the self-hosted loopback shim, op6 2026-12-13 —
  no public/production bundler).
- **Demo video v13** (predates the 21-tx proof and 8 decline broadcasts; recording-time native counts; 2:51/171 s, 7,912,987 bytes, English voiceover +
  captions, https://github.com/Nsarosh/gaspass/releases/tag/demo-v13)
  is the current demo: royal blue + white UI, 205 PROS locked, sender
  delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL /
  1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL. The
  superseded v9 (2:57/177 s, public 2026-12-13) states recording-time
  counts only (Foundry 1,954 / SDK 856 / app 1,744, claims 77/77, npm
  v0.1.30), predates native funding, and is history — disclosed in
  `docs/DEMO_SCRIPT.md`; the superseded v8 (2:47,
  rendered Foundry 1,942 / SDK 808 / app 1,696 at HEAD `23c0949`)
  and earlier are history. The SDK is
  published on npm as `gaspass-sdk` v0.1.35 (latest, published
  2026-12-16, published 1,030/1,030 suite (repo 1,091/1,091, +61 repo-only); previous v0.1.31
  registry-verified 2026-12-14 with clean-install smoke pass incl.
  `npx gaspass-sdk` Decision 0 exit 0 — the `.bin` symlink
  no-op in 0.1.0/0.1.1 is fixed in 0.1.2);
  publication is a distribution channel,
  not an audit or endorsement.
- **Nothing has been submitted yet.** Track and deadline are
  confirmed (Track 1 funded 2026-12-13; final form due 19 Dec 2026
  21:59 Asia/Dhaka); owner final go plus a live-form screenshot
  remain hard gates, and registration details are still to supply.
