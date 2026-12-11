# DAY 1 S2 — App + Monitor + AI Security (2026-12-11)

Baseline: HEAD f3e9622, branch phase-8577-nemotron-audit. Parallel contract
work (GasPassPaymaster/Lib, GasPassRegistry, ScopedAuthorization, tests)
untouched; stash@{0} preserved. No deploy/tx/spend/submit/email/push.

## Fixed (P1/P2, minimal, with regression tests)

| ID | Sev | File | Finding → fix |
|---|---|---|---|
| S2-01 | P1 | app/src/detectorFeed.ts | Feed never verified eth_chainId; wrong-network RPC events could be labelled LIVE for chain 688689 (liveAdapter checked only in getConnection). → optional `getChainId()` seam, viem source implements it, mismatch/read-failure = UNKNOWN. Test: wrongChain. |
| S2-02 | P1 | app/src/detectorFeed.ts | No head-staleness check; lagging RPC labelled live. → head age >900s or >300s future = UNKNOWN stale. Test: stale. |
| S2-03 | P1 | app/src/detectorFeed.ts | localStorage cache deserialized by spread: tampered cache could fabricate critical "live" events + unsanitized detail; cursorHash=null trusted; >500 stored events silently truncated yet window claimed complete. → full field re-validation, kind/severity re-derived, role/event match, detail re-sanitized, stored-count cap, no-hash = rescan, >500 events = checkpoint not saved. Tests: tampered cache ×3. |
| S2-04 | P2 | app/src/detectorFeed.ts | RPC logs trusted: foreign emitter / out-of-tile / unrequested event / arbitrary identifier strings accepted; unbounded result size. → emitter+tile+event filter, hex-shape identifier args, 10k event bound (per-query and window). Test: foreign emitter. |
| S2-05 | P2 | detectorFeed.ts, gaspass_pipeline.py | "rate limit exceeded" matched range-error hints → tile halving retry amplification vs throttling provider. → 429/rate-limit excluded from range errors; backoff owns it. Tests: isRangeError ×2. |
| S2-06 | P2 | app/src/config.ts, Settings.tsx, liveAdapter.ts | RPC URL: remote http (MITM fabricated live data) and embedded credentials accepted; full key-bearing URL echoed in errors/connection state. → https-only (http localhost only), credentials rejected, `redactRpcUrl` origin-only in errors/state, Settings uses shared parser. Tests: hardening +4. |
| S2-07 | P2 | AiIntelligence.tsx, adapter.ts | Detector feed ignored operator RPC override (always build default) — inconsistent endpoint vs adapter reads. → adapter exposes effective rpcUrl; feed uses it. |
| S2-08 | P2 | detectorFeed.ts, aiIntelligence.ts, attack_patterns.py | Sanitizers redacted URL userinfo/query but not key-bearing URL path; attack_patterns missed bidi/zero-width. → path redaction + labelled-secret/bearer redaction; control class aligned. |
| S2-09 | P2 | gaspass_monitor.py | Config validation gaps: non-hex paymaster, chain_id<=0, non-http rpc/webhook schemes, embedded credentials, negative blocks/bounds, malformed pinned_stream_id all passed startup. → all validated. Test: test_day1_config_validation. Also write_state fsync; webhook read bounded 64KiB. |
| S2-10 | P2 | gaspass_pipeline.py | Valid-JSON wrong-type state (cursor string, ring non-dicts, span "abc") crashed poll instead of fail-closed. → type validation → UNKNOWN exit 3. Test: test_wrong_type_state_fails_closed_not_crash. |
| S2-11 | P2 | gaspass_detector.py | RPC response unbounded read (OOM by malicious RPC); error payload echoed unsanitized (may contain key-bearing URL). → 8MiB bound, URL-redacted 300-char error cap, payload repr removed. |
| S2-12 | P3 | liveEvidence.ts, proofEvidence.ts, index.html | Explorer hrefs spliced unvalidated text; no referrer policy. → hex-shape validation with explorer-base fallback; `referrer: no-referrer`. |

## Audited, no fix needed / proposals

- Secrets: tracked-file scan (887 files) + app/dist + history (app+detector):
  no real secrets. Hits are documented Anvil well-known test keys
  (sdk/examples/local-deploy.ts, local-only) and test fixtures. dist has no
  source maps / sourceMappingURL. .env.production is public read-only config
  with explicit never-add-secrets header. History: 0 privkey/aws/gh/openai/pem.
- Unsafe HTML: no dangerouslySetInnerHTML/innerHTML/eval/new Function in app
  or detector. React escaping + sanitizers cover chain free-text.
- Auth/write boundary: app has no wallet/sign/send surface (Connect wallet
  disabled); monitor/detector read-only method allowlist; AI deterministic,
  no LLM connected, llmConnected:false, refusal corpus, hypothesis labelling,
  confidence caps, advisoryOnly. No key/sign/transfer/quota path exists.
- Dependencies: react 19.3.1, viem 2.58.10, vite 6.4.6 (lockfile integrity
  hashes present). `npm audit` could not run (registry policy error) —
  re-run where registry access allows. Proposal.
- CSP: no CSP header/meta (GitHub Pages). Inline theme + build-check scripts
  block a strict script-src without hashes; proposal: hash-based CSP meta or
  move inline scripts to files, then `default-src 'self'; connect-src https:`.
- Rate limiting (app): refresh is manual + in-flight dedupe + bounded tiles/
  concurrency/timeout/retryCount=1; no auto-poll loop. Acceptable.
- Monitor: cursor atomic write, reorg rewind+retraction, dedupe ring,
  confirmations, bounded scan/span, backoff+jitter+Retry-After, chain-id
  check, stale via max_block_age, provenance on alerts — verified in code+tests.
- Remaining risks: RPC itself is trusted for data correctness (single
  endpoint; cross-checking two RPCs is a proposal); localStorage cache can
  still omit events within bounds (mitigated: hash-checked cursor, rescan on
  mismatch); detectorFeed forecast Number() overflow at absurd budgets
  (display only); webhook SSRF is operator-config only (scheme now checked).

## Tests run

- app `npm test`: optimizer 19, rejections 7, intelligence 49, evidence 107,
  proof 77, hardening 76 (after +4), simulation 19, ai-intelligence 89,
  copilot 124, detector-feed 86 — all pass. `tsc --noEmit` exit 0
  (first attempt OOM-killed under parallel load; rerun with capped heap pass).
- python: monitor+pipeline 59 tests (1 timing flake in daemon test under load;
  passes alone), intelligence 40 OK, detector 39 OK, ai-risk 15 OK,
  score-transparency 10 OK, candidate-b 17 OK.
