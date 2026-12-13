# Reviewer Manual — GasPass

How to review this repository efficiently and fairly: what to look at
first, what each proof actually proves, and where the honest limits
are. This manual is a reading guide, not new evidence — every claim
below points at the primary record that carries it. If this manual and
a primary record ever disagree, the primary record wins and the manual
is the bug.

**Honest labels up front.** GasPass has **no independent external
audit** — the audits in this repo are agent/model audits, labelled as
such (see `AUDIT_READY_PACK.md`, `AUDIT_SUBSTITUTE_S3_2026-12-13.md`,
and `LIMITATIONS.md` item 8). The dashboard has had automated axe-core
and keyboard-navigation audits (`app/scripts/a11y-audit.mjs`,
`app/scripts/keyboard-audit.mjs` — keyboard: 18 routes, 0 findings
after fixes), but **no real screen-reader session** (NVDA/JAWS/
VoiceOver) has been run. Test counts below are a dated snapshot
(2026-12-13 integration recount), not a proof of absence of bugs.
Nothing in this manual needs a wallet, a key, or a transaction.

Repository: https://github.com/Nsarosh/gaspass (`main`, MIT) ·
Chain: Pharos Atlantic testnet, chain ID **688689** ·
Hosted read-only demo: https://nsarosh.github.io/gaspass/ ·
SDK: `gaspass-sdk` on npm (v0.1.29) ·
Demo video v8 (2:47, captioned):
https://github.com/Nsarosh/gaspass/releases/tag/demo-v8

---

## 1. First impression — 30 seconds

**What GasPass is.** Gas-sponsorship infrastructure for Pharos
Atlantic: a sponsor funds a paymaster policy, and user operations are
sponsored under per-policy caps, quota dimensions, reservations, and a
self-defending controller. The differentiator is verification: a
preflight guard predicts the sponsor decision *before* sending
(including the exact quota edge), and settlement is reconciled
*after* inclusion to the wei. Pharos charges by declared `gas_limit`,
not gas used, so bounding declared gas and proving settlement are the
core problems (README §Problem).

**What it is not.** Not production-ready, not externally audited, not
a bundler, and not live native (type `0x53`) sponsorship. The native
sponsor is deployed but organizer funding is pending (locked balance
0); no public ERC-4337 bundler exists for Atlantic, so live UserOp
proof used direct `EntryPoint.handleOps`. These are stated up front in
the README judge box and in `docs/LIMITATIONS.md` — a reviewer should
penalise any place that implies otherwise, and this manual flags the
exact boundaries in §5.

**The one-sentence test.** Run the preflight guard at the exact edge
and one wei past it; if accept/reject flip exactly there, the central
claim holds:

```bash
npx gaspass-sdk --gas-limit 100000 --fee-gwei 200 --quota-pros 0.02
# Decision 0 (accept): reserve == quota exactly. Exit 0. Sends nothing.
npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0
# Decision 9 (reject, quota shortfall) with remediation. Exit 2.
```

## 2. Judge path — pick your time budget

### 5 minutes (the scored path)

1. **Boundary table** (1 min): README §"Quota boundaries — proven
   on-chain (ChallengeSponsor)", then
   `evidence/challenge-sponsor/KATA_EVIDENCE.md` — six cases, each
   prediction → receipt → quota before/after → verdict. Predictions
   were pre-registered before broadcast
   (`evidence/challenge-sponsor/TX_PLAN.md`).
2. **One-command repro** (2 min, Node ≥ 20.19, no wallet/keys; one
   dependency install may need network, then offline):
   ```bash
   ./judge-repro.sh
   ```
   Expected: honest PASS verdict, exit 0 — quickstart (exact-edge
   accept, +1-wei reject), curated simulation/explainability/
   reconcile/preflight tests, recorded Decision-parity cases, and the
   claims verifier. Any failure exits non-zero; a green run that
   hides a failure would itself be a finding.
3. **Spot-check one hash** (1 min): boundary A
   `0xda5df4e6106b9a6c85d1967aa5e2b004df27b5e017eff1efb4712a4d617d520d`
   (status 0, `QuotaReserved` present — approved, then reverted, quota
   still reserved) or control B
   `0xd1b3209f3ca1c4677b61d6cc8f5b57f33e250890d46202783e05b4b39468bc61`
   (status 1) on https://atlantic.pharosscan.xyz or any Atlantic RPC.
4. **Limits before depth** (1 min): `docs/LIMITATIONS.md`. Score the
   depth claims only after reading what is *not* claimed (§5 below).

### 15 minutes

