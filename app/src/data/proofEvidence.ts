/**
 * proofEvidence.ts — verification, decision, test and gas evidence for
 * the Proof & Verification Center (Phase 8.5.79, Sergeant 3).
 *
 * Pure data, no network, no adapter. This module covers the evidence
 * that `liveEvidence.ts` (Sergeant 2 — the six live UserOps and the
 * monitor snapshot) does NOT: deployment verification, B2 provenance,
 * the D1–D10 decision rows, test-suite results, and gas benchmarks.
 * The two modules are complementary; the Proof screen imports both
 * and never duplicates a value between them.
 *
 * Every section names its source file. Nothing here is measured by
 * this phase — it is all copied from the cited verification reports,
 * and the test file `proofEvidence.test.ts` re-checks the internal
 * arithmetic (gas splits, size margins, count sums) from the raw
 * values, never from a hardcoded verdict.
 */
import type { Address } from 'viem';

/** Explorer base for Pharos Atlantic Testnet. */
export const EXPLORER_BASE = 'https://atlantic.pharosscan.xyz';
export const explorerTx = (hash: string): string => `${EXPLORER_BASE}/tx/${hash}`;
export const explorerAddress = (address: string): string =>
  /^0x[0-9a-fA-F]{40}$/.test(address) ? `${EXPLORER_BASE}/address/${address}` : EXPLORER_BASE;

/* ------------------------------------------------------------------ */
/* Repository / branch facts                                           */
/* ------------------------------------------------------------------ */

export const REPO_FACTS = {
  /** The commit the live deployment was built from and verified against. */
  deployedCommit: '91998ce18955f1b12cdc593f8668a50d95ae4fbc',
  deployedCommitShort: '91998ce',
  /** Phase 8.5.78 (feature expansion) base commit. */
  phase178Base: 'a0837db',
  /** This phase's branch (isolated worktree). */
  phase179Branch: 'phase-8579-ui-ux',
  /** Phase 8.5.78 worktree branch (for reference). */
  phase178Branch: 'phase-8578-feature-expansion',
  /** Main repo HEAD is unchanged by this phase (frontend only). */
  mainRepoHeadUnchanged: true,
} as const;

/* ------------------------------------------------------------------ */
/* Deployment verification — VerifyDeployment 24/0/0                   */
/* ------------------------------------------------------------------ */

export const VERIFY_DEPLOYMENT = {
  script: 'scripts/VerifyDeployment.s.sol',
  result: 'DEPLOYMENT VERIFIED',
  pass: 24,
  failures: 0,
  warnings: 0,
  /** 25 PASS lines per log = 24 checks + header. */
  passLinesPerLog: 25,
  rpcs: ['public Atlantic RPC', 'Alchemy'] as const,
  phase: 'Phase 8.5.74 (per-policy unit funding)',
  note: 'Verified on BOTH RPCs, exit 0, check lines identical. The 8.5.73 run had the same 24/0/0; the 8.5.71 partial deployment correctly did NOT meet it (22 PASS / 0 failures / 2 warnings — the deployment was still partial, as in 8.5.70).',
  source: '~/workspace/8574-unit-fund-fix/coordinator/Coordinator_Verification_Report.md; ~/workspace/8574-unit-fund-fix/s2/S2_Verification_Report.md §6',
} as const;

/* ------------------------------------------------------------------ */
/* B2 provenance — P3 PASS, P4 9/9 MATCH                               */
/* ------------------------------------------------------------------ */

export const B2_VERIFICATION = {
  p3: {
    verdict: 'PASS',
    title: 'Manifest carries both B2 provenance fields',
    detail:
      'deployments/atlantic-testnet.json contains streamControllerCodehash: null and streamControllerDeploymentTx: null — correctly null for streams-off (streamsEnabled false, streamController null). Known wart (unchanged from 8.5.72/8.5.73): broadcastArtifact still names the run-latest.json pointer; the record carries no per-contract codehash/tx fields and no unit fields — the unit lives in the pinned S1 artifact and the S2 files.',
  },
  p4: {
    verdict: '9/9 MATCH',
    title: 'Independent re-derivation from the HEAD 91998ce build',
    detail:
      'On-chain code fetched fresh from the public RPC AND Alchemy for all 9 contracts — the two paths agree byte-for-byte on all 9. Expected code derived from the local out/ build at HEAD 91998ce. Singleton 6/6 + unit 3/3 = 9/9 MATCH. Codehashes unchanged from 8.5.72/8.5.73 (no redeploy — the unit was funded in place).',
    singletonMatch: '6/6',
    unitMatch: '3/3',
  },
  source: '~/workspace/8574-unit-fund-fix/s2/S2_Verification_Report.md §8',
} as const;

