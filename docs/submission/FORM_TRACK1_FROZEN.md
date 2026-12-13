# GasPass — Form Variant, Track 1 (FROZEN 2026-12-13, gate MET, NOT submitted)

Track: **Custom willPay Policy Contract**. Conditional variant —
see the gate below. Frozen means: at fill time, paste these blocks
unchanged except owner placeholders, the submitted-commit line, and
the single locked-balance fact line, which must be verified
on-chain at fill time. Any other edit unfreezes the variant and
needs a fresh truth check. Full-length source:
`FINAL_FORM_DRAFT.md`. Owner final go + live-form screenshot remain
hard gates. Nothing here has been submitted or emailed.

## Gate — when this variant may be used

Use Track 1 **only if** at least one holds before submission:

1. Organizer funding has landed: native sponsor
   `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` locked balance > 0,
   verified on-chain at fill time (record block + balance in the
   runbook log); or
2. The organizers direct Track 1 in writing (record the message).

Otherwise use `FORM_TRACK2_FROZEN.md`. As of the freeze date
(2026-12-13): sponsor deployed 2026-12-12, SponsorRegistry cap
10 gwei, source verified, **locked balance 204.999772581 PROS after proof, organizer funding
received 2026-12-13 (205 PROS lock tx `0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`, block 34,574,573; boundary status 0 tx `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`; control status 1 tx `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`; sender delta 0; budgets 0)**. Track 1 gate condition 1 is MET (re-verify locked balance at fill time).

## Paste blocks

Project name:

```
GasPass
```

Track:

```
Custom willPay Policy Contract
```

Tagline:

```
Reusable gas sponsorship for Pharos Atlantic: per-policy caps, reservations, a self-defending controller, and wei-exact settlement you can verify offline.
```

Short description:

```
GasPass is gas-sponsorship policy infrastructure for the Pharos Atlantic
testnet (chain ID 688689). For the native sponsored-transaction path it
provides GasPassNativeSponsor
(0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3), an ISponsor.willPay
(PaymentContext) policy contract with per-sender caps, target/selector
allowlist (deny by default), replay protection, freeze, and
reserve-kept-on-revert settlement matching the observed native
semantics, deployed 2026-12-12 with SponsorRegistry cap 10 gwei and
source verified. [FILL-TIME FACT — verify on-chain and keep exactly
one: "Locked balance at submission: <amount> PROS at block <height>,
organizer-funded." OR "locked balance is 204.999772581 PROS after the live proof and organizer funding is
pending; live native sponsorship is proven 2026-12-13." The second sentence
means this Track 1 variant should not be used — see the gate in the
repo draft.] Policy behaviour is proven against the challenge
ChallengeSponsor boundaries (exact-edge approve Decision 0, +1-wei
reject Decision 9, gasLimit 300,001 reject Decision 8, zero-quota
reject Decision 9; kata-format evidence pack in repo) and by a deployed
parity policy ledger (0x044636D5c9C8c1d8061FACBBa4722183f3242DfA).
The same policy engine also runs as an ERC-4337 paymaster system
(EntryPoint v0.7.0) with per-policy caps, 15-dimension quotas,
reservations and a self-defending controller: six live UserOps
(op1-op6), I1 wei-exact settlement on the successes, op6 via a
self-hosted bundler with sender spent 0. A TypeScript SDK (npm
gaspass-sdk v0.1.30) provides offline policy simulation, quota
explainability, a preflight-guard CLI (npx gaspass-sdk) and wei-exact
receipt reconciliation; ./judge-repro.sh reproduces the core claims
from a fresh clone in one command.
```

Repository / demo / hosted:

```
https://github.com/Nsarosh/gaspass
Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v9 (2:57, voiceover + captioned; states recording-time counts (SDK 856/856, app 1,744/1,744; current SDK 866/866, app 1,761/1,761), op6 + quota unit)
Hosted demo (read-only, live Atlantic reads): https://nsarosh.github.io/gaspass/
npm: npm install gaspass-sdk (v0.1.30); preflight CLI: npx gaspass-sdk
Chain: Pharos Atlantic testnet, chain ID 688689
Native sponsor: 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 (cap 10 gwei; locked balance verified at fill time — see gate)
Submitted commit: [OWNER: record exact HEAD at submission time]
```

Key evidence (tx hashes):

```
ChallengeSponsor boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
ChallengeSponsor control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
Zero-spend checks: reserve == remaining quota approves (Decision 0); +1 wei rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero quota rejects (Decision 9)
op4/op5 real target calls, I1 wei-exact: tx 0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168 / 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1
op6 self-hosted bundler (2026-12-13): bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, sender spent 0; no public Atlantic bundler
Counts: Foundry 1,954/0/0, SDK 866/866, app 1,761/1,761, detector 420/420, intelligence 59/59, monitor 72/72. Verify: ./judge-repro.sh (Node >= 20.19); one-page map docs/EVIDENCE_MAP.md; limits docs/LIMITATIONS.md
```

Limitations (short):

```
Disclosed: willPay ABI provenance is repo research plus the evidenced
PaymentContext tuple, not a primary Pharos source in the repo
(docs/NATIVE_WILLPAY_ADAPTER.md). No public ERC-4337 bundler for
Atlantic. R-23 closed only on the latched closure unit, residual on
legacy units with streams OFF. QuotaEngine maximal configuration
live only on the quota unit
0x73570EC757E9d7a717E1f5B485874C8146299D2A, advisory-only on legacy
units. In-repo audits are agent/model audits, not an independent
external audit; no production-ready claim. Full list:
docs/LIMITATIONS.md.
```

Owner placeholders: team/name, contact email, GitHub profile,
Discord, Telegram, registration status — fill at submission, never
guess. Never fill any field asking for a private key/seed/password.
