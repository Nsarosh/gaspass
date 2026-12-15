/**
 * proofReport.ts — exportable / printable / shareable Proof Report.
 *
 * Pure derivations over the verified evidence record
 * (`data/liveEvidence.ts` + `data/proofEvidence.ts` +
 * `data/nativeProof.ts`, recomputed through `verifyAll.ts`): no
 * React, no network, no adapter. The exported JSON/Markdown is
 * assembled from exactly the values the Proof & Verification screen
 * renders — I1 identity, Judge Verify-All (record + labelled tamper
 * test) and the 13 native sponsored transactions all COMPUTED from
 * the same record — never a hardcoded PASS or a retyped count.
 * Imported only by the lazy Proof route, so the eager/homepage
 * bundle carries none of this.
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
import {
  NATIVE_DECLINE_BROADCASTS,
  NATIVE_DECLINE_DISCLOSURE,
  NATIVE_F_SEQUENCE_DISCLOSURE,
  NATIVE_LOCK,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeLockedAfterWei,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from './data/nativeProof.ts';
import { NATIVE_SPONSOR_PROOF, runVerifyAll, verifyAllSummary, type VerifyAllResult } from './verifyAll.ts';
import { parseTabParam } from './tabDeepLink.ts';

/** /2: adds verifyAll (record + tamper test), the 13 native
 *  sponsored records with locked/fees/budgets, and the explicit
 *  operator/multisig/audit/bundler/decline limitations. /1 fields
 *  are unchanged. */
export const PROOF_REPORT_SCHEMA = 'gaspass.proof-report/2';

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
  return parseTabParam(hash, PROOF_TAB_IDS, 'deployment');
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
  verifyAll: {
    label: string;
    record: VerifyAllExport;
    tamperTest: VerifyAllExport & { description: string; failedCheckIds: string[] };
  };
  nativeProof: {
    label: string;
    sponsor: string;
    registryCapGwei: number;
    lockTx: { hash: string; block: number; explorerUrl: string };
    lockedWei: string;
    lockedPros: string;
    cumulativeFeesWei: string;
    cumulativeFeesPros: string;
    remainingAfterRecordWei: string;
    remainingAfterRecordPros: string;
    /** No chain read is performed for this export — never restated. */
    presentDayLockedBalance: 'UNKNOWN';
    budgetsWei: { a: string; b: string };
    budgetsFailClosed: boolean;
    sponsoredCount: number;
    succeeded: number;
    revertedAsExpected: number;
    allSenderDeltaZero: boolean;
    fSequenceDisclosure: {
      attempts: number;
      landed: number;
      configBroadcasts: number;
      newSponsored: number;
      rejectedNotLanded: number;
      declinesBroadcast: number;
      declinesPreviewOnly: boolean;
      source: string;
    };
    declineBroadcasts: {
      date: string;
      landed: number;
      configBroadcasts: number;
      decisionsBroadcast: readonly number[];
      decisionsPreviewOnly: readonly number[];
      senderPaidWei: string;
      senderPaidPros: string;
      configOwnerPaidWei: string;
      lockedDeltaWeiEach: string;
      sponsoredCountUnchanged: number;
      extendedAttemptsHistorical: number;
      extendedLandedHistorical: number;
      transactions: Array<{
        decision: number;
        name: string;
        date: string;
        hash: string;
        block: number | null;
        status: number;
        gasUsed: number;
        senderPaidWei: string;
        lockedDeltaWei: string;
        explorerUrl: string;
      }>;
      source: string;
    };
    transactions: Array<{
      step: number;
      label: string;
      date: string;
      hash: string;
      block: number;
      status: number;
      expectedStatus: number;
      gasUsed: number;
      senderDeltaWei: string;
      feeWei: string;
      feePros: string;
      lockedAfterWei: string;
      lockedAfterPros: string;
      explorerUrl: string;
    }>;
    source: string;
  };
  openLimitations: Array<{ id: string; title: string; body: string }>;
  disclosures: string[];
}

interface VerifyAllExport {
  verdict: 'PASS' | 'FAIL';
  passed: number;
  failed: number;
  notApplicable: number;
  total: number;
  summary: string;
  checks: Array<{
    id: string;
    label: string;
    status: 'pass' | 'fail' | 'na';
    computed: string;
    expected: string;
    detail: string;
  }>;
}