/* ------------------------------------------------------------------ */
/* Decisions D-1–D-10 (proof ledger)                                   */
/* ------------------------------------------------------------------ */

export type DecisionStatus = 'P' | 'C' | 'NP' | 'R' | 'S' | 'D';
export const DECISION_STATUS_LABEL: Record<DecisionStatus, string> = {
  P: 'PROVEN',
  C: 'CONDITIONAL',
  NP: 'NOT PROVEN',
  R: 'REFUTED',
  S: 'SPECIFIED',
  D: 'DISCHARGED',
};

export interface DecisionRow {
  id: string;
  status: DecisionStatus;
  note: string;
}

/**
 * D-1–D-10 from the proof ledger (Phase 8.5.9 base §4.3, carried into
 * the 8.5.14 ledger). Statuses are the ledger's own letters —
 * including the uncomfortable ones (D-3 REFUTED as stated, D-6 NOT
 * PROVEN). The 8.5.14 headline is 169 ids: P61 / C50 / NP14 / R17 /
 * S13 / D14 — verdict stays FAIL until a closer passes.
 */
export const DECISIONS_D1_D10: readonly DecisionRow[] = [
  { id: 'D-1', status: 'C', note: 'Closer (b) adopted; float rule restated in code (S1-10). The float-invariant D-1 restated in the derivation doc is a different D-1 — see derivation-doc §0.' },
  { id: 'D-2', status: 'P', note: 'Unchanged.' },
  { id: 'D-3', status: 'R', note: 'REFUTED as stated (omits the direct-deposit term). Restatement → D-3r (corrected bound, CONDITIONAL).' },
  { id: 'D-4', status: 'C', note: '0.00403 margin must NOT be used (U-7g bound ~0.0603 gross).' },
  { id: 'D-5', status: 'C', note: 'Unchanged. Timelock still pending — guardian asymmetry (pause but not unpause) is fail-closed by design until then.' },
  { id: 'D-6', status: 'NP', note: 'Unchanged. NOT PROVEN — ADDON_GAS 90,600 remains PROVISIONAL; the funding-gate sizing depends on it.' },
  { id: 'D-7', status: 'C', note: 'Unchanged (FG-7 now implemented — see CHG-2 — but D-7’s own conditions unchanged).' },
  { id: 'D-8', status: 'C', note: 'Unchanged.' },
  { id: 'D-9', status: 'C', note: 'Unchanged. Residual accepted: 0.0406286 ether/unit (deployment record notes).' },
  { id: 'D-10', status: 'P', note: 'Formula PROVEN; coefficients CONDITIONAL (Annex D). Drift recalibrated on the landed tree: steady-state error 1,030 gas/op, first-op 2,722, cumulative SHORT_obs after 5 ops 6,842 gwei — inside the 11,000 budget (62%). OE1_POST_OP_TAIL_GAS recalibrated 16,000 → 16,800 (authorised).' },
] as const;

export const PROOF_LEDGER_HEADLINE = {
  phase: 'Phase 8.5.14 (Closer 13)',
  totalIds: 169,
  proven: 61,
  conditional: 50,
  notProven: 14,
  refuted: 17,
  specified: 13,
  discharged: 14,
  verdict: 'FAIL until a closer passes',
  source: 'docs/archive/PHASE_8_5_14_PROOF_LEDGER.md',
} as const;

/* ------------------------------------------------------------------ */
/* Test evidence — current counts (Foundry 8.5.97, SDK/app current)       */
/* ------------------------------------------------------------------ */

