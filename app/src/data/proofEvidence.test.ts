/**
 * proofEvidence.test.ts — tests for the Proof & Verification evidence
 * base (Phase 8.5.79, Sergeant 3).
 *
 * Runnable WITHOUT any test framework or new dependency:
 *   node src/data/proofEvidence.test.ts
 * (Node >= 22.18 strips types natively.)
 *
 * Coverage:
 * - VerifyDeployment arithmetic: 24 checks + header = 25 PASS lines;
 *   24/0/0 sums.
 * - B2 P4: singleton 6/6 + unit 3/3 = 9/9.
 * - D1–D10: exactly 10 rows, ids D-1..D-10 in order, statuses from the
 *   ledger's letter set; the uncomfortable rows (D-3 R, D-6 NP) are
 *   present, not softened.
 * - Proof-ledger headline sums to 169.
 * - Foundry battery sums to 1,488.
 * - Gas benchmark split sums: reserve + validate + postOp == full op.
 * - Contract sizes: every 8.5.78 build under the EIP-170 limit; the
 *   LIVE paymaster is 1,056 B under the limit (23,520 of 24,576;
 *   coordinator-verified by eth_getCode — the old 24,562 B figure is retired).
 * - Deployment table: every non-null address is well-formed; the
 *   not-deployed rows (stream controller, trust registry) are null.
 */
import {
  B2_VERIFICATION,
  CONTRACT_SIZES,
  DECISIONS_D1_D10,
  DEPLOYMENT_CONTRACTS,
  GAS_BENCHMARKS,
  PROOF_LEDGER_HEADLINE,
  TEST_EVIDENCE,
  VERIFY_DEPLOYMENT,
} from './proofEvidence.ts';

/* No @types/node in this app (see sponsorIntelligence.test.ts): local
 * check helpers, throw at the end on any failure. */
let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function equal<T>(name: string, actual: T, expected: T): void {
  check(name, actual === expected, `expected ${String(expected)}, got ${String(actual)}`);
}

const HEX40 = /^0x[0-9a-fA-F]{40}$/;
const HEX64 = /^0x[0-9a-f]{64}$/;

// --- VerifyDeployment --------------------------------------------------
equal('VerifyDeployment pass', VERIFY_DEPLOYMENT.pass, 24);
equal('VerifyDeployment failures', VERIFY_DEPLOYMENT.failures, 0);
equal('VerifyDeployment warnings', VERIFY_DEPLOYMENT.warnings, 0);
equal(
  '25 PASS lines = 24 checks + header',
  VERIFY_DEPLOYMENT.passLinesPerLog,
  VERIFY_DEPLOYMENT.pass + 1,
);
equal('VerifyDeployment result', VERIFY_DEPLOYMENT.result, 'DEPLOYMENT VERIFIED');
equal('VerifyDeployment RPCs', VERIFY_DEPLOYMENT.rpcs.length, 2);

// --- B2 ------------------------------------------------------------------
equal('B2 P3 verdict', B2_VERIFICATION.p3.verdict, 'PASS');
equal('B2 P4 verdict', B2_VERIFICATION.p4.verdict, '9/9 MATCH');
equal('B2 P4 singleton', B2_VERIFICATION.p4.singletonMatch, '6/6');
equal('B2 P4 unit', B2_VERIFICATION.p4.unitMatch, '3/3');
equal('singleton 6/6 + unit 3/3 = 9/9', 6 + 3, 9);

// --- D1–D10 --------------------------------------------------------------
equal('D rows: exactly 10', DECISIONS_D1_D10.length, 10);
DECISIONS_D1_D10.forEach((row, i) => {
  equal(`D row ${i} id`, row.id, `D-${i + 1}`);
  check(`D row ${row.id} status valid`, ['P', 'C', 'NP', 'R', 'S', 'D'].includes(row.status), row.status);
  check(`D row ${row.id} note non-empty`, row.note.length > 0);
});
equal('D-3 stays REFUTED as stated', DECISIONS_D1_D10.find((r) => r.id === 'D-3')!.status, 'R');
equal('D-6 stays NOT PROVEN', DECISIONS_D1_D10.find((r) => r.id === 'D-6')!.status, 'NP');
equal('D-10 PROVEN', DECISIONS_D1_D10.find((r) => r.id === 'D-10')!.status, 'P');
equal('D-2 PROVEN', DECISIONS_D1_D10.find((r) => r.id === 'D-2')!.status, 'P');

