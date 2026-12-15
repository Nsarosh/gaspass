# GasPass full-stack redeploy — S2 execution result (steps 1–18)

Date: 2026-12-12 ~01:02–01:10 Asia/Dhaka. HEAD `c377a59`, worktree
`~/workspace/8577-nemotron-audit/worktree`. Owner cap **0.13 PHRS**.
S1 preflight: `PREFLIGHT.md` (same directory). **Step 19 grant was NOT registered in this steps 1–18 record**
(`grantRegistered=false` at that time). **Update 2026-12-12: step 19
+ op5 handleOps proof EXECUTED under separate owner authorization —
see the final section of this file, `GRANT_STEP19_S1.md`, and
`HANDLEOPS_S2.md`.** No form/email.

## Method

`forge script --broadcast` cannot run against the public Atlantic RPC
(known `PARAM_VERIFY_ERROR`). Identical-payload raw sequence (proof-unit
method): the exact `DeployFullStackUnit` script was broadcast to a local
anvil (chain 688689, base fee 1 gwei, real Atlantic EntryPoint +
SenderCreator + ReferenceApp + CREATE2-deployer runtime etched, wallet A
impersonated at nonce 74) — 18/18 status 1, total gas 22,674,281, matching
S1 exactly (addresses, policyId, per-step gas). The 18 resulting tx
payloads (to/value/data/gasLimit, nonces 74–91) were then signed locally
(type-2, maxFee 2 gwei, priority 1 wei) with wallet A's key from the
cohort_50 pack, in-memory only (derived address verified == A before
signing; key never printed/logged/committed), and sent sequentially to
Atlantic, each receipt checked status 1 before the next. (One local
signing-library error occurred before any tx was sent; fixed and re-run —
no on-chain effect, nonce was still 74.)

Pre-broadcast re-verification (block 34,438,410): A balance
139,432,283,942,360,224 wei, nonce 74; base fee 1 gwei; all eight predicted
addresses empty; singleton/unit/proof deposits at S1 snapshot values.

## Addresses

| Contract | Address | Runtime | sha256 (runtime) |
|---|---|---:|---|
| GasPassPaymasterLib (CREATE2) | `0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9` | 23,247 B | `1047e7dfcec825dbc152cb91c9f8b0100e53995f365197fcaf547275b61155ea` |
| GasPassRegistry | `0x229470a14bb09BBc1f8830D8F1a1E5713fF47878` | 18,078 B | `21d70ca290d9e201e115e09d80e93e9a6f04e78116b9f1b9ca548105e717b50a` |
| ScopedAuthorization | `0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1` | 9,503 B | `9206cde6bed97327d1bdc793e881af1ebffddf5f2039f8a3525fe307a36f352d` |
| SelfDefendingController | `0x56DE1710Bdd9f186f3355307617E333ae3F80F7E` | 11,365 B | `f7639e932c803c9bfc9045e004f07a11d11c447861d76c6a9c1335fedf3a19c9` |
| GasPassPaymaster | `0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7` | 23,719 B | `fbd2d2e057540e2de9faa56983af1a9a56328f71e621c1af3bfbe475fa9a2991` |
| SponsorshipReservation | `0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6` | 10,358 B | `cc277f2c000bafaa8ef64f20a17ce22824ae35490b70ecbd8c31c5bc8264d828` |

policyId `0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3`
(sponsor = reserver = wallet A; user = LiveAccount
`0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`; target ReferenceApp
`0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`; selector `run(uint256)`
`0xa444f5e9`; maxSpendPerTx 0.01, perUserCap 0.05, sponsorBudget 1 PHRS,
maxGasPerTx 500,000, feeCeiling 5 gwei, `requiresReservation=true`,
streams OFF).

## Transactions (18/18 status 1, effective gas price 1,000,000,001 wei each)