export const TEST_EVIDENCE = {
  foundry: {
    passed: 1_954,
    failed: 0,
    skipped: 0,
    total: 1_954,
    note: 'Current: 1,954/0/0 (124 suites, exit 0, fully green; +12 QuotaMaximalConfig maximal-configuration tests 2026-12-13 (live on quota unit only; legacy advisory-only), +22 Round 8 defender/allowlist/timelock-readiness, +13 Round 6 quota-retroactive, +26 Round 4 contracts-deepening incl. 4 willPay/native invariants, +35 native willPay adapter tests Phase 8.5.97, +37 ScopedAuthorization scope-enforcement, +29 Day 1 S1-02/03/04 security-fix tests, +37 R-23 cumulative-loss/redeploy-readiness tests, +15 DeployFullStackUnit G-1 tests, +34 Gap 4 GasPassNativeSponsor tests, +48 Gap 2 R-23/streams hardening tests 2026-12-12, +5 net A-Z audit S1 tests, +12 improve2 native-prep tests, +4 bug-hunt tests, +30 native-sponsor lifecycle tests). The former 56 failures + 2 skips were 21 test-rig setup + 35 outdated expectations, zero contract bugs.',
  },
  quotaProof: {
    scenarios: '16/16 PASS',
    tests: '53/53',
    note: '16 named scenarios covered by 26 scenario tests + 13 adversarial + 13 gas + 1 fully-configured deadlock pin (= 53). Anvil real-tx evidence for scenarios 1, 2, 4, 5, 6, 11, 14, 16 (scripts/QuotaProofSim.s.sol).',
  },
  sdk: {
    vitest: '1,091/1,091',
    note: 'Current SDK suite: 1,091/1,091 (58 files; +8 A-Z fix 2026-12-16 regression tests in 1 new file (typedData tamper-check, CLI numeric bounds, forecast/doctor self-reject), published in v0.1.36; published npm v0.1.36 suite 1,091/1,091 — the +31 bug-hunt 2026-12-16 regression tests shipped in v0.1.35; the +61 tests since shipped in v0.1.36 (1,091 = published); — the +115 tests since v0.1.31 (doctor/verify + A-Z/bug-hunt regressions + water-level warning + sponsor-audit CLI + preview-parity + audit-fix S3 gate/script regressions) shipped in v0.1.32; the +18 tests since v0.1.32 shipped in v0.1.33; the reconcile sighting-agreement fix shipped in v0.1.34 (999 published then; repo 1,030 shipped in v0.1.35, now 1,091 shipped in v0.1.36 (= published)); previous v0.1.31 suite was 866, v0.1.30 suite was 814) (ERC-7677 paymaster RPC + ERC-7769 bundler identity; bundler transport live-proven via self-hosted loopback shim 2026-12-13, bundle tx 0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c, no public bundler); build/typecheck exit 0.',
  },
  app: {
    typecheck: 'exit 0',
    build: 'exit 0',
    optimizer: '21/21',
    rejections: '7/7',
    intelligence: '49/49',
    evidence: '151/151',
    proof: '79/79',
    hardening: '127/127',
    simulation: '20/20',
    note: 'Current app battery: 1,931/1,931 checks (34 suites; recount 2026-12-16: 2,083 + 7 website regression checks + 10 improve2 palette/a11y checks = 2,100, then −225 AI Intelligence Suite removal = 1,875, then +5 RPC banner regression checks = 1,880, then +7 bug-hunt regression checks = 1,887, then +5 bug-hunt 08:30 checks = 1,892, then +3 bug-hunt 10:30 checks = 1,895, then +2 fix-all round-2 checks (StatusBar UNKNOWN wording + chart segment sanitize) = 1,897, then +10 A-Z bug-hunt 2026-12-16 checks = 1,907, then +4 bug-hunt round-2 a11y/audit-script checks = 1,911, then +20 A-Z fix detector checkpoint fail-closed checks = 1,931; Verify-All 37/37, hex 50/50, designSystem 219/219), typecheck/build exit 0.',
  },
  source: 'Current gate counts (2026-12-16 A-Z fix integration recount; SDK 1,091 / app 1,931)',
} as const;

/* ------------------------------------------------------------------ */
/* Gas benchmarks — Phase 8.5.78 base, QuotaEngine re-measured 8.5.84                            */
/* ------------------------------------------------------------------ */

export const GAS_BENCHMARKS = {
  fullOp: { total: 1_118_202, reserve: 354_810, validate: 226_866, postOp: 536_526 },
  release: 76_050,
  releaseAll10: 419_036,
  reserveWarm: 294_986,
  validateNoReservation: 230_588,
  postOpNoReservation: 459_369,
  markValidated: 30_949,
  settleDirect: 112_613,
  engineCheckFullyConfigured: 105_686,
  engineCheckRealistic: 57_109,
  engineConsumeFullyConfiguredFirstWrite: 243_636,
  engineConsumeRealistic: 88_010,
  source: 'reports/GAS_BENCHMARK_REPORT.md; Phase 8.5.84 realistic check re-measurement',
} as const;

/* ------------------------------------------------------------------ */
/* Contract sizes (forge build --sizes, solc 0.8.24, optimizer 200)   */
/* ------------------------------------------------------------------ */