The 5-minute path, plus: hosted demo (read-only, LIVE-default
Atlantic reads; RPC failure renders NOT CONNECTED / UNKNOWN, never
fake live; DEMO data is labelled on every screen),
`docs/ARCHITECTURE_OVERVIEW.md`, and README §"Deployment and live
proof". Check the trust labelling with your own eyes: LIVE appears
only where a value was actually read. Read the demo correctly: the
four trust axes (environment / RPC connection / configured-address
check / historical verified deployment record) are kept separate on
purpose — a green axis never implies the others; the proof strip
recomputes the I1 identity (realised + unspent reserve = settled)
in-browser from recorded evidence and performs no chain write;
screenshots are dated captures, labelled HISTORICAL where they no
longer match the current UI (`SCREENSHOTS.md` is the inventory);
demo-video counts are recording-time counts (HEAD `23c0949`:
Foundry 1,942/0/0, SDK 808/808, app 1,696/1,696), never current.

### 60 minutes

The 15-minute path, plus the full suites (`docs/QUICKSTART.md` §3 —
Foundry 1,954/0/0, SDK 814/814, app 1,715/1,715, detector 420/420,
intelligence 59/59, monitor 72/72 at the 2026-12-13 integration
recount), the
`evidence/` packs, and `docs/THREAT_MODEL.md`. Claim-to-source mapping:
`EVIDENCE_PACK_INDEX.md`; criterion-by-criterion map:
`docs/EVALUATOR_CHECKLIST.md`.

### Commands and expected exit codes

| Command | Expected | Exit |
|---|---|---|
| `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02` | Decision 0 (accept), offline, sends nothing | 0 |
| `npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0` | Decision 9 (quota shortfall) with remediation | 2 |
| `./judge-repro.sh` | PASS: quickstart + curated tests + Decision parity + claims | 0 (non-zero on any failure) |
| `node scripts/verify-claims.mjs` | `claims: 45 pass, 0 fail (14 claims)` | 0 (1 on mismatch) |
| `node scripts/willpay-preview-matrix.mjs` | willPay exact-edge previews, offline | 0 |
| `python3 scripts/check_doc_claims.py` | doc-claims gate PASS (links resolve, no stale counts) | 0 (1 on stale/broken) |

## 3. Proof clarity — how to read the evidence

### Claim labels (used consistently across the repo)

| Label | Meaning | Reviewer action |
|---|---|---|
| **LIVE** | Read from Atlantic at render/query time, or a broadcast tx with a hash you can look up | Spot-check the hash / value independently |
| **OFFLINE** | Deterministic local computation (preflight, simulation, reconciliation of recorded receipts) | Re-run the command; compare exit code and output |
| **LOCAL / MOCK** | Proven against a local chain or mock service only (e.g. bundler transport vs a local mock bundler) | Credit the logic, not live transport |
| **HISTORICAL** | True at capture time, labelled with date/block (screenshots, demo-video counts, dated snapshots) | Never cite as current state |
| **UNKNOWN** | Not read, not proven, or RPC failed — rendered as UNKNOWN, never as zero/healthy | Treat any UNKNOWN dressed as a fact as a defect |

### The headline proofs, and exactly what each one proves

