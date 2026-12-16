# GasPass preflight-guard CLI

A small guard a dApp or sponsor can run **before** asking for
sponsorship: given a declared gas limit, a max fee, and the remaining
quota, would this call be accepted — and if not, exactly which
boundary rejects it and what fixes it?

> **Preflight only — no transaction sent.** No network, no wallet, no
> signing, no secrets, no quota consumed, no chain state read. The
> snapshot is exactly what you pass on the command line (source
> `manual`). The target/selector allowlist is a **real check, never
> an assumed pass**: `--allow-target` / `--allow-selector`
> (repeatable) supply the allowlist and replace the recorded-evidence
> default (ReferenceApp + `run(uint256)`), which is labelled
> `recorded-evidence-default` in every output — so changing
> `--target`/`--selector` without allowlisting the new value rejects.
> Wallet authorization defaults only for the recorded evidence
> wallet; any other wallet is `unknown` (limited) until
> `--authorized`/`--unauthorized` is given. The sponsor is modelled
> not paused unless `--paused` is given. It predicts sponsor approval against
> those supplied values — it does not prove they are current. Model a
> stale snapshot with `--snapshot-age-seconds`: past 60 s an otherwise
> accepting verdict is downgraded to `limited`, never silently passed.

> **Published:** the allowlist / `--tx-data` / proof-bundle surface
> described here ships in npm `gaspass-sdk` v0.1.35 (SDK suite
> published suite 1,030/1,030; repo suite 1,083/1,083, +53 repo-only; previous v0.1.31 suite was 866).

Source: `sdk/examples/preflight-cli.ts`, wrapping `simulatePolicy`
(`sdk/SIMULATION.md`) and `explainSimulation` /
`formatQuotaExplanation` (`sdk/EXPLAINABILITY.md`). Defaults mirror
the recorded ChallengeSponsor evidence snapshot
(`evidence/challenge-sponsor/`, block 34,405,378):
`maxGasLimitPerTx` 300,000, ReferenceApp target, `run(uint256)`
selector `0xa444f5e9`. Decision codes are the recorded
`checkPayment` parity values: **0 Approved, 8 GasLimitTooHigh,
9 InsufficientBudget** — no other code is ever invented; when another
boundary decides (paused, stale), the Decision is reported as `n/a`.

## Usage

```bash
npm --prefix sdk install   # once; may need network
npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
npm --prefix sdk run preflight -- --help
```

Repo-only, not yet in the published v0.1.35 bin (next publish):
`gaspass-sdk --version` prints the package version, `gaspass-sdk
help` / `help doctor` / `help audit` print the matching help, and a
typo'd flag suggests the closest known flag (`--gas-lmit` -> "did
you mean --gas-limit?"). In a fresh clone, running the bin before
the one-time install/build prints those commands instead of a raw
module-not-found stack trace.

| Flag | Meaning |
|---|---|
| `--gas-limit <gas>` | Declared gas limit, integer > 0 (required). Pharos charges by declared `gas_limit`, so the reserve is `gasLimit × maxFeePerGas`. |
| `--fee-gwei <gwei>` | Max fee per gas in gwei, up to 9 decimals — `200.000000001` is exact to 1 wei. |
| `--max-fee-per-gas-wei <wei>` | Same, in wei (give exactly one fee flag). |
| `--quota-pros <PROS>` | Remaining quota in PROS, up to 18 decimals. |
| `--quota-wei <wei>` | Same, in wei (give exactly one quota flag). |
| `--max-gas-limit <gas>` | Per-tx gas cap (default 300000). |
| `--wallet` / `--target` / `--selector` | Snapshot values (recorded-evidence defaults). Target/selector are checked against the allowlist, never assumed allowlisted. |
| `--tx-data <0x-calldata>` | Real calldata; selector = first 4 bytes. Must agree with `--selector` when both given; short/odd/oversized (>32 KiB) data is a usage error. |
| `--allow-target <addr>` / `--allow-selector <0x…>` | Allowlist entries, repeatable. When given, they **replace** the recorded-evidence default list. |
| `--authorized` / `--unauthorized` | Wallet authorization (default: evidence wallet authorized, others unknown → `limited`). |
| `--proof-bundle` | Print only the hash-sealed proof bundle JSON (below). |
| `--paused` | Model a paused sponsor. |
| `--snapshot-age-seconds <n>` | Age of the supplied snapshot; > 60 → `limited`. |
| `--json` | Machine-readable output; bigints as strings, `transactionSent: false`. |