| # | Tx | Nonce | Hash | Block | gasUsed | Status |
|---|---|---:|---|---:|---:|---:|
| 1 | CREATE2 GasPassPaymasterLib | 74 | `0x88d1a33d6c64c711d26f8bfa7d1d74a326dd8a005d4ad2b7c7f6e39dd56684ce` | 34438429 | 5,090,900 | 1 |
| 2 | CREATE GasPassRegistry | 75 | `0x5057d62c8bbef09268ece2419a8eb42acae8b62d856cd392efec98486d1d35b4` | 34438434 | 3,990,142 | 1 |
| 3 | CREATE ScopedAuthorization | 76 | `0x1e762305eb2616c165385a8d5a0f44ae4e4b0ecb42718449bbce8a5844b31464` | 34438439 | 2,145,470 | 1 |
| 4 | registry.setScopedAuthorization | 77 | `0x10e33d8929b731ac84935ed6d813476e09f76e75b7ab507ee09a49bb9289da3f` | 34438443 | 50,590 | 1 |
| 5 | CREATE SelfDefendingController | 78 | `0xbe88d5e052fa90addab8ddafba680ec29f84cecea18e2048b50d757d98af7566` | 34438448 | 2,558,766 | 1 |
| 6 | CREATE GasPassPaymaster | 79 | `0x84407ff31f199957ef8bc9a1b869db355e2e47fa5df2c72251b4d2e8ca0e0aa2` | 34438452 | 5,324,697 | 1 |
| 7 | CREATE SponsorshipReservation | 80 | `0x3a3b95206d9ebc30d6bb1fc77ddf8005b6ba73add03c3a58081bf5786b63eac3` | 34438456 | 2,323,848 | 1 |
| 8 | paymaster.setReservation | 81 | `0x665155e6241e8ae7dbd5c1dfd1d23655ab9996bee65fccbdc334bced3a85eb65` | 34438468 | 52,508 | 1 |
| 9 | reservation.setReserver | 82 | `0xda212fe36504c444b8b1b4486ae31868c1089e5d6f4d64cf2b22f719a2c94e01` | 34438472 | 47,914 | 1 |
| 10 | registry.createPolicy | 83 | `0xc77fa36d365ed528750b78fae6837396985eac6a54e2fc24a40d0662a5c48425` | 34438482 | 393,986 | 1 |
| 11 | paymaster.setFeeCeiling | 84 | `0x27d43460850a83a760f01090a254e942d794b403f012af86178615e1447728c4` | 34438487 | 49,327 | 1 |
| 12 | defender.setSpendRateWindow | 85 | `0xd8d6adadd661b3ad0d1c2e22239688bc3a009996c6bb1b30d0c38fc7aff7ac9a` | 34438491 | 49,560 | 1 |
| 13 | defender.setGlobalSpendCap | 86 | `0xce3cb2f96cb5ce400935f1a7bc4fa539dd5cc813f1fb9d69594bc7e825039895` | 34438497 | 49,586 | 1 |
| 14 | defender.setSpendRateThreshold | 87 | `0xc258990b2b7c06492036c6d9d88c211568cbff86dfde85e814f806a786a6a144` | 34438501 | 73,944 | 1 |
| 15 | paymaster.setPolicyAllowed | 88 | `0x4935855daccfa9e1e21276e1eb3d562548dc2e5f5f01a2569a4a997504fa8707` | 34438506 | 150,615 | 1 |
| 16 | transfer 0.1 PHRS -> paymaster | 89 | `0xfca61080c310e13581c7f4210eea3d990c91d9f8b8e365861b6c2c6e83b30408` | 34438515 | 21,055 | 1 |
| 17 | paymaster.fundPolicy | 90 | `0x3a9cc8131b10ef815bae7ccfbd680e862e671aae53eb624d8e046a23b568936b` | 34438524 | 204,787 | 1 |
| 18 | registry.activatePolicy | 91 | `0x5b702c89a6c1cb9b3e6639c1390c4051c356ced32c6beaf5901a3a9fb10fd17b` | 34438529 | 96,586 | 1 |

- Total gas: **22,674,281** (identical per-step to S1 dry-run).
- Gas cost: 22,674,281,022,674,281 wei (0.022674281 PHRS).
- Funding: 0.1 PHRS into EntryPoint deposit via `fundPolicy`.
- **Total outlay: 122,674,281,022,674,281 wei = 0.122674281 PHRS ≤ 0.13 cap**
  (headroom 7,325,718,977,325,719 wei ≈ 0.007326 PHRS).
- Wallet A: 139,432,283,942,360,224 → **16,758,002,919,685,943 wei
  (0.016758003 PHRS)**, nonce 74 → **92**. Reconciles wei-exactly:
  before − outlay = after.

## Live verification — 67/67 PASS

