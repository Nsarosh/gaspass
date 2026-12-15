/**
 * judgePath.ts — Day 2 UX: first-screen proof + "Verify in 2 minutes".
 *
 * Pure data + pure derivations (no React, no network), so the honesty
 * rules are unit-tested (judgePath.test.ts):
 * - The environment word is LIVE only when the live adapter is selected
 *   AND the RPC check has actually answered "connected". Pending,
 *   disconnected, or errored live reads are UNKNOWN — never LIVE.
 * - Demo is always DEMO, whatever any record says.
 * - Every judge step links to evidence that exists in this repo or in
 *   the app itself; steps say what they do NOT prove.
 */

export type EnvironmentKind = 'live' | 'demo' | 'unknown';

export const ENVIRONMENT_LABEL: Record<EnvironmentKind, string> = {
  live: 'LIVE',
  demo: 'DEMO',
  unknown: 'UNKNOWN',
};

export const ENVIRONMENT_DEFINITION: Record<EnvironmentKind, string> = {
  live: 'Live environment and the RPC check answered connected. Values labelled on-chain were read from the configured Atlantic contracts in this session.',
  demo: 'Demo environment: fixed sample data for UI development. No chain is read; nothing on screen is a live value.',
  unknown:
    'Current state cannot be stated: the RPC check is pending, disconnected, or errored. Panels show UNKNOWN / error states rather than stale or invented data.',
};

/**
 * Derive the one environment word shown across routes.
 * `connectionStatus` is the adapter connection read for THIS session
 * (null = not answered yet).
 */
export function deriveEnvironmentKind(input: {
  source: 'live' | 'demo';
  connectionStatus: 'connected' | 'disconnected' | 'error' | null;
  connectionLoading?: boolean;
}): EnvironmentKind {
  if (input.source === 'demo') return 'demo';
  if (input.connectionLoading || input.connectionStatus === null) return 'unknown';
  return input.connectionStatus === 'connected' ? 'live' : 'unknown';
}

const REPO = 'https://github.com/Nsarosh/gaspass/blob/main';

export interface JudgeStep {
  /** Short imperative title. */
  title: string;
  /** Suggested time budget, e.g. "30 s". */
  budget: string;
  /** What to do / what it shows. */
  detail: string;
  /** What this step does NOT prove (honesty boundary). */
  notProven: string;
  /** In-app hash route or external URL. */
  href: string;
  linkLabel: string;
  external: boolean;
}

/** Guided judge path. Total budget ≈ 2 minutes. */
export const JUDGE_STEPS: readonly JudgeStep[] = [
  {
    title: 'Read the first-screen proof',
    budget: '30 s',
    detail:
      'Overview first screen: environment word (LIVE / DEMO / UNKNOWN), the Dec-13 live-proofs strip (op6 self-hosted bundler + maximal QuotaEngine quota unit, outside the I1 ledger), the five I1-ledger UserOps (op1–op5), the computed I1 identity, and the live paymaster size margin — each value names its source.',
    notProven:
      'The five ledger ops plus the Dec-13 proofs are a bounded verified record, not full history (no indexer); I1 totals cover op2–op5 only. LIVE describes this session\u2019s RPC, not the historical record.',
    href: '#/overview',
    linkLabel: 'Overview',
    external: false,
  },
  {
    title: 'Open Proof & Verification',
    budget: '30 s',
    detail:
      'Deployment record, per-op accounting (realised + unspent = settled, computed in-app), VerifyDeployment 24/0/0, contract sizes, and the limitations tab.',
    notProven:
      'PostOpRevertReason live decoding has no live instance and is not claimed; R-23 is CLOSED on the closure unit only, OPEN-but-unarmed on legacy units.',
    href: '#/proof',
    linkLabel: 'Proof & Verification',
    external: false,
  },
  {
    title: 'Spot-check one hash',
    budget: '30 s',
    detail:
      'Pick op4 (real target call, direct handleOps) in the Transaction Explorer or on the Atlantic explorer and compare status, block, and logs with the record.',
    notProven:
      'Direct handleOps (op1–op5) proves the paymaster path, not a public bundler; op6 proved only our own loopback shim — no public bundler is claimed.',
    href: '#/transactions',
    linkLabel: 'Transaction Explorer',
    external: false,
  },
  {
    title: 'Run the one-command repro',
    budget: '30 s to start',
    detail:
      'Clone the repo and run ./judge-repro.sh (quickstart + curated tests + Decision parity; no wallet, signing, secrets, or transaction). Preflight CLI: sdk/PREFLIGHT_CLI.md.',
    notProven:
      'Offline repro proves simulator/explainability parity at the quota edge; it does not re-prove the live deployment — that is steps 1–3.',
    href: `${REPO}/judge-repro.sh`,
    linkLabel: 'judge-repro.sh in repo',
    external: true,
  },
  {
    title: 'Read the limits before scoring depth',
    budget: 'as needed',
    detail:
      'docs/LIMITATIONS.md and docs/EVALUATOR_CHECKLIST.md map every claim to its evidence file, hash, or command.',
    notProven:
      'No production-ready claim: R-23 closed on the closure unit only (legacy OPEN-unarmed), streams OFF on dashboard-read units, QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units, detector feed browser-local/bounded on Sponsor/AI screens only (no hosted backend/indexer/background monitor; D2 episodes unavailable), agent audits only.',
    href: `${REPO}/docs/LIMITATIONS.md`,
    linkLabel: 'LIMITATIONS.md',
    external: true,
  },
] as const;

