/**
 * verifyAll.test.ts — Judge Verify-All recomputation + tamper proof.
 *   node src/verifyAll.test.ts
 *
 * Pins: 18 checks (17 pass / 0 fail / 1 N/A on the record), op1 is
 * N/A never PASS, exact I1 totals, the +1 gwei tamper flips exactly
 * the op2 + totals checks to FAIL without mutating the record, and
 * the A-Z stale-count fixes in TEST_EVIDENCE (evidence/proof/
 * hardening/simulation sub-counts match the suites that run today).
 */
import { readFileSync } from 'node:fs';
import { LIVE_OPS } from './data/liveEvidence.ts';
import { DEPLOYMENT_CONTRACTS, TEST_EVIDENCE } from './data/proofEvidence.ts';
import {
  NATIVE_SPONSOR_PROOF,
  filterVerifyChecks,
  runVerifyAll,
  verifyAllSummary,
} from './verifyAll.ts';
import {
  NATIVE_LOCK,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeLockedAfterWei,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from './data/nativeProof.ts';
import { buildClaimIndex, filterClaimIndex } from './data/claimIndex.ts';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL: ${name}`);
  }
}

const result = runVerifyAll();
const byId = new Map(result.checks.map((c) => [c.id, c]));

check('18 checks total; status filter all/pass/fail/na matches verdict counts, no mutation',
  result.checks.length === 18
  && filterVerifyChecks(result.checks, 'all').length === 18
  && filterVerifyChecks(result.checks, 'pass').length === result.passed
  && filterVerifyChecks(result.checks, 'fail').length === 0
  && filterVerifyChecks(result.checks, 'na').length === result.notApplicable
  && result.checks.length === 18);
check('17 pass / 0 fail / 1 N/A', result.passed === 17 && result.failed === 0 && result.notApplicable === 1);
check('verdict PASS on the record', result.verdict === 'PASS' && result.tampered === false);
check('check ids unique', byId.size === result.checks.length);
check('op1 is N/A, never PASS', byId.get('i1-op1-singleton')?.status === 'na');
for (const tag of ['op2-unit', 'op3-singleton', 'op4-unit', 'op5-full-stack']) {
  check(`${tag} I1 passes`, byId.get(`i1-${tag}`)?.status === 'pass');
}
check('I1 totals exact values',
  (byId.get('i1-totals')?.computed ?? '').includes('2,536,130 gwei')
  && (byId.get('i1-totals')?.computed ?? '').includes('1,119,249 gwei')
  && (byId.get('i1-totals')?.expected ?? '').includes('3,655,379 gwei'));
check('settlement/reserve splits pass', byId.get('settlement-splits')?.status === 'pass');
check('deposit deltas pass', byId.get('deposit-deltas')?.status === 'pass');
check('native locked arithmetic wei-exact cumulative over all 21 timeline rows',
  NATIVE_SPONSOR_PROOF.lockedWei - NATIVE_SPONSOR_PROOF.feesWei === NATIVE_SPONSOR_PROOF.remainingWei
  && NATIVE_SPONSOR_PROOF.feesWei === 2_149_196_000_202_852n
  && NATIVE_SPONSOR_PROOF.historicalFeesWei + NATIVE_SPONSOR_PROOF.extendedFeesWei === NATIVE_SPONSOR_PROOF.feesWei
  && NATIVE_SPONSOR_PROOF.remainingWei === 204_997_850_803_999_797_148n
  && byId.get('native-locked')?.status === 'pass'
  && (byId.get('native-locked')?.computed ?? '').includes('0.002149196000202852 PROS = 204.997850803999797148 PROS')
  && NATIVE_PROOF_TXS.length === 21
  && new Set(NATIVE_PROOF_TXS.map((tx) => tx.hash)).size === 21
  && NATIVE_PROOF_TXS.every((tx) => /^0x[0-9a-f]{64}$/.test(tx.hash))
  && nativeTotalFeesWei() === 2_149_196_000_202_852n
  && formatPros(nativeTotalFeesWei()) === '0.002149196000202852'
  && nativeRemainingWei() === 204_997_850_803_999_797_148n
  && formatPros(nativeRemainingWei()) === '204.997850803999797148'
  && nativeLockedAfterWei().every((v, i, arr) => v > 0n && (i === 0 || v < arr[i - 1]))
  && nativeLockedAfterWei()[20] === nativeRemainingWei());
check('native sender delta 0 on all 21, statuses 0/1 + as expected (18 success / 3 revert), budgets 0/0',
  byId.get('native-sender-delta')?.status === 'pass'
  && NATIVE_SPONSOR_PROOF.sponsoredCount === 21
  && NATIVE_SPONSOR_PROOF.historicalCount === 2
  && NATIVE_SPONSOR_PROOF.extendedCount === 19
  && NATIVE_SPONSOR_PROOF.budgetAWei === 0n && NATIVE_SPONSOR_PROOF.budgetBWei === 0n
  && NATIVE_PROOF_TXS.every((tx) => tx.senderDeltaWei === 0n && tx.status === tx.expectedStatus)
  && NATIVE_PROOF_TXS.filter((tx) => tx.status === 1).length === 18
  && NATIVE_PROOF_TXS.filter((tx) => tx.status === 0).length === 3
  && NATIVE_LOCK.registryCapGwei === 10);
check('native values agree with proofEvidence sponsor row; claim index traces headline numbers',
  (DEPLOYMENT_CONTRACTS.find((r) => r.contract.includes('GasPassNativeSponsor'))?.note ?? '')
    .includes('204.997850804 PROS')
  && formatPros(NATIVE_LOCK.lockedWei - NATIVE_PROOF_TXS[0].feeWei - NATIVE_PROOF_TXS[1].feeWei) === '204.999772581'
  && buildClaimIndex().length >= 12
  && buildClaimIndex().find((r) => r.id === 'locked-remaining')?.value === '204.997850803999797148 PROS'
  && buildClaimIndex().find((r) => r.id === 'present-locked')?.value === 'UNKNOWN'
  && filterClaimIndex(buildClaimIndex(), '205').some((r) => r.id === 'locked-205')
  // Token-AND search (bughunt S2): non-adjacent words still match.
  && filterClaimIndex(buildClaimIndex(), '205 locked').some((r) => r.id === 'locked-205')
  && filterClaimIndex(buildClaimIndex(), 'sender delta 0').some((r) => r.id === 'native-count')
  && filterClaimIndex(buildClaimIndex(), '205 no-such-claim-xyz').length === 0
  && filterClaimIndex(buildClaimIndex(), 'no-such-claim-xyz').length === 0);
// Supplied-brief S2: the app-tests keyword was hard-coded 2071 and
// went stale at the recount — searching the current count without
// its comma must hit the row, and no stale count may be a keyword.
check('claim search finds app-tests by current count, no stale keyword', (() => {
  const row = buildClaimIndex().find((r) => r.id === 'app-tests');
  const bare = row?.value.split('/')[0].replace(/,/g, '') ?? '';
  return bare.length > 0
    && filterClaimIndex(buildClaimIndex(), bare).some((r) => r.id === 'app-tests')
    && !(row?.keywords ?? '').includes('2071');
})());
check('claim search finds foundry row by bare count', (() => {
  const row = buildClaimIndex().find((r) => r.id === 'foundry-tests');
  return (row?.keywords ?? '').startsWith('1954 ')
    && filterClaimIndex(buildClaimIndex(), '1954').some((r) => r.id === 'foundry-tests');
})());
check('Dec-13/15 proofs outside ledger', byId.get('dec13-outside-ledger')?.status === 'pass');
check('VerifyDeployment 24/0/0', byId.get('verify-deployment')?.status === 'pass');
check('B2 9/9', byId.get('b2-provenance')?.status === 'pass');
check('proof-ledger sum 169', byId.get('proof-ledger-sum')?.status === 'pass');
check('D-3 REFUTED / D-6 NOT PROVEN unsoftened',
  byId.get('decisions-unsoftened')?.status === 'pass');
check('gas split + EIP-170 margin + Foundry counts pass',
  byId.get('gas-split')?.status === 'pass'
  && byId.get('eip170-margin')?.status === 'pass'
  && byId.get('foundry-counts')?.status === 'pass');
check('no check claims a live read',
  result.checks.every((c) => !/\blive balance\b/i.test(`${c.computed} ${c.expected}`))
  && (byId.get('native-locked')?.detail ?? '').includes('UNKNOWN'));

/* Tamper: +1 gwei to op2 realised in a copy must flip verdicts. */
const op2Before = LIVE_OPS.find((op) => op.tag === 'op2-unit')?.uoe?.actualGasCostGwei;
const tampered = runVerifyAll({ tamper: true });
const tamperedById = new Map(tampered.checks.map((c) => [c.id, c]));
check('tamper verdict FAIL', tampered.verdict === 'FAIL' && tampered.tampered === true);
check('tamper flips op2 I1 to FAIL', tamperedById.get('i1-op2-unit')?.status === 'fail');
check('tamper flips I1 totals to FAIL', tamperedById.get('i1-totals')?.status === 'fail');
check('tamper leaves other ops passing',
  tamperedById.get('i1-op3-singleton')?.status === 'pass'
  && tamperedById.get('i1-op5-full-stack')?.status === 'pass');
check('tamper also breaks deposit-delta check', tamperedById.get('deposit-deltas')?.status === 'fail');
check('tamper failed count is exactly 3; fail filter isolates exactly those rows',
  tampered.failed === 3 && tampered.passed === 14
  && filterVerifyChecks(tampered.checks, 'fail').map((c) => c.id).join(',')
    === 'i1-op2-unit,i1-totals,deposit-deltas'
  && tampered.checks.length === 18);
check('tamper does not mutate the record',
  LIVE_OPS.find((op) => op.tag === 'op2-unit')?.uoe?.actualGasCostGwei === op2Before
  && runVerifyAll().verdict === 'PASS');
check('summary states provenance + UNKNOWN',
  verifyAllSummary(result).includes('17 pass / 0 fail / 1 N/A')
  && verifyAllSummary(result).includes('UNKNOWN')
  && verifyAllSummary(tampered).includes('tamper test'));

/* A-Z stale-count fixes: sub-counts match today's suites. */
check('TEST_EVIDENCE app sub-counts current',
  TEST_EVIDENCE.app.evidence === '151/151'
  && TEST_EVIDENCE.app.proof === '79/79'
  && TEST_EVIDENCE.app.hardening === '127/127'
  && TEST_EVIDENCE.app.simulation === '20/20');

/* Panel wiring: rendered on the Proof screen, royal primary CTA,
 * aria-live summary, tamper toggle — and no colour literals. */
const panel = readFileSync(new URL('./components/VerifyAllPanel.tsx', import.meta.url), 'utf8');
const proofScreen = readFileSync(new URL('./screens/ProofVerification.tsx', import.meta.url), 'utf8');
const proofExtras = readFileSync(new URL('./components/ProofExtras.tsx', import.meta.url), 'utf8');
check('panel + timeline + claim index mounted on Proof screen (lazy chunk only); tamper disables export; bughunt S2 export/chip/table guards',
  proofScreen.includes('<VerifyAllPanel onTamperChange={setTamperOn} />')
  && proofScreen.includes('disabled={tamperOn}')
  && proofScreen.includes('Export disabled while the Verify-All tamper test is on')
  && panel.includes('onTamperChange?.(next)')
  && proofScreen.includes('<NativeProofTimeline />')
  && proofScreen.includes('<ClaimEvidenceIndex />')
  && proofScreen.includes('focus=native-timeline')
  && proofScreen.includes('focus=claim-index')
  // Download must survive the click (delayed revoke, anchor in DOM).
  && proofScreen.includes('document.body.appendChild(a)')
  && proofScreen.includes('setTimeout(() => URL.revokeObjectURL(url), 1000)')
  && !proofScreen.includes('447 checks across these listed suites')
  && proofScreen.includes('1,895/1,895 checks (34 suites)')
  // Timeline filter: pressed chip is visibly primary, not just aria.
  && proofExtras.includes("filter === chip.id ? ' primary' : ''"));
check('panel run/tamper/filter chips; aria-live wraps only the summary, not the table',
  panel.includes('Run verify-all') && panel.includes('Tamper test')
  && panel.includes('aria-live="polite" aria-atomic="true"')
  && !panel.includes('<div aria-live')
  && panel.includes('aria-pressed={filter === f.id}')
  && panel.includes('Filter checks by verdict')
  && panel.includes('<caption') && panel.includes('data-label="Computed"')
  && panel.includes('data-label="Expected"')
  && panel.includes(`${result.checks.length} checks:`));
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
check('panel royal primary CTA, no colour literals; 44px chips/tamper + mobile stacking in CSS',
  panel.includes('btn primary') && !/#[0-9a-fA-F]{3,8}\b/.test(panel)
  && css.includes('.verify-all-chip{min-height:44px')
  && css.includes('.verify-all-tamper{display:inline-flex')
  && css.includes('.verify-all-table td[data-label]::before'));
check('proof screen no longer claims unfilled template',
  !proofScreen.includes('unfilled template'));

console.log(`verifyAll: ${passed} passed, ${failed} failed`);
if (failed > 0) throw new Error(`${failed} verifyAll test(s) failed`);
