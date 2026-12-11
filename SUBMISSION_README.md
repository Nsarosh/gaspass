# GasPass — Submission Summary

**Status: preparation complete, pending submission route + final owner go.**
The competition link, deadline, eligibility, and submission route are
**UNVERIFIED** (no route has been confirmed; the only known path is asking
the Pharos DevRel contact directly). Nothing in this document invents a
link or a deadline. Submission itself requires the owner's final explicit
go-ahead (with screenshot) once the route is known. No submission,
deployment, or spend was performed in preparing this summary.

Every claim below is sourced to the deliverables and records indexed in
`EVIDENCE_PACK_INDEX.md`. Where a figure is historical (superseded by a
later measurement), it is labelled as such.

## What GasPass is

GasPass is reusable gas-sponsorship infrastructure for the Pharos Atlantic
testnet (chain ID **688689**), built on the canonical ERC-4337 EntryPoint
v0.7.0 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. A sponsor funds a
paymaster policy; user operations are sponsored under per-policy caps,
reservations, and a self-defending controller, with exact postOp
accounting (the I1 identity below). Two topologies are live: a singleton
paymaster and a per-policy unit paymaster (the B-1:1 topology, in which a
compromised sponsor is bounded to its own policy's deposit).

## Live Atlantic deployment (verified)

Singleton deployment, from the filled deployment record
(`~/workspace/pharos-gaspass/deployments/atlantic-testnet.json`,
`verified: true`, commit `91998ce`; the worktree copy of that file is
still the unfilled template and is **not** the record):

| Contract | Address |
|---|---|
| Library (GasPassPaymasterLib) | `0xDBd83852F3f4D5BD674655B4f93d8A638bB014f0` |
| Registry | `0x3E83d1c9dfa0D13433f8E35517FE52beD92cE78e` |
| Defender (SelfDefendingController) | `0x11B6d8C46F3EA863Bd29415F96F19D58D59fC68b` |
| NFT (GasPassNFT) | `0xe87176463CE09285a129d05a7eaccA053B15d739` |
| Paymaster (singleton) | `0x1CD0503bacfa3De01239C38987308c718A67e50E` |
| Reservation | `0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493` |
| Policy ID | `0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3` |

- EntryPoint deposit **5 ether**; stake **1 ether / 86,400 s**; fee ceiling
  **5 gwei**; `isLive() = true`; **streams disabled**
  (`streamsEnabled: false`, no stream controller deployed).

Per-policy unit deployment (Phase 8.5.74):

| Contract | Address |
|---|---|
| Paymaster (unit) | `0x0430bd041cFdc7b151b306644afcC7a9AF0af5Fc` |
| Defender | `0x083fc6dc720bc3Db8912815619433Bbc27DefAA7` |
| Reservation | `0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92` |
| Policy ID | `0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e` |

- EntryPoint deposit **2 ether**; `isLive() = true`; policy **ACTIVE**;
  fee ceiling **5 gwei**.

Deployment verification: **VerifyDeployment 24 passed / 0 failed /
0 warnings**; bytecode provenance checks **B2 P3 PASS, P4 9/9 MATCH**
(`DASHBOARD_GUIDE.md`, `app/src/data/proofEvidence.ts`).

Live paymaster size is **23,520 B** (1,056 B under the EIP-170 limit),
measured by `eth_getCode` on both paymasters and matching the local build
artifact (`TEST_EVIDENCE.md` §3–§4). The 24,562 B / 14 B-margin figure in
older phase records was stale and is retired.

## Live proof (the only three live UserOps)

Source: `app/src/data/liveEvidence.ts` (Phase 8.5.76 dossier artifacts).

- **op1 (singleton) — FAILED** on-chain: bundle tx reverted
  `FailedOp(0, "AA95 out of gas")` at block 34,355,831. Forge had
  estimated 650,378 gas while the op declared 1,170,000 gas total;
  diagnosis proven by `eth_call` replay (650,378 → AA95; 1,500,000 →
  clean). The fix — `forge -g 250` — is recorded in the deployment
  runbook (`docs/ATLANTIC_DEPLOYMENT_RUNBOOK.md`).
- **op2 (unit) — SUCCESS**: `handleOps` tx
  `0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084`,
  block **34,356,572**, actual gas cost **677,057 gwei**, `success = true`.
- **op3 (singleton) — SUCCESS**: `handleOps` tx
  `0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195`,
  block **34,356,647**, actual gas cost **644,597 gwei**, `success = true`.

**I1 identity (realised + unspent reserve = settled cost), exact:**

- op2: 677,057 + 241,184 = **918,241 gwei**
- op3: 644,597 + 256,574 = **901,171 gwei**

Deposit residues of **+2,517 gwei** (unit) and **+807 gwei** (singleton)
relative to the naive expectation are reconciled to the gas-metered
reconstruction in the live-proof dossier; with only two samples, whether
the residue drifts is an open question (disclosed below).

Honest scope of the live proof: both successful ops were empty-batch
no-ops under empty allowlists with `requiresReservation == true`. **No
real target call is proven live yet** (`SECURITY_REPORT.md` §3).

## Phase 1 feature expansion

Source: `FEATURE_EXPANSION_REPORT.md`, `PHASE_1_COMPLETION_REPORT.md`.

- **Hierarchical QuotaEngine** — 15 quota dimensions, reservations,
  freeze, invariants 4/4.
- **EIP-712 ScopedAuthorization** — scoped, signed authorizations.
- **One-time activation / reusable integration SDK** with templates and an
  example DApp (activate once, then repeated gasless calls).
- **Sponsor Intelligence Dashboard.**
- **Quota proof / adversarial suite: 16/16 scenarios PASS** (53 tests,
  plus Anvil real-transaction evidence for 8 scenarios).

The paymaster contract changed **0 bytes** during the expansion
(23,520 B before and after); nothing was redeployed for Phase 1.

## UI / UX

- Design system with **light and dark** themes (`UI_DESIGN_SYSTEM.md`).
- App test battery **235/235** after the Phase 8.5.80 UI fixes
  (optimizer 19 + rejections 7 + intelligence 49 + evidence 84 + proof 76;
  re-run 2026-12-11, all exit 0; typecheck and build exit 0).
- **WCAG 2.2 AA PASS** on contrast recomputation
  (`ACCESSIBILITY_REPORT.md`); no screen-reader session has been run
  (disclosed below).
- Screenshots in `app/docs/screenshots/` (12 PNGs + report).

## Audit (Nemotron, Phase 8.5.77) and owner decisions (8.5.80)

Historical audit verdict at audit time: **NOT READY**
(`FINAL_AUDIT_REPORT.md`). Findings QE-1, QE-5, QE-14, QE-16, and SA-5
were **fixed and verified** (6/6 repro tests, 4 invariants, quota-proof
53/53). Two blockers were then closed by explicit owner decision on
2026-12-11:

- **MED-1 — RESOLVED by owner decision** (~14:12 Dhaka): at audit time
  MED-1 was **DISPUTED** (a cited decision-doc sentence belonged to a
  deleted branch); the owner accepted the B-1:1 bound — a compromised
  sponsor is bounded to its own policy's deposit — closing the order. The
  audit-time DISPUTED record remains history; the decision supersedes it
  for submission. No further MED-1 remediation.
- **QuotaEngine gas budget — RESOLVED, advisory-only** (~14:16 Dhaka):
  realistic configurations work end-to-end; the maximal fully-configured
  configuration deadlocks (`check()` 107,767 gas > 60,000 stipend;
  first-write `consume` 244,067 > 150,000 stipend) and is a **documented
  limitation**, pinned by test. No stipend redesign was attempted.

Ship gates, freshly re-evaluated in 8.5.80: **5 PASS / 3 PARTIAL /
0 OPEN** (gate 4: no live detector feed; gate 7: R-23 disclosed + B2
documented limitation; gate 8: final-tree certification blocked by the
unverified submission route only). See `SUBMISSION_READINESS.md` §6.

## Test evidence (settled tree, re-run 2026-12-11)

- **Foundry: 1,437 passed / 56 failed / 2 skipped (1,495 total)**,
  102 suites. The 56 failing test names are mechanically identical to
  the pre-fix baseline set (56/56; diffed against
  `~/workspace/8577-nemotron-audit/s1/logs/full_suite.log` and the
  settled-tree log) — no new failures, no weakened tests. The historical
  pre-fix figure was 1,430/56/2 (1,488); the app's proof data still
  cites that historical figure and labels it as the 8.5.78 baseline.
- **SDK (vitest): 155/155** (13 files), exit 0.
- **App: 235/235**, typecheck exit 0, build exit 0.
- Compiled sizes (`forge build --sizes`): paymaster 23,520 B (margin
  1,056 B), lib 22,545 B, registry 18,461 B, defender 11,363 B,
  QuotaEngine 23,499 B, ScopedAuthorization 7,834 B — all under the
  24,576 B EIP-170 limit. Compiled sizes are not live sizes for every
  contract (e.g. live registry 16,937 B, live defenders 10,893 B);
  the paymaster's compiled and live sizes agree at 23,520 B.

## Honest limitations (disclosed, not hidden)

- **R-23 OPEN** (pre-existing, High): cancel/revoke halves are
  mechanism-safe only; cumulative loss is unbounded.
- **QuotaEngine fully-configured case is advisory-only**: the maximal
  configuration deadlocks against the stipends (above) — documented
  limitation by owner decision.
- **Realistic `check()` margin is only 766 gas** (59,234 / 60,000);
  future gas growth could push realistic configurations over the stipend.
- **D2 fallback events + detector alerts are unavailable live**: no
  detector feed is wired; monitor figures are a dated snapshot
  (pinned block 34,357,252, 2026-12-11), not a live feed.
- **Streams are OFF**; the stream-settled I1 variant is unproven.
- **`PostOpRevertReason` live decoding is unproven** — no live instance
  exists (the event exists only in the EntryPoint v0.7 interface).
- **D-9 stranded residual**: 0.0406286 ether per unit, accepted, no
  rescue path.
- **No public bundler** is available locally; live ops were submitted
  via `handleOps` directly.
- **Alchemy `eth_getLogs` 10-block cap** constrains log scanning; the
  monitor fails closed under it.
- **Dashboard live adapter not exercised against Atlantic**; demo and
  live data are never mixed, and no fake live data is shown.
- **No screen-reader session** has been run (WCAG 2.2 AA passes on
  contrast recomputation and keyboard checks only).
- Static analysis (slither/solhint) and detector Python tests were not
  re-run in the audit phase (tools not installed) — gaps, not passes.
- Timelock (D-5) is **not yet decided**: scripts built, no timelock
  deployed, roles not renounced; single-operator interim.

## Remaining before submission

1. **B3** — competition link / deadline / eligibility / submission route
   via the Pharos DevRel contact (UNVERIFIED; do not invent).
2. **Owner's final go + screenshot**, then submit through the confirmed
   route.

R-23 remains open and disclosed; it is a known residual for the owner to
weigh at submission time, not a hidden defect.
