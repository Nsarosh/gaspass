# GasPass — Form Variant, Track 2 (**SUPERSEDED 2026-12-13 evening — kept as history/fallback, NOT submitted**)

> **Superseded:** organizer funding landed 2026-12-13 (205 PROS locked for
> `GasPassNativeSponsor`, cap 10 gwei, live native boundary+control proof
> executed 2026-12-13, locked then 204.999772581 PROS wei-exact;
> extended 2026-12-15 to 13 sponsored (2 + 6 M + 5 F), then 2026-12-16 round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3),
> locked now 204.997850804 PROS wei-exact, budgets 0/0 fail-closed;
> 8 decline broadcasts landed 2026-12-16, all 8 decisions broadcast). The primary variant is
> now `FORM_TRACK1_FROZEN.md`. This Track 2 text is kept unchanged below
> as the pre-funding historical variant; its "locked balance was zero / funding
> pending" statements describe that earlier state, not current state.


Track: **Preflight Guard / Monitor (SDK or CLI)**. This is the
superseded variant (Track 1 gate met 2026-12-13). Use it only if owner chooses Track 2 despite the Track 1 condition in
`FORM_TRACK1_FROZEN.md` is met before submission. Frozen means: at
fill time, paste these blocks unchanged except owner placeholders
and the submitted-commit line; any other edit unfreezes the variant
and needs a fresh truth check. Full-length source:
`FINAL_FORM_DRAFT.md`. Owner final go + live-form screenshot remain
hard gates. Nothing here has been submitted or emailed.

## Decision rule (both variants)

- **Track 1** only if, before submission, organizer funding has
  landed (native sponsor locked balance > 0, verified on-chain at
  fill time) **or** the organizers direct Track 1 in writing.
- **Track 2 (this file)** in every other case, including funding
  still pending at submission time. Rationale: GasPass's live,
  proven mechanism today is the ERC-4337 paymaster + SDK preflight
  guard/monitor; the native sponsor is deployed and funded/live-proven
  (locked balance 204.997850804 PROS after cumulative proof (21 sponsored txs)), so a willPay-policy label is now accurate; Track 1 is the accurate variant.

## Paste blocks

Project name:

```
GasPass
```

Track:

```
Preflight Guard / Monitor (SDK or CLI)
```

Tagline:

```
Reusable gas sponsorship for Pharos Atlantic: per-policy caps, reservations, a self-defending controller, and wei-exact settlement you can verify offline.
```

Short description:

```
GasPass is reusable gas-sponsorship infrastructure for the Pharos Atlantic
testnet (chain ID 688689), built on the canonical ERC-4337 EntryPoint
v0.7.0. Quota is reserved by declared gasLimit × maxFeePerGas while
settlement charges only gasUsed × fee, so a sponsor needs
validation-time bounds on declared gas and spend,
quota accounting that cannot be raced, and proof afterwards that
settlement happened exactly as claimed. GasPass provides that layer:
policy contracts with per-policy caps, 15-dimension quotas, reservations
and a self-defending controller; a TypeScript SDK (npm gaspass-sdk
v0.1.35) with offline policy simulation, quota explainability, a
preflight-guard CLI (npx gaspass-sdk) that predicts accept/reject with
the exact boundary before any transaction is sent, and wei-exact receipt
reconciliation; and a read-only dashboard whose trust model never
renders unverified state as healthy. Boundary behaviour is proven
on-chain against the challenge ChallengeSponsor (exact-edge approve,
+1-wei reject, gas-cap and zero-quota rejects) and re-presented per-case
in a kata-format evidence pack; ./judge-repro.sh reproduces the core
claims from a fresh clone in one command. Six live UserOps (op1-op6):
op1 failed AA95 (disclosed), op2-op5 I1 wei-exact via direct handleOps,
op6 via a self-hosted bundler with sender spent 0. A native willPay
sponsor is also deployed (0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3,
SponsorRegistry cap 10 gwei) but its locked balance is 204.997850804 PROS after the extended live proof (21 sponsored txs) and organizer
funding received and live native type-0x53 sponsorship proven 2026-12-13 — Track 1 condition is met; this Track 2 variant is superseded unless owner chooses it
in this track. Every claim is reproducible from the public repo.
```

Repository / demo / hosted:

```
https://github.com/Nsarosh/gaspass
Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v13 (2:51, 7,912,987 bytes, English voiceover + captions; current royal blue + white UI, 205 PROS locked, sender delta 0 wei on boundary/control, Judge Verify-All 17 PASS / 0 FAIL / 1 N/A (Op1), +1 gwei tamper flips exactly 3 checks to FAIL; superseded v9 states recording-time counts SDK 856/856, app 1,744/1,744 and predates native funding — history)
Hosted demo (read-only, live Atlantic reads): https://nsarosh.github.io/gaspass/
npm: npm install gaspass-sdk (v0.1.35); preflight CLI: npx gaspass-sdk
Chain: Pharos Atlantic testnet, chain ID 688689
Submitted commit: [OWNER: record exact HEAD at submission time]
```

Key evidence (tx hashes):

```
ChallengeSponsor boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
ChallengeSponsor control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
Zero-spend checks: reserve == remaining quota approves (Decision 0); +1 wei rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero quota rejects (Decision 9)
op4 real target call (unit paymaster, direct handleOps): tx 0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168, I1 wei-exact
op5 real target call (full-stack unit, registered scoped grant, direct handleOps): tx 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1, I1 wei-exact
op6 self-hosted bundler (2026-12-13): bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, block 34,537,038, success=true, sender spent 0; no public Atlantic bundler
Counts: Foundry 1,954/0/0, SDK 1,083/1,083, app 1,911/1,911, detector 404/404, monitor 76/76. Verify: ./judge-repro.sh (Node >= 20.19) from a fresh clone; one-page map docs/EVIDENCE_MAP.md; limits docs/LIMITATIONS.md
```

Limitations (short):

```
Disclosed: native sponsor deployed but funded 205 PROS and live-proven 2026-12-13 (locked now 204.997850804 PROS, cap 10 gwei, budgets 0; boundary status 0 + control status 1, sender delta 0) — live native type-0x53 sponsorship proven 2026-12-13. No
public ERC-4337 bundler for Atlantic (op6 used a self-hosted loopback
shim; no ERC-7562/mempool claim). R-23 closed only on the latched
closure unit, residual on legacy units with streams OFF.
QuotaEngine maximal configuration live only on the quota unit
0x73570EC757E9d7a717E1f5B485874C8146299D2A, advisory-only on legacy
units. PostOpRevertReason live decoding unproven. In-repo audits are
agent/model audits, not an independent external audit; no
production-ready claim. Full list: docs/LIMITATIONS.md.
```

Owner placeholders: team/name, contact email, GitHub profile,
Discord, Telegram, registration status — fill at submission, never
guess. Never fill any field asking for a private key/seed/password.
