/**
 * judgeGuide.ts — Round 8 S3: judge narrative, architecture diagram
 * data, and searchable in-app FAQ.
 *
 * Pure data + pure derivations (no React, no network), unit-tested in
 * judgeGuide.test.ts. Honesty rules, same as judgePath.ts:
 * - Every narrative act and architecture node states what it does NOT
 *   prove / its live status (live-proven, local-only, off, unproven).
 * - FAQ answers are condensed from docs/FAQ.md and docs/LIMITATIONS.md
 *   and each names its source document; nothing here upgrades a
 *   limitation into a feature, and no answer claims production
 *   readiness or a public bundler. Native sponsorship is claimed
 *   only for the dated Dec-13/15/16 proof below (21 sponsored cumulative).
 * - Search is deterministic and offline: tokenised AND matching with a
 *   small synonym table, ranked question > keywords > category >
 *   answer. An empty query returns the full list in authored order;
 *   a query with no match returns [] (the UI renders an honest empty
 *   state, never "closest" invented answers).
 */

import type { JudgeGuideRequest } from './onboarding.ts';
export type { JudgeGuideRequest, JudgeGuideTarget } from './onboarding.ts';

/**
 * Parse a shareable guide deep link from a hash route, e.g.
 * `#/overview?guide=faq&q=bundler`. Returns null for anything that is
 * not a recognised guide target — unknown values never guess.
 */
export function parseGuideDeepLink(hash: string): JudgeGuideRequest | null {
  const qIndex = hash.indexOf('?');
  if (qIndex < 0) return null;
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  const guide = params.get('guide');
  if (guide !== 'narrative' && guide !== 'architecture' && guide !== 'faq') return null;
  const query = params.get('q')?.trim();
  return query ? { target: guide, query } : { target: guide };
}

/* ------------------------------------------------------------------ */
/* 60-second judge narrative: problem -> bound -> proof                */
/* ------------------------------------------------------------------ */

export interface NarrativeAct {
  step: string;
  title: string;
  body: string;
  /** What this act does NOT establish. */
  notClaimed: string;
  href: string;
  linkLabel: string;
  external: boolean;
}

const REPO = 'https://github.com/Nsarosh/gaspass/blob/main';

export const JUDGE_NARRATIVE: readonly NarrativeAct[] = [
  {
    step: '1 · The problem',
    title: 'On Pharos, a declared gas limit locks up the budget',
    body: 'Quota is reserved by declared gas_limit × maxFeePerGas, while settlement charges only gasUsed × fee — so a sponsored UserOp that declares a huge limit locks up that much sponsor quota/budget at approval time even if execution is trivial. There is no public ERC-4337 bundler for Atlantic and no published native “willPay” interface to bound that risk with.',
    notClaimed: 'Not claimed: a public native willPay interface to integrate against — payer registration and locked-balance funding are organizer-gated; funding landed 2026-12-13 (205 PROS locked) for this sponsor only.',
    href: `${REPO}/docs/FAQ.md`,
    linkLabel: 'Why this exists (FAQ)',
    external: true,
  },
  {
    step: '2 · The bound',
    title: 'Bound the worst case before execution, settle exactly after',
    body: 'GasPass validates caps, allowlists, quota and reservations before the EntryPoint executes — including the gas bound callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx — then settles reserve-inclusively in postOp, so realised + unspent = settled to the wei (identity I1).',
    notClaimed: 'Not claimed: maximal QuotaEngine enforcement on legacy/dashboard-read units — advisory-only there (old gas stipends). Maximal is live on the quota unit only (0x73570EC757E9d7a717E1f5B485874C8146299D2A, 2026-12-13, streams OFF).',
    href: '#/security',
    linkLabel: 'See the checks (Security Center)',
    external: false,
  },
  {
    step: '3 · The proof',
    title: 'Live UserOps you can re-check, limits named up front',
    body: 'Four included I1-ledger UserOps on Atlantic settle I1 wei-exact (op4/op5 are real target calls); op1 failed on-chain and is kept in the record. Dec-13 added proofs outside that ledger: op6 through our own self-hosted bundler shim, maximal QuotaEngine on the quota unit — I1 totals unchanged — and, after the organizer locked 205 PROS for the native sponsor, 21 type-0x53 sponsored transactions cumulative (Dec-13 boundary run(0) status 0 + control run(1) status 1, then 6 M + 5 F more on Dec-15 and 8 round-3 on Dec-16) with sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS and 204.997850804 PROS locked after, budgets 0/0 fail-closed. The one-command repro (./judge-repro.sh) re-runs the offline half with no wallet, signing, or transaction.',
    notClaimed: 'Not claimed: a public bundler (op1–op5 used direct handleOps; op6 used our own loopback shim only), full history (no indexer), or production readiness (testnet only).',
    href: '#/proof',
    linkLabel: 'Proof & Verification',
    external: false,
  },
] as const;

