# ScopedAuthorization live deploy+wire — plan, fork dry-run, and cost blocker (NOT deployed)

Date: 2026-12-11 night (Asia/Dhaka). Status: **NO-GO under the authorized budget.
Nothing was deployed, no transaction was broadcast, no PHRS was spent, and the
live singleton/unit deployment is untouched.** Per-operation scope enforcement
remains fixed in repo contracts only (LIMITATIONS #13); `ScopedAuthorization`
is **not deployed on Atlantic** and the live deployment is unchanged.

Owner authorization (2026-12-11 ~22:57 Dhaka): deploy+wire the fixed
registry/paymaster/`ScopedAuthorization` on Atlantic, fork dry-run first,
**hard total cost cap 0.008 PHRS, wallet A floor 0.012 PHRS**, stop if any tx
fails, preserve singleton/unit evidence intact. Sergeant S1 produced the deploy
plan + fork dry-run; Sergeant S2 independently verified the conclusion;
Sergeant S3 recorded this evidence and the docs updates. Both S1 and S2
concluded **NO-GO**: no honest configuration makes per-operation enforcement
live within the cap/floor/wallet.

## 1. Verdict and cost math vs cap

Cheapest genuinely-live enforcement = minimal scoped stack
(`GasPassPaymasterLib` + new `GasPassRegistry` + `ScopedAuthorization` + new
`GasPassPaymaster`, defender/stream/reservation = `address(0)`,
`requiresReservation=false`), measured in the fork dry-run (§3):

| Item | Amount |
|---|---:|
| Deploy+wire+policy+grant gas (12 txs) | 17,411,819 gas = **0.017412 PHRS** @ 1 gwei |
| Authorized hard cap | 0.008 PHRS → gas alone is **2.18× the cap** |
| Code-deposit floor alone (73,055 B runtime × 200 gas/B) | 14.61M gas = **0.014611 PHRS** |
| EntryPoint deposit funding required before any in-scope op validates | **≥ 0.0418 PHRS** (recommended 0.045) |
| of which permanently locked residual H (`FUNDING_FLOAT_TARGET`) | **0.0406286 PHRS** |
| Total outlay (gas + recommended funding) | **0.062412 PHRS** |
| Wallet A at planning | 0.021843887 PHRS, nonce 62 (floor 0.012; headroom 0.009844) |
| Required wallet balance (outlay + floor) | ≥ 0.074412 PHRS → **top-up ≥ +0.052568 PHRS** |
| Suggested new hard cap if owner proceeds | **~0.065 PHRS total outlay** |

Runtime sizes at the fixed commit: Lib 23,247 B, Paymaster 23,719 B, Registry
17,917 B, ScopedAuthorization 8,172 B (total 73,055 B). No optimizer/config
change was assumed: shrinking bytecode via build settings would deviate from
the audited build and is an owner decision, not a shortcut. A real in-scope
sponsored UserOp proof (`handleOps`) would add ~0.0005–0.0006 PHRS and needs
LiveAccount signing — separate approval.

**Owner decision required:** either (a) raise the cap to ~0.065 PHRS **and**
top up wallet A by ≥ +0.052568 PHRS, then execute §5 exactly; or (b) defer
the live redeploy and submit with the fix in repo only, disclosed in
LIMITATIONS #13. Deploying a partial stack that fits the cap but enforces
nothing (e.g. registry+SA alone, 0.005864 PHRS) was explicitly rejected: it
would create a misleading "deployed" claim.

## 2. Why cheaper options are impossible (live state, read-only)

Read-only Atlantic state at planning (block ~34,431,761; base fee 1 gwei;
proven tx shape type-2, maxFee 2 gwei, priority 1 wei — `eth_gasPrice`'s
10 gwei suggestion must not be used):

- Live registry `0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e` (16,937 B)
  predates the fix: it has **no `scopedAuthorization` pointer, no
  `setScopedAuthorization`, and no `getAuthorizationForCalls`** —
  `scopedAuthorization()` / `quotaEngine()` `eth_call`s revert (selectors
  absent).
- Live paymasters `0x1CD0503bacfa3De01239C38987308c718A67e50E` (singleton,
  EP deposit 4.999355403 PHRS) and `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc`
  (unit, EP deposit 1.998788892 PHRS): both 23,520 B, byte-identical,
  scope-blind (call `getAuthorization`), `isLive=true`, pointers **frozen
  while funded** (`PointersFrozenWhileFunded`; bound policy set, deposit > 0;
  withdrawal allowance leaves H behind so the deposit can never reach 0).

| Option | Verdict |
|---|---|
| (a) SA only + wire into existing live registry | **Impossible** — no pointer/setter exists; SA would bind immutably to a registry that never consults it. 1,857,965 gas for zero enforcement. Rejected. |
| (b) New registry + SA wired to an existing paymaster | **Impossible and unsafe** — `setRegistry` reverts while funded; draining would destroy singleton/unit evidence; and the live paymaster is scope-blind, so a new registry would OR the scoped grant scope-blind, reintroducing the High. Registry+SA alone 5,863,870 gas fits the cap but enforces nothing. Rejected. |
| (c) New full unit (lib+registry+SA+defender+reservation+paymaster) | Real enforcement, full topology, ≈22.7M gas (≈0.0227 PHRS) + ≥0.0418 funding. Over cap. Rejected under cap. |
| (d) Minimal scoped stack (lib+registry+SA+paymaster; defender/stream/reservation 0) | **Recommended shape** — enforcement genuinely live on the real `validatePaymasterUserOp` path (§3); singleton/unit untouched. Honest label: scoped-enforcement proof unit without defender/reservation/stream, not a full production unit. Still 2.18× over cap on gas alone. |
| (d2) Minimal stack reusing the old deployed `GasPassPaymasterLib` | Saves 5,090,912 gas → 12,320,907 gas = 0.012321 PHRS; still over cap and floor headroom; old lib's advisory `evaluateSponsorship` is scope-blind and the combination is not the audited system. Rejected. |
| (e) New paymaster+SA against old registry | Broken by construction — new paymaster calls `registry.getAuthorizationForCalls` with no try/catch; old registry lacks it; every validation reverts. Rejected without costing. |

Funding mechanics: `fundPolicy` (gated) needs deposit ≥ holdback incl. a
0.0603 PHRS masking bound plus a configured defender — unusable here.
`depositToEntryPoint` (legacy mediated, ungated while unbound/defender 0) is
the only viable path. Validation check 10c requires
`worstCaseCost ≤ fundedTotal − reserved − H`, H = 0.0406286 PHRS; below that
every op reverts `InsufficientAttributableFloat`, and the withdrawal allowance
is the same `E − R − H`, so H stays locked (D-9 residual).

## 3. Fork dry-run (S1) — 12 txs, all status 1

Atlantic RPC is incompatible with anvil/forge forking, so the dry-run ran on
local anvil with the real Atlantic EntryPoint + ReferenceApp runtime code
etched (fetched read-only via `eth_getCode`), anvil clock set to Atlantic
time. Caveat: Atlantic gas schedule is assumed standard EVM — consistent with
prior live receipts (dry-run deploys ≈219–227 gas/B all-in). No Atlantic tx
was broadcast.

| # | Tx | gasUsed | Cost @1 gwei (PHRS) |
|---|---|---:|---:|
| 1 | CREATE2 GasPassPaymasterLib | 5,090,912 | 0.005090912 |
| 2 | CREATE GasPassRegistry | 3,955,315 | 0.003955315 |
| 3 | CREATE ScopedAuthorization(registry, EP) | 1,857,965 | 0.001857965 |
| 4 | CREATE GasPassPaymaster(EP, registry, 0, 0, owner, 0, 900) | 5,301,931 | 0.005301931 |
| 5 | registry.setScopedAuthorization(SA) | 50,590 | 0.000050590 |
| 6 | paymaster.setFeeCeiling(5 gwei) | 49,327 | 0.000049327 |
| 7 | registry.createPolicy(wide allowlist) | 397,180 | 0.000397180 |
| 8 | paymaster.setPolicyAllowed(policyId, true) | 141,630 | 0.000141630 |
| 9 | registry.activatePolicy(policyId) | 104,228 | 0.000104228 |
| 10 | transfer 0.001 PHRS → paymaster | 21,055 | 0.000021055 (+0.001 value) |
| 11 | paymaster.depositToEntryPoint(0.001) | 182,668 | 0.000182668 |
| 12 | SA.registerAuthorization(grant, sponsor sig) | 259,018 | 0.000259018 |
| | **TOTAL** | **17,411,819** | **0.017411819** |

Discriminating setup: wide policy allowlist (targets {ReferenceApp, dummy} ×
selectors {`run(uint256)` `0xa444f5e9`, `0x12345678`}, `requiresReservation=false`)
vs a narrow grant (ReferenceApp + `run` only; grant is the only authorization
source — no registry `authorizeUser`, which would OR-broaden and void the
proof). `isLive=true` after wiring. Verification (`eth_call`):

- `registry.getAuthorizationForCalls`: in-scope → `(true, expiry)`;
  out-of-scope target → `(false,0)`; out-of-scope selector → `(false,0)`;
  mixed batch → `(false,0)`; empty → `(false,0)`. ✓
- `SA.isAuthorizedScopedForCalls` direct: in → true, out → false. ✓
- `paymaster.evaluateSponsorship`: in → eligible=true, out-target → false,
  out-selector → false. ✓
- `paymaster.validatePaymasterUserOp` (from EntryPoint, `execute(...)`
  callData): out-of-scope target and selector both revert
  **`UserNotAuthorized(policyId, user)`** — scope enforcement on the real
  validation path. ✓ In-scope initially reverted
  `InsufficientAttributableFloat(0.00117, 0)` at 0.001 deposit — proving the
  H = 0.0406286 float bound. After topping the deposit to 0.051 total (anvil
  funds), in-scope validation **succeeds** (context + validationData
  returned); `eth_estimateGas` = **172,510** (incl. intrinsic), well under
  the 300k paymaster-verification floor. ✓

## 4. Independent verification (S2)

S2 re-derived the conclusion independently (read-only chain checks + code
inspection); every load-bearing claim matched S1:

| Claim | S1 | S2 independent check | Match |
|---|---|---|---|
| Live registry has no SA pointer / `getAuthorizationForCalls` | selectors absent, `eth_call`s revert | same reverts at `0x3E83…cE78e` | ✓ |
| Live paymasters scope-blind, 23,520 B, `isLive=true` | singleton + unit byte-identical | same sizes/state; deposits 4.999355403 / 1.998788892 PHRS | ✓ |
| Pointers frozen while funded → option (b) impossible | `PointersFrozenWhileFunded` | bound policy set + deposit > 0 on both | ✓ |
| Minimal-stack gas | 17,411,819 = 0.017412 PHRS | code-deposit floor alone 0.014611 PHRS already > cap 0.008 | ✓ |
| Funding / H | ≥0.0418, H = 0.0406286 locked | validation bound `E − R − H` confirmed | ✓ |
| Wallet A | 0.021843887 PHRS, nonce 62 | same; funding alone exceeds balance | ✓ |
| Verdict | NO-GO under cap/floor/wallet | **NO-GO**; needs cap ~0.065 + top-up ≥ +0.052568, or defer | ✓ |

No tx broadcast, no spend, singleton/unit untouched by either sergeant.

## 5. Exact sequence IF the owner raises the cap and tops up (not authorized under current limits)

Preconditions: wallet A ≥ 0.074412 PHRS, new hard cap ~0.065 PHRS total
outlay, base fee 1 gwei at pre-flight. All txs from wallet A, type-2,
maxFeePerGas 2 gwei, priority 1 wei; gas limits = measured × ~1.3. New
contract addresses are determined by wallet A's nonce at execution —
recompute and freeze them in a PREDICTION.md before broadcast (prior kata
pattern). Sponsor = wallet A, so the grant signature uses the same signer.
Dummy second target/selector exist only to make out-of-scope rejection
discriminating; label them as such. Do **not** `authorizeUser` the grant user
in the registry.

| # | To | Call | Value | Gas limit |
|---|---|---|---:|---:|
| 1 | CREATE2 | GasPassPaymasterLib (forge auto-link deploy) | 0 | 6,600,000 |
| 2 | CREATE | GasPassRegistry() | 0 | 5,100,000 |
| 3 | CREATE | ScopedAuthorization(newRegistry, EntryPoint) | 0 | 2,400,000 |
| 4 | CREATE | GasPassPaymaster(EP, newRegistry, 0, 0, walletA, 0, 900) | 0 | 6,900,000 |
| 5 | newRegistry | setScopedAuthorization(SA) | 0 | 70,000 |
| 6 | newPaymaster | setFeeCeiling(5_000_000_000) | 0 | 70,000 |
| 7 | newRegistry | createPolicy(sponsor=walletA, paymaster=newPM, maxGasPerTx 2,000,000, maxSpendPerTx/perUserCap/sponsorBudget 0.01, targets [ReferenceApp, dummy], selectors [0xa444f5e9, 0x12345678], DRAFT, requiresReservation false) | 0 | 520,000 |
| 8 | newPaymaster | setPolicyAllowed(policyId, true) | 0 | 190,000 |
| 9 | newRegistry | activatePolicy(policyId) | 0 | 140,000 |
| 10 | newPaymaster | plain transfer | 0.045 PHRS | 30,000 |
| 11 | newPaymaster | depositToEntryPoint(0.045 PHRS) | 0 | 240,000 |
| 12 | SA | registerAuthorization(grant{sponsor walletA, user LiveAccount, policyId, ReferenceApp, 0xa444f5e9, maxCost 0.005, nonce 1, expiry +30d, EP, newPM}, walletA EIP-712 sig) | 0 | 340,000 |

Stop conditions (any one aborts before the next tx): base fee > 1 gwei at
pre-flight, projected total > approved cap, or wallet would breach the floor;
wallet A nonce/balance differs from the frozen prediction; chainId ≠ 688689;
any receipt status ≠ 1 (no retry/redeploy/top-up); deployed code size/hash
differs from the fixed-commit artifacts (Lib 23,247 / Registry 17,917 /
SA 8,172 / PM 23,719 B; PM hash differs by linked lib address only);
singleton/unit state changed in any way; grant signer ≠ wallet A.

Post-deploy verification (read-only): code sizes/hashes at the 4 new
addresses; `registry.scopedAuthorization() == SA`; `pm.registry() ==
newRegistry`; defender/stream/reservation == 0; `pm.isLive() == true`;
`pm.getDeposit() == 0.045`; feeCeiling 5 gwei; policy ACTIVE with the exact
allowlist; the §3 discriminating `eth_call` set (in/out/mixed/empty,
`evaluateSponsorship`, `validatePaymasterUserOp` in = success, out =
`UserNotAuthorized`); singleton + unit unchanged; wallet balance/nonce
reconciled vs prediction and cap; LIMITATIONS #13 then updated to "fixed +
deployed at <addrs>, minimal unit without defender/reservation" (honest
label) with a deployment record.

Key handling follows the prior live-session pattern (signer = wallet A,
derived address verified before any broadcast, key never printed/logged/
copied, one attempt per tx). This plan names no key location and S1/S2/S3
read no key material.

## 6. Risks / honest limits

- **Blocker (decisive): cap/floor/wallet vs measured cost.** Gas alone
  0.017412 > cap 0.008; funding ≥0.0418 > the entire wallet balance.
- Atlantic RPC cannot be forked by anvil/forge; the dry-run used etched
  EntryPoint/ReferenceApp on local anvil. Gas numbers should transfer
  (standard schedule, consistent with live receipts) but are not a literal
  Atlantic fork rehearsal; pre-flight must rely on `eth_call` checks + the
  frozen prediction.
- The minimal unit lacks defender/reservation/stream: no circuit breaker, no
  reservation race protection, float H locked. It must be labelled a
  scoped-enforcement proof unit, not a production replacement; singleton/unit
  remain the production evidence.
- A base-fee spike between approval and execution raises cost linearly; the
  stop condition covers it.
- Until the owner decides, the submitted configuration is: fix in repo,
  enforcement **not live**, disclosed in LIMITATIONS #13, README, and the
  form draft. No "deployed" claim is made anywhere.