function verifyAllExport(result: VerifyAllResult): VerifyAllExport {
  return {
    verdict: result.verdict,
    passed: result.passed,
    failed: result.failed,
    notApplicable: result.notApplicable,
    total: result.checks.length,
    summary: verifyAllSummary(result),
    checks: result.checks.map((c) => ({ ...c })),
  };
}

/** Limitations that must travel with every export, on top of
 *  OPEN_LIMITATIONS — an export that dropped any of these would
 *  misrepresent the record. */
const EXPORT_LIMITATIONS: Array<{ id: string; title: string; body: string }> = [
  {
    id: 'single-operator-key',
    title: 'Single operator key',
    body: 'Operations run under a single operator key (single-operator interim). There is no threshold signing protecting owner actions in the live record.',
  },
  {
    id: 'no-multisig-timelock',
    title: 'No multisig / timelock in the live record',
    body: 'No multisig and no timelock govern the deployed units in this record; timelock readiness is implemented/tested locally, undeployed with no signers.',
  },
  {
    id: 'no-external-audit',
    title: 'No external audit',
    body: 'No independent external audit exists. Audits in the repo are agent/model audits, labelled as such; they are not a substitute for an external audit.',
  },
  {
    id: 'no-public-bundler',
    title: 'No public bundler',
    body: 'No public ERC-4337 bundler exists for Pharos Atlantic. Live ops used direct EntryPoint.handleOps, plus one self-hosted loopback bundler shim proof (op6) — not a hosted or public service.',
  },
  {
    id: 'decline-decisions-4-7-preview-only',
    title: 'Decline Decisions 4/7 remain preview-only',
    body: 'Six decline broadcasts landed 2026-12-16 (Decisions 9/6/8/3/2/1, type 0x53, status 0, sender paid 0.000264732 PROS, locked delta 0 on all six; + 6 config set/restore). Decisions 4 (PerTxCapExceeded) and 7 (NonceAlreadyConsumed) were not broadcast and remain preview-only. Declines are not sponsored transactions; the sponsored count stays 13.',
  },
  {
    id: 'present-day-balance-unknown',
    title: 'Present-day locked balance UNKNOWN',
    body: 'This export performs no chain read. Locked/fees/remaining are the dated verified record after the last recorded sponsored transaction; the present-day locked balance is UNKNOWN here and is never estimated.',
  },
];

