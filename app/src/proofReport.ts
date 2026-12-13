/**
 * proofReport.ts — exportable / printable / shareable Proof Report.
 *
 * Pure derivations over the verified evidence record
 * (`data/liveEvidence.ts` + `data/proofEvidence.ts`): no React, no
 * network, no adapter. The exported JSON is assembled from exactly the
 * values the Proof & Verification screen renders, with the I1 identity
 * COMPUTED per op and in total — never a hardcoded PASS.
 *
 * Honesty rules:
 * - The report labels itself an EVIDENCE RECORD (verified historical
 *   deployment record). It is not a live feed and not demo data, and
 *   `generatedAt` is only the export timestamp, never a chain read.
 * - Bigint amounts are serialized as decimal strings (gwei, plus wei
 *   where exactness matters) so no precision is lost to JSON numbers.
 * - Open limitations travel with the report; an export that dropped
 *   them would misrepresent the record.
 */
import {
  LIVE_EVIDENCE_DATE,
  LIVE_EVIDENCE_SOURCE,
  LIVE_OPS,
  MONITOR_SNAPSHOT,
  OPEN_LIMITATIONS,
  accountingTotals,
  explorerTxUrl,
  opAccounting,
} from './data/liveEvidence.ts';
import {
  B2_VERIFICATION,
  CONTRACT_SIZES,
  DECISIONS_D1_D10,
  DECISION_STATUS_LABEL,
  DEPLOYMENT_CONTRACTS,
  PROOF_LEDGER_HEADLINE,
  REPO_FACTS,
  TEST_EVIDENCE,
  VERIFY_DEPLOYMENT,
  explorerAddress,
} from './data/proofEvidence.ts';

export const PROOF_REPORT_SCHEMA = 'gaspass.proof-report/1';

export const PROOF_REPORT_LABEL =
  'EVIDENCE RECORD — verified Pharos Atlantic deployment record. Not a live feed, not demo data. generatedAt is the export time only; no chain read was performed to produce this file.';

/* ------------------------------------------------------------------ */
/* Shareable proof-tab deep links: #/proof?tab=userops                 */
/* ------------------------------------------------------------------ */

export type ProofTabId = 'deployment' | 'userops' | 'verification' | 'tests' | 'limitations';

export const PROOF_TAB_IDS: readonly ProofTabId[] = [
  'deployment',
  'userops',
  'verification',
  'tests',
  'limitations',
];

/** Parse the proof tab from a location hash; unknown/absent → deployment. */
export function parseProofTab(hash: string): ProofTabId {
  const query = hash.split('?')[1] ?? '';
  const tab = new URLSearchParams(query).get('tab');
  return PROOF_TAB_IDS.includes(tab as ProofTabId) ? (tab as ProofTabId) : 'deployment';
}

/** Absolute share link for one proof tab, from any current page URL. */
export function proofShareUrl(pageUrl: string, tab: ProofTabId): string {
  const base = pageUrl.split('#')[0];
  return `${base}#/proof?tab=${tab}`;
}

/* ------------------------------------------------------------------ */
/* Report assembly                                                     */
/* ------------------------------------------------------------------ */

const gwei = (v: bigint): string => v.toString();
const weiFromGwei = (v: bigint): string => (v * 1_000_000_000n).toString();

