# GasPass native type-`0x53` example (slim)

The smallest self-contained slice of GasPass's Pharos native sponsored
path: the sponsor contract, the `run(0)` vs `run(1)` boundary test, a
deploy script, and a 20-line SDK quickstart. No submodules, no `lib/`,
no network needed for the tests.

## Layout

| File | What it is |
|---|---|
| `src/GasPassNativeSponsor.sol` | The native sponsor, copied verbatim from `contracts/native/` in the repo root (a drift-guard test in `sdk/test/examples-0x53.test.ts` fails if the copies diverge). Deployed on Pharos Atlantic at `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3`; 205 PROS were locked for it in SponsorRegistry on 2026-12-13 (lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`), after the 2026-12-13 boundary/control proof the recorded locked balance was 204.999772581 PROS, and after the 2026-12-15 M/F extensions (13 sponsored cumulative: 2 + 6 M + 5 F, sender delta 0 wei on all 13, cumulative fees 0.001333252 PROS, 6 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1; 4/7 preview-only)) it was 204.998666748 PROS wei-exact, budgets 0/0 fail-closed (204.999166489 PROS was the historical M end state). Present-day balance is UNKNOWN without a fresh RPC read — this folder claims no live state. |
| `src/ISponsor.sol` | The `willPay` / `checkPayment` interface, also verbatim from `contracts/native/`. |
| `src/ReferenceApp.sol` | A local stand-in reproducing only the observed behaviour of the organizer's ReferenceApp (`run(0)` reverts, `run(1)` succeeds). It is **not** the organizer's source, which is not in this repo. |
| `test/Boundary.t.sol` | Foundry boundary tests (below). No forge-std needed. |
| `script/DeployExample.s.sol` | Slim deploy + configure script, chain-gated to Atlantic (688689) or local anvil (31337). |
| `quickstart.ts` | 20-line SDK preflight: would this call be approved, exactly? Offline, sends nothing. |

## Run the boundary tests

```bash
cd examples/pharos-gaspass-0x53
forge test -vv
```

Six tests — counted separately from, and **not included in**, the repo-root Foundry headline of 1,954 — mirroring the live proof shape (`docs/BOUNDARY_PROOF.md`
section 3 in the repo root): exact-edge budget 150,000 gas × 1 gwei =
0.00015 PROS, target allowlist on.

- `run(0)` — approved (Decision 0), target reverts, **reserve kept**
  (budget back to 0).
- `run(1)` — approved and executes, same reserve consumed.
- Fee +1 wei — reserve exceeds the budget by exactly 150,000 wei →
  Decision 9, nothing consumed.
- `gasLimit` 300,001 → Decision 8 (gas bound precedes budget).
- Unlisted target → Decision 2 (deny-by-default; no assumed pass).
- Replayed `(sender, nonce)` → Decision 7.

Locally the protocol step is emulated in order — `willPay` called as
the sender (the confirmed node-calls-as-sender model), then the target
call. These tests prove local contract behaviour only; the live-chain
proof is the recorded evidence linked from `docs/BOUNDARY_PROOF.md`.

## SDK quickstart (20 lines)

```bash
npm --prefix sdk ci          # once, from the repo root
npm --prefix sdk exec -- tsx ../examples/pharos-gaspass-0x53/quickstart.ts
# accept 0 150000000000000
```

`simulatePolicy` evaluates the exact reserve
(`gasLimit × maxFeePerGas`, no buffer) against the snapshot you
supply — including an explicit target/selector allowlist. It sends no
transaction and reads no chain state; a snapshot you invent yields a
verdict about that snapshot. Installed from npm, the import is
`from 'gaspass-sdk'` (see the comment in `quickstart.ts`).

## Doctor + verify (native rail, repo SDK)

Before sending, diagnose the live setup read-only; after, re-verify
that the sender paid exactly 0 wei. Both ship in npm
`gaspass-sdk` v0.1.32 (`sdk/NATIVE_DOCTOR.md`):

```bash
node sdk/bin/preflight.js doctor --sender 0xYourWallet \
  --gas-limit 150000 --fee-gwei 1
# exit 0 ready / 2 blocked (named check + fix) / 3 unknown / 1 usage
# READ-ONLY: no signing, no transaction, no quota consumed.
```

`verifyNativeSponsoredTx` (SDK export) checks supplied tx evidence
offline: type `0x53`, sponsor match, value-adjusted sender delta
exactly 0 wei, exact reserve arithmetic, approval evidence — a
status-0 `run(0)` boundary tx verifies; missing evidence is
`inconclusive`, never `verified`.

## Deploy (dry-run first)

```bash
cd examples/pharos-gaspass-0x53
EXAMPLE_OWNER=0xYourBroadcastingAccount forge script \
  script/DeployExample.s.sol --rpc-url https://atlantic.dplabs-internal.com
```

Without `--broadcast` this only simulates. `EXAMPLE_OWNER` must be the
broadcasting account (configuration is `onlyOwner`); signing uses
Foundry's standard `--account`/`--sender` flow — never put a key in
this folder. The script deploys and configures (allowlist on, app
allowlisted, exact-edge example budget granted) and read-back-verifies
every field. It does **not** fund or lock anything in a
SponsorRegistry, register with any organizer, or send a sponsored
transaction: deployment alone is not live sponsorship. For the
production-shaped script see `scripts/DeployNativeSponsor.s.sol` in
the repo root.

## What this example does not prove

- Present-day locked balance or sponsor liveness (UNKNOWN without a
  fresh RPC read; recorded baseline above is dated 2026-12-13).
- Behaviour at other gas prices, targets, or budgets.
- Production readiness: single-operator owner key, no external audit
  (`docs/LIMITATIONS.md` in the repo root).