| Proof | Primary record | Proves | Does **not** prove |
|---|---|---|---|
| ChallengeSponsor boundaries (exact edge, +1 wei, gas cap, zero quota, approved-then-revert) | `evidence/challenge-sponsor/KATA_EVIDENCE.md` | The guard's Decision behaviour matches the challenge contract at the wei edge, predicted before broadcast | Anything about GasPass's own paymaster |
| Five live UserOps (op1–op5), I1 wei-exact on the four successes | README §"Deployment and live proof"; `evidence/full-stack-redeploy/HANDLEOPS_S2.md` (op5) | Validation → allowlist → reservation → real target execution → wei-exact settlement, via direct `handleOps` | Bundler transport (no public Atlantic bundler) |
| Scoped-authorization target/selector enforcement | `evidence/scoped-authorization-deploy/RESULT.md`; full-stack grant + op5 | A grant for target A does not authorize target B, live, on proof + full-stack units | Singleton/unit paymasters remain scope-blind (disclosed) |
| R-23 stream bounds | `evidence/r23-closure/RESULT.md` | Closed on the latched closure unit only (streams ON there; op1 stream-settled I1, op2 pause-fallback debit exact) | Legacy/unlatched units retain the residual; streams stay OFF there |
| Native willPay parity + lifecycle sponsor | `evidence/native-willpay-adapter/`; `evidence/native-sponsor-deploy/RESULT.md` | Decision 0/8/9 parity of the policy ledger; sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` deployed, registry cap 10 gwei, source verified | Live native sponsorship — locked balance 0, organizer funding pending (UNKNOWN) |
| Test suites + CI | `docs/QUICKSTART.md` §3; CI badge | The stated counts re-run green offline | Absence of bugs; no external audit exists |

### The I1 identity (the wei-exact claim, in one line)

For each successful live UserOp: **settled = actualGasCost +
650,000 gwei postOp reserve**, and **realised + unspent = settled**,
to the wei. Example (op5): settled 923,845 = 273,845 + 650,000;
realised + unspent 680,425 + 243,420 = 923,845 gwei. The reconciler
re-derives this from the receipt; tampering by 1 wei flips the
verdict to `mismatch` (quickstart steps 3–5). Missing evidence yields
`inconclusive`, never success.

### How evidence packs are structured

Each `evidence/<topic>/` pack follows the same shape: a plan or
prediction recorded *before* execution where applicable, the raw
records (tx hashes, blocks, before/after state), an independent
verification step (direct RPC reads, not the SDK's own say-so), and a
RESULT file stating scope and deviations plainly — including process
misses (e.g. the op4 handleOps gasLimit deviation is recorded in its
pack, not edited out). `evidence/claims.json` +
`node scripts/verify-claims.mjs` machine-checks the headline
identities offline.

## 4. Architecture in one pass (for the 15-minute reader)

- **Contracts** (`contracts/`): `GasPassRegistry` (policies,
  authorization, quota/budget ledgers), `GasPassPaymaster` + library
  (declared-gas bound, validation, postOp settlement),
  `QuotaEngine` (15 hierarchical quota dimensions, reservations,
  freeze — maximal-configuration deadlock fixed in-repo
  2026-12-13, **not deployed**, so maximal config on the live units
  remains advisory-only, §5.3),
  `ScopedAuthorization` (EIP-712 grants bound per operation),
  `SelfDefendingController` (rate limits, caps, circuit breaker),
  `SponsorshipReservation`, `GasPassNFT`, `GasStreamController`
  (streams OFF except the latched R-23 closure unit),
  `TrustRegistry`, native sponsor under `contracts/native/`.
- **SDK** (`sdk/`, npm `gaspass-sdk`): preflight CLI,
  simulate/explain/reconcile, init/activate/execute, inspector.
  Never takes a raw private key. `execute()` needs a self-hosted
  bundler URL — none is invented for you; it is proven end to end
  against a local bundler shim with real on-chain receipts
  (`docs/BUNDLER.md` §10), which is LOCAL proof, not live transport.
- **Dashboard** (`app/`): read-only; LIVE/DEMO/UNKNOWN trust labels;
  the AI Intelligence screen scans Atlantic events in-browser over a
  bounded 10,000-block window (browser-local by default, compact v2
  checkpoint; optional operator indexer checkpoint seam, none
  hosted, §5.6).
- **Detector** (`detector/`): read-only Python detector + monitor;
  never transacts; risk scores are deterministic rule outputs, not
  calibrated probabilities (no labelled attack corpus exists).

Deeper: `docs/ARCHITECTURE_OVERVIEW.md`, then `docs/ARCHITECTURE.md`
and `docs/THREAT_MODEL.md`.

## 5. Limitations — plain-English summary

Full one-pager with impact and mitigation per item:
`docs/LIMITATIONS.md`. The short version a reviewer should hold the
submission to:

1. **R-23 closed-scoped.** Stream bounds are closed only on the
   latched closure unit. Old units: streams OFF, residual stands if
   streams were enabled unlatched. Do not credit a global R-23 fix.
2. **MED-1 accepted bound.** No per-policy escrow; a compromised
   sponsor can drain its own policy's deposit. Per-policy units
   confine the blast radius; the bound is owner-accepted, not fixed.
3. **QuotaEngine maximal config: fixed in-repo, NOT deployed.** The
   15-dimension deadlock (old `check()` 105,686 > 60,000 stipend;
   first-write `consume` 243,636 > 150,000) is closed in-repo
   (2026-12-13: sentinel warm-up, reservations-never flag, measured
   stipend raises; maximal `check()` 111,476 reservation mode /
   95,532 never mode, first-write `consume` ~122k; pinned by
   `tests/regression/QuotaMaximalConfig.t.sol`, 12 tests). The live
   Atlantic units predate the fix, so maximal configuration there
   remains advisory-only / fail-closed until an owner-approved
   redeploy. Do not credit maximal enforcement live.
4. **No public bundler.** Live proof is direct `handleOps`.
   `execute()` is proven end to end (identity → estimate → reserve →
   sign → send → receipt) against a local self-hosted bundler shim
   on anvil whose receipts are built from the real
   `UserOperationEvent` and cross-checked on-chain
   (`docs/BUNDLER.md` §10) — LOCAL proof. The shim is not
   Rundler/Alto (no mempool/ERC-7562 simulation, fixed-limit
   estimation) and refuses non-anvil chains; no live/public bundler
   was contacted, and none exists for Atlantic to prove against.
5. **Native sponsorship not live.** Sponsor deployed, cap set,
   locked balance 0, organizer funding pending. Parity evidence
   only; funding state UNKNOWN until funded on-chain.
6. **Detector feed is browser-local by default and bounded.**
   10,000-block in-browser `eth_getLogs` window, compact v2
   localStorage checkpoint (4,000-event/1.5M-char bound), UNKNOWN on
   RPC failure or empty window. An optional operator indexer
   checkpoint seam exists (`VITE_DETECTOR_INDEXER_URL`:
   hash-verified, emitter-allowlisted, completeness labelled
   indexer-attested, RPC fallback) — **none is hosted**, and the
   hosted demo does not configure one. The Python monitor daemon is
   operator-run; there is no hosted service, and snapshot figures
   elsewhere are dated and labelled.
7. **No external audit, no screen-reader session.** Agent/model
   audits + a real Slither run, triaged in-repo; automated axe-core
   and keyboard audits only (`AUDIT_SUBSTITUTE_S3_2026-12-13.md`).
   Green suites are reproducibility evidence, not a security proof.
   Timelock is undeployed; single-operator interim is disclosed.
8. **AI scores are rule mappings**, not probabilities; accuracy is
   unmeasured because no labelled corpus exists. Every surface says
   so.

Submission-process state (not code): final form not submitted;
owner final go + live-form screenshot remain hard gates. Deadline
19 Dec 2026 21:59 Asia/Dhaka per organizer reply.

## 6. Common misreadings (please don't score these)

- **"Demo video counts are current."** They are recording-time counts
  (HEAD `23c0949`); current counts are the README headline line.
  Screenshots are HISTORICAL captures with date/block stated.
- **"Streams are live."** Only on the latched R-23 closure unit.
  Everywhere else OFF, by design.
- **"QuotaEngine enforces all 15 dimensions live."** The maximal
  deadlock is fixed and test-pinned in-repo only; live units still
  carry the old stipends, so maximal config there remains
  advisory-only until a redeploy (§5.3).
- **"Native willPay is live."** Deployed and parity-proven; not
  funded, not live sponsorship (§5.5).
- **"The dashboard is a health guarantee."** It is a read-only view;
  UNKNOWN means unknown, and the hosted page's state depends on the
  RPC it can reach.
- **"222 root Markdown files = the entry point."** They are dated
  phase/audit evidence. Entry points are this manual, the README,
  `docs/EVALUATOR_CHECKLIST.md`, `docs/QUICKSTART.md`,
  `docs/LIMITATIONS.md`, `docs/FAQ.md`, `EVIDENCE_PACK_INDEX.md`;
  `docs/README.md` indexes `docs/`.

## 7. Review worksheet (copy into your notes)

```text
First impression (30 s):  problem clear?  claim bounded?  limits visible?
Preflight edge test:      accept at reserve==quota / reject past it?  exit codes?
judge-repro.sh:           PASS?  time taken?  any hidden failure?
Hash spot-check:          boundary A/B status + QuotaReserved as stated?
I1 identity:              one op re-derived to the wei?  1-wei tamper -> mismatch?
Demo/dashboard:           LIVE only where read?  UNKNOWN honest?  DEMO labelled?
Proof scope:              handleOps vs bundler, closure-unit vs global, parity vs live
Limitations:              read before scoring depth?  any claim exceeding §5?
Reproducibility:          counts re-run or CI green?  claims verifier exit 0?
Overall:                  usefulness / boundary rigour / reproducibility / honesty
```

## 8. Troubleshooting

- **`judge-repro.sh` fails on install:** it installs SDK dependencies
  once (may need network), then runs offline. Node ≥ 20.19 required.
  A failure after install is a real failure — report the step name.
- **Preflight reject you didn't expect:** Decision 9 prints the
  shortfall and remediation; `--json` gives the structured record.
  Exit 2 is the guard working, not a crash (exit 1 is an error,
  exit 3 a limited verdict — `sdk/PREFLIGHT_CLI.md`).
- **Dashboard shows UNKNOWN / NOT CONNECTED:** the RPC was
  unreachable or the window held no events. That is the designed
  posture; it must never render fake live data to fill the gap.
- **Counts differ from the video/screenshots:** expected — those are
  HISTORICAL. Current counts live in the README headline and
  `docs/QUICKSTART.md` §3, gated by
  `python3 scripts/check_doc_claims.py`.

---

*Companion documents: `docs/EVALUATOR_CHECKLIST.md`
(criterion → evidence), `docs/QUICKSTART.md` (commands),
`docs/LIMITATIONS.md` (full limits), `docs/FAQ.md`,
`EVIDENCE_PACK_INDEX.md` (claim → source), `SUBMISSION_PROOF.md`.*