export interface LimitationRow {
  title: string;
  detail: string;
}

/** Honest limitations summary — same facts as docs/LIMITATIONS.md. */
export const LIMITATIONS_SUMMARY: readonly LimitationRow[] = [
  {
    title: 'R-23 closed-scoped',
    detail: 'CLOSED on the R-23 closure unit only (2026-12-12, latch on, streams ON there); OPEN-but-unarmed on old units, residual on legacy/unlatched units. See Proof & Verification → Limitations.',
  },
  {
    title: 'Streams OFF on dashboard-read units',
    detail: 'Streams are ON only on the R-23 closure unit; the singleton/unit/proof units this dashboard reads keep streams OFF and settle from base quota.',
  },
  {
    title: 'QuotaEngine maximal live on quota unit only; advisory-only on legacy units',
    detail:
      'Maximal live on quota unit only (0x73570EC757E9d7a717E1f5B485874C8146299D2A, 2026-12-13, streams OFF, proof success, consumed 1,018,738,000,000,000 wei); on legacy/dashboard-read units the maximal engine remains advisory-only (old gas stipends); quota figures come from legacy registry/paymaster reads.',
  },
  {
    title: 'No indexer; bundler self-hosted only',
    detail:
      'op1–op5 are stated as direct-handleOps history (bundler unproven for those ops); op6 (2026-12-13) proved the self-hosted bundler path live (bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, success=true, sender spent 0; no public bundler).',
  },
  {
    title: 'Detector feed is browser-local and bounded',
    detail:
      'It scans live only while Sponsor Intelligence / Risk Signals are open (singleton plus unit/proof paymasters when configured, registry, defender, EntryPoint; labelled window, UNKNOWN on failure/empty) — no hosted backend, indexer, or background monitoring, and detector-inferred D2 episodes remain unavailable. The monitor snapshot elsewhere is a dated historical record (2026-12-11 ~04:04 Dhaka, pinned block 34,357,252), not refreshed by the feed; detector/monitor/gaspass_monitor.py is the separate daemon.',
  },
  {
    title: 'Full-stack unit: grant registered, op5 proven',
    detail:
      'Per-operation target/selector enforcement is live with registered grants on the minimal proof unit (paymaster 0x39786a85EB2A5f5199B6D8423Ca9f16e26C178E4, defender/stream/reservation absent) and the full-stack unit (paymaster 0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7, defender + reservation, streams OFF), deployed 2026-12-12 with grant registered (tx 0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f, block 34,439,906) and op5 sponsored run(1) UserOp proven via direct handleOps (tx 0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1, block 34,440,348, success=true, actualGasCost 680,425 gwei, I1 wei-exact; bundler unproven); singleton/unit remain scope-blind. See docs/LIMITATIONS.md #13/#14.',
  },
] as const;