All parsing is exact integer arithmetic — no floats, no rounding.
Value flags accept both `--flag value` and `--flag=value`.
Thousands separators must be correctly grouped (`150,000`,
`1_000_000`); a comma is never a decimal point — `--quota-pros 0,02`
is a usage error, not 2 PROS (write `0.02`). Malformed input
(negative, fractional gas, too many decimals, misplaced separators,
conflicting flags, bad address) is a usage error, never an accept.

**Exit codes:** `0` accept, `2` reject, `3` limited, `1` usage
error. A reject/limited exit code is the guard doing its job, so a
shell pipeline can gate on it directly.

## Evidence-parity examples (real captured output)

These are the recorded Session 2 `checkPayment` cases. Verdict,
Decision, reserve, and quota-after below are the CLI's actual output
(the `Provenance: capturedAt=…` line varies per run); they are pinned
by `sdk/test/preflight-cli.test.ts` and re-verified by
`./judge-repro.sh` step 5.

| Case | Command (after `npm --prefix sdk run preflight --`) | Verdict | Quota after | Exit |
|---|---|---|---|---|
| A | `--gas-limit 150000 --fee-gwei 1 --quota-pros 0.02` | accept, Decision 0 (Approved) | 19850000000000000 wei (0.01985 PROS) | 0 |
| B | `--gas-limit 150000 --fee-gwei 1 --quota-pros 0.01` | accept, Decision 0 (Approved) | 9850000000000000 wei (0.00985 PROS) | 0 |
| C | `--gas-limit 150000 --fee-gwei 1 --quota-pros 0` | reject, Decision 9 (InsufficientBudget), shortfall 150000000000000 wei | -150000000000000 wei | 2 |
| Exact edge | `--gas-limit 100000 --fee-gwei 200 --quota-pros 0.02` | accept, Decision 0, exact quota edge | 0 wei | 0 |
| Over edge | `--gas-limit 100000 --max-fee-per-gas-wei 200000000001 --quota-pros 0.02` | reject, Decision 9, shortfall 100000 wei | -100000 wei | 2 |
| Gas cap | `--gas-limit 300001 --fee-gwei 1 --quota-pros 0.02` | reject, Decision 8 (GasLimitTooHigh) | 19699999000000000 wei (0.019699999 PROS) | 2 |
| Stale | A + `--snapshot-age-seconds 3600` | limited, Decision n/a | 19850000000000000 wei (0.01985 PROS) | 3 |

Full human output for case A:

```text
GasPass preflight guard — PREFLIGHT ONLY, no transaction sent.
Input: gasLimit=150000 maxFeePerGas=1000000000 wei quota=20000000000000000 wei (0.02 PROS) maxGasLimit=300000 snapshotAge=0s
Reserve: 150000000000000 wei (0.00015 PROS) = gasLimit x maxFeePerGas (Pharos charges by declared gas_limit)
Verdict: accept  Decision 0 (Approved)
Quota after: 19850000000000000 wei (0.01985 PROS)
Allowlist (recorded-evidence-default): targets=[0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983] selectors=[0xa444f5e9] call target=0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 selector=0xa444f5e9 (recorded-evidence-default)
Proof bundle: sha256:7b4be35ebb9f0a696adef324ce4343a96a639c75f154f5315f4821cb14caed12 (unsigned hash, not a signature; --proof-bundle for the JSON)

Simulation: would be accepted — no transaction sent
Outcome: accepted (confidence: derived)
Simulation — no transaction sent. ACCEPT: reserve 150000000000000 wei fits every evaluated boundary, leaving 19850000000000000 wei of quota.
Reserve: 150000000000000 wei = gasLimit 150000 gas x maxFeePerGas 1000000000 wei/gas
Quota: before 20000000000000000 wei, after 19850000000000000 wei
- [PASS] sponsor not paused: current unknown, limit unknown, remaining unknown — Sponsor is not paused.
- [PASS] wallet authorized: current unknown, limit unknown, remaining unknown — Wallet holds a grant/authorization.
- [PASS] target allowlisted: current unknown, limit unknown, remaining unknown — Target 0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983 is allowlisted.
- [PASS] selector allowlisted: current unknown, limit unknown, remaining unknown — Selector 0xa444f5e9 is allowlisted.
- [PASS] gasLimit <= maxGasLimitPerTx: current 150000 gas, limit 300000 gas, remaining 150000 gas — gasLimit 150000 is within the per-tx bound 300000.
- [PASS] remaining quota: current 150000000000000 wei, limit 20000000000000000 wei, remaining 19850000000000000 wei — Reserve 150000000000000 wei fits the remaining quota (20000000000000000 wei), leaving 19850000000000000 wei.
- [PASS] call value (not part of the gas reserve): current 0 wei, limit unknown, remaining unknown — Call value 0 wei is not sponsored gas and is excluded from the reserve; no value cap was supplied to check it against.
Raw: decision=0 (Approved)
Provenance: source=manual, capturedAt=<unix seconds at run time>, block=unknown, age=0 s, stale=false

Preflight only — no transaction sent, no quota consumed, no chain state read.
```