/* ------------------------------------------------------------------ */
/* Architecture diagram data                                           */
/* ------------------------------------------------------------------ */

export type ArchStatus = 'live-proven' | 'local-only' | 'off-scoped' | 'unproven' | 'read-only';

export const ARCH_STATUS_LABEL: Record<ArchStatus, string> = {
  'live-proven': 'Live-proven',
  'local-only': 'Local / mock-proven',
  'off-scoped': 'Off / scoped',
  unproven: 'Unproven live',
  'read-only': 'Read-only',
};

export interface ArchNode {
  id: string;
  label: string;
  /** One-line role shown on the diagram tile. */
  role: string;
  /** Longer explanation shown when the node is selected. */
  detail: string;
  status: ArchStatus;
  /** Honesty boundary for this node. */
  boundary: string;
  /** Diagram column (0 = leftmost). */
  column: number;
}

export interface ArchEdge {
  from: string;
  to: string;
  label: string;
}

export const ARCH_NODES: readonly ArchNode[] = [
  {
    id: 'agent',
    label: 'User / agent account',
    role: 'Signs the UserOp',
    detail: 'A smart account (or an agent acting under a sponsor-signed scoped grant) builds and signs the UserOperation. Authorization is checked again on-chain — holding an entitlement NFT alone never authorizes sponsorship.',
    status: 'live-proven',
    boundary: 'Scoped-grant enforcement is live on the proof/full-stack units; the singleton and per-policy unit remain scope-blind (existence/expiry only).',
    column: 0,
  },
  {
    id: 'sdk',
    label: 'SDK preflight + reservation',
    role: 'Bounds worst case off-chain',
    detail: 'The TypeScript SDK (npm gaspass-sdk) simulates the sponsorship decision, explains rejections, and pre-reserves the worst-case cost (sum of gas limits × maxFeePerGas) against the UserOp hash before signing, so concurrent ops cannot silently overshoot.',
    status: 'local-only',
    boundary: 'Preflight is a prediction, not a guarantee: the paymaster re-checks everything at validation time, and offline parity does not re-prove the live deployment.',
    column: 0,
  },
  {
    id: 'transport',
    label: 'Transport: direct handleOps + own bundler shim',
    role: 'No public bundler on Atlantic',
    detail: 'There is no public ERC-4337 bundler for Pharos Atlantic, so the op1–op5 I1-ledger UserOps were submitted by direct EntryPoint handleOps calls. The SDK bundler path is live-proven through our own self-hosted loopback shim (op6, 2026-12-13) — scoped proof, not a public bundler.',
    status: 'off-scoped',
    boundary: 'Bundler transport live-proven via self-hosted loopback shim (2026-12-13, bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, success=true, sender spent 0); no public bundler, no ERC-7562/mempool. The SDK never invents a bundler URL and never silently falls back to handleOps.',
    column: 1,
  },
  {
    id: 'entrypoint',
    label: 'EntryPoint v0.7.0',
    role: 'Canonical ERC-4337',
    detail: 'The canonical EntryPoint at 0x0000000071727De22E5E9d8BAf0edAc6f37da032 validates the account and paymaster, executes the call, charges the paymaster deposit, and enforces validUntil at inclusion.',
    status: 'live-proven',
    boundary: 'GasPass does not modify the EntryPoint; its guarantees come from the paymaster validation and postOp settlement around it.',
    column: 2,
  },
  {
    id: 'paymaster',
    label: 'GasPass paymaster',
    role: 'validatePaymasterUserOp + postOp',
    detail: 'Validation enforces, in order: liveness/pause and circuit breaker, caller is the EntryPoint, policy active, user authorized, entitlement, target/selector allowlist (empty = deny), the gas bound plus per-component caps, worst-case cost vs maxSpendPerTx, quota/daily limits, sponsor budget, rate limits, and reservation validity. postOp settles reserve-inclusively — a reverted inner call still settles, because the sponsor paid.',
    status: 'live-proven',
    boundary: 'Two topologies are deployed (singleton and per-policy unit). A compromised sponsor is bounded to its own policy deposit in the unit topology (MED-1, owner-accepted) — bounded, not eliminated.',
    column: 3,
  },
  {
    id: 'registry',
    label: 'Registry + policy',
    role: 'Caps, budgets, allowlists',
    detail: 'The registry holds policies (caps, budgets, target/selector allowlists, expiry) and user authorizations. A policy spends the deposit only while also allowlisted on the paymaster — two independent gates, default deny.',
    status: 'live-proven',
    boundary: 'Tightening caps takes effect immediately; loosening requires re-activation semantics. This dashboard is read-only and cannot apply policy changes.',
    column: 3,
  },
  {
    id: 'quota',
    label: 'Quota + reservations',
    role: '15 dimensions, freeze, reserve',
    detail: 'QuotaEngine provides 15 hierarchical quota dimensions with reservations and freeze. Reservations commit worst-case cost up front and release the unspent part at settlement, which is what makes I1 (realised + unspent = settled) checkable wei-exactly.',
    status: 'off-scoped',
    boundary: 'Maximal QuotaEngine is live on the quota unit only (0x73570EC757E9d7a717E1f5B485874C8146299D2A, 2026-12-13); on legacy/dashboard-read units it remains advisory-only (old stipends). Realistic configurations fit live with a monitored margin.',
    column: 3,
  },
  {
    id: 'defender',
    label: 'Self-defending controller',
    role: 'Pause + circuit breaker',
    detail: 'The controller can pause sponsorship and trip a circuit breaker when defender signals fire, failing closed rather than continuing to spend. A stream cancelled mid-flight likewise makes postOp revert instead of falling back to the base ledger.',
    status: 'live-proven',
    boundary: 'Streams are ON only on the R-23 closure unit; the dashboard-read units keep streams OFF (R-23 OPEN-but-unarmed there) and settle from base quota.',
    column: 3,
  },
  {
    id: 'target',
    label: 'Target contract',
    role: 'The sponsored call',
    detail: 'The actual application call (for example ReferenceApp run(1) in op4/op5). Target/selector allowlists decide which calls may be sponsored at all; everything else is denied at validation.',
    status: 'live-proven',
    boundary: 'op2/op3 were empty-batch no-ops; the real-target-call proof is op4 (unit) and op5 (full-stack unit, scoped grant), both via direct handleOps.',
    column: 4,
  },
  {
    id: 'detector',
    label: 'Detector / monitor',
    role: 'Watches, never spends',
    detail: 'A read-only Python detector/monitor plus a bounded browser-local feed on the Sponsor Intelligence screens scan for anomalous sponsorship patterns and report UNKNOWN when the window or RPC fails — never a fabricated HEALTHY.',
    status: 'read-only',
    boundary: 'No hosted backend, indexer, or background monitoring is claimed; detector-inferred D2 fallback episodes remain unavailable, and monitor figures elsewhere are a dated snapshot.',
    column: 4,
  },
  {
    id: 'dashboard',
    label: 'This dashboard',
    role: 'Read-only evidence surface',
    detail: 'The dashboard you are reading: live chain reads by default, labelled DEMO sample data on request, UNKNOWN whenever a read cannot be stated. No wallet, no signing, no transactions.',
    status: 'read-only',
    boundary: 'Without an indexer it cannot show full history — only the op1–op5 I1 ledger plus the Dec-13 proofs as stated record, plus point lookups by hash.',
    column: 4,
  },
] as const;

