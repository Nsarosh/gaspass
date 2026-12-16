/**
 * claimIndex.ts — Claim → Evidence Index rows for the Proof screen.
 *
 * Every value is imported or computed from the same record the rest
 * of the Proof page renders (nativeProof.ts, proofEvidence.ts,
 * liveEvidence.ts, verifyAll.ts) — never retyped here. The one
 * exception is the claims-check count, whose structured source is
 * the repo script itself; its row names that file as the source.
 * The index is a pointer, not new proof, and it deliberately
 * includes what is UNKNOWN / unavailable.
 *
 * Imported ONLY by the Proof screen (lazy chunk).
 */
import { accountingTotals, formatGwei } from './liveEvidence.ts';
import { TEST_EVIDENCE, VERIFY_DEPLOYMENT } from './proofEvidence.ts';
import {
  NATIVE_LOCK,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from './nativeProof.ts';
import { runVerifyAll } from '../verifyAll.ts';

export type ClaimState =
  | 'verified'
  | 'implemented-not-deployed'
  | 'historical'
  | 'limited'
  | 'unavailable';

export const CLAIM_STATE_LABEL: Record<ClaimState, string> = {
  verified: 'Verified',
  'implemented-not-deployed': 'Implemented, not deployed',
  historical: 'Historical',
  limited: 'Limited / accepted bound',
  unavailable: 'Unavailable / not proven',
};

export interface ClaimRow {
  id: string;
  claim: string;
  value: string;
  source: string;
  verify: string;
  state: ClaimState;
  keywords: string;
}

/** App-suite total parsed from the TEST_EVIDENCE record note. */
function appTestTotal(): string {
  const m = /([\d,]+)\/([\d,]+) checks/.exec(TEST_EVIDENCE.app.note);
  return m ? `${m[1]}/${m[2]}` : 'see TEST_EVIDENCE.app.note';
}

/** Published npm version parsed from the TEST_EVIDENCE SDK note. */
function sdkPublishedVersion(): string {
  const m = /npm v([\d.]+)/.exec(TEST_EVIDENCE.sdk.note);
  return m ? m[1] : 'see TEST_EVIDENCE.sdk.note';
}

export function buildClaimIndex(): ClaimRow[] {
  const verifyAll = runVerifyAll();
  const totals = accountingTotals();
  const succeeded = NATIVE_PROOF_TXS.filter((tx) => tx.status === 1).length;
  const reverted = NATIVE_PROOF_TXS.length - succeeded;
  return [
    {
      id: 'locked-205',
      claim: 'Organizer-locked balance',
      value: `${formatPros(NATIVE_LOCK.lockedWei)} PROS`,
      source: `SponsorRegistry lock tx ${NATIVE_LOCK.lockTx.slice(0, 10)}…, block ${NATIVE_LOCK.lockBlock.toLocaleString('en-US')} (2026-12-13)`,
      verify: 'Open the lock tx on Pharosscan from the native timeline (Live UserOps tab)',
      state: 'historical',
      keywords: '205 pros locked registry organizer treasury funding',
    },
    {
      id: 'locked-remaining',
      claim: 'Locked remaining after all native proof',
      value: `${formatPros(nativeRemainingWei())} PROS`,
      source: 'Native proof timeline rows (computed: locked − Σ fees)',
      verify: 'Verify-All native check + timeline footer recomputation',
      state: 'historical',
      // Derived (bug-hunt 2026-12-16 10:30): hard-coded keyword
      // numbers went stale at every recount.
      keywords: `${formatPros(nativeRemainingWei())} remaining locked fees ${formatPros(nativeTotalFeesWei())}`,
    },
    {
      id: 'native-count',
      claim: 'Native sponsored transactions (type 0x53)',
      value: `${NATIVE_PROOF_TXS.length} (${succeeded} succeeded, ${reverted} reverted as expected), sender delta 0 wei each, fees ${formatPros(nativeTotalFeesWei())} PROS`,
      source: 'evidence/native-funding-live/ (steps 1–2) + evidence/native-proof-extended/ (steps 3–8) + evidence/native-proof-extended-f/ (steps 9–13) + evidence/native-round3/ (steps 14–21)',
      verify: 'Timeline rows — every hash links to Pharosscan',
      state: 'historical',
      keywords: `${NATIVE_PROOF_TXS.length} native sponsored sender delta 0 wei boundary control f sequence round-3`,
    },
    {
      id: 'registry-cap',
      claim: 'Registry fee cap',
      value: `${NATIVE_LOCK.registryCapGwei} gwei`,
      source: `GasPassNativeSponsor ${NATIVE_LOCK.sponsor.slice(0, 10)}… registration`,
      verify: 'Deployment tab / explorer contract read',
      state: 'verified',
      keywords: `${NATIVE_LOCK.registryCapGwei} gwei cap registry sponsor`,
    },
    {
      id: 'verify-all',
      claim: 'Judge Verify-All (in-browser recomputation)',
      value: `${verifyAll.passed} PASS / ${verifyAll.failed} FAIL / ${verifyAll.notApplicable} N/A`,
      source: 'app/src/verifyAll.ts over the dated record',
      verify: 'Run Verify-All above; tamper +1 gwei flips exactly 3 checks to FAIL',
      state: 'verified',
      keywords: `${verifyAll.passed} pass ${verifyAll.failed} fail ${verifyAll.notApplicable} na verify-all tamper computed`,
    },
    {
      id: 'claims-check',
      claim: 'Claims check',
      value: '99/99 (as recorded in scripts/verify-claims.mjs)',
      source: 'scripts/verify-claims.mjs + evidence/claims.json',
      verify: 'Run node scripts/verify-claims.mjs in the repo',
      state: 'verified',
      keywords: '99/99 claims verify-claims evidence',
    },
    {
      id: 'app-tests',
      claim: 'App tests',
      value: `${appTestTotal()} checks (34 suites)`,
      source: 'app/src/data/proofEvidence.ts TEST_EVIDENCE.app',
      verify: 'npm --prefix app test',
      state: 'verified',
      // Derived, never retyped: the hard-coded 2071 keyword went
      // stale at later recounts, so searching the current count
      // missed this row while the old count hit it.
      keywords: `${appTestTotal()} ${appTestTotal().replace(/,/g, '')} app tests dashboard suites`,
    },
    {
      id: 'foundry-tests',
      claim: 'Foundry contract tests',
      value: `${TEST_EVIDENCE.foundry.passed.toLocaleString('en-US')} passed / ${TEST_EVIDENCE.foundry.failed} failed / ${TEST_EVIDENCE.foundry.skipped} skipped`,
      source: 'app/src/data/proofEvidence.ts TEST_EVIDENCE.foundry',
      verify: 'forge test in the repo',
      state: 'verified',
      keywords: `${TEST_EVIDENCE.foundry.passed} foundry contract tests`,
    },
    {
      id: 'sdk',
      claim: 'SDK',
      value: `npm gaspass-sdk@${sdkPublishedVersion()} published · repo suite ${TEST_EVIDENCE.sdk.vitest}`,
      source: 'npm registry + app/src/data/proofEvidence.ts TEST_EVIDENCE.sdk',
      verify: 'npm view gaspass-sdk',
      state: 'verified',
      keywords: `sdk npm gaspass-sdk ${sdkPublishedVersion()} ${TEST_EVIDENCE.sdk.vitest} ${TEST_EVIDENCE.sdk.vitest.split('/')[0]}`,
    },
    {
      id: 'deployment-verification',
      claim: 'Deployment verification',
      value: `${VERIFY_DEPLOYMENT.pass} pass / ${VERIFY_DEPLOYMENT.failures} fail / ${VERIFY_DEPLOYMENT.warnings} warnings`,
      source: VERIFY_DEPLOYMENT.script,
      verify: 'Verification tab; re-run the script against Atlantic RPC',
      state: 'verified',
      keywords: `${VERIFY_DEPLOYMENT.pass}/${VERIFY_DEPLOYMENT.failures}/${VERIFY_DEPLOYMENT.warnings} deployment verification rpc`,
    },
    {
      id: 'i1-totals',
      claim: 'I1 settled total (op2–op5)',
      value: formatGwei(totals.settledGwei),
      source: 'app/src/data/liveEvidence.ts LIVE_OPS (computed)',
      verify: 'Live UserOps tab reconciliation + Verify-All I1 checks',
      state: 'historical',
      keywords: 'i1 settled realised unspent userops ledger',
    },
    {
      id: 'present-locked',
      claim: 'Present-day locked balance',
      value: 'UNKNOWN',
      source: 'No live registry read in this dashboard',
      verify: 'Not claimed here — read SponsorRegistry on an explorer/RPC yourself',
      state: 'unavailable',
      keywords: 'unknown present-day locked balance live registry',
    },
    {
      id: 'public-bundler',
      claim: 'Public ERC-4337 bundler on Atlantic',
      value: 'None — self-hosted loopback shim proven (op6) only',
      source: 'Dec-13 live proofs card, Live UserOps tab',
      verify: 'Open limitations tab',
      state: 'limited',
      keywords: 'bundler public erc-4337 op6 self-hosted limitation',
    },
  ];
}

export function filterClaimIndex(rows: readonly ClaimRow[], query: string): ClaimRow[] {
  // Token-AND (bughunt S2): "205 locked" / "sender delta 0" must
  // match even though the words are not adjacent in the row text —
  // a single substring test returned the honest-empty state for
  // claims the index does cover.
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...rows];
  return rows.filter((r) => {
    const haystack =
      `${r.claim} ${r.value} ${r.source} ${r.verify} ${CLAIM_STATE_LABEL[r.state]} ${r.keywords}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}