export const CONTRACT_SIZES = {
  eip170Limit: 24_576,
  /** The LIVE paymaster (HEAD 91998ce build) — 23,520 B, 1,056 B margin.
   *  Coordinator-verified by eth_getCode on both paymasters (Phase 8.5.77
   *  audit). The earlier 24,562 B / 14 B figure was stale and is retired;
   *  it survives only in historical phase records. */
  livePaymaster: 23_520,
  livePaymasterMargin: 1_056,
  /** Local 8.5.78 build (lib stipend constants changed; nothing redeployed). */
  phase178: {
    paymaster: 23_520,
    lib: 22_545,
    registry: 18_461,
    defender: 11_363,
    quotaEngine: 22_872,
    scopedAuthorization: 7_716,
  },
  source: 'docs/archive/FEATURE_EXPANSION_REPORT.md §4 (sizes); live paymaster re-verified by eth_getCode, Phase 8.5.77 audit',
} as const;

/* ------------------------------------------------------------------ */
/* Deployment addresses — the live record, for the Proof screen.       */
/* Copied from the filled deployment record (in-repo since 8.5.87).    */
/* Sourced via S2's                                                    */
/* liveEvidence.ts LIVE_ADDRESSES for the unit/live-account rows; the  */
/* singleton rows below are the deployment record's own values.        */
/* ------------------------------------------------------------------ */

export interface DeploymentContractRow {
  contract: string;
  address: Address | null;
  note: string;
}

export const DEPLOYMENT_CONTRACTS: readonly DeploymentContractRow[] = [
  { contract: 'EntryPoint v0.7.0 (canonical)', address: '0x0000000071727De22E5E9d8BAf0edAc6f37da032', note: 'Canonical address, same on every chain.' },
  { contract: 'GasPassRegistry', address: '0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e', note: 'Singleton registry — serves every policy.' },
  { contract: 'GasPassPaymaster (singleton)', address: '0x1cd0503bacfa3de01239c38987308c718a67e50e', note: 'Funded 5 ether EntryPoint deposit + 1 ether stake / 86,400 s.' },
  { contract: 'GasPassPaymaster (per-policy unit)', address: '0x0430bd041cFdc7b151b306644afcc7a9af0af5fc', note: 'Funded 2 ether and activated (Phase 8.5.74). From the 8.5.74 S3 live snapshots (s3/live_snapshot.json).' },
  { contract: 'SelfDefendingController', address: '0x11b6d8c46f3ea863bd29415f96f19d58d59fc68b', note: 'Defender for the singleton unit.' },
  { contract: 'GasPassNFT', address: '0xe87176463ce09285a129d05a7eacca053b15d739', note: 'Entitlement token.' },
  { contract: 'SponsorshipReservation', address: '0xc65bee0c4c8a5a359270c987acc6b3c43ddee493', note: 'Singleton reservation contract.' },
  { contract: 'GasPassWillPayPolicy (native adapter)', address: '0x044636d5c9c8c1d8061facbba4722183f3242dfa', note: 'Deployed 2026-12-11 as an own-funded policy ledger — Decision 0/8/9 parity only; holds no funds, pays no gas. The funded live native sponsor is GasPassNativeSponsor below.' },
  { contract: 'GasPassNativeSponsor (Track 1)', address: '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3', note: 'Deployed 2026-12-12, source verified, cap 10 gwei. Organizer locked 205 PROS 2026-12-13 (lock tx 0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8, block 34,574,573); 21 type-0x53 sponsored cumulative (2 Dec-13 + 6 M + 5 F Dec-15 + 8 round-3 Dec-16; boundary status 0, control status 1), sender delta 0 wei on all 21, fees 0.002149196 PROS, 204.997850804 PROS locked after, budgets 0/0 fail-closed.' },
  { contract: 'GasStreamController (R-23 closure unit)', address: '0xC4BEA0629FE24b7d04C597F978745420d0801043', note: 'Deployed on the latched R-23 closure unit only (streams ON there, 2026-12-12); streams OFF / no controller on the singleton, per-policy, proof, full-stack and quota units.' },
  { contract: 'TrustRegistry', address: null, note: 'NOT DEPLOYED — dormant; zero references outside ConfigureGasPass / VerifyDeployment.' },
  { contract: 'Policy (singleton)', address: '0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3', note: 'policyId (bytes32), not an address — the singleton policy.' },
  { contract: 'Deployer / admin / owner', address: '0xbff6ac7d106a8ce6c37f525dca59a8f7f1a19e54', note: 'Wallet A holds all keys/roles until timelock handover (P-6 single-operator interim). Guardian: null.' },
] as const;