export const ARCH_EDGES: readonly ArchEdge[] = [
  { from: 'agent', to: 'sdk', label: 'builds UserOp' },
  { from: 'sdk', to: 'transport', label: 'pre-reserved op' },
  { from: 'transport', to: 'entrypoint', label: 'handleOps' },
  { from: 'entrypoint', to: 'paymaster', label: 'validate + postOp' },
  { from: 'paymaster', to: 'registry', label: 'policy + entitlement' },
  { from: 'paymaster', to: 'quota', label: 'reserve / settle' },
  { from: 'paymaster', to: 'defender', label: 'pause / breaker' },
  { from: 'entrypoint', to: 'target', label: 'executes call' },
  { from: 'paymaster', to: 'detector', label: 'events (read-only)' },
  { from: 'registry', to: 'dashboard', label: 'chain reads' },
] as const;

/** Nodes grouped by diagram column, authored order preserved. */
export function archColumns(): ArchNode[][] {
  const max = Math.max(...ARCH_NODES.map((n) => n.column));
  const cols: ArchNode[][] = Array.from({ length: max + 1 }, () => []);
  for (const node of ARCH_NODES) cols[node.column].push(node);
  return cols;
}

/* ------------------------------------------------------------------ */
/* Searchable FAQ (condensed from docs/FAQ.md; source named per row)   */
/* ------------------------------------------------------------------ */