export function buildProofReport(generatedAtIso: string): ProofReport {
  const totals = accountingTotals();
  const difference = totals.realisedGwei + totals.unspentGwei - totals.settledGwei;
  // Same recomputation the Verify-All panel runs — record and the
  // labelled +1 gwei tamper copy, so the export can never claim a
  // verdict the screen would not produce.
  const verifyRecord = runVerifyAll();
  const verifyTamper = runVerifyAll({ tamper: true });
  const lockedAfter = nativeLockedAfterWei();
  const nativeSucceeded = NATIVE_PROOF_TXS.filter((tx) => tx.status === 1).length;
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
    verifyAll: {
      label:
        'Judge Verify-All recomputed in-browser from the dated verified record (no chain read; present-day balances UNKNOWN). The tamper test is a labelled copy with op2 realised +1 gwei — it must FAIL, proving the verdicts are computed; the record itself is never mutated.',
      record: verifyAllExport(verifyRecord),
      tamperTest: {
        ...verifyAllExport(verifyTamper),
        description: 'Tamper test: op2 realised cost +1 gwei in a copy only.',
        failedCheckIds: verifyTamper.checks.filter((c) => c.status === 'fail').map((c) => c.id),
      },
    },
    nativeProof: {
      label:
        'Track 1 native (type 0x53) sponsored transactions — dated verified record, outside the op1–op5 I1 ledger. Present-day locked balance UNKNOWN (no live registry read).',
      sponsor: NATIVE_LOCK.sponsor,
      registryCapGwei: NATIVE_LOCK.registryCapGwei,
      lockTx: {
        hash: NATIVE_LOCK.lockTx,
        block: NATIVE_LOCK.lockBlock,
        explorerUrl: explorerTxUrl(NATIVE_LOCK.lockTx),
      },
      lockedWei: NATIVE_LOCK.lockedWei.toString(),
      lockedPros: formatPros(NATIVE_LOCK.lockedWei),
      cumulativeFeesWei: nativeTotalFeesWei().toString(),
      cumulativeFeesPros: formatPros(nativeTotalFeesWei()),
      remainingAfterRecordWei: nativeRemainingWei().toString(),
      remainingAfterRecordPros: formatPros(nativeRemainingWei()),
      presentDayLockedBalance: 'UNKNOWN',
      budgetsWei: {
        a: NATIVE_SPONSOR_PROOF.budgetAWei.toString(),
        b: NATIVE_SPONSOR_PROOF.budgetBWei.toString(),
      },
      budgetsFailClosed:
        NATIVE_SPONSOR_PROOF.budgetAWei === 0n && NATIVE_SPONSOR_PROOF.budgetBWei === 0n,
      sponsoredCount: NATIVE_PROOF_TXS.length,
      succeeded: nativeSucceeded,
      revertedAsExpected: NATIVE_PROOF_TXS.length - nativeSucceeded,
      allSenderDeltaZero: NATIVE_PROOF_TXS.every((tx) => tx.senderDeltaWei === 0n),
      fSequenceDisclosure: { ...NATIVE_F_SEQUENCE_DISCLOSURE },
      declineBroadcasts: {
        date: NATIVE_DECLINE_DISCLOSURE.date,
        landed: NATIVE_DECLINE_DISCLOSURE.landed,
        configBroadcasts: NATIVE_DECLINE_DISCLOSURE.configBroadcasts,
        decisionsBroadcast: NATIVE_DECLINE_DISCLOSURE.decisionsBroadcast,
        decisionsPreviewOnly: NATIVE_DECLINE_DISCLOSURE.decisionsPreviewOnly,
        senderPaidWei: NATIVE_DECLINE_DISCLOSURE.senderPaidWei.toString(),
        senderPaidPros: formatPros(NATIVE_DECLINE_DISCLOSURE.senderPaidWei),
        configOwnerPaidWei: NATIVE_DECLINE_DISCLOSURE.configOwnerPaidWei.toString(),
        lockedDeltaWeiEach: NATIVE_DECLINE_DISCLOSURE.lockedDeltaWeiEach.toString(),
        sponsoredCountUnchanged: NATIVE_DECLINE_DISCLOSURE.sponsoredCountUnchanged,
        extendedAttemptsHistorical: NATIVE_DECLINE_DISCLOSURE.extendedAttemptsHistorical,
        extendedLandedHistorical: NATIVE_DECLINE_DISCLOSURE.extendedLandedHistorical,
        transactions: NATIVE_DECLINE_BROADCASTS.map((tx) => ({
          decision: tx.decision,
          name: tx.name,
          date: tx.date,
          hash: tx.hash,
          block: tx.block,
          status: tx.status,
          gasUsed: tx.gasUsed,
          senderPaidWei: tx.senderPaidWei.toString(),
          lockedDeltaWei: tx.lockedDeltaWei.toString(),
          explorerUrl: explorerTxUrl(tx.hash),
        })),
        source: NATIVE_DECLINE_DISCLOSURE.source,
      },
      transactions: NATIVE_PROOF_TXS.map((tx, i) => ({
        step: tx.step,
        label: tx.label,
        date: tx.date,
        hash: tx.hash,
        block: tx.block,
        status: tx.status,
        expectedStatus: tx.expectedStatus,
        gasUsed: tx.gasUsed,
        senderDeltaWei: tx.senderDeltaWei.toString(),
        feeWei: tx.feeWei.toString(),
        feePros: formatPros(tx.feeWei),
        lockedAfterWei: lockedAfter[i].toString(),
        lockedAfterPros: formatPros(lockedAfter[i]),
        explorerUrl: explorerTxUrl(tx.hash),
      })),
      source:
        'evidence/native-funding-live/ (steps 1–2) + evidence/native-proof-extended/ (steps 3–8) + evidence/native-proof-extended-f/ (steps 9–13) + evidence/native-decline-broadcasts/ (decline 6/6, not sponsored), via app/src/data/nativeProof.ts',
    },
    openLimitations: [
      ...Object.entries(OPEN_LIMITATIONS).map(([id, l]) => ({
        id,
        title: l.title,
        body: l.body,
      })),
      ...EXPORT_LIMITATIONS,
    ],
    disclosures: [
      'Streams are OFF on the dashboard-read live units; streams are ON only on the latched R-23 closure unit.',
      'R-23 is CLOSED on the closure unit only and OPEN-but-unarmed on legacy units; disclosed, not hidden.',
      'MED-1 is an accepted bound (B-1:1) by owner decision, not a fix.',
      'QuotaEngine maximal live on quota unit only (2026-12-13); advisory-only on legacy/dashboard-read units (quota unit 0x73570EC757E9d7a717E1f5B485874C8146299D2A, proof success, consumed 1,018,738,000,000,000 wei); not validated maximally on legacy units.',
      'No public ERC-4337 bundler exists for Pharos Atlantic; live ops used direct EntryPoint.handleOps.',
      'PostOpRevertReason live decoding has no live instance and is not claimed.',
      'This export performs no chain read; verify hashes on the explorer before acting on them.',
      `Native F sequence: ${NATIVE_F_SEQUENCE_DISCLOSURE.attempts} attempts, ${NATIVE_F_SEQUENCE_DISCLOSURE.landed} landed (${NATIVE_F_SEQUENCE_DISCLOSURE.configBroadcasts} config + ${NATIVE_F_SEQUENCE_DISCLOSURE.newSponsored} sponsored), ${NATIVE_F_SEQUENCE_DISCLOSURE.rejectedNotLanded} rejected-not-landed disclosed — not counted as landed.`,
      'Decline broadcasts 2026-12-16: 6/6 landed (Decisions 9/6/8/3/2/1, status 0, sender paid, locked delta 0) + 6 config; Decisions 4/7 remain preview-only; declines not counted in the 13 sponsored, extended 38/36 historical separate; single operator key, no multisig/timelock, no external audit, no public bundler — see openLimitations.',
      'Present-day locked balance is UNKNOWN in this export; remainingAfterRecord is the dated record value only, never a live balance.',
    ],
  };
}

