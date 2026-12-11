# ScopedAuthorization minimal scoped stack — live deploy RESULT

Date: 2026-12-11 night (Asia/Dhaka). Chain: Pharos Atlantic, chain ID
688689. **Deployed and independently verified read-only by S3.**
Owner authorization: cap ~0.065 PHRS total outlay (raised 2026-12-11
~23:17 Dhaka from the 0.008 PHRS cap that stopped NO-GO in
`PLAN_AND_BLOCKER.md`); faucet 2 PHRS to wallet D
`0xa072c6113B684208d13Fa257b9a732d4a710d0cD`; S1 transfer 0.055 PHRS
D → wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54`; S2 executed
the 12-tx sequence of `PLAN_AND_BLOCKER.md` §5 from pinned HEAD `4b6de87`.
All 13 transactions (funding + 12) status 1; no tx failed, none retried.

## Honest label

This is a **scoped-enforcement proof unit**: `GasPassPaymasterLib` + new
`GasPassRegistry` + `ScopedAuthorization` + new `GasPassPaymaster` with
defender / stream controller / reservation = `address(0)` and
`requiresReservation=false`. Per-operation target/selector scope
enforcement is live on the real `validatePaymasterUserOp` path for this
unit. It is **not** a full production unit (no circuit breaker, no
reservation race protection, no streams) and it does not replace the
singleton/unit deployment, which is untouched (verified below) and
remains the production-topology evidence. The EntryPoint deposit
includes the permanently locked residual H = 0.0406286 PHRS (D-9).

## 1. Funding (S1)

| Item | Value |
|---|---|
| Wallet D before | 2.0 PHRS, nonce 0 (S3 baseline, block 34,432,630) |
| Transfer D → A 0.055 PHRS | tx `0x854c2d7fdd592a38e7bb1a58670fcbd0eae49485002a1ce915dbe5c60854582e`, block 34,432,703, status 1, gasUsed 21,000 @ 1,000,000,001 wei |
| Wallet A before | 0.021843886959771828 PHRS, nonce 62 |
| Wallet A after | 0.076843886959771828 PHRS, nonce 62 |
| Wallet D after | 1.944978999999979 PHRS, nonce 1 |

## 2. Deploy + wire (S2, wallet A nonces 62–73)

Addresses match S3's pre-derived CREATE predictions (registry/SA/
paymaster); lib is CREATE2 via `0x4e59b44847b379578588920ca78fbf26c0b4956c`.

| # | Tx | Hash | Block | gasUsed |
|---|---|---|---:|---:|
| 1 | CREATE2 GasPassPaymasterLib → `0x387c14405fb61e42379abd7e9273cc50e78c9160` | `0x8100fdb869bb8ccf5dd19fa5e88d1b8f61792e3eab85f517d29f79952540d459` | 34,432,981 | 5,090,912 |
| 2 | CREATE GasPassRegistry → `0x45fE53C26ded609f1F8d240270d303e99555096e` | `0x9b8efd1f59af7064282af443d34f7456883505cdaaa0391bd382a0c22c04aa3c` | 34,432,993 | 3,955,315 |
| 3 | CREATE ScopedAuthorization → `0x6BD64643d244386462bEcdbD4a90bF62C60e7e7f` | `0x70df886ca02686768fa0452f0170cde6e661e5c6e75058e1c51a6545312462fc` | 34,433,001 | 1,857,965 |
| 4 | CREATE GasPassPaymaster → `0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` | `0x12c34766450276ee965dc975fd65dca1710c9af3e2d25f2a4baf898bbd231d02` | 34,433,017 | 5,301,931 |
| 5 | registry.setScopedAuthorization(SA) | `0x6fddd43d8ee2736158be9d5150de482865f94eac53b2f4d53820e924650f5059` | 34,433,033 | 50,590 |
| 6 | paymaster.setFeeCeiling(5 gwei) | `0x2af8b80e3d593ce2ca50dfce069b8dabdc31435c14f872decd749e0178caaffd` | 34,433,044 | 49,327 |
| 7 | registry.createPolicy → policyId `0x5a126bdc3441742b235637ed9d338699a308d51704e97af3802dfc3e1c93757f` | `0x22c33bbd4de19c4e036a1744555c8997eca4d6eb62ca316b9d54f3ef2e259726` | 34,433,056 | 396,964 |
| 8 | paymaster.setPolicyAllowed(policyId, true) | `0x08ace1f8f14df682a854ccafb6a5b2ac5a83a11b5821328757424debd1a928d0` | 34,433,082 | 141,630 |
| 9 | registry.activatePolicy(policyId) | `0x407ffd16aee898a0c6e2def06f3380b1494fb7e69af9c7f81682ad73a5845327` | 34,433,096 | 104,228 |
| 10 | transfer 0.045 PHRS → paymaster | `0x223b5c71a80f102dc123e6286afa292405483d5f74d9244d5a2c5cfbc9e3505a` | 34,433,102 | 21,055 |
| 11 | paymaster.depositToEntryPoint(0.045) | `0x0efbef52e247f3e8323e9cbd9b916b9d360ad7e2a27b12cab23577ddc9cba10e` | 34,433,112 | 182,668 |
| 12 | SA.registerAuthorization(grant, sponsor = wallet A) | `0x7669a2b1cbb5c65c66b1656123b17354ef9a832b10ac23d558a318271fbe03bc` | 34,433,123 | 259,018 |

All status 1, effective gas price 1,000,000,001 wei each. Total gas
17,411,603 (dry-run estimate 17,411,819); gas cost 0.017411603 PHRS;
total outlay incl. 0.045 PHRS funding = **0.062411603 PHRS ≤ ~0.065
cap**. Wallet A final: 0.014432283942360223 PHRS, nonce 74 — floor
0.012 respected; balance reconciles wei-exactly with the table above.
Policy: sponsor wallet A, paymaster as above, maxGasPerTx 2,000,000,
maxSpendPerTx/perUserCap/sponsorBudget 0.01 PHRS, allowlist targets
{ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`,
`0x000000000000000000000000000000000000dEaD` (dummy, discriminating
only)} × selectors {`0xa444f5e9` (`run(uint256)`), `0x12345678`
(dummy)}, status ACTIVE, `requiresReservation=false`. Grant: sponsor
wallet A, user LiveAccount `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`,
target ReferenceApp, selector `0xa444f5e9`, expiry 1,799,602,199
(2027-01-10 23:29:59 Asia/Dhaka); the grant is the user's only
authorization source (no registry `authorizeUser`).

