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
SDK: `gaspass-sdk` on npm (v0.1.31) ·
Demo video v13 (2:51, English voiceover + captions; current demo):
https://github.com/Nsarosh/gaspass/releases/tag/demo-v13

---

**Headline check (one command, offline after one install):**
op2–op5 settlement matched to the wei — realised 2,536,130 gwei +
unspent 1,119,249 gwei = settled 3,655,379 gwei, **0 gwei
unexplained** (I1; `docs/BOUNDARY_PROOF.md`). Re-derive it yourself:
`./judge-repro.sh` — claims 99/99, judge-repro 7/7, no wallet/keys,
honest PASS/FAIL. GasPass enforces sponsorship policy *before* the
transaction (preflight + paymaster caps), sponsors it, then proves
settlement *after* — audit is the last step, not the only one.

## 1. First impression — 30 seconds

**What GasPass is.** Gas-sponsorship infrastructure for Pharos
Atlantic: a sponsor funds a paymaster policy, and user operations are
sponsored under per-policy caps, quota dimensions, reservations, and a
self-defending controller. The differentiator is verification: a
preflight guard predicts the sponsor decision *before* sending
(including the exact quota edge), and settlement is reconciled
*after* inclusion to the wei. Reserve and settlement are different
columns: quota is *reserved* at the worst case
`gasLimit × maxFeePerGas` (that reserve is what the exact-edge /
+1-wei checks compare against remaining quota), but the sponsor is
*settled* on actual `gasUsed × fee` only — a huge declared limit
locks up quota/budget at approval time, it does not overcharge the
sponsor in fees. The one deliberate exception is accounting, not
payment: an approved-then-reverted native transaction keeps its
*quota* reserve consumed (fail-closed), while the fee stays
`gasUsed × fee`. Bounding declared gas and proving settlement are
therefore the core problems (README §Problem; measured reserve vs
settlement in `docs/BOUNDARY_PROOF.md` §1/§3).

**What it is not.** Not production-ready, not externally audited, not
a bundler. Live native (type `0x53`) sponsorship is proven only as
the 2-transaction boundary/control pair below — not as a long live
sequence. The native sponsor is deployed and organizer-funded
2026-12-13 (205 PROS locked; 204.999772581 PROS after proof fees);
no public ERC-4337 bundler exists for Atlantic — op1–op5 used
direct `EntryPoint.handleOps`, op6 proved the self-hosted bundler
path live (bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool). QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there. These are stated up front in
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

1. **Judge Verify-All first** (1 min, browser only):
   https://nsarosh.github.io/gaspass/#/proof — expected
   **17 PASS / 0 FAIL / 1 N/A** (Op1, the historical failed UserOp),
   and the +1 gwei tamper test flips exactly 3 checks to FAIL, so
   the PASSes are falsifiable. Verify-All proves recorded values
   agree wei-exactly; present-day chain state is step 2.
2. **Read-only locked-balance check** (1 min, any Atlantic RPC, no
   wallet/transaction): SponsorRegistry
   `0x6971878d08a820dcd2ac83a879752788ade4f6c5`
   `lockedBalanceOf(0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3)` —
   exact `cast`/`curl` commands in `docs/EVALUATOR_CHECKLIST.md`
   §"5-minute judge path" step 2. Expected
   `204999772581000000000` wei (204.999772581 PROS = 205 locked
   minus proof fees); 0 would falsify the funding claim. Spot-check
   one native proof hash while there: boundary `run(0)`
   `0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`
   (status 0) or control `run(1)`
   `0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`
   (status 1), sender delta 0 on both.
3. **One-command repro** (2 min, pinned Node 22 via `.nvmrc`, SDK
   floor Node ≥ 20.19, container path `Dockerfile.judge-repro` —
   `docs/QUICKSTART.md` §0; no wallet/keys; one dependency install
   may need network, then offline):
   ```bash
   ./judge-repro.sh
   ```
   Expected: 7/7 PASS, honest PASS verdict, exit 0 — quickstart
   (exact-edge accept, +1-wei reject), curated
   simulation/explainability/reconcile/preflight tests, recorded
   Decision-parity cases, and the claims verifier. Any failure
   exits non-zero; a green run that hides a failure would itself be
   a finding. The boundary table behind it is
   `docs/BOUNDARY_PROOF.md` + `evidence/challenge-sponsor/KATA_EVIDENCE.md`
   (predictions pre-registered in
   `evidence/challenge-sponsor/TX_PLAN.md`).