export function serializeProofReport(generatedAtIso: string): string {
  return `${JSON.stringify(buildProofReport(generatedAtIso), null, 2)}\n`;
}

const mdCell = (v: string): string => v.replace(/\|/g, '\\|');

/**
 * Human-readable Markdown summary rendered from the SAME
 * buildProofReport object the JSON serializes — one derivation,
 * two formats, so the numbers can never disagree.
 */
export function serializeProofReportMarkdown(generatedAtIso: string): string {
  const r = buildProofReport(generatedAtIso);
  const va = r.verifyAll;
  const np = r.nativeProof;
  const lines: string[] = [
    '# GasPass — Proof Report (export)',
    '',
    `> ${r.label}`,
    '',
    `- Schema: \`${r.schema}\``,
    `- Generated at (export time only): ${r.generatedAt}`,
    `- Network: ${r.network.name} (chain ${r.network.chainId}, testnet)`,
    `- Deployed commit: \`${r.deployedCommit}\``,
    `- Evidence: ${r.evidenceSource} (${r.evidenceDate})`,
    '',
    '## Judge Verify-All (recomputed from the dated record)',
    '',
    `- Record: **${va.record.verdict} — ${va.record.passed} pass / ${va.record.failed} fail / ${va.record.notApplicable} N/A** (${va.record.total} checks)`,
    `- ${va.tamperTest.description} **${va.tamperTest.verdict} — ${va.tamperTest.passed} pass / ${va.tamperTest.failed} fail / ${va.tamperTest.notApplicable} N/A**; failing checks: ${va.tamperTest.failedCheckIds.join(', ') || 'none'}`,
    '',
    '| Check | Verdict | Computed | Expected |',
    '| --- | --- | --- | --- |',
    ...va.record.checks.map(
      (c) => `| ${mdCell(c.label)} | ${c.status.toUpperCase()} | ${mdCell(c.computed)} | ${mdCell(c.expected)} |`,
    ),
    '',
    `## Track 1 native proof — ${np.sponsoredCount} sponsored transactions`,
    '',
    `- Sponsor: \`${np.sponsor}\` (registry cap ${np.registryCapGwei} gwei)`,
    `- Locked: ${np.lockedPros} PROS (lock tx \`${np.lockTx.hash}\`, block ${np.lockTx.block})`,
    `- Cumulative sponsored fees: ${np.cumulativeFeesPros} PROS`,
    `- Remaining after the dated record: ${np.remainingAfterRecordPros} PROS`,
    `- Present-day locked balance: **${np.presentDayLockedBalance}** (no chain read in this export)`,
    `- Budgets: A ${np.budgetsWei.a} wei / B ${np.budgetsWei.b} wei (fail-closed: ${np.budgetsFailClosed ? 'yes' : 'no'})`,
    `- Outcomes: ${np.succeeded} succeeded, ${np.revertedAsExpected} reverted as expected; sender delta 0 wei on all: ${np.allSenderDeltaZero ? 'yes' : 'no'}`,
    `- F sequence disclosure (2026-12-15): ${np.fSequenceDisclosure.attempts} attempts, ${np.fSequenceDisclosure.landed} landed, ${np.fSequenceDisclosure.rejectedNotLanded} rejected-not-landed; declines broadcast in that sequence ${np.fSequenceDisclosure.declinesBroadcast}`,
    `- Decline broadcasts (${np.declineBroadcasts.date}): ${np.declineBroadcasts.landed}/6 landed (Decisions ${np.declineBroadcasts.decisionsBroadcast.join('/')}, status 0, sender paid ${np.declineBroadcasts.senderPaidPros} PROS, locked delta 0 each) + ${np.declineBroadcasts.configBroadcasts} config; Decisions ${np.declineBroadcasts.decisionsPreviewOnly.join('/')} preview-only; sponsored count stays ${np.declineBroadcasts.sponsoredCountUnchanged}; extended ${np.declineBroadcasts.extendedAttemptsHistorical} attempts / ${np.declineBroadcasts.extendedLandedHistorical} landed historical, separate line`,
    ...np.declineBroadcasts.transactions.map(
      (tx) => `  - Decision ${tx.decision} ${tx.name}: \`${tx.hash}\` status ${tx.status}, gas ${tx.gasUsed}, sender paid ${tx.senderPaidWei} wei, locked delta ${tx.lockedDeltaWei} wei`,
    ),
    '',
    '| Step | Label | Date | Block | Status | Gas | Sender delta (wei) | Fee (PROS) | Locked after (PROS) | Tx |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...np.transactions.map(
      (tx) =>
        `| ${tx.step} | ${mdCell(tx.label)} | ${tx.date} | ${tx.block} | ${tx.status} | ${tx.gasUsed} | ${tx.senderDeltaWei} | ${tx.feePros} | ${tx.lockedAfterPros} | \`${tx.hash}\` |`,
    ),
    '',
    '## I1 ledger (op1–op5)',
    '',
    `- Settled ops: ${r.i1Totals.settledOps}; realised ${r.i1Totals.realisedGwei} gwei + unspent ${r.i1Totals.unspentReserveGwei} gwei = settled ${r.i1Totals.settledGwei} gwei (difference ${r.i1Totals.differenceGwei} gwei, identity holds: ${r.i1Totals.identityHolds ? 'yes' : 'no'})`,
    `- Deployment verification: ${r.verifyDeployment.result} (${r.verifyDeployment.pass} pass / ${r.verifyDeployment.failures} failures / ${r.verifyDeployment.warnings} warnings)`,
    `- Tests: Foundry ${r.testEvidence.foundry}; SDK ${r.testEvidence.sdk}; app ${r.testEvidence.app}`,
    '',
    '## Open limitations — read before scoring',
    '',
    ...r.openLimitations.map((l) => `- **${l.title}.** ${l.body}`),
    '',
    '## Disclosures',
    '',
    ...r.disclosures.map((d) => `- ${d}`),
    '',
  ];
  return `${lines.join('\n')}\n`;
}

/** `gaspass-proof-report-2026-12-12.json` (or `.md`) from an ISO timestamp. */
export function proofReportFilename(generatedAtIso: string, ext: 'json' | 'md' = 'json'): string {
  const day = generatedAtIso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? `gaspass-proof-report-${day}.${ext}`
    : `gaspass-proof-report.${ext}`;
}
