# GasPass — Dec 15 Clarification Email, Final Draft (UNSENT)

> **SUPERSEDED — Track 1 primary, do not send:** funding landed 2026-12-13 (205 PROS locked, locked then 204.999772581 PROS after the first 2 sponsored transactions); the settled track is Track 1 `Custom willPay Policy Contract`, extended 2026-12-15 to 13 sponsored (2 + 6 M + 5 F), then 2026-12-16 round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3; locked now 204.997850804 PROS wei-exact). Any "Track 2 recommended" wording below is superseded historical text, not the plan. Body kept as historical record.


> ## ⛔ DEACTIVATED 2026-12-13 — DO NOT SEND
>
> This draft is **superseded and must not be sent**. It was written
> before the organizers replied. Facts that contradict it now:
> organizer reply **received 2026-12-12** (cohort_50 active, Track 1
> path given, deadline 19 Dec 23:59 UTC+8); native sponsor
> `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` **deployed** 2026-12-12
> with SponsorRegistry cap 10 gwei, locked balance was zero; address +
> 210–220 PROS funding-request email **already sent** 2026-12-12
> 22:42 Asia/Dhaka on owner approval; organizer funding/activation
> reply pending. This draft's statements that no funding is being
> requested, that the adapter is undeployed/unregistered, and that
> deadline/track are unasked are therefore false today. Kept only as
> a dated record. Any further organizer email needs a fresh draft
> and fresh explicit owner approval.
>

Final draft prepared 2026-12-12 (Sergeant 1). **Status: UNSENT.**
Sending requires the owner's explicit approval; silence is not
approval. Recipient: `code@pharos.xyz`. Decision date: **Tue 15 Dec
2026**. Hard cutoff: **Wed 16 Dec 2026, 21:59 Asia/Dhaka**
(announcement email-request window). Send/not-send analysis:
`EMAIL_DECISION_BRIEF_DEC15.md`. Registration/track pack:
`REGISTRATION_TRACK_OWNER_PACK.md`.

Changes from the brief's earlier draft, and why: the deadline question
now asks for written confirmation of the owner-confirmed binding
deadline (19 Dec 21:59 Asia/Dhaka) rather than presenting it as
unknown; the demo/hosted URLs are included so organizers can see the
entry is complete; and an optional §4 asks how native payer
registration works (clarification only — it requests no funding, no
allowlist, and no BYO wallets). The owner may delete §4 before sending;
deleting it changes nothing else.

Placeholders to fill, and nothing else: (1) team name / registered
email in question 2, (2) sender name, (3) team name if any,
(4) GitHub/Discord/Telegram handles matching registration.

## Final draft (paste-ready after placeholders + owner approval)

```
To: code@pharos.xyz
Subject: Build Gasless on Pharos (cohort_50) — deadline, registration and track clarification

Hello Code Cao and Pharos team,

We are preparing our submission for the Build Gasless on Pharos
Developer Challenge (cohort_50, Atlantic testnet chain 688689).
Our project, GasPass, is reusable gas-sponsorship infrastructure:
ERC-4337 paymaster policy contracts (per-policy caps, quotas,
reservations, self-defending controller) with a TypeScript SDK offering
offline policy simulation, quota explainability and wei-exact receipt
reconciliation, a preflight-guard CLI, and a read-only dashboard.
Public repo: https://github.com/Nsarosh/gaspass
Hosted demo (read-only): https://nsarosh.github.io/gaspass/
Demo video: https://github.com/Nsarosh/gaspass/releases/tag/demo-v15

Our mandatory ChallengeSponsor boundary evidence is complete:
- Boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (receipt status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
- Control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (receipt status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
- Zero-spend checks: exact-edge reserve == remaining quota approves (Decision 0); +1 wei over-edge rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero-quota wallet rejects (Decision 9).

Four short clarifications before we submit:

1. Deadline: we understand the binding final-submission deadline to be
   Saturday 19 Dec 2026, 23:59 UTC+8 (21:59 Asia/Dhaka), while the
   guide shows campaign dates 07/12/26 to 17/12/26. Could you please
   confirm 19 Dec 23:59 UTC+8 is the binding submission deadline? If
   17 Dec applies instead, what is the closing time and timezone?

2. Registration: could you please confirm our cohort_50 registration is
   complete, or let us know if any registration step is still
   outstanding for us? [OWNER: team name / registered email]

3. Track: GasPass is an ERC-4337 paymaster policy system with SDK
   preflight guard/monitor tooling; it is not a live native willPay
   (type 0x53) contract. We also have a deployed native willPay policy
   ledger demonstrating Decision 0/8/9 parity (own-funded, holds no
   funds, pays no gas) and a registration-ready ISponsor.willPay
   adapter in the repo that is not yet registered or funded. Should we
   submit under "Preflight Guard / Monitor (SDK or CLI)" or
   "Custom willPay Policy Contract"?

4. Native payer registration (clarification only): if a team wishes to
   register its own willPay payer contract with SponsorRegistry, what
   is the registration process, what locked-balance water level is
   required, and is allowlisting by the organizers required? We are
   asking how the process works; we are not requesting funding in this
   email.

We are not requesting allowlist, Track 1 funding, or BYO wallets at
this time. Thank you for the challenge and for your guidance.

Best regards,
[OWNER: name]
[OWNER: team name, if any]
[OWNER: GitHub / Discord / Telegram handles, matching registration]
```

## Pre-send checklist (owner)

- [ ] Owner explicit approval to send obtained (silence ≠ approval)
- [ ] The 4 placeholders filled; identity matches registration
- [ ] Optional §4 kept or deleted by owner decision
- [ ] Recipient exactly `code@pharos.xyz`; subject exactly as drafted
- [ ] No secrets, private keys, or seed phrases anywhere in the email
- [ ] Tx hashes re-checked character-for-character against
      `evidence/challenge-sponsor/RESULTS.md`
- [ ] Sent from the registered email address (if registration used one)
- [ ] Sent before 16 Dec 21:59 Asia/Dhaka; sent-mail copy + timestamp
      recorded
- [ ] Reply (if any) recorded in the submission log; plan/track changed
      only on written confirmation
- [ ] If no reply by 16 Dec evening: proceed on the existing plan
      (Track 1 `Custom willPay Policy Contract` primary — the
      earlier Track 2 recommendation is superseded; submit 18 Dec,
      deadline 19 Dec 21:59
      Asia/Dhaka) — do not wait past the plan for a reply