Over-edge remediation (exact numbers, from the same run):

```text
Verdict: reject  Decision 9 (InsufficientBudget)
Quota after: -100000 wei (-0.0000000000001 PROS)  shortfall=100000 wei
Remediation: Lower gasLimit to at most 99999 at this fee, or maxFeePerGas to at most 200000000000 wei at this gasLimit, or ask the sponsor for more quota.
```

Zero-quota remediation:

```text
Remediation: Ask the sponsor for quota first: at least 150000000000000 wei (0.00015 PROS) for this call — no positive gasLimit fits a zero quota.
```

## JSON mode

```bash
npm --prefix sdk run preflight -- --gas-limit 100000 \
  --max-fee-per-gas-wei 200000000001 --quota-pros 0.02 --json
# exit code 2
```

Excerpt of the real output (full output also carries per-check
boundaries and provenance):

```json
{
  "tool": "gaspass-preflight",
  "preflightOnly": true,
  "transactionSent": false,
  "verdict": "reject",
  "decisionCode": 9,
  "decisionName": "InsufficientBudget",
  "exitCode": 2,
  "reserveWei": "20000000000100000",
  "quotaAfterWei": "-100000",
  "shortfallWei": "100000",
  "atQuotaBoundary": false,
  "maxAffordableGasLimit": "99999",
  "maxAffordableFeePerGasWei": "200000000000"
}
```

`--json` also embeds the proof bundle (next section) and the
effective allowlist with its provenance (`allowlistSource`).

## Hash proof bundle

```bash
npm --prefix sdk run preflight -- --gas-limit 150000 --fee-gwei 1 \
  --quota-pros 0.02 \
  --tx-data 0xa444f5e90000000000000000000000000000000000000000000000000000000000000000 \
  --proof-bundle
# exit code 0
```

The bundle is a self-contained JSON record of one preflight decision:
the exact inputs (including calldata byte length + SHA-256 and the
effective allowlist with provenance), `verdict`, `decisionCode`,
`maxReserveWei` under the **exact model**
(`maxReserveWei = gasLimit × maxFeePerGasWei`, `bufferApplied: false`
— there is deliberately no buffered-gas figure),
`boundaryMarginWei` (`quotaWei − maxReserveWei`, signed),
`gasLimitMargin`, per-check statuses, and `bundleHash`: SHA-256 over
the canonical JSON of every other field, recomputable by anyone
(`verifyProofBundle` in the CLI source). It is a **hash, not a
signature** (`signed: false`, `signature: null`): it proves the
bundle was not altered after generation, and proves neither
authorship nor on-chain state. A bundle whose inputs you did not
supply or verify proves nothing about the chain.

## Limits

- The CLI evaluates the snapshot **you** supply. For a live decision,
  read quota/caps/paused from chain state you trust (SDK inspector,
  `sdk/README.md`) and pass those values in; a stale or invented
  snapshot yields a verdict about that snapshot, not about the chain.
- It predicts sponsor approval at the snapshot, not target execution
  success, bundler acceptance, or inclusion. After a real submission,
  verify with `reconcileReceipt` (`sdk/RECONCILE.md`) instead of
  trusting a success claim.
- GasPass-policy-only boundaries (daily/window caps, sponsor budget,
  expiry) are available through `simulatePolicy` directly
  (`sdk/SIMULATION.md`); this demo CLI covers the recorded
  ChallengeSponsor gas/quota boundaries plus allowlist, authorization,
  paused and stale.