export type FaqCategory = 'Why' | 'How it works' | 'Proof' | 'Limits' | 'Using it';

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
  'Why', 'How it works', 'Proof', 'Limits', 'Using it',
] as const;

export interface FaqEntry {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  /** Extra search terms (synonyms a judge might type). */
  keywords: string;
  /** Source document in the repo for the full answer. */
  source: string;
}

export const FAQ_ENTRIES: readonly FaqEntry[] = [
  {
    id: 'what-is-gaspass',
    category: 'Why',
    question: 'What is GasPass, in one paragraph?',
    answer: 'Reusable gas-sponsorship infrastructure for Pharos Atlantic testnet (chain 688689) on the canonical ERC-4337 EntryPoint v0.7.0: contracts + TypeScript SDK (npm gaspass-sdk) + this read-only dashboard + a read-only detector/monitor. A sponsor funds a paymaster policy; user operations are sponsored under per-policy caps, quota dimensions, reservations and a self-defending controller, with reserve-inclusive postOp accounting verifiable wei-exactly, offline.',
    keywords: 'overview summary paymaster sponsorship infrastructure',
    source: 'docs/FAQ.md',
  },
  {
    id: 'why-gas-limit',
    category: 'Why',
    question: 'Why does the declared gas limit matter so much on Pharos?',
    answer: 'Quota is reserved by declared gas_limit × maxFeePerGas, while settlement charges only gasUsed × fee, so a UserOp declaring a huge limit locks up that much sponsor quota/budget at approval time even if execution is trivial (an approved-then-reverted native transaction keeps its quota reserve consumed, while the fee stays gasUsed-based). GasPass bounds that at validation time: callGasLimit + verificationGasLimit + preVerificationGas ≤ maxGasPerTx, plus per-component caps and paymaster gas floors, and worst-case cost vs maxSpendPerTx.',
    keywords: 'gas limit blank cheque cost overpay bound maxgaspertx',
    source: 'docs/FAQ.md',
  },
  {
    id: 'native-willpay',
    category: 'Why',
    question: 'Why not just use Pharos native sponsorship (type 0x53 / willPay)?',
    answer: 'There is still no public willPay interface to integrate against, and payer registration plus locked-balance funding in the SponsorRegistry are organizer-gated — but for GasPass that gate opened: requested 2026-12-12, the ISponsor.willPay sponsor was deployed the same day at 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 with registry cap 10 gwei, and on 2026-12-13 the organizer locked 205 PROS for it (lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8, block 34,574,573). The live native proof followed the same day: boundary run(0) tx 0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992 reverted as expected (status 0, approved-then-revert) and control run(1) tx 0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af succeeded (status 1), sender delta 0 wei on both (historical Dec-13 fees 0.000227419 PROS, 204.999772581 PROS locked then). On 2026-12-15 an 18-broadcast M sequence (12 owner config + 6 new sponsored, 18/18 PASS) extended it to a historical subtotal of 8 sponsored (evidence/native-proof-extended/), then an F sequence added 5 more sponsored exact-edge/freeze transactions (registry cap at maxFee 10 gwei = cap, selector cap, per-tx reserve cap, per-sender freeze isolation and recovery), then 8 round-3 sponsored on 2026-12-16 — 21 sponsored cumulative, sender delta 0 wei on all 21; Dec-15 fees 0.001105833 PROS (M 0.000606092 + F 0.000499741), cumulative fees 0.002149196 PROS leaving 204.997850804 PROS, wei-exact; budgets 0/0 fail-closed, config restored. Decline paths in those Dec-15 sequences were checkPayment previews; separately, 8 decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1/4/7, type 0x53, status 0, sender paid 0.000357495 PROS, locked delta 0 on all eight, + 6 config set/restore; declines not counted in the 21 sponsored, extended 38 attempts / 36 landed historical separate; evidence/native-decline-broadcasts/). The separate parity-only policy ledger still holds no funds and pays no gas — the funded sponsor above is the one that paid. The dashboard does not read the registry live, so the present-day locked balance is UNKNOWN here, not restated.',
    keywords: 'native willpay 0x53 sponsorregistry pros registration funded 205 locked boundary control extended 21 sponsored',
    source: 'docs/NATIVE_WILLPAY_ADAPTER.md',
  },
  {
    id: 'how-boundaries-work',
    category: 'How it works',
    question: 'How do sponsorship and quota boundaries work?',
    answer: 'An admin creates a policy and the sponsor funds the EntryPoint deposit; a policy spends only while also allowlisted on the paymaster (two independent gates, default deny). The SDK pre-reserves worst-case cost before signing. validatePaymasterUserOp then enforces liveness/breaker, policy, authorization, entitlement, allowlists, the gas bound, cost caps, quota/daily limits, budget, rate limits and reservation validity — in that order — and postOp settles reserve-inclusively.',
    keywords: 'policy quota reservation validate allowlist caps budget',
    source: 'docs/FAQ.md',
  },
  {
    id: 'concurrent-overshoot',
    category: 'How it works',
    question: 'Can concurrent operations overshoot the budget?',
    answer: 'That is what reservations prevent: the SDK pre-reserves the worst-case cost (sum of gas limits × maxFeePerGas) against the UserOp hash before signing, by default. Without a reservation, N concurrent ops can overshoot by (N−1) × maxSpendPerTx — which is why the reservation path is the default, and why settlement releases the unspent part exactly.',
    keywords: 'concurrent race overshoot reservation parallel n ops',
    source: 'docs/FAQ.md',
  },
  {
    id: 'agent-scoped',
    category: 'How it works',
    question: 'What is agent-scoped sponsorship, and where is it enforced?',
    answer: 'A sponsor signs a grant bounding one agent account to named targets/selectors with an expiry; sponsorship is granted only when every call in the operation matches that signed scope (fail-closed on empty/malformed call lists). It is enforced live on the scoped proof unit and the full-stack unit (op5). The singleton and per-policy unit remain scope-blind — authorization there is existence/expiry only — and that asymmetry is disclosed wherever topologies are listed.',
    keywords: 'agent scoped grant target selector expiry ai',
    source: 'docs/AGENT_SCOPED_SPONSORSHIP.md',
  },
  {
    id: 'verify-receipts',
    category: 'Proof',
    question: 'How do I verify receipts independently?',
    answer: 'An SDK/bundler “success” is a claim, not proof. reconcileReceipt checks submission, bundler claim, chain receipt/logs and quota/balance accounting against each other wei-exactly with no tolerances (reconciled / mismatch / ambiguous / inconclusive); a bundler claim alone can never produce reconciled, and missing evidence is inconclusive, never success. Weakest to strongest: the offline quickstart (a 1-wei tamper flips the verdict), the pinned SDK tests, or fetching each tx hash from an Atlantic RPC/explorer you trust and feeding it in yourself.',
    keywords: 'verify reconcile receipt proof i1 wei exact tamper',
    source: 'sdk/RECONCILE.md',
  },
  {
    id: 'live-proof',
    category: 'Proof',
    question: 'What exactly is proven live on Atlantic?',
    answer: 'I1 ledger (op1–op5): op1 (singleton) FAILED on-chain (FailedOp AA95 out of gas) and stays in the record; op2/op3 succeeded empty-batch with I1 exact to the wei; op4 proved a real target call (ReferenceApp run(1)) through the unit paymaster and op5 the same through the full-stack unit under a registered scoped grant — both via direct handleOps, I1 wei-exact. Outside that ledger, Dec-13 proved op6 through our own self-hosted bundler shim (bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c; no public bundler) and maximal QuotaEngine on the quota unit (paymaster 0x73570EC757E9d7a717E1f5B485874C8146299D2A) — I1 totals unchanged. VerifyDeployment is 24/0/0. Native track (2026-12-13/15/16): 205 PROS organizer-locked for GasPassNativeSponsor 0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3 (cap 10 gwei); 21 type-0x53 sponsored cumulative (Dec-13 boundary run(0) status 0 + control run(1) status 1, then 6 M + 5 F more Dec-15 and 8 round-3 Dec-16), sender delta 0 wei on all 21, cumulative fees 0.002149196 PROS, 204.997850804 PROS locked after, budgets 0/0 fail-closed. PostOpRevertReason live decoding has no live instance and is not claimed.',
    keywords: 'live userops op1 op4 op5 handleops proof deployment',
    source: 'SUBMISSION_PROOF.md',
  },
  {
    id: 'no-bundler',
    category: 'Limits',
    question: 'There is no public bundler — how does anything get submitted?',
    answer: 'op1–op5 were submitted by direct EntryPoint handleOps (historical labels unchanged). op6 (2026-12-13) went through a self-hosted loopback bundler shim live on Atlantic: bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, block 34,537,038, success=true, sender spent 0, net 0.000310968 PHRS (evidence/bundler-live/RESULT.md). No public bundler exists and safe-mode bundling needs a Debug-API RPC the public endpoint lacks; no ERC-7562/mempool is claimed. The SDK never invents a bundler URL and never silently falls back to handleOps.',
    keywords: 'bundler submit transport handleops rundler alto',
    source: 'docs/BUNDLER.md',
  },
  {
    id: 'streams-r23',
    category: 'Limits',
    question: 'Why are streams OFF on the old units if stream code exists? (R-23)',
    answer: 'R-23 is CLOSED on the R-23 closure unit only (2026-12-12, latch on, streams ON there); it is OPEN-but-unarmed on the old units (streams OFF) with residual risk on legacy/unlatched units. The F-A latch is opt-in per unit, so the singleton/unit/proof/full-stack units this dashboard reads keep streams OFF and settle from base quota. Live proof on the closure unit: stream-settled I1 wei-exact and a pause-fallback debiting exactly the settled amount (direct handleOps for that proof; op6 later proved our own loopback shim, still no public bundler).',
    keywords: 'streams r-23 r23 latch closure off',
    source: 'docs/LIMITATIONS.md',
  },
  {
    id: 'quota-engine-advisory',
    category: 'Limits',
    question: 'Is the QuotaEngine actually in the validation path?',
    answer: 'Yes on the new quota unit only (paymaster 0x73570EC757E9d7a717E1f5B485874C8146299D2A, engine 0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE, policy 0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937, 2026-12-13, isLive, deposit 0.09 PHRS, streams OFF; proof success, consumed 1,018,738,000,000,000 wei). On the legacy units this dashboard reads, maximal config remains advisory-only — a documented limitation. Quota figures here come from registry/paymaster reads of legacy units; the quota unit is not dashboard-read.',
    keywords: 'quotaengine advisory stipend gas check deadlock dimensions',
    source: 'docs/LIMITATIONS.md',
  },
  {
    id: 'sponsor-key-compromised',
    category: 'Limits',
    question: 'What if a sponsor key is compromised?',
    answer: 'Bounded, not eliminated (MED-1, owner-accepted): in the per-policy unit (B-1:1) topology a compromised sponsor can drain at most its own policy’s deposit, not other policies’. Policy caps, quota dimensions, allowlists, pause/circuit-breaker and reservations still apply to every sponsored operation. There is no claim that a compromised sponsor loses nothing.',
    keywords: 'compromised hacked sponsor key med-1 drain bound',
    source: 'docs/LIMITATIONS.md',
  },
  {
    id: 'audited',
    category: 'Limits',
    question: 'Has it been audited? What did Slither find?',
    answer: 'No independent external audit exists; audits in the repo are agent/model audits, labelled as such. A real Slither 0.11.6 run (2026-12-12, 80 contracts) reported 22 findings — 1 High (arbitrary-send-eth, false positive in context: the paymaster depositing into its own EntryPoint deposit) and 21 Medium, each triaged; no finding required a contract change. npm audit status is unverified (registry audit endpoint policy-blocked), not clean.',
    keywords: 'audit slither security external findings',
    source: 'docs/STATIC_ANALYSIS_REPORT.md',
  },
  {
    id: 'production-ready',
    category: 'Limits',
    question: 'Is this mainnet / production ready?',
    answer: 'No. Pharos Atlantic testnet (chain 688689) only, no production-ready or fully-secure claim, timelock undeployed with no signers, single-operator interim. The value claimed is narrower and checkable: bounded sponsorship with validation-time caps and wei-exact, re-runnable evidence on Atlantic.',
    keywords: 'mainnet production ready testnet timelock',
    source: 'docs/FAQ.md',
  },
  {
    id: 'run-quickstart',
    category: 'Using it',
    question: 'How do I run the quickstart offline?',
    answer: 'One command from a fresh clone at the repo root: ./judge-repro.sh (Node ≥ 20.19; installs SDK dependencies once if needed, then runs offline — quickstart + curated tests + recorded Decision-parity cases, honest PASS/FAIL, no transaction). After the one-time install the run needs no network, wallet, signing or secrets: it simulates the exact quota edge (accept) and the +1-wei over-edge (reject with remediation), reconciles the boundary/control pair wei-exactly, then shows a 1-wei tamper flipping the verdict to mismatch.',
    keywords: 'quickstart judge-repro offline run clone install repro',
    source: 'docs/QUICKSTART.md',
  },
  {
    id: 'npm-sdk',
    category: 'Using it',
    question: 'What do I get from npm install gaspass-sdk?',
    answer: 'The compiled SDK, the gaspass-preflight CLI (exit 0 accept / 2 reject / 3 limited / 1 usage error; offline, sends no transaction), and the SDK guides (preflight, reconcile, simulation, explainability, integration, forecast, policy optimizer, ERC-7677 paymaster RPC). Registry/paymaster addresses are config, never hardcoded defaults; the SDK never takes a raw private key.',
    keywords: 'npm install sdk preflight cli package',
    source: 'sdk/README.md',
  },
  {
    id: 'demo-vs-live',
    category: 'Using it',
    question: 'What do LIVE, DEMO and UNKNOWN mean in this dashboard?',
    answer: 'LIVE only when the live adapter is selected AND this session’s RPC check actually answered connected; DEMO is fixed sample data (no chain is read); UNKNOWN means the current state cannot be stated — pending, disconnected or errored reads render UNKNOWN/error panels rather than stale or invented data. Environment, RPC connection, configured-address verification and the historical verified record are separate axes and are never merged into one HEALTHY.',
    keywords: 'live demo unknown rpc connected labels trust',
    source: 'docs/FAQ.md',
  },
] as const;

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