export interface ProofReport {
  schema: typeof PROOF_REPORT_SCHEMA;
  label: string;
  generatedAt: string;
  network: { name: string; chainId: number; testnet: true };
  deployedCommit: string;
  evidenceSource: string;
  evidenceDate: string;
  verifyDeployment: {
    script: string;
    result: string;
    pass: number;
    failures: number;
    warnings: number;
    phase: string;
    source: string;
  };
  b2Provenance: { p3: string; p4: string; source: string };
  liveUserOps: Array<{
    tag: string;
    paymasterKind: string;
    paymaster: string;
    policyId: string;
    userOpHash: string;
    nonce: number;
    bundleTx: { hash: string; block: number; gasUsed: number; status: number; explorerUrl: string };
    reserveTx: { hash: string; block: number; gasUsed: number; explorerUrl: string };
    outcome: string;
    failureReason: string | null;
    /** Computed I1 row; null when no settlement exists (op1). */
    i1: {
      realisedGwei: string;
      unspentReserveGwei: string;
      settledGwei: string;
      differenceGwei: string;
      identityHolds: boolean;
      releasedGwei: string;
      settledWei: string;
    } | null;
  }>;
  i1Totals: {
    settledOps: number;
    realisedGwei: string;
    unspentReserveGwei: string;
    settledGwei: string;
    differenceGwei: string;
    identityHolds: boolean;
    releasedGwei: string;
    residueGwei: string;
  };
  contracts: Array<{ contract: string; address: string | null; note: string; explorerUrl: string | null }>;
  contractSizes: { livePaymasterBytes: number; marginBytes: number; eip170LimitBytes: number; source: string };
  decisions: Array<{ id: string; status: string; statusLabel: string; note: string }>;
  proofLedger: { phase: string; totalIds: number; verdict: string; source: string };
  testEvidence: {
    foundry: string;
    sdk: string;
    app: string;
    note: string;
  };
  monitorSnapshot: {
    label: string;
    runDateDhaka: string;
    pinnedBlock: number;
    verdict: string;
    attention: boolean;
    attentionReason: string;
  };
  openLimitations: Array<{ id: string; title: string; body: string }>;
  disclosures: string[];
}