- The recorded-evidence default allowlist describes the recorded
  ChallengeSponsor snapshot, not your sponsor: pass
  `--allow-target`/`--allow-selector` with your real lists (the output
  labels which source was used, so a default-list verdict can never
  masquerade as a caller-supplied one).

## Doctor subcommand (native rail, live reads)

The same bin carries `gaspass-sdk doctor` for the native type-0x53
rail. Unlike preflight (offline, supplied snapshot), doctor reads live
chain state — read-only (`eth_chainId`/`eth_getCode`/`eth_call` view
calls only; no signing, no transaction, no quota consumed) — and
answers "will this native sponsored call work, and if not, which exact
knob is wrong?": chain, sponsor code, locked balance, registry cap,
vault exit state, frozen, sender budget, target allowlist, and the
sponsor's `checkPayment` preview. A failed/missing read is `unknown`,
never a pass. Exit codes mirror preflight: 0 ready, 2 blocked
(named check + fix), 3 unknown, 1 usage error; `--json` for CI
gating. Full guide, programmatic API
(`diagnoseNativeSponsorship` / `fetchNativeDoctorReads` /
`verifyNativeSponsoredTx`) and stated limits: `sdk/NATIVE_DOCTOR.md`.
Shipped in npm `gaspass-sdk` v0.1.35, like the flags above.

## Audit subcommand (sponsor-level, address alone)

The same bin carries `gaspass-sdk audit --sponsor <0x-address>`:
a one-command, read-only sponsor-level audit from the sponsor
address alone — no sender, target, gas limit or fee. Doctor
(above) answers for one intended call; audit answers whether the
sponsor itself looks funded, capped and unhalted.

```bash
npx gaspass-sdk audit --sponsor 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3
npx gaspass-sdk audit --sponsor 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 --json
# READ-ONLY: eth_chainId/eth_getCode/eth_call only, every state
# read pinned to one fetched block. No signing, no transaction,
# no quota consumed, no config changed.
```

Checks, each `pass` / `warn` / `fail` / `unknown` with a fix when
it does not pass: chain (688689), sponsor code present, locked
balance, registry cap, vault exit state, frozen, paused, and
target-allowlist enabled. The report also states the locked
balance and registry cap in wei and PROS/gwei, the pending-exit
amount, owner, SponsorRegistry address and per-tx reserve cap
when those reads succeed. A failed, malformed or timed-out read
(`--timeout-ms`, default 30 s total) is `unknown`, never a pass;
if the block number itself cannot be read, state reads are
skipped rather than assembled unpinned.

Two warnings are deliberate and never silent passes:

- **Water level unknown.** The SponsorRegistry interface exposes
  no water-level view, so without a caller-supplied level the
  locked-balance check is `warn` with a structured warning: a
  positive lock alone does not prove it stays above the registry
  water level for its cap. No figure is hardcoded. Supply
  `--water-level-wei` / `--water-level-pros` (at most one) when
  you know the level: then the check passes only when the lock
  stays strictly above it and fails by name otherwise (equality
  included).
- **Paused unknown on the native sponsor.** The native sponsor
  halts via `frozen` and exposes no `paused()` view, so an
  unreadable `paused()` is reported as UNKNOWN (`paused: null`
  in JSON) with a warning, never assumed `false`. A sponsor that
  does expose `paused()` fails by name when it reads `true`.

Verdict and exit codes mirror doctor: `healthy` /
`healthy-with-warnings` exit 0 (a `warn` alone neither blocks
nor unknowns, but stays visible in the checks, the `warnings`
array and the human report), `blocked` exit 2 (named check +
fix), `unknown` exit 3, usage error exit 1. `--json` emits the
report with bigints as strings for CI gating. `--rpc-url`
overrides the Atlantic public RPC; only its host is ever
recorded in output.

Limits, stated plainly: sponsor-level only — no sender budget,
target or `checkPayment` preview is audited (use doctor for one
intended call); a healthy verdict is a point-in-time read at the
reported block, not a reservation, and final approval is the
protocol `willPay` at inclusion. Shipped in npm `gaspass-sdk`
v0.1.35, like the doctor subcommand above. From a clone:
`npm --prefix sdk run build`, then
`node sdk/bin/preflight.js audit --sponsor <0x-address>`.