4. **Limits before depth** (1 min): `docs/FAQ.md` §"Hard questions,
   direct answers", then `docs/LIMITATIONS.md`. Score the depth
   claims only after reading what is *not* claimed (§5 below).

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
current demo v13 (2:51, royal blue + white UI, 205 PROS locked,
Verify-All 17 PASS / 0 FAIL / 1 N/A) supersedes v9; v9 states its recording-time counts (claims 77/77, SDK
856/856, app 1,744/1,744; current claims 99/99, SDK 884/884, app
1,996/1,996) and predates the 2026-12-13 native funding
(historical recording); the superseded v8's counts are likewise
recording-time (HEAD `23c0949`: Foundry 1,942/0/0, SDK 808/808,
app 1,696/1,696), never current.

### 60 minutes

The 15-minute path, plus the full suites (`docs/QUICKSTART.md` §3 —
Foundry 1,954/0/0, SDK 884/884, app 1,996/1,996, detector 420/420,
intelligence 59/59, monitor 72/72 at the 2026-12-14 countsync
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
| `node scripts/verify-claims.mjs` | `claims: 99 pass, 0 fail (20 claims)` | 0 (1 on mismatch) |
| `node scripts/willpay-preview-matrix.mjs` | willPay exact-edge previews, offline | 0 |
| `python3 scripts/check_doc_claims.py` | doc-claims gate PASS (links resolve, no stale counts) | 0 (1 on stale/broken) |

## 3. Proof clarity — how to read the evidence

### Claim labels (used consistently across the repo)

| Label | Meaning | Reviewer action |
|---|---|---|
| **LIVE** | Read from Atlantic at render/query time, or a broadcast tx with a hash you can look up | Spot-check the hash / value independently |
| **OFFLINE** | Deterministic local computation (preflight, simulation, reconciliation of recorded receipts) | Re-run the command; compare exit code and output |
| **LOCAL / MOCK** | Proven against a local chain or mock service only (e.g. bundler shim §10 on anvil; the live self-hosted proof §11 is LIVE-scoped) | Credit the logic; live transport only where §11-scoped |
| **HISTORICAL** | True at capture time, labelled with date/block (screenshots, demo-video counts, dated snapshots) | Never cite as current state |
| **UNKNOWN** | Not read, not proven, or RPC failed — rendered as UNKNOWN, never as zero/healthy | Treat any UNKNOWN dressed as a fact as a defect |

### The headline proofs, and exactly what each one proves

| Proof | Primary record | Proves | Does **not** prove |
|---|---|---|---|
| ChallengeSponsor boundaries (exact edge, +1 wei, gas cap, zero quota, approved-then-revert) | `evidence/challenge-sponsor/KATA_EVIDENCE.md` | The guard's Decision behaviour matches the challenge contract at the wei edge, predicted before broadcast | Anything about GasPass's own paymaster |
| Six live UserOps (op1–op5 direct `handleOps`, I1 wei-exact on the four successes; op6 via self-hosted bundler) + quota-unit proof op | README §"Deployment and live proof"; `evidence/full-stack-redeploy/HANDLEOPS_S2.md` (op5); `evidence/bundler-live/RESULT.md` (op6); `evidence/quota-redeploy/RESULT.md` | Validation → allowlist → reservation → real target execution → wei-exact settlement; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool; QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there | Public bundler availability; ERC-7562 safe-mode; maximal enforcement on legacy units |
| Scoped-authorization target/selector enforcement | `evidence/scoped-authorization-deploy/RESULT.md`; full-stack grant + op5 | A grant for target A does not authorize target B, live, on proof + full-stack units | Singleton/unit paymasters remain scope-blind (disclosed) |
| R-23 stream bounds | `evidence/r23-closure/RESULT.md` | Closed on the latched closure unit only (streams ON there; op1 stream-settled I1, op2 pause-fallback debit exact) | Legacy/unlatched units retain the residual; streams stay OFF there |
| Native willPay parity + lifecycle sponsor | `evidence/native-willpay-adapter/`; `evidence/native-sponsor-deploy/RESULT.md` | Decision 0/8/9 parity of the policy ledger; sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` deployed, registry cap 10 gwei, source verified | Live native sponsorship — organizer-funded 2026-12-13 (205 PROS locked, cap 10 gwei; live native type-`0x53` boundary+control proof, sender delta 0 both; locked 204.999772581 PROS after proof fees, wei-exact); lock tx [`0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8`](https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8), boundary [`0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992`](https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992), control [`0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af`](https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af) |
| Test suites + CI | `docs/QUICKSTART.md` §3; CI badge | The stated counts re-run green offline | Absence of bugs; no external audit exists |

### Verification density — scoring the 2-transaction native proof

**Verification density, honestly:** the live native proof is
exactly **2 transactions** — boundary `run(0)` (status 0) and
control `run(1)` (status 1), sender delta 0 wei on both — and it is
not presented as a long live sequence. A longer multi-step live run
exercises more distinct live transitions than 2 transactions do;
that gap is conceded, not relabelled. Around those 2 transactions
sits verification a judge can re-run without trusting this page:
the 4 zero-spend edges (exact-edge approve, +1-wei reject, gas-cap
reject, zero-quota reject), the 6-case kata pack (2 broadcast +
4 read-only, each predicted before the fact), Judge Verify-All
(18 checks, **17 PASS / 0 FAIL / 1 N/A** for the historical failed
Op1; the +1 gwei tamper test flips exactly 3 checks to FAIL, so
the panel is falsifiable, not decorative), claims **99/99**
(`node scripts/verify-claims.mjs`), and `./judge-repro.sh` **7/7**
from a fresh clone. Claims 99/99 and Verify-All 17 PASS / 0 FAIL /
1 N/A are two different check sets — do not add them together.
The ERC-4337 operations op2–op6 are a separate rail and are not
counted as native density, and offline checks do not manufacture
live transitions that never happened. Full accounting:
`docs/BOUNDARY_PROOF.md` §"Boundary density".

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
  freeze — QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there, §5.3),
  `ScopedAuthorization` (EIP-712 grants bound per operation),
  `SelfDefendingController` (rate limits, caps, circuit breaker),
  `SponsorshipReservation`, `GasPassNFT`, `GasStreamController`
  (streams OFF except the latched R-23 closure unit),
  `TrustRegistry`, native sponsor under `contracts/native/`.
- **SDK** (`sdk/`, npm `gaspass-sdk`): preflight CLI,
  simulate/explain/reconcile, init/activate/execute, inspector.
  Never takes a raw private key. `execute()` needs a self-hosted
  bundler URL — none is invented for you; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool
  (`docs/BUNDLER.md` §10 local, §11 live).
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
3. **QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there.** The
   15-dimension deadlock (old `check()` 105,686 > 60,000 stipend;
   first-write `consume` 243,636 > 150,000) is closed in-repo
   (2026-12-13: sentinel warm-up, reservations-never flag, measured
   stipend raises; maximal `check()` 111,476 reservation mode /
   95,532 never mode, first-write `consume` ~122k; pinned by
   `tests/regression/QuotaMaximalConfig.t.sol`, 12 tests). Legacy
   Atlantic units predate the fix, so maximal configuration there
   remains advisory-only / fail-closed; do not credit maximal
   enforcement on legacy/dashboard-read units — quota unit only.
   Dashboard still reads legacy units; quota unit not dashboard-read.
4. **No public bundler; bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx `0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c`, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS; `evidence/bundler-live/RESULT.md`); no public Atlantic bundler exists, no ERC-7562/mempool.**
   `execute()` is proven end to end (identity → estimate → reserve →
   sign → send → receipt) against a local self-hosted bundler shim
   on anvil (`docs/BUNDLER.md` §10, LOCAL) and live on Atlantic via
   the loopback shim (§11, op6). The shim is not Rundler/Alto
   (no mempool/ERC-7562 simulation, fixed-limit estimation);
   no public bundler exists for Atlantic.
5. **Native sponsorship live-funded (Track 1), bounded.** Sponsor
   deployed, cap 10 gwei, 205 PROS locked 2026-12-13, live
   boundary+control proof sender-delta 0, locked 204.999772581 PROS
   wei-exact; budgets back to 0 (fail-closed), single-operator owner
   key, vault remainder returns to Event Treasury after judging.
   Parity ledger remains parity evidence only. Proof:
   `docs/BOUNDARY_PROOF.md` §3.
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

- **"Demo video counts are current."** Cite the current v13 demo
  (2:51; royal blue + white UI, 205 PROS locked, Verify-All
  17 PASS / 0 FAIL / 1 N/A). The superseded v9 states recording-time
  counts (claims 77/77, SDK 856/856, app 1,744/1,744, npm v0.1.30),
  predates native funding, and is never current; v8 likewise.
  Screenshots are HISTORICAL captures with date/block stated.
- **"Streams are live."** Only on the latched R-23 closure unit.
  Everywhere else OFF, by design.
- **"QuotaEngine enforces all 15 dimensions live."** Only on the
  quota unit: QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there (§5.3).
- **"Native willPay is live."** The willPay *ledger* is deployed
  and parity-proven only (holds no funds); live native sponsorship
  runs through the separate organizer-funded sponsor
  `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` (205 PROS locked
  2026-12-13, boundary + control proof, sender delta 0).
- **"The dashboard is a health guarantee."** It is a read-only view;
  UNKNOWN means unknown, and the hosted page's state depends on the
  RPC it can reach.
- **"The archived dated reports = the entry point."** The root
  carries 11 Markdown documents; dated phase/audit reports live
  under `docs/archive/` as evidence. Entry points are this manual, the README,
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