/** Judge vocabulary -> entry vocabulary. Keys and values are tokens. */
const SYNONYMS: Record<string, readonly string[]> = {
  bundler: ['bundler', 'handleops', 'transport', 'submit'],
  submit: ['submit', 'submitted', 'bundler', 'handleops'],
  stream: ['streams', 'r23'],
  streams: ['streams', 'r23'],
  r23: ['r23', 'streams'],
  hacked: ['compromised', 'drain'],
  compromise: ['compromised'],
  audit: ['audit', 'audited', 'slither'],
  verify: ['verify', 'reconcile', 'proof'],
  proof: ['proof', 'verify', 'reconcile', 'live'],
  install: ['install', 'npm', 'quickstart'],
  cost: ['cost', 'gas', 'budget', 'quota'],
  price: ['cost', 'gas', 'budget'],
  native: ['native', 'willpay'],
  willpay: ['willpay', 'native'],
  mainnet: ['mainnet', 'production', 'testnet'],
  agent: ['agent', 'scoped', 'grant'],
  race: ['concurrent', 'reservation', 'overshoot'],
  concurrent: ['concurrent', 'reservation'],
};

/** Lowercase, fold r-23 -> r23, split on non-alphanumerics. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/r-23/g, 'r23')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

function expand(token: string): readonly string[] {
  return SYNONYMS[token] ?? [token];
}

export interface FaqSearchResult {
  entry: FaqEntry;
  score: number;
}

/**
 * Ranked FAQ search. Every query token must match (AND semantics,
 * synonym-expanded) somewhere in question/keywords/category/answer;
 * matches score question 5, keywords 4, category 2, answer 1, plus a
 * phrase bonus when the whole query appears in the question. Empty
 * query returns all entries (authored order, score 0). Optional
 * category filter applies before ranking.
 */
