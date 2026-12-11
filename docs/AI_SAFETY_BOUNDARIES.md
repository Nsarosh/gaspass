# AI Sponsorship Intelligence — Safety Boundaries

Applies to the whole suite (Risk Predictor, Attack Pattern
Intelligence, Copilot). Enforced in code where possible
(`detector/intelligence/contracts.py`), tested in
`detector/tests/test_ai_risk_predictor.py`.

## What the AI layer is

Deterministic statistical/rule-based analysis over already-observed
evidence. **No LLM is connected** — there is no model key anywhere in
this system, and no surface may imply otherwise. If an LLM is ever
added for explanation wording, it may only rephrase findings the
deterministic engine produced, server-side, with the key never in the
frontend, and its output must remain labelled as generated text.

## Hard boundaries

1. **Advisory only.** The AI layer never signs, transfers, changes
   quota, freezes/pauses, revokes, or overrides any decision. The
   `RecommendedAction` enum contains no such action, and every
   finding/report carries `advisoryOnly: true`. A human operator acts
   through existing governed paths.
2. **No fake data.** No invented events, metrics, attacks, hashes, or
   accuracy figures. Missing input ⇒ `UNKNOWN`/`UNAVAILABLE`, never a
   fabricated zero or a low-risk default. An RPC/data-source failure
   yields an UNKNOWN report with `overallScore: null`.
3. **Provenance always.** Every report/finding carries source kind
   (live / historical / demo / simulated / unknown). Demo or simulated
   input can never be relabelled as live downstream.
4. **Claim separation.** FACT (observed), ANOMALY (deviation from a
   stated baseline), HYPOTHESIS (unproven explanation), and INFERENCE
   (projection) are distinct fields. Scores (0–100) are documented
   deterministic rule mappings — not probabilities, not measured
   accuracy. Confidence reflects evidence quantity/completeness only.
   **Score transparency (enforced in contracts + tests):** every
   finding/report carries the exact label "rule-based risk score,
   not a probability; no labelled attack corpus, accuracy
   unmeasured"; a per-signal breakdown (signal, observed value,
   baseline/threshold, points, weight, derivation) that sums exactly
   to the displayed score (clamp/rounding shown as its own entry; a
   breakdown that does not sum is rejected at construction); an
   explicit confidence derivation (formula, evidence count, window,
   baseline sample size, data completeness); and a baseline
   comparison (observed vs baseline median/MAD with sample sizes,
   or `insufficient_baseline`/`not_applicable` stated plainly —
   median/MAD are never computed from too little history). The app
   UI shows the same label on the overall risk, every signal, and
   the exported incident report. No surface may convert a score to
   a probability or quote an accuracy figure: none has been
   measured, because no labelled attack corpus exists.
5. **No malicious labelling.** Unusual activity alone never makes an
   address "malicious" or an "attacker". Cluster/co-occurrence signals
   are HYPOTHESIS with benign explanations stated.
6. **Prompt-injection defence.** All untrusted text (event labels,
   policy names, RPC error strings, on-chain reason strings) is data,
   never instruction. It is sanitized before display: control/bidi
   characters stripped, length capped, secrets and URL
   credentials/query strings redacted (`sanitize_untrusted_text`).
   Nothing in the suite executes, follows, or quotes-as-authority
   untrusted text.
7. **Secrets.** No keys in frontend, findings, logs, or reports.
   Provenance carries RPC host only — never credentials, path, query.
8. **Bounded work.** Analysis input is capped (`max_events`, default
   10,000); truncation is reported, never silent. The predictor makes
   no network calls; fetching is the caller's job, through the
   existing detector/pipeline bounds (cursor, log-span caps, backoff).
9. **Authorization.** The suite needs no new permissions: it consumes
   read-only evidence the operator already has. It introduces no new
   write surface on-chain or off-chain.
10. **Fail closed.** Malformed events are excluded and counted, and a
    data-quality finding is emitted; they never become findings about
    an address and never crash the analysis into a healthy verdict.
