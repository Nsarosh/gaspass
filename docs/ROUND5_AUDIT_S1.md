# Round 5 — Independent Final Audit (Sergeant 1)

Base: `301cf7e` (Foundry 1,856 / SDK 445 / app 920). Branch `10h-r5-s1`.
Scope: claims vs code, security residuals, broken links, stale counts,
secret scan, clean-clone judge path. **No form, email, spend, or deploy.**
This is an internal audit, not an external audit.

## Verdict

No P0 found. Eight P1 documentation defects (stale judge-facing counts
and broken bundle links) found and fixed, pinned by a new offline gate
`scripts/check_doc_claims.py` (FAIL before the fixes, PASS after).
No production contract, SDK, or app code was changed: the security
residuals below are already disclosed in `docs/LIMITATIONS.md` and
`docs/ROUND4_CONTRACTS_SECURITY.md`, and none required an emergency fix.

## P1 findings — fixed

| # | Finding | Fix |
|---|---|---|
| A5-1 | README + `EVIDENCE_PACK_INDEX.md` said verify-claims covers **11 claims**; `evidence/claims.json` has **14** (verifier: 45 checks) | 11 → 14, source + bundle mirrors |
| A5-2 | `docs/QUICKSTART.md` §3 said monitor **59 tests**; suite re-run here: **60/60** | 59 → 60, source + mirror |
| A5-3 | `FINAL_SUBMISSION_SUMMARY.md` headline numbers were Session-4 counts (Foundry 1,562, SDK 315, app 350, detector 426, monitor 57) presented without a superseded label | Headline updated to current 1,856/445/920/420/40/60, source + mirror |
| A5-4 | `SUBMISSION_CHECKLIST.md` test-evidence row carried the same Session-4 counts; source row said **bundle 105 files** (actual 136); screenshots row missed the 5 Frost Blue + playground PNGs (actual 35 PNGs) | All updated, source + mirror |
| A5-5 | `SUBMISSION_README.md` "Remaining" + checklist + evidence index said **detector/D2 unavailable live / no detector feed** — contradicts the wired Sponsor-Intelligence-screen live detector feed (LIMITATIONS #7) | Wording aligned to LIMITATIONS #7, sources + mirrors |
| A5-6 | `SUBMISSION_README.md` + evidence index called demo-v5 recording counts (1,830/426/832) **"current"** | Now disclosed vs current 1,856/445/920, sources + mirrors |
| A5-7 | 3 broken internal links inside `submission-bundle/` (PROJECT_README hero image, `feature-ui/CI.md` workflow link, elite-hardening report architecture-map link) — mirror copies keep root-relative paths | Link paths adjusted in the bundle copies only; divergence recorded in `submission-bundle/MANIFEST.md` |
| A5-8 | No automated guard against recurrence | `scripts/check_doc_claims.py`: internal-link resolution over judge docs + whole bundle, stale-token denylist, README claims count vs `evidence/claims.json`, QUICKSTART monitor count. Integration may wire it into CI |

Bundle manifest rows (bytes + SHA-256/16) regenerated for the 8 changed
bundle files; bundle file set unchanged at 136 files.

## Claims verified independently

- **Clean-clone judge path**: fresh local clone of `301cf7e`,
  `./judge-repro.sh` → **PASS, exit 0, 26 s** (quickstart, curated
  tests, Decisions 0/8/9 parity, claims 45/45 over 14 claims, willPay
  preview matrix 6/6). Plain (non-recursive) clone suffices for this
  path; the OpenZeppelin submodule is only needed for the Foundry path
  and QUICKSTART §3 says so.
- **App 920/920**: `npm --prefix app ci && npm --prefix app test` in the
  clean clone → exit 0; per-suite counts sum to exactly 920
  (21+7+49+145+77+93+19+89+124+104+19+12+54+19+88).
- **Monitor 60/60, intelligence 40/40**: unittest discovery in the clean
  clone, both OK.
- **Bundle 136 files** (`git ls-files submission-bundle`), **222 root
  Markdown files**, **CI 6 jobs** (sdk, judge-repro, app, clone-smoke,
  detector, foundry) — all match the README claims.
- **npm**: registry `gaspass-sdk@latest` = **0.1.2** = `sdk/package.json`
  version (npmjs.com page itself returns 403 to this environment's
  fetcher; registry API is authoritative).
- **External links** (HEAD/GET, 2026-12-12): GitHub repo, hosted demo,
  demo-v5 release, both forms — all HTTP 200.
- **Evidence index gate**: `python3 scripts/check_evidence_index.py`
  PASS (64 repo paths).
- Not re-run here (no Foundry toolchain in this environment): Foundry
  1,856 and the full SDK 445 suite (needs Anvil + `out/` artifacts).
  Those counts are taken from the base commit / CI gate, and the
  judge-repro curated SDK subset passed in the clean clone.

## Secret scan

Pattern scan over all 1,046 tracked files (private-key assignments,
AWS/GitHub/npm/OpenAI token shapes, bearer tokens, PEM headers,
tracked `.env*`): **clean**. The only tracked env file is
`app/.env.production`, which is public read-only chain configuration by
design (header states no secrets; every `VITE_*` value ships in the
browser bundle) — keys inspected, values are public addresses/URLs.
No credential values are reproduced in this report.

## Security residuals (reviewed, already disclosed — no new P0/P1)

- No `delegatecall`, `tx.origin`, or `selfdestruct` in production
  contracts; the single low-level `.call{value:}` (`withdrawNative`)
  is `onlyOwner` + `nonReentrant` with a construction-fixed custody
  recipient and explicit balance check. No TODO/FIXME/XXX in
  production contract/SDK/app code.
- Known residuals stand as disclosed: R-23 closed only on the latched
  closure unit (legacy/unlatched units must not enable streams);
  MED-1 B-1:1 bound; QuotaEngine maximal config advisory-only;
  bundler transport unproven (direct `handleOps` only); timelock
  undeployed / single operator; scope-blind singleton/unit;
  F-R4-1 cap non-retroactivity and the other Round-4 pins;
  detector adversarial 83/85 expected-fails; no external audit.
  See `docs/LIMITATIONS.md` items 1–14.

## P2 / notes (not fixed, by design)

- Historical phase reports retain audit-time counts and two
  `PHASE_8_5_1_IMPLEMENTATION_PLAN.md` footnote-style links (`(2)`)
  that do not resolve; they are dated evidence, labelled as history
  in the README's "Finding your way around" note.
- `docs/submission/SUBMISSION_DAY_RUNBOOK.md` references a future
  `docs/submission/SUBMISSION_LOG.md` to be created on submission day.
- Backtick paths `app/dist` / `sdk/dist` in threat-model/hosted-demo
  docs are build outputs, not tracked files.
- Environment note: `/tmp` tmpfs (512 MB) was full during this audit,
  which first broke the clean-clone install with ENOSPC; the clone
  was redone under the workspace and passed. Not a repo defect.