Read-only verifier: `verify-fullstack.py` (this directory), run against
Atlantic after step 18. Highlights: all code sizes match HEAD artifacts
(EIP-170, paymaster margin 857 B); full wiring closure
(`registry.scopedAuthorization == SA`, `SA.registry/entryPoint`,
`pm.registry/defender/reservation/entryPoint`,
`pm.streamController == address(0)` streams OFF,
`defender.registry/policyId`, `reservation.registry/paymaster`,
`reservers(A) == true`); `pm.isLive() == true`,
`getDeposit() == fundingSnapshot == 0.1 PHRS`, feeCeiling 5 gwei,
policy ACTIVE + allowlisted + bound, `requiresReservation == true`,
allowlist exactly [ReferenceApp]/[`run(uint256)`]; defender
`globalSpendCap = 29,247,000,000,000,000 wei`,
`spendRateThreshold = 6,499,333,333,333 wei`, window 3600, not
paused/tripped.

Fail-closed behaviour without a grant (honest scope statement):
`getAuthorizationForCalls` returns `(false, 0)` for in-scope, out-target,
out-selector, mixed and empty call lists; `SA.isAuthorizedScoped(ForCalls)`
false; `evaluateSponsorship` eligible=false (in/out);
`validatePaymasterUserOp` from the EntryPoint reverts
`UserNotAuthorized(policyId, user)` (`0xb61b3834`, exact args) for
in-scope, out-target and out-selector ops alike. **This proves wiring +
fail-closed behaviour only. It does NOT prove live grant scope
enforcement** — that requires step 19 (sponsor-signed grant registration,
separate approval), after which in-scope must flip to authorized while
out-of-scope stays rejected.

S1-02 live spot check: `reserve()` called by reserver A naming the
unauthorized user reverts `UserNotAuthorizedForReservation`
(`0x31190584…`, exact policy/user args); `reserve()` by a stranger
reverts (onlyReserverOrSelf). S1-03/S1-04: the deployed registry
(18,078 B) and SA (9,503 B) are the HEAD builds carrying those fixes and
their read paths fail closed as above; the expired-grant merge (S1-03)
and pre-revoked-pair re-registration block (S1-04) cannot be exercised
read-only without a registered grant — not claimed as live-proven here.

Singleton/unit/proof unchanged vs S1 snapshot: singleton
`0x1CD0503bacfa3De01239C38987308c718A67e50E` deposit
4,999,355,403,000,000,000 wei, unit
`0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` deposit
1,998,788,892,000,000,000 wei, proof
`0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4` deposit
45,000,000,000,000,000 wei — all `isLive=true`, feeCeiling 5 gwei,
code sizes unchanged.

## Verification table (full)