export function searchFaq(
  query: string,
  category: FaqCategory | 'All' = 'All',
  entries: readonly FaqEntry[] = FAQ_ENTRIES,
): FaqSearchResult[] {
  const pool = category === 'All' ? entries : entries.filter((e) => e.category === category);
  const tokens = tokenize(query);
  if (tokens.length === 0) return pool.map((entry) => ({ entry, score: 0 }));
  const phrase = query.trim().toLowerCase();
  const results: FaqSearchResult[] = [];
  pool.forEach((entry, index) => {
    const fields = {
      question: new Set(tokenize(entry.question)),
      keywords: new Set(tokenize(entry.keywords)),
      category: new Set(tokenize(entry.category)),
      answer: new Set(tokenize(entry.answer)),
    };
    let score = 0;
    for (const token of tokens) {
      const variants = expand(token);
      const hit = (set: Set<string>) => variants.some((v) => set.has(v));
      if (hit(fields.question)) score += 5;
      else if (hit(fields.keywords)) score += 4;
      else if (hit(fields.category)) score += 2;
      else if (hit(fields.answer)) score += 1;
      else return; // AND semantics: one unmatched token excludes the entry
    }
    if (phrase.length > 2 && entry.question.toLowerCase().includes(phrase)) score += 10;
    // Stable tie-break on authored order via a tiny epsilon.
    results.push({ entry, score: score - index / 1000 });
  });
  return results.sort((a, b) => b.score - a.score);
}
