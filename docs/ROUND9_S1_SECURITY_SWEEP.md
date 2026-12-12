# Round 9 S1 — final security sweep (contracts / SDK / app / detector)

Base: `197068b` (Round 8 integration). Branch `10h-r9-s1`.
Scope: code/edit/commit only — no form, email, spend, or deploy.
Method: dangerous-pattern inventory across all four surfaces
(`delegatecall`/`selfdestruct`/`tx.origin`/assembly/unchecked in
Solidity; `innerHTML`/`eval`/storage/fetch/key material in TS;
`eval`/`exec`/`subprocess`/`pickle`/unbounded reads in Python),
external-function authorization inventory for contracts, and a
line-level review of the newest code (Round 8: defender
foreign-policy guard, allowlist validation, EIP-5792
`walletSendCalls`, paymaster RPC server example, judge guide).
No P0 found. Six P1 findings, all fixed with regression tests;
contracts needed no change (bytecode and the 1,891-test suite are
untouched).

## P1 findings fixed

1. **SDK — ERC-7677 handler leaked hook exceptions to callers.**
   `createPaymasterRpcHandler` returned
   `Internal error: ${err.message}` for any non-RPC exception, so an
   `authorize`/`resolvePolicyId` backend error (DB URL, upstream
   endpoint, config detail) was echoed over the public HTTP route —
   contradicting the example server's own "internals never leak"
   promise. Now the wire answer is a generic `Internal error.`
   (-32603); operators log server-side.
   (`sdk/src/paymasterRpc.ts`, test in `sdk/test/paymaster-rpc.test.ts`)

2. **SDK — paymaster-service URL accepted remote plain http and
   embedded credentials.** The URL built by
   `buildPaymasterServiceCapability` (and therefore
   `sendSponsoredCalls`) is handed to the user's wallet, which POSTs
   the unsigned UserOperation to it. `assertHttpUrl` accepted
   `http://sponsor.example/…` (MITM-able) and
   `https://user:pass@…` (credential disclosed to the wallet and any
   capability log). New `assertSecureHttpUrl` requires https for
   remote hosts, http only for loopback development, and no
   userinfo; rejections never echo the raw value. Operator-chosen
   bundler/RPC endpoints keep `assertHttpUrl` (a LAN self-hosted
   bundler is a deliberate operator choice, not a wallet-handed URL).
   (`sdk/src/validation.ts`, `sdk/src/paymasterRpc.ts`)