## 3. Independent on-chain verification (S3, read-only RPC)

Script: `scripts/verify-scoped-stack.py` (read-only; no keys, no txs):
**25/25 checks PASS** at block 34,433,608. Plus S3 discriminating
`eth_call`s (evaluate/validate) below.

- Code sizes exact: Lib 23,247 B (sha256 `81a72f0568f04816…`),
  Registry 17,917 B (`37dc7bff380bc036…`), SA 8,172 B
  (`ee8c27c3b6599161…`), Paymaster 23,719 B (`ad46120d2acb09e1…`);
  lib address cross-checked from the paymaster's link offsets.
- Wiring: `registry.scopedAuthorization() == SA`; `SA.registry() ==
  registry`; `SA.entryPoint() == pm.entryPoint() ==
  0x0000000071727De22E5E9d8BAf0edAc6f37da032`; `pm.registry() ==
  registry`; `pm.defender() == pm.streamController() ==
  pm.reservation() == address(0)`; `pm.feeCeiling() == 5 gwei`;
  `pm.allowedPolicies(policyId) == true`; `pm.boundPolicyId() ==
  policyId`.
- Liveness/funding: `pm.isLive() == true`; `pm.getDeposit() ==
  45,000,000,000,000,000 wei` (0.045 PHRS).
- Scope checks: `registry.getAuthorizationForCalls` in-scope →
  `(true, 1799602199)`; out-of-scope target → `(false, 0)`;
  out-of-scope selector → `(false, 0)`; mixed batch → `(false, 0)`;
  empty → `(false, 0)`. `SA.isAuthorizedScopedForCalls` in-scope →
  true. `paymaster.evaluateSponsorship` in-scope → eligible=true
  (maxGasLimitAllowed 2,000,000), out-target/out-selector →
  eligible=false. `paymaster.validatePaymasterUserOp` (called from
  EntryPoint, `execute(...)` callData): in-scope → success (context +
  validationData returned); out-of-scope target and selector both
  revert `UserNotAuthorized(policyId, user)` (selector `0xb61b3834`,
  exact policy/user args) — enforcement on the real validation path.
- Singleton/unit unchanged: singleton paymaster
  `0x1CD0503bacfa3De01239C38987308c718A67e50E` `isLive=true`, EP
  deposit 4,999,355,403,000,000,000 wei; unit paymaster
  `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` `isLive=true`, deposit
  1,998,788,892,000,000,000 wei — identical to pre-deploy records.

## 4. What this does and does not prove

Proves: the fixed contracts are deployed and wired on Atlantic and
per-operation scope enforcement rejects out-of-scope calls on the real
validation path of this proof unit. Does not prove: a sponsored UserOp
through this unit (no `handleOps` proof was performed or is claimed),
bundler transport, defender/reservation/stream behaviour (absent by
design), or production readiness. The singleton/unit paymasters remain
scope-blind with pointers frozen while funded — a scoped grant used
against those units still authorizes the whole policy allowlist up to
maxCost; dedicate-one-policy-per-scope remains the mitigation there.
R-23 remains OPEN; streams remain OFF.

## 5. Docs sync

LIMITATIONS #13, README, SUBMISSION_README, FINAL_FORM_DRAFT (draft
only — nothing submitted or emailed), THREAT_MODEL T-04, CHANGELOG,
EVIDENCE_PACK_INDEX updated to the live proof-unit wording;
`deployments/atlantic-scoped-proof-unit.json` added (historical
singleton record untouched); bundle mirrors re-synced and MANIFEST
regenerated in the same commit. Gates recorded in the commit message /
manifest note.