export function buildProofReport(generatedAtIso: string): ProofReport {
  const totals = accountingTotals();
  const difference = totals.realisedGwei + totals.unspentGwei - totals.settledGwei;
  return {
    schema: PROOF_REPORT_SCHEMA,
    label: PROOF_REPORT_LABEL,
    generatedAt: generatedAtIso,
    network: { name: 'Pharos Atlantic Testnet', chainId: 688689, testnet: true },
    deployedCommit: REPO_FACTS.deployedCommit,
    evidenceSource: LIVE_EVIDENCE_SOURCE,
    evidenceDate: LIVE_EVIDENCE_DATE,
    verifyDeployment: {
      script: VERIFY_DEPLOYMENT.script,
      result: VERIFY_DEPLOYMENT.result,
      pass: VERIFY_DEPLOYMENT.pass,
      failures: VERIFY_DEPLOYMENT.failures,
      warnings: VERIFY_DEPLOYMENT.warnings,
      phase: VERIFY_DEPLOYMENT.phase,
      source: VERIFY_DEPLOYMENT.source,
    },
    b2Provenance: {
      p3: B2_VERIFICATION.p3.verdict,
      p4: B2_VERIFICATION.p4.verdict,
      source: B2_VERIFICATION.source,
    },
    liveUserOps: LIVE_OPS.map((op) => {
      const a = opAccounting(op);
      return {
        tag: op.tag,
        paymasterKind: op.paymasterKind,
        paymaster: op.paymaster,
        policyId: op.policyId,
        userOpHash: op.userOpHash,
        nonce: op.nonce,
        bundleTx: {
          hash: op.handleOpsTx.hash,
          block: op.handleOpsTx.block,
          gasUsed: op.handleOpsTx.gasUsed,
          status: op.handleOpsTx.status,
          explorerUrl: explorerTxUrl(op.handleOpsTx.hash),
        },
        reserveTx: {
          hash: op.reserveTx.hash,
          block: op.reserveTx.block,
          gasUsed: op.reserveTx.gasUsed,
          explorerUrl: explorerTxUrl(op.reserveTx.hash),
        },
        outcome: op.outcome,
        failureReason: op.failureReason,
        i1:
          a === null
            ? null
            : {
                realisedGwei: gwei(a.realisedGwei),
                unspentReserveGwei: gwei(a.unspentGwei),
                settledGwei: gwei(a.settledGwei),
                differenceGwei: gwei(a.differenceGwei),
                identityHolds: a.identityHolds,
                releasedGwei: gwei(a.releasedGwei),
                settledWei: weiFromGwei(a.settledGwei),
              },
      };
    }),
    i1Totals: {
      settledOps: totals.settledOps,
      realisedGwei: gwei(totals.realisedGwei),
      unspentReserveGwei: gwei(totals.unspentGwei),
      settledGwei: gwei(totals.settledGwei),
      differenceGwei: gwei(difference),
      identityHolds: difference === 0n,
      releasedGwei: gwei(totals.releasedGwei),
      residueGwei: gwei(totals.residueGwei),
    },
    contracts: DEPLOYMENT_CONTRACTS.map((row) => ({
      contract: row.contract,
      address: row.address,
      note: row.note,
      explorerUrl: row.address ? explorerAddress(row.address) : null,
    })),
    contractSizes: {
      livePaymasterBytes: CONTRACT_SIZES.livePaymaster,
      marginBytes: CONTRACT_SIZES.livePaymasterMargin,
      eip170LimitBytes: CONTRACT_SIZES.eip170Limit,
      source: CONTRACT_SIZES.source,
    },
    decisions: DECISIONS_D1_D10.map((d) => ({
      id: d.id,
      status: d.status,
      statusLabel: DECISION_STATUS_LABEL[d.status],
      note: d.note,
    })),
    proofLedger: {
      phase: PROOF_LEDGER_HEADLINE.phase,
      totalIds: PROOF_LEDGER_HEADLINE.totalIds,
      verdict: PROOF_LEDGER_HEADLINE.verdict,
      source: PROOF_LEDGER_HEADLINE.source,
    },
    testEvidence: {
      foundry: `${TEST_EVIDENCE.foundry.passed} passed / ${TEST_EVIDENCE.foundry.failed} failed / ${TEST_EVIDENCE.foundry.skipped} skipped`,
      sdk: TEST_EVIDENCE.sdk.vitest,
      app: TEST_EVIDENCE.app.note,
      note: TEST_EVIDENCE.source,
    },
    monitorSnapshot: {
      label: 'POINT-IN-TIME historical snapshot — not a live feed, not current monitoring',
      runDateDhaka: MONITOR_SNAPSHOT.runDateDhaka,
      pinnedBlock: MONITOR_SNAPSHOT.pinnedBlock,
      verdict: MONITOR_SNAPSHOT.verdict,
      attention: MONITOR_SNAPSHOT.attention,
      attentionReason: MONITOR_SNAPSHOT.attentionReason,
    },
    openLimitations: Object.entries(OPEN_LIMITATIONS).map(([id, l]) => ({
      id,
      title: l.title,
      body: l.body,
    })),
    disclosures: [
      'Streams are OFF on the dashboard-read live units; streams are ON only on the latched R-23 closure unit.',
      'R-23 is CLOSED on the closure unit only and OPEN-but-unarmed on legacy units; disclosed, not hidden.',
      'MED-1 is an accepted bound (B-1:1) by owner decision, not a fix.',
      'QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units (quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, proof success, consumed 1,018,738,000,000,000 wei); not validated maximally on legacy units.',
      'No public ERC-4337 bundler exists for Pharos Atlantic; live ops used direct EntryPoint.handleOps.',
      'PostOpRevertReason live decoding has no live instance and is not claimed.',
      'This export performs no chain read; verify hashes on the explorer before acting on them.',
    ],
  };
}

export function serializeProofReport(generatedAtIso: string): string {
  return `${JSON.stringify(buildProofReport(generatedAtIso), null, 2)}\n`;
}

/** `gaspass-proof-report-2026-12-12.json` from an ISO timestamp. */
export function proofReportFilename(generatedAtIso: string): string {
  const day = generatedAtIso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? `gaspass-proof-report-${day}.json`
    : 'gaspass-proof-report.json';
}
