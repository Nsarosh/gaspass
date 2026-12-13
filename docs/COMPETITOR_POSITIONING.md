# Competitor positioning — GasPass (own assessment, not neutral judging)

Dated 2026-12-13. **This is the GasPass team's own assessment of the
"Build Gasless on Pharos" field, written by the entrant. It is not
neutral judging, not an organizer statement, and not a ranking anyone
else has endorsed.** Scores below are our internal rubric marks from
our own sweeps; treat them as claims to verify, not results. Where a
competitor fact could not be verified from a primary source, it is
marked UNKNOWN rather than guessed.

## Sources and dates

- 2026-12-11 sweep (own research): 55 candidate repos, 33 strong,
  only 3 ERC-4337-based. Notable: Ajengayukusu/sponsorguard-pharos
  (largest), Investorquab/gasket and Black-Samson/Pharoshop (live
  demos), Zerox1001/pharos-sponsor-guard, Dedek21/sponsorkit
  (ERC-4337, comparable approach), alpertungax1/pharos-quotashield.
- 2026-12-12 own assessment: GasPass 14/15, hackid02/pharos-lanes
  13/15, TriplePlayLabs/pharos-gasless 12/15. (Earlier the same day we
  scored pharos-lanes 15/15 vs GasPass ~14 — our own rubric moved as
  evidence landed; neither number is a judge's score.)
- 2026-12-13 public web search for the named competitors returned no
  usable competitor repo pages (only generic Pharos/programmable-gas
  press and unrelated repos). That is a search-index result, **not**
  evidence the projects are absent or inactive. A discovery re-run is
  planned for Dec 16–17 before final submission.

## Where we believe we stand (own assessment)

| Dimension | GasPass | Field (own reading) |
|---|---|---|
| ERC-4337 depth | EntryPoint v0.7 paymaster units live on Atlantic; 5 live UserOps via direct `handleOps`, I1 wei-exact settlement; scoped-authorization enforcement live | Only 3 of 55 swept repos were ERC-4337 (2026-12-11); Dedek21/sponsorkit the closest comparable |
| Boundary verification | ChallengeSponsor exact-edge / +1-wei behaviour predicted before broadcast; recorded Decision-parity cases re-runnable offline (`./judge-repro.sh`) | UNKNOWN — no competitor boundary-evidence pack verified from primary sources |
| Native type-`0x53` sponsorship | **Not live-funded.** Ledger + lifecycle sponsor `0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` deployed 2026-12-12, registry cap 10 gwei, locked balance 0, organizer funding pending (UNKNOWN) | Native-first entries (pharos-lanes, TriplePlayLabs, Guardian) are ahead here in our reading; Guardian's 205 PROS lock is on-chain-proven, its organizer-funded claim is unverified by us |
| Distribution | npm `gaspass-sdk` v0.1.29 with preflight CLI (`npx gaspass-sdk`), hosted read-only live dashboard, demo video v8 | whopays most active in our tracking; pharaday funding requested, not granted (as of 2026-12-12) |
| Honest limits | `docs/LIMITATIONS.md` one-pager; no public bundler, QuotaEngine maximal live on quota unit `0x73570EC757E9d7a717E1f5B485874C8146299D2A` only (2026-12-13, engine `0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE`, policy `0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937`, isLive, deposit 0.09 PHRS, proof success, consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS, streams OFF; `evidence/quota-redeploy/RESULT.md`); legacy/dashboard-read units unchanged, maximal config advisory-only there, MED-1 bound accepted, no external audit, no screen-reader session | UNKNOWN for competitors — absence of a limitations page is not evidence of absence of limitations |

## Gaps we concede

1. **Native live-funded proof** is our biggest boundary gap versus
   native-first competitors. It is organizer-gated: reply received
   2026-12-12, sponsor deployed, funding pending (UNKNOWN). We do not
   claim it until the locked balance is non-zero on-chain.
2. **No public bundler** on Atlantic; `execute()` transport is
   local-shim-proven only (real receipts, not live transport). The native path avoids this entirely.
3. Evaluator friction: 222 root-level Markdown files (dated evidence
   reports) versus lean competitor READMEs. Mitigation: the README's
   60-second judge box and `docs/EVALUATOR_CHECKLIST.md`.

## What would change this assessment

- Organizer funding landing (locked balance > 0) — closes gap 1.
- The Dec 16–17 discovery re-run surfacing competitor evidence packs,
  live native proofs, or activity we have not seen — several UNKNOWNs
  above would need rewriting, in either direction.