| Result | Check | Detail |
|---|---|---|
| PASS | chainId 688689 |  |
| PASS | lib code size EIP-170 | 0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9 23247B expected 23247B sha256=1047e7dfcec825dbc152cb91c9f8b0100e53995f365197fcaf547275b61155ea |
| PASS | registry code size EIP-170 | 0x229470a14bb09BBc1f8830D8F1a1E5713fF47878 18078B expected 18078B sha256=21d70ca290d9e201e115e09d80e93e9a6f04e78116b9f1b9ca548105e717b50a |
| PASS | scopedAuthorization code size EIP-170 | 0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1 9503B expected 9503B sha256=9206cde6bed97327d1bdc793e881af1ebffddf5f2039f8a3525fe307a36f352d |
| PASS | defender code size EIP-170 | 0x56DE1710Bdd9f186f3355307617E333ae3F80F7E 11365B expected 11365B sha256=f7639e932c803c9bfc9045e004f07a11d11c447861d76c6a9c1335fedf3a19c9 |
| PASS | paymaster code size EIP-170 | 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7 23719B expected 23719B sha256=fbd2d2e057540e2de9faa56983af1a9a56328f71e621c1af3bfbe475fa9a2991 |
| PASS | reservation code size EIP-170 | 0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6 10358B expected 10358B sha256=cc277f2c000bafaa8ef64f20a17ce22824ae35490b70ecbd8c31c5bc8264d828 |
| PASS | registry.scopedAuthorization==SA |  |
| PASS | SA.registry==registry |  |
| PASS | SA.entryPoint==EP |  |
| PASS | pm.registry==registry |  |
| PASS | pm.defender==defender |  |
| PASS | pm.reservation==reservation |  |
| PASS | pm.entryPoint==EP |  |
| PASS | pm.streamController==0 streams OFF | 0x0000000000000000000000000000000000000000 |
| PASS | defender.registry==registry |  |
| PASS | defender.policyId==policyId | 0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3 |
| PASS | reservation.registry==registry |  |
| PASS | reservation.paymaster==pm |  |
| PASS | reservation.reservers(A)==true |  |
| PASS | reservation.reservers(user)==false |  |
| PASS | pm.feeCeiling==5gwei |  |
| PASS | pm.isLive |  |
| PASS | pm.getDeposit==0.1 PHRS | 100000000000000000 |
| PASS | pm.fundingSnapshot==0.1 |  |
| PASS | pm.allowedPolicies(policy) |  |
| PASS | pm.boundPolicyId==policyId | 0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3 |
| PASS | registry.isPolicyActive |  |
| PASS | registry.paymasterPolicy(pm)==policyId | 0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3 |
| PASS | defender.globalSpendCap derived ~0.029247 | 29247000000000000 |
| PASS | defender.spendRateThreshold derived | 6499333333333 |
| PASS | defender.spendRateWindow==3600 | 3600 |
| PASS | defender.isPaused==false |  |
| PASS | defender.isCircuitBreakerTripped==false |  |
| PASS | pm.paused==false |  |
| PASS | policy.policyId |  |
| PASS | policy.sponsor==A |  |
| PASS | policy.paymaster==pm |  |
| PASS | policy.maxGasPerTx==500000 |  |
| PASS | policy.maxSpendPerTx==0.01 |  |
| PASS | policy.perUserCap==0.05 |  |
| PASS | policy.sponsorBudget==1 |  |
| PASS | policy.status ACTIVE(1) |  |
| PASS | policy.requiresReservation==true |  |
| PASS | policy.allowedTargets==[RefApp] | ['0000000000000000000000008c8bd92385a2945b1c9dc3e6e33b4b24e09c0983'] |
| PASS | policy.allowedSelectors==[run] | ['a444f5e900000000000000000000000000000000000000000000000000000000'] |
| PASS | registry.getAuthorizationForCalls in-scope(no grant) == false (fail-closed, grant pending) | (False, 0) err=None |
| PASS | registry.getAuthorizationForCalls out-target == false (fail-closed, grant pending) | (False, 0) err=None |
| PASS | registry.getAuthorizationForCalls out-selector == false (fail-closed, grant pending) | (False, 0) err=None |
| PASS | registry.getAuthorizationForCalls mixed == false (fail-closed, grant pending) | (False, 0) err=None |
| PASS | registry.getAuthorizationForCalls empty == false (fail-closed, grant pending) | (False, 0) err=None |
| PASS | SA.isAuthorizedScopedForCalls in-scope == false (no grant) | (False, 0) err=None |
| PASS | registry.isAuthorized(policy,user)==false |  |
| PASS | SA.isAuthorizedScoped==false |  |
| PASS | pm.evaluateSponsorship in-scope eligible==false (no grant) | elig=0 err=None ret=0x000000000000000000000000000000000000000000000000000000000000000000000000000000 |
| PASS | pm.evaluateSponsorship out-target eligible==false (no grant) | elig=0 err=None ret=0x000000000000000000000000000000000000000000000000000000000000000000000000000000 |
| PASS | pm.evaluateSponsorship out-selector eligible==false (no grant) | elig=0 err=None ret=0x000000000000000000000000000000000000000000000000000000000000000000000000000000 |
| PASS | pm.validatePaymasterUserOp in-scope reverts UserNotAuthorized (0xb61b3834, no grant) | err=0xb61b3834093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3000000000000000000000000715e18f252cbc78b4855a0b01e6e7aec648fbdda ret=None |
| PASS | pm.validatePaymasterUserOp out-target reverts UserNotAuthorized (0xb61b3834, no grant) | err=0xb61b3834093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3000000000000000000000000715e18f252cbc78b4855a0b01e6e7aec648fbdda ret=None |
| PASS | pm.validatePaymasterUserOp out-selector reverts UserNotAuthorized (0xb61b3834, no grant) | err=0xb61b3834093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3000000000000000000000000715e18f252cbc78b4855a0b01e6e7aec648fbdda ret=None |
| PASS | S1-02 reserve() reserver naming unauthorized user reverts | err={'code': 3, 'data': '0x31190584093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3000000000000000000000000715e18f252cbc78b4855a0b01e6e7aec648fbdda', 'message': 'execution reverted: '} ret=None |
| PASS | reserve() stranger reverts (onlyReserverOrSelf) | err={'code': 3, 'data': '0xda69335a000000000000000000000000000000000000000000000000000000000000dead', 'message': 'execution reverted: '} ret=None |
| PASS | singleton unchanged deposit/isLive/feeCeiling | code=23520B deposit=4999355403000000000 isLive=1 fee=5000000000 |
| PASS | unit unchanged deposit/isLive/feeCeiling | code=23520B deposit=1998788892000000000 isLive=1 fee=5000000000 |
| PASS | proof unchanged deposit/isLive/feeCeiling | code=23719B deposit=45000000000000000 isLive=1 fee=5000000000 |
| PASS | A nonce==92 |  |
| PASS | A balance reconciles 139432283942360224-122674281022674281 | 16758002919685943 |

