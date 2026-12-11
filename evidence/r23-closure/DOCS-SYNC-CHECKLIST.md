# Docs sync checklist — R-23 closure change (one change, after gate)

> Prepared 2026-12-12 (S3), base `22e205a`. **Nothing here is done.**
> Run only after the closure gate in `README.md` passes. Work list:
> Tier A of `R23-REFERENCE-INVENTORY.md` (203 lines at audit time;
> re-grep first — line numbers move). Tier C historical text is never
> rewritten; Tier B bundle files are never hand-edited.

## Sequence

### 0. Freeze inputs
- [ ] Fix HEAD, exact suite counts (Foundry/SDK/app/detector/monitor),
      deploy/proof txs, addresses, pin, cap — from
      `evidence/r23-closure/RESULT.md` + `PROOF-OPS.md`, not memory.
- [ ] Re-run inventory grep; diff against the 22e205a inventory;
      every new "R-23 OPEN / streams OFF" line classified A/B/C/D.

### 1. Canonical docs (Tier A, source of truth first)
- [ ] `docs/LIMITATIONS.md` — apply `LIMITATIONS-UPDATE-DRAFT.md`
      (header, item 1, item 5); placeholders all replaced or sentences
      deleted.
- [ ] `docs/R23_STREAMS_HARDENING.md` — banner + §5 ticks (draft §4).
- [ ] `docs/THREAT_MODEL.md` — R-23 status entry.
- [ ] `README.md` — honest-limits cells (lines 54/60/92 at audit),
      residual-risk § (255), limitations list (599), counts table if
      suites moved, deployment table gains closure unit row.
- [ ] `SUBMISSION_README.md`, `FINAL_SUBMISSION_SUMMARY.md`,
      `EVIDENCE_PACK_INDEX.md` (add `evidence/r23-closure/` row),
      `SUBMISSION_READINESS.md` / `SECURITY_REPORT.md` /
      `FINAL_AUDIT_REPORT.md` — dated supersession notes only.
- [ ] `docs/FAQ.md`, `docs/EVALUATOR_CHECKLIST.md`,
      `docs/DEMO_SCRIPT.md`, `docs/ARCHITECTURE*.md`,
      `docs/QUICKSTART.md`, `docs/BUNDLER.md` (only if bundler wording
      touches streams), `docs/AUDIT_READY_PACK.md`.
- [ ] `CHANGELOG.md` — NEW dated closure entry at top; old entries
      untouched.
- [ ] `deployments/*.json` — new unit record; old unit records
      unchanged (streams OFF there stays true).

### 2. Form draft
- [ ] `docs/submission/FINAL_FORM_DRAFT.md` — limitations block
      (line 429 at audit), future-work line (514: remove "close R-23",
      keep bundler), live-UserOps list gains stream/fallback ops with
      direct-`handleOps` label, counts, deployment addresses.
- [ ] `docs/submission/README.md`, `REGISTRATION_TRACK_OWNER_PACK.md`,
      `DEADLINE_REGISTRATION_CHECKLIST.md`,
      `SUBMISSION_DAY_RUNBOOK.md` (counts + bundle file count),
      `EMAIL_*_DEC15.md` only if not yet sent and R-23 mentioned.
- [ ] Character limits re-checked after edits; screenshot-before-submit
      gate unchanged — docs sync never authorises submission.

### 3. App / SDK surfaces
- [ ] `app/src` Tier A lines (`liveEvidence.ts`, `proofEvidence.ts`,
      `judgePath.ts` + test, `SecurityCenter.tsx`, `Overview.tsx`,
      `App.tsx`, `FirstScreenProof.tsx`): honest-limits strings,
      streams panel state for the closure unit, evidence entries for
      proof ops. App tests exact count re-run.
- [ ] Hosted demo config: closure unit addresses only if owner
      approves pointing the read-only demo at it; otherwise demo keeps
      labelling streams UNCONFIGURED/OFF for the units it reads —
      never label a unit the demo does not actually read.
- [ ] `sdk/` docs/examples mentioning R-23/streams-OFF; SDK tests.

### 4. Claims
- [ ] `evidence/claims.json` additions per `CLAIMS-ADDITIONS-PLAN.md`;
      `node scripts/verify-claims.mjs` PASS offline.

### 5. Bundle mirrors + manifest (last, mechanical)
Process as used in the 22e205a sync: bundle copies are byte-identical
mirrors of sources (except bundle-only `README.md`,
`SOURCE_REFERENCE.md`, `MANIFEST.md`).
- [ ] Copy each changed source over its `submission-bundle/` mirror
      (mapping: root docs → bundle root, `docs/*` → `feature-ui/`,
      `docs/submission/*` → `submission/`, audit docs → `audit/`,
      evidence → `evidence/` — confirm against current MANIFEST rows).
- [ ] Add `evidence/r23-closure/` files to bundle `evidence/` if the
      bundle is to carry them; decide explicitly, record in manifest
      header.
- [ ] Regenerate `submission-bundle/MANIFEST.md`: prepend dated sync
      note (what changed, counts, honest limits as now stated), update
      every row's byte size + SHA-256 (first 16 hex chars, as existing
      rows), total file count. Manifest lists every bundle file except
      itself.
- [ ] Verify: script-check every manifest row (size + hash) against
      disk; byte-compare every mirror against its source; 
      `node scripts/check-bundle-budget.mjs` if applicable.
- [ ] Secret-value scan (non-printing, counts only) over changed
      files: 0 hits.

### 6. Final sweep
- [ ] Inventory grep again: remaining "R-23 OPEN / streams OFF" lines
      are exactly Tier B (regenerated), Tier C (historical), Tier D
      (pre-fix code paths / old-unit assertions), plus correct
      per-unit statements about old units. List them in the commit
      message body.
- [ ] `git diff --stat` reviewed; no contract/test change sneaks into
      the docs change (fix landed separately).
- [ ] Commit; **no merge/push/deploy/submit/email** without separate
      owner approval. Public repo + Pages update only on owner go.
