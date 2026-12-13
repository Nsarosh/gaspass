# Reviewer Manual — GasPass in one sitting

Written for a first-time reviewer (judge, organizer, or engineer) who
has not seen this repository before. It is a reading order, not a
claim sheet: every number below points at the file or command that
re-derives it, and the limits are stated before the strengths are
scored. Nothing here needs a wallet, a key, or a transaction.

**Honest labels up front.** GasPass has **no independent external
audit** — the audits in this repo are agent/model audits, labelled as
such (see `AUDIT_READY_PACK.md` and `LIMITATIONS.md` item 8). The
dashboard has had automated axe-core and keyboard-navigation audits
(`app/scripts/a11y-audit.mjs`, `app/scripts/keyboard-audit.mjs`), but
**no real screen-reader session** (NVDA/JAWS/VoiceOver) has been run.
Test counts are a dated snapshot, not a proof of absence of bugs.

## 60 seconds — first impression

1. Open the hosted demo: https://nsarosh.github.io/gaspass/
   It is read-only (no wallet connect exists in the app) and reads
   Pharos Atlantic (chain 688689) live by default. If the RPC is
   unreachable it says NOT CONNECTED / UNKNOWN — that is the honest
   state, not a broken page. Sample data is behind the Settings
   toggle and labelled DEMO on every screen; LIVE labels appear only
   where a value was actually read.
2. Or, without a browser, run the preflight guard from npm:

   ```bash
   npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02
   # Decision 0 (accept), exit 0 — sends nothing, reads no chain
   npx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0
   # Decision 9 (reject, quota shortfall), exit 2
   ```

## 5 minutes — the judge path

Follow `EVALUATOR_CHECKLIST.md` §"5-minute judge path". In short:
read the boundary table in `../README.md`, run `./judge-repro.sh`
from a fresh clone (Node ≥ 20.19; one dependency install may need
network, then it runs offline with an honest PASS/FAIL verdict),
spot-check one transaction hash on the Atlantic explorer, then read
`LIMITATIONS.md` before scoring depth.

Expected results, so a mismatch is visible immediately:

| Command | Expected | Exit |
|---|---|---|
| `./judge-repro.sh` | PASS: quickstart + curated tests + Decision parity + claims | 0 |
| `node scripts/verify-claims.mjs` | `claims: 45 pass, 0 fail (14 claims)` | 0 |
| Exact-edge preflight (`--gas-limit 100000 --fee-gwei 200 --quota-pros 0.02`) | accept at reserve == quota; one wei more rejects | 0 / 2 |

## The demo, read correctly

- **Video:** demo v8 (2:47, captioned) is current —
  https://github.com/Nsarosh/gaspass/releases/tag/demo-v8. Counts
  shown in the video are recording-time counts; the current counts
  are in `../README.md` and re-derived by the suites below. Demo v7
  and earlier are history.
- **Dashboard:** the four trust axes (environment / RPC connection /
  configured-address check / historical verified deployment record)
  are kept separate on purpose — a green axis never implies the
  others. The proof strip recomputes the I1 identity
  (realised + unspent reserve = settled) in-browser from recorded
  evidence; it performs no chain write.
- **Screenshots** in the README are dated captures, labelled
  HISTORICAL where they no longer match the current UI
  (`SCREENSHOTS.md` is the inventory).

## Proof, in order of strength

1. **Live on Atlantic:** five ERC-4337 UserOps (op1–op5) via direct
   `EntryPoint.handleOps`, I1 wei-exact on the four successes;
   ChallengeSponsor boundary predictions made before broadcast
   (exact-edge approve, +1-wei reject). Evidence:
   `../evidence/`, claim map in `../SUBMISSION_PROOF.md`.
2. **Reproducible offline:** `./judge-repro.sh`,
   `node scripts/verify-claims.mjs`, and the test suites
   (Foundry / SDK / app / detector counts and commands in
   `QUICKSTART.md` §3).
3. **Static analysis:** a real Slither run, triaged finding by
   finding in `STATIC_ANALYSIS_REPORT.md` — internal analysis, not
   an external audit.

## Limitations — read before scoring

`LIMITATIONS.md` is the one-pager. The short version: no public
ERC-4337 bundler exists on Atlantic, so bundler transport is
local/mock-proven only and the live proof is direct `handleOps`;
R-23 stream bounds are closed on the latched closure unit only, with
the residual on legacy units disclosed; the fully-configured
QuotaEngine case is advisory-only; the native willPay sponsor is
deployed but organizer funding is pending, so no live native
sponsorship is claimed; agent/model audits only, no external audit;
no real screen-reader session. None of these is hidden in a footnote
— each is labelled where the related claim is made.

## If something looks wrong

- **UNKNOWN / NOT CONNECTED in the demo:** the public RPC did not
  answer. Switch to DEMO in Settings to see the labelled sample
  data, or retry — do not read UNKNOWN as zero.
- **A count differs from the README:** counts move with code; the
  README line is dated. Re-run the suite (`QUICKSTART.md` §3) and
  trust the run over the prose.
- **222 Markdown files at the root:** dated phase/audit reports kept
  as evidence. Start from `../README.md`, this manual,
  `EVALUATOR_CHECKLIST.md`, `QUICKSTART.md`, `LIMITATIONS.md`, and
  `FAQ.md`; `README.md` in this folder indexes the rest.