## Honest limitations / next steps (owner-gated)

- **Grant pending (step 19):** no sponsor signature was supplied or
  sought; the user has NO authorization under this policy yet, so the
  unit sponsors nothing until the grant is registered (separate signing
  approval). Scope discrimination (in-scope true / out false) is
  therefore not yet live-proven on this unit.
- No sponsored UserOp / `handleOps` proof through this unit (separate
  approval, plan §6). No bundler claim.
- Streams OFF, R-23 stays OPEN (defender cap is mitigation, not closure).
- Locked residual H = 0.0406286 PHRS inside the 0.1 deposit (D-9);
  max withdrawable ≈ 0.0594 PHRS.
- Singleton/unit remain scope-blind; proof unit unchanged.
- Deployment record / docs sweep (plan G-4: `deployments/…json`,
  LIMITATIONS, README, bundle mirrors) not done in S2 — follow-up change.
- Machine record: `results.json` (this directory).


## Update 2026-12-12 — step 19 grant + op5 handleOps proof (owner-authorized)

Owner authorization 2026-12-12 ~01:24 Dhaka, shared additional-cost
cap ≤ 0.003 PHRS. Full records: `GRANT_STEP19_S1.md` (S1 grant +
enforcement) and `HANDLEOPS_S2.md` (S2 reserve + handleOps + I1);
receipts/deposit independently re-verified read-only by S3.

- **Grant registered:** tx
  `0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f`,
  block 34,439,906, status 1, wallet A nonce 92, gasUsed 256,873,
  cost 256,873,000,256,873 wei. Grant: LiveAccount →
  ReferenceApp/`run(uint256)` only, maxCost 0.005 PHRS, nonce 1,
  expiry 1799609177. Live discrimination: in-scope
  `getAuthorizationForCalls` `(true, 1799609177)`; out-target,
  out-selector, mixed and empty `(false, 0)`;
  `evaluateSponsorship` eligible in-scope only; out-of-scope
  `validatePaymasterUserOp` reverts `UserNotAuthorized`; in-scope
  validation proceeds to the mandatory-reservation gate
  (`ReservationRequired`, `requiresReservation=true`).
- **op5 sponsored UserOp (direct `handleOps`, bundler unproven):**
  reserve tx
  `0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f`
  block 34,440,315 (gasUsed 359,159); handleOps tx
  `0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1`
  block 34,440,348 (gasUsed 647,644), userOpHash
  `0xea3feca5449914527d8d3979d90153a56d5059939c8427996cf5232a15d0f3e8`,
  EP nonce 3 → 4, `success=true`, actualGasCost 680,425 gwei.
  I1 wei-exact: settled 923,845 = 273,845 + 650,000 gwei;
  realised + unspent reserve 680,425 + 243,420 = 923,845 gwei;
  EP deposit 100,000,000,000,000,000 → 99,319,575,000,000,000 wei
  (delta = realised); userSpent delta 923,845 gwei; settledSpent
  679,547 gwei, residue −878 gwei observed. No
  SpendRecordFailed/ReservationSettleFailed/PostOpRevertReason.
- **Cost:** total additional net incl. grant
  583,251,001,263,676 wei (0.000583251 PHRS) ≤ 0.003 cap; wallet A
  final 16,174,751,918,422,267 wei (0.016174752 PHRS), nonce 95.
  Singleton/unit/proof deposits unchanged; policy ACTIVE,
  `isLive=true`, streams OFF, R-23 OPEN. Transport was direct
  `handleOps` by wallet A — **no bundler claim**.
