# Native doctor + verify (type 0x53 rail)

> **Repo-only until the next publish:** `diagnoseNativeSponsorship`,
> `fetchNativeDoctorReads`, `verifyNativeSponsoredTx` and the
> `gaspass-sdk doctor` subcommand are in the repository source; the
> published npm `gaspass-sdk@0.1.31` does not contain them yet. From a
> clone: `npm --prefix sdk run build`, then use the SDK or
> `node sdk/bin/preflight.js doctor ...`.

GasPass is native first: the primary rail is the Pharos native
sponsored transaction (type `0x53`), where a sponsor contract's
`willPay` decides and the sender pays 0 gas. These two tools close the
developer loop on that rail — **doctor before, verify after** —
mirroring the ERC-4337 loop (simulate → execute → reconcile).

## Doctor: "will this native sponsored call work?"

```bash
npx gaspass-sdk doctor \
  --sender 0xYourWallet \
  --gas-limit 150000 --fee-gwei 1
# READ-ONLY: eth_chainId/eth_getCode/eth_call only. No signing, no
# transaction, no quota consumed.
# exit 0 = ready, 2 = blocked (named check + fix), 3 = unknown
# (a read failed), 1 = usage error.
```

Defaults are the recorded Atlantic deployment (native sponsor
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`, ReferenceApp target,
Atlantic public RPC); `--sponsor`, `--target` and `--rpc-url` override
them. `--json` emits the report for CI gating ("fail the deploy if
sponsorship is blocked"). See `doctor --help` for every flag
(`--nonce`, `--value-wei`, `--tx-data`, `--priority-fee-gwei`).

Nine named checks, each `pass` / `warn` / `fail` / `unknown` with a fix
when it does not pass: chain (688689), sponsor code present, locked
balance ≥ exact reserve (reported as `warn`, never a silent `pass`,
when no water level is supplied — see the water-level limit below), fee ≤ registry cap, vault not exiting, not frozen
(global or per-sender), sender budget ≥ reserve, target allowlist,
and the sponsor's own `checkPayment` preview (Decision 0 = Approved;
8 = GasLimitTooHigh; 9 = InsufficientBudget; other codes are
sponsor-local and reported verbatim, never reinterpreted). The
reserve is exact — `gasLimit × maxFeePerGas`, no buffer.

The preview check also cross-checks the rest of the `checkPayment`
tuple: the preview reserve must equal that exact reserve, and the
preview remaining must equal the `remainingBudget` read at the same
pinned block. A Decision 0 that disagrees on either is a
sponsor/RPC inconsistency and reports `blocked`, never `ready`;
supplied reads that omit the parity fields report `warn` on an
approval (parity not checked), never a silent pass.

Programmatic use:

```ts
import {
  diagnoseNativeSponsorship,
  fetchNativeDoctorReads,
  formatNativeDoctorReport,
} from 'gaspass-sdk';

const reads = await fetchNativeDoctorReads({
  client, // viem PublicClient; only read methods are called
  sponsor, sender, target,
  gasLimit: 150_000n,
  maxFeePerGasWei: 1_000_000_000n,
});
const report = diagnoseNativeSponsorship(reads);
console.log(formatNativeDoctorReport(report)); // ready | blocked | unknown
```

`diagnoseNativeSponsorship` is pure: supply the reads yourself
(snapshot, fixture, another transport) and it evaluates offline.
Every read field is optional; an absent or failed read is `unknown`,
never an assumed pass, and a partial read pair (e.g. one frozen flag
unreadable) never flatters into a pass.

### Doctor limits (stated plainly)

- A `ready` verdict is a **point-in-time read** (the block number is
  in the report provenance); budget/lock can change before inclusion.
  It is a diagnosis, not a reservation. Every state read in
  `fetchNativeDoctorReads` is pinned to that one fetched block
  number, so a verdict never mixes state from two blocks; if the
  block number cannot be read, the state checks report `unknown`
  instead of being assembled unpinned. Failed, malformed, or
  timed-out reads (`timeoutMs`, default 30 s total) are likewise
  `unknown`, never an assumed pass.
- **Registry water level: warned, not verified, unless supplied.**
  The registry interface exposes no water-level getter, so when the
  locked balance covers the exact reserve and no `waterLevelWei` is
  supplied, the `locked-balance` check reports `warn` (not a silent
  `pass`) with a structured `warning` field, and, when the registry
  cap is known, states that the lock must also stay above the
  registry water level for that cap. A `warn` alone does not change
  the overall verdict — it neither blocks nor makes it `unknown` —
  but it stays visible in the checks and the formatted report.
  Callers who know the level supply `waterLevelWei` (reads or fetch
  args): then the check passes only when the lock stays above it and
  fails by name otherwise (equality included). No water-level figure
  is hardcoded here.
- The `checkPayment` preview is the sponsor's own view function;
  final approval is the protocol's `willPay` at inclusion. Doctor
  never claims otherwise.
- Sponsor/target/RPC defaults are the recorded Atlantic deployment,
  labelled as such; other deployments pass their own addresses.

## Verify: "did the sender really pay 0?"

`verifyNativeSponsoredTx` re-verifies a native sponsored transaction
from supplied evidence — pure and offline, so a developer, sponsor or
judge can check the headline claim instead of trusting a table:

```ts
import { verifyNativeSponsoredTx } from 'gaspass-sdk';

const result = verifyNativeSponsoredTx({
  txType: '0x53',
  txSponsor, expectedSponsor,
  status: '0x0', // reverted target call — can still be sponsored
  valueWei: 0n,
  senderBalanceBeforeWei, senderBalanceAfterWei,
  reserveWei, gasLimit, maxFeePerGasWei,
  willPayApproved: true, // WillPayApproved log or Decision 0 preview
});
// result.verdict: 'verified' | 'mismatch' | 'inconclusive'
// result.senderDeltaWei: exact value-adjusted delta (0 = sender paid no gas)
```

Checks: tx type `0x53`, sponsor match, value-adjusted sender delta
**exactly 0 wei**, exact reserve arithmetic
(`reserve = gasLimit × maxFeePerGas`, no buffer), and approval
evidence. Execution status is reported, never required to be `0x1`:
the boundary `run(0)` transaction reverts yet is correctly sponsored
(the reserve is kept), so status 0 ≠ sponsorship failure. Missing
evidence — including the call value, without which the delta is
unprovable — is `inconclusive`, never `verified`.

### Verify limits (stated plainly)

- The sender-delta proof needs before/after balances at adjacent
  blocks. If the sender had other transactions (or inbound transfers)
  in the same block, the balance delta is contaminated and cannot
  prove the claim from balances alone — supply clean evidence or
  accept `inconclusive`.
- Approval evidence depends on log/preview availability; absent
  evidence is unknown, not a failure.
- There is deliberately no fetch wrapper yet: historical-balance RPC
  behaviour must be verified before promising one. The pure function
  ships regardless and works on recorded evidence today.
