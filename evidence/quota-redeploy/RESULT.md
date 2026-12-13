# QuotaEngine redeploy — RESULT (live, 2026-12-13)

Owner approval 2026-12-13: live QuotaEngine redeploy, minimal spend,
cap **< 0.2 PHRS** total. Executed on Pharos Atlantic (688689) from
wallet A `0xbFF6Ac7d106a8cE6c37F525DcA59A8F7f1A19E54` (nonce 131 → 169;
nonce had moved 129 → 131 before start, predictions recomputed).
Machine-readable: `results-dry.json`, `results-live.json`.
Deployment record: `deployments/atlantic-quota-unit.json`.
Driver: `scripts/quota-driver.mjs` (identical-payload dry→live flow,
as R-23 closure). Deploy script: `scripts/DeployQuotaUnit.s.sol`.

## What was deployed (new unit; existing units untouched)

| Contract | Address | Code bytes |
|---|---|---|
| GasPassPaymasterLib (CREATE2) | `0x0EB7A047aa05F61A59DB047Fee3eb47Bc5ABC2b3` | 24,498 |
| GasPassRegistry | `0xe2DE3FE9587Cd6CdD3ddc8CC100b186f61C62eD8` | 18,794 |
| ScopedAuthorization | `0x1BEcC44d4cCB95A2DF4DD9B1a06D623C88c8d643` | 9,519 |
| SelfDefendingController | `0x84fc1B34C17c5e561Eb983A0bF2B063C89Aa550c` | 11,579 |
| GasPassPaymaster | `0x73570EC757E9d7a717E1f5B485874C8146299D2A` | 24,281 |
| SponsorshipReservation | `0xE0e681E768082c73696bDB1113DB16A332AA03bb` | 9,780 |
| QuotaEngine | `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE` | 23,764 |

Policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`
(maxSpendPerTx 0.01, perUserCap 0.05, sponsorBudget 1 PHRS,
requiresReservation true — funding gate rejects false — allowlist
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983` `run(uint256)`
only, feeCeiling 5 gwei). Streams OFF (`streamController = address(0)`,
no controller codehash pin engaged on this unit; pin recompute only
applies to stream units). Defender cap 19,247,000,000,000,000 wei,
threshold 4,277,111,111,111 wei, window 3600 s (funding-derived).
Funding 0.09 PHRS (funding-gate deposit floor ≈0.0812 PHRS; 0.05 was
rejected `deposit-below-floor` in dry-run; D-9 locked residual
0.0406286 ether/unit applies as known). Grant registered: sponsor A →
user `0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa`, ReferenceApp/
`run(uint256)` only, maxCost 0.005 PHRS, expiry 1799723817; in-scope
authorized, out-of-scope denied (read on-chain).

## Maximal QuotaEngine configuration (the previously-deadlocking config)

Engine wired into registry (settlement feed) AND defender (validation
consult) before funding; `setConsumer(registry, true)`,
`setReserver(A, true)`, policy registered under appId
`0xf0a5f9d9fa1d1dce98f95a15df54635003ae961c8fe6d76c983c123271dd8a10`
(`keccak256("gaspass-quota-unit-20261213")`), and EVERY cap level set:
sponsor budget 1, app budget 1, policy budget 1, max-per-op 0.01,
user cap 0.05, user windows 0.05/0.1/0.2 (day/week/month), sponsor
windows 0.05/0.1/0.2, maxConcurrent 10, sponsorMaxConcurrent 10,
target cap 0.05, selector cap 0.05 (PHRS), `reservationsNever = true`,
sentinel `warmUp` called. (Engine reservations-never is separate from
the policy's mandatory SponsorshipReservation layer, which is live.)

## Proof (direct `EntryPoint.handleOps` — bundler not used here)

- `isLive() = true`; EntryPoint deposit 0.09 PHRS before proof.
- Pre-op reads: `engine.check` / `checkScoped` (worst-case
  1,370,000 gas @1 gwei) allowed `OK`; over-cap check (2 PHRS) denied
  `MAX_SPEND_PER_OP`; `defender.checkQuota` true — validation consult
  fits its stipend under maximal config (no deadlock).
  Note: pmVerificationGasLimit declared 500k (300k floor AA33'd in
  dry-run: maximal checkQuota adds ~127–143k to validation).
- Reserve tx `0xbe658ea7326d5b576631bf66d8698b6f1f5fd86eeb195e5deda9f376e343b856`
  (318,743 gas), handleOps tx
  `0x2a3170a46284ec0d7b35be110d475562405d02cb9a2426e73cfa4cc39994a2a9`
  (774,950 gas), userOpHash
  `0xb7cfb996dca95faeb9d3cdb1efe4778c689a52e82b954fddc39271e2148a3e07`,
  EP nonce 7, `UserOperationEvent success=true`,
  actualGasCost 804,479,000,000,000 wei.
- Settlement fed the engine from the first op: `SpendRecorded` +
  engine `Consumed` 1,018,738,000,000,000 wei; `sponsorSpent` and
  `appSpent` 0 → 1,018,738,000,000,000; remaining headroom dropped by
  exactly that amount at every level. No `QuotaEngineConsumeFailed` /
  `PostOpRevertReason` / `SpendRecordFailed` /
  `ReservationSettleFailed` events — the 210k registry forward stipend
  fits maximal first-write consume (no deadlock).
- Honest residual: `targetSpent`/`selectorSpent` stayed 0 — the
  registry settlement forward calls `consume` without target/selector,
  so those two ledgers are only fed by direct `consume` calls with
  target/selector (documented in QuotaEngine header); their caps are
  configured and enforced on `checkScoped`/reserve paths.
- Deposit after proof: 89,195,521,000,000,000 wei. Independent
  `cast` re-reads after the run: `isLive=true`, deposit matches,
  `engine.check` allowed OK, `sponsorSpent` matches.
- Old units unchanged before/after (deposit + isLive): singleton
  `0x1CD0503bacfa3De01239C38987308c718A67e50E` 4,999,355,403,000,000,000;
  unit `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` 1,998,788,892,000,000,000;
  R-23 `0x810E992D7ED36b8F39C9e1896259A7fBe792454b` 98,612,975,000,000,000.

## Cost

36 deploy/config txs (nonces 131–166, all success, hashes in
`results-live.json`) + reserve + handleOps. Total gas 30,999,493.
Net outlay = funding 0.09 + gas 0.030999493031 − beneficiary refund
0.000804479 = **0.120195014030999493 PHRS** (= wallet A balance delta,
wei-exact), within the <0.2 PHRS cap. Dry-run first (anvil 688689,
etched Atlantic EP/SenderCreator/ReferenceApp/LiveAccount/CREATE2,
identical payloads): deploy gas 29,905,800, projected outlay
0.121036 PHRS @1 gwei / 0.136555 @1.5 gwei (base-fee gate ≤1.5 gwei;
live base fee 1 gwei throughout).

## Not done / limits

No push to main, no form, no email. Streams remain OFF on this unit
(R-23 unit remains the streams-ON unit). Bundler path not exercised
here (direct handleOps). No external audit / screen-reader claim.
