# GasPass — Dec 15 Email Decision Brief (UNSENT — do not send without owner approval)

> **SUPERSEDED 2026-12-13 evening:** funding landed 2026-12-13; no Dec 15 clarification email needed on funding (205 PROS locked, live native proof executed, locked then 204.999772581 PROS; extended 2026-12-15 to 13 sponsored (2 + 6 M + 5 F), then 2026-12-16 round-3 to 21 sponsored cumulative (2 + 6 M + 5 F + 8 round-3), locked now 204.997850804 PROS wei-exact, Track 1 primary). Body kept as historical record.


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

Phase 8.5.98 (Sergeant 2), 2026-12-11 — final ready-to-send update of
the Phase 8.5.94 Session 9 brief. **Status: UNSENT.** The draft below
is clarification-only (deadline / registration / track); it requests
no allowlist, no Track 1 funding and no BYO wallets. Recipient if sent:
`code@pharos.xyz`. Cutoff: **Wed 16 Dec 2026 21:59 Dhaka** (announcement).
Decision date: **Tue 15 Dec 2026**. This brief prepares the decision; it
does not send anything. Sending requires the owner's explicit approval.

Existing assessment on file: `evidence/challenge-sponsor/EMAIL_DRAFT.md`
(email not required for mandatory compliance; decide by Dec 15).

## What the email channel is for (per announcement)

Requests by 16 Dec 21:59 Dhaka for: (a) allowlist, (b) Track 1 funding,
(c) bring-your-own (BYO) wallets. It is a *request* channel with a cutoff,
not a stated compliance requirement.

## Send vs not-send analysis

### Arguments for NOT sending (or not requesting anything)

- **Mandatory compliance is already complete without email.**
  ChallengeSponsor Step 2 evidence is executed and independently verified
  (boundary A status 0, control B status 1, zero-spend Decision 8/9 and
  exact-edge checks). No email is needed to make that evidence valid.
- **BYO is unnecessary:** cohort_50 A/B/C accounts were issued and used;
  quotas A 0.02 / B 0.01 / C 0 PROS are already exercised.
- **Allowlist is optional:** only relevant to an optional
  TargetedSponsor app demo; GasPass does not need it for its evidence.
- **Track 1 funding need is unverified:** only relevant if the live
  sponsor locked balance is below the registry water level (~200 PROS at
  10 gwei cap, per the on-file assessment). Requesting funding without a
  verified need risks looking unprepared and creates obligations.
- Every email creates a record; a vague or wrong request is worse than
  silence when nothing is required.

### Arguments for sending a short clarification email

- **Two facts only the organisers can settle, both outcome-critical:**
  (1) binding deadline — guide campaign ends 17 Dec, announcement says
  final submission 19 Dec 23:59 UTC+8; guessing wrong on the early side
  costs polish time, guessing wrong on the late side risks
  disqualification. (2) Track fit — GasPass is ERC-4337, not native
  `willPay` (type 0x53); submitting under a mislabelled track could be
  scored against the wrong rubric.
- **Registration status is unconfirmed in-repo.** A one-line confirmation
  request removes the risk of an unregistered submission.
- The cutoff (16 Dec 21:59 Dhaka) means clarification must be asked by
  then to be inside the organisers' stated window; after that, answers
  may not come before the deadline.
- A clarification email requests nothing scarce (no funding, no
  allowlist), so it carries none of the downsides above; it also signals
  an active, evidence-complete team.

## Recommendation

**Send the clarification-only email below on Tue 15 Dec** (owner approval
required), **unless** the owner has already confirmed deadline +
registration + track with Code Cao through another channel — in which
case send nothing. **Do not** request allowlist, Track 1 funding, or BYO
in this email; add such a request only if a verified need appears before
the cutoff, as a separate owner-approved decision.

If no reply arrives by 16 Dec evening: proceed on the conservative plan
(ready 15 Dec, submit 18 Dec, binding deadline 19 Dec 21:59
Dhaka, recommended Track 2) — the email must not become a reason
to wait past 18 Dec. If the owner is
unreachable on Dec 15, do not send on assumption: the send decision is
the owner's; missing the clarification window only means proceeding on
the conservative plan, which is already the fallback.

## Final draft (ready to send after owner fills the 4 placeholders + approves)

Placeholders to fill, and nothing else: (1) team name / registered
email in question 2, (2) sender name, (3) team name (if any),
(4) GitHub/Discord/Telegram handles matching registration. Everything else — recipient,
subject, hashes, wording — is final as written.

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
reconciliation, plus a read-only dashboard. Public repo:
https://github.com/Nsarosh/gaspass

Our mandatory ChallengeSponsor boundary evidence is complete:
- Boundary A run(0): tx 0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d (receipt status 0, quota 0.02 -> 0.01985 PROS, sender delta 0)
- Control B run(1): tx 0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61 (receipt status 1, quota 0.01 -> 0.00985 PROS, sender delta 0)
- Zero-spend checks: exact-edge reserve == remaining quota approves (Decision 0); +1 wei over-edge rejects (Decision 9); gasLimit 300,001 rejects (Decision 8); zero-quota wallet rejects (Decision 9).

Three short clarifications before we submit:

1. Deadline: the guide shows campaign dates 07/12/26 to 17/12/26, while
   the announcement states final submission on Saturday 19 Dec 2026,
   23:59 UTC+8. Which is the binding submission deadline? If 17 Dec,
   what is the closing time and timezone?

2. Registration: could you please confirm our cohort_50 registration is
   complete, or let us know if any registration step is still
   outstanding for us? [OWNER: team name / registered email]

3. Track: GasPass is an ERC-4337 paymaster policy system with SDK
   preflight guard/monitor tooling; it is not a native willPay
   (type 0x53) contract. Should we submit under "Preflight Guard /
   Monitor (SDK or CLI)" or "Custom willPay Policy Contract"?

We are not requesting allowlist, Track 1 funding, or BYO wallets at this
time. Thank you for the challenge and for your guidance.

Best regards,
[OWNER: name]
[OWNER: team name, if any]
[OWNER: GitHub / Discord / Telegram handles, matching registration]
```

## Pre-send checklist (owner)

- [ ] Owner explicit approval to send obtained (silence ≠ approval)
- [ ] The 4 placeholders filled; identity matches registration (if registered)
- [ ] Recipient exactly `code@pharos.xyz`; subject exactly as drafted
- [ ] No secrets, no private keys, no seed phrases anywhere in the email
- [ ] Tx hashes re-checked character-for-character against
      `evidence/challenge-sponsor/RESULTS.md`
- [ ] Sent from the registered email address (if registration used one)
- [ ] Sent before 16 Dec 21:59 Dhaka; sent-mail copy + timestamp recorded
- [ ] Reply (if any) recorded in the submission log; plan updated only on
      written confirmation