3. **SDK — bundler response body read unbounded.** `BundlerClient`
   used `res.json()`, so a malicious/broken bundler (or a MITM on a
   plain-http LAN bundler URL) could OOM the SDK process with a fast,
   huge body well inside the request timeout. Responses are now
   stream-read under an 8 MiB cap (`MAX_BUNDLER_RESPONSE_BYTES`,
   mirroring the detector's RPC bound), with a content-length
   pre-check and reader cancellation at the cap. An oversized
   `eth_sendUserOperation` answer stays an *ambiguous* submission,
   never a definite rejection.
   (`sdk/src/bundler.ts`, test in `sdk/test/bundler-transport.test.ts`)

4. **Detector — batch RPC response read unbounded.** The cursor
   pipeline's batch `eth_getBlockByNumber` path used
   `resp.read()` with no bound — the one RPC path the DAY1-S2 8 MiB
   bound missed, so a malicious/broken RPC could OOM the monitor.
   Now bounded at 8 MiB; oversize is treated as a garbled batch and
   falls back to sequential calls, each individually bounded.
   (`detector/monitor/gaspass_pipeline.py`,
   test in `detector/monitor/tests/test_cursor_pipeline.py`)

5. **Example paymaster RPC server — rate-limit map was a
   CPU/memory amplification surface; no socket timeouts.** Once the
   per-IP window map passed 10,000 unexpired entries, *every*
   request rescanned the whole map, and the map itself grew without
   bound under a many-source flood. The sweep now runs at most once
   per window and the map is capped (a brand-new IP while it is full
   of unexpired windows is rate-limited — fail closed; known IPs
   keep their window). `headersTimeout`/`requestTimeout`/
   `keepAliveTimeout` are bounded (5s/10s/5s) instead of Node's
   60s/300s slowloris-friendly defaults. Env integers beyond
   `Number.MAX_SAFE_INTEGER` now fail fast instead of silently
   rounding (a rounded chain id is a different chain).
   (`sdk/examples/paymaster-rpc-server.ts`,
   test in `sdk/test/paymaster-rpc-server.test.ts`)

6. **App — sessionStorage guide handoff was cast, not validated.**
   `JudgeGuide` did `JSON.parse(raw) as JudgeGuideRequest` and
   checked only `target`; a corrupted/hand-edited entry with a
   non-string `query` reached `searchFaq(query)` and threw inside
   the effect, breaking the Overview guide instead of falling back
   to the deep link. New `parseJudgeGuideRequest` shape-validates
   target + string query (trimmed, 200-char cap); the event-detail
   path degrades the same way. Persisted state is untrusted input —
   the rule the rest of the app already follows.
   (`app/src/onboarding.ts`, `app/src/components/JudgeGuide.tsx`,
   tests in `app/src/judgeGuide.test.ts`)

## Checked, no change (residuals stated plainly)

- **Contracts:** no `delegatecall`/`selfdestruct`/`tx.origin`/
  `ecrecover` in production sources; the only value `.call` is the
  owner-gated native withdrawal; permissionless entry points
  (`checkpointStream`, `evaluateAndTrip`, rollovers,
  `releaseExpired`, NFT `gift`/`burnEntitlement`, scoped-grant
  registration) are fail-closed or signature/ownership-bound.
  Round 8's defender foreign-policy guard and allowlist validation
  (cap checked before the O(n²) duplicate scan; empty allowlist =
  deny-all at validation) reviewed clean. The paymaster target
  denylist covers paymaster/registry/EntryPoint/stream-controller
  but not defender/reservation/quota-engine/scoped-auth/NFT: a
  sponsor would have to explicitly allowlist those targets, and
  their state-changing functions independently check caller
  role/allowlist, so this remains defence-in-depth (P2), not an
  exploitable path — and widening it would spend scarce paymaster
  bytecode margin. No contract change made.
- **App:** no `dangerouslySetInnerHTML`/`innerHTML`/`eval`; dynamic
  `href`s are static data or explorer URLs built from validated
  hashes; RPC-URL parsing already rejects embedded credentials and
  remote plain http; storage parsers other than finding 6 already
  shape-validate.
- **Detector/monitor:** webhook and single-call RPC reads already
  bounded; URL config rejects embedded credentials and non-http(s)
  schemes. Redirect-following on operator-configured RPC/webhook
  URLs and unbounded reads of operator-owned local state/config
  files remain as-is: the operator chose those endpoints/files, and
  a compromised RPC can already return false data — a worse
  capability than redirecting. Noted, not fixed.
- **Secrets:** no key material in SDK/app sources or examples
  (only tx hashes / policy ids); no `Math.random` in security paths.

## Test counts (this branch; headline counts are integration's)

- SDK: 517 → 521 (+2 paymaster-RPC, +1 bundler-transport,
  +1 paymaster-rpc-server).
- App: judgeGuide checks 34 → 38 (+4 guide-request parser checks);
  app total 1,099 → 1,103 if no other suite moves.
- Monitor: 71 → 72 (+1 batch-bound test).
- Foundry: unchanged 1,891/0/0 (no contract change).

One pre-existing timing flake observed and re-run green in
isolation: `bundler-transport` receipt-backoff gap assertion under
parallel load (197ms vs a 240ms growth bound); the same file passes
36/36 standalone. Not touched — it is a wall-clock assertion, and
loosening it in a security sweep would hide real backoff regressions.