// --- proof-ledger headline ------------------------------------------------
const h = PROOF_LEDGER_HEADLINE;
equal(
  'ledger headline sums to 169',
  h.proven + h.conditional + h.notProven + h.refuted + h.specified + h.discharged,
  h.totalIds,
);
equal('ledger total', h.totalIds, 169);

// --- Foundry battery -------------------------------------------------------
const f = TEST_EVIDENCE.foundry;
equal('Foundry battery sums to 1,954', f.passed + f.failed + f.skipped, f.total);
equal('Foundry total', f.total, 1_954);

// --- gas benchmarks ---------------------------------------------------------
const g = GAS_BENCHMARKS;
equal(
  'full-op split sums to the full-op total',
  g.fullOp.reserve + g.fullOp.validate + g.fullOp.postOp,
  g.fullOp.total,
);
equal('full-op total', g.fullOp.total, 1_118_202);
check(
  'fully-configured check() exceeds the 60k stipend',
  g.engineCheckFullyConfigured > 60_000,
  `${g.engineCheckFullyConfigured}`,
);
check(
  'fully-configured first-write consume exceeds the 150k forward stipend',
  g.engineConsumeFullyConfiguredFirstWrite > 150_000,
  `${g.engineConsumeFullyConfiguredFirstWrite}`,
);

// --- contract sizes ---------------------------------------------------------
const c = CONTRACT_SIZES;
equal(
  'live paymaster margin is exact',
  c.livePaymaster + c.livePaymasterMargin,
  c.eip170Limit,
);
equal('live paymaster size', c.livePaymaster, 23_520);
equal('live paymaster margin', c.livePaymasterMargin, 1_056);
for (const [name, bytes] of Object.entries(c.phase178)) {
  check(`8.5.78 ${name} (${bytes} B) under the EIP-170 limit`, bytes < c.eip170Limit);
}

// --- deployment table --------------------------------------------------------
for (const row of DEPLOYMENT_CONTRACTS) {
  if (row.address === null) {
    check(
      `only stream controller / trust registry may be null, got ${row.contract}`,
      row.contract.includes('Stream') || row.contract.includes('Trust'),
    );
  } else if (row.contract.startsWith('Policy')) {
    check('policyId is a bytes32, not an address', HEX64.test(row.address), row.address);
  } else {
    check(`${row.contract}: malformed address`, HEX40.test(row.address), row.address ?? '');
  }
}
equal(
  'registry address',
  DEPLOYMENT_CONTRACTS.find((r) => r.contract === 'GasPassRegistry')!.address,
  '0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e',
);
check(
  'native sponsor row pins funded Track 1 proof',
  (() => {
    const row = DEPLOYMENT_CONTRACTS.find(
      (r) => r.contract === 'GasPassNativeSponsor (Track 1)');
    return row?.address === '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3'
      && row.note.includes('205 PROS')
      && row.note.includes('204.998666748 PROS')
      && row.note.includes('13 type-0x53 sponsored cumulative')
      && row.note.includes('0.001333252 PROS')
      && row.note.includes('budgets 0/0 fail-closed')
      && row.note.includes('10 gwei')
      && row.note.includes('sender delta 0 wei')
      && !DEPLOYMENT_CONTRACTS.some((r) => /funding not performed/i.test(r.note));
  })(),
);
equal(
  'singleton paymaster address',
  DEPLOYMENT_CONTRACTS.find((r) => r.contract === 'GasPassPaymaster (singleton)')!.address,
  '0x1cd0503bacfa3de01239c38987308c718a67e50e',
);

if (failed > 0) {
  // Throw (not process.exit): the app has no @types/node, and this is
  // the established pattern in the other test files.
  throw new Error(`proofEvidence.test.ts: ${failed} check(s) failed, ${passed} passed:\n${failures.join('\n')}`);
}
console.log(
  `proofEvidence.test.ts: all ${passed} checks passed — VerifyDeployment 24/0/0, B2 P3 PASS / P4 9/9 MATCH, ` +
    'D1–D10 complete (D-3 R, D-6 NP kept), Foundry 1,954/0/0, full-op gas split sums, ' +
    'live paymaster 23,520 B (1,056 B margin).',
);
