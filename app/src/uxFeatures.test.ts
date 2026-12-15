/**
 * uxFeatures.test.ts — 10h R1 S2 judge-facing UX features:
 * proof-report export/share/print data, keyboard shortcuts +
 * command-palette matching, first-visit judge checklist state.
 *   node src/uxFeatures.test.ts
 */
import { readFileSync } from 'node:fs';
import {
  PROOF_REPORT_LABEL,
  PROOF_REPORT_SCHEMA,
  PROOF_TAB_IDS,
  buildProofReport,
  parseProofTab,
  proofReportFilename,
  proofShareUrl,
  serializeProofReport,
  serializeProofReportMarkdown,
} from './proofReport.ts';
import { runVerifyAll } from './verifyAll.ts';
import {
  NATIVE_F_SEQUENCE_DISCLOSURE,
  NATIVE_PROOF_TXS,
  formatPros,
  nativeRemainingWei,
  nativeTotalFeesWei,
} from './data/nativeProof.ts';
import { SHORTCUTS, matchShortcut, paletteActionMatches } from './shortcuts.ts';
import {
  GUIDE_STEPS,
  dismissGuide,
  guideProgress,
  markGuideStepDone,
  parseGuideState,
  reopenGuide,
  resetGuide,
  toggleGuideStep,
} from './onboarding.ts';
import { LIVE_OPS, accountingTotals, opAccounting } from './data/liveEvidence.ts';
import { OPEN_LIMITATIONS } from './data/liveEvidence.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else {
    failed += 1;
    failures.push(`FAIL: ${name}`);
  }
}

/* ---- Proof report: computed, labelled, lossless ---- */
const report = buildProofReport('2026-12-12T04:00:00.000Z');
check('schema is versioned', report.schema === PROOF_REPORT_SCHEMA);
check('label says evidence record, not live, not demo',
  report.label === PROOF_REPORT_LABEL &&
  /EVIDENCE RECORD/.test(report.label) &&
  /Not a live feed, not demo/.test(report.label));
check('generatedAt is the injected export time', report.generatedAt === '2026-12-12T04:00:00.000Z');
check('network is Atlantic testnet 688689', report.network.chainId === 688689 && report.network.testnet);
check('all five live ops exported, no invented ops',
  report.liveUserOps.length === 5 &&
  report.liveUserOps.every((op, i) => op.tag === LIVE_OPS[i].tag && op.bundleTx.hash === LIVE_OPS[i].handleOpsTx.hash));
check('op1 has no I1 row (no settlement exists)', report.liveUserOps[0].i1 === null);
for (const op of LIVE_OPS.slice(1)) {
  const a = opAccounting(op);
  const row = report.liveUserOps.find((r) => r.tag === op.tag);
  check(`${op.tag} I1 recomputed exactly (gwei strings)`,
    a !== null && row?.i1 !== null && row !== undefined &&
    row.i1.realisedGwei === a.realisedGwei.toString() &&
    row.i1.unspentReserveGwei === a.unspentGwei.toString() &&
    row.i1.settledGwei === a.settledGwei.toString() &&
    row.i1.differenceGwei === (a.realisedGwei + a.unspentGwei - a.settledGwei).toString() &&
    row.i1.identityHolds === (a.differenceGwei === 0n) &&
    row.i1.settledWei === (a.settledGwei * 1_000_000_000n).toString());
}
const totals = accountingTotals();
check('I1 totals recomputed, difference is arithmetic not asserted',
  report.i1Totals.settledOps === totals.settledOps &&
  report.i1Totals.realisedGwei === totals.realisedGwei.toString() &&
  report.i1Totals.differenceGwei ===
    (totals.realisedGwei + totals.unspentGwei - totals.settledGwei).toString() &&
  report.i1Totals.identityHolds === (totals.realisedGwei + totals.unspentGwei === totals.settledGwei));
check('explorer URLs point at the real hashes',
  report.liveUserOps.every((op) => op.bundleTx.explorerUrl.endsWith(`/tx/${op.bundleTx.hash}`)));
check('open limitations travel with the export (none dropped, operator/audit/decline attached)',
  report.openLimitations.length >= Object.keys(OPEN_LIMITATIONS).length &&
  Object.keys(OPEN_LIMITATIONS).every((id) => report.openLimitations.some((l) => l.id === id)) &&
  report.openLimitations.some((l) => /R-23/.test(l.title)) &&
  ['single-operator-key', 'no-multisig-timelock', 'no-external-audit', 'no-public-bundler', 'decline-decisions-4-7-preview-only', 'present-day-balance-unknown']
    .every((id) => report.openLimitations.some((l) => l.id === id)));
check('disclosures keep streams OFF / MED-1 / no-bundler / attempts / UNKNOWN honesty',
  report.disclosures.some((d) => /Streams are OFF on the dashboard-read/.test(d)) &&
  report.disclosures.some((d) => /R-23 is CLOSED on the closure unit only/.test(d)) &&
  report.disclosures.every((d) => !/R-23 remains OPEN/.test(d)) &&
  report.disclosures.some((d) => /MED-1 is an accepted bound/.test(d)) &&
  report.disclosures.some((d) => /No public ERC-4337 bundler/.test(d)) &&
  report.disclosures.some((d) => d.includes(`${NATIVE_F_SEQUENCE_DISCLOSURE.attempts} attempts, ${NATIVE_F_SEQUENCE_DISCLOSURE.landed} landed`)) &&
  report.disclosures.some((d) => /Present-day locked balance is UNKNOWN/.test(d)));
check('monitor snapshot labelled point-in-time, never live',
  /POINT-IN-TIME/.test(report.monitorSnapshot.label) && /not a live feed/.test(report.monitorSnapshot.label));
check('not-deployed contracts export null address + null explorer link',
  report.contracts.some((c) => c.address === null && c.explorerUrl === null));
const json = serializeProofReport('2026-12-12T04:00:00.000Z');
const markdown = serializeProofReportMarkdown('2026-12-12T04:00:00.000Z');
const verifyRecord = runVerifyAll();
const verifyTamper = runVerifyAll({ tamper: true });
check('serialized JSON+Markdown carry Verify-All + 13 native records from the same derivation, no bigint leakage',
  (() => { try { return JSON.parse(json).schema === PROOF_REPORT_SCHEMA; } catch { return false; } })() &&
  report.verifyAll.record.passed === verifyRecord.passed &&
  report.verifyAll.record.failed === verifyRecord.failed &&
  report.verifyAll.record.notApplicable === verifyRecord.notApplicable &&
  report.verifyAll.record.checks.length === verifyRecord.checks.length &&
  report.verifyAll.tamperTest.failed === verifyTamper.failed &&
  report.verifyAll.tamperTest.failedCheckIds.join(',') ===
    verifyTamper.checks.filter((c) => c.status === 'fail').map((c) => c.id).join(',') &&
  report.nativeProof.transactions.length === NATIVE_PROOF_TXS.length &&
  report.nativeProof.transactions.every((tx, i) =>
    tx.hash === NATIVE_PROOF_TXS[i].hash && tx.block === NATIVE_PROOF_TXS[i].block &&
    tx.gasUsed === NATIVE_PROOF_TXS[i].gasUsed && tx.senderDeltaWei === NATIVE_PROOF_TXS[i].senderDeltaWei.toString() &&
    tx.explorerUrl.endsWith(`/tx/${tx.hash}`)) &&
  report.nativeProof.cumulativeFeesPros === formatPros(nativeTotalFeesWei()) &&
  report.nativeProof.remainingAfterRecordPros === formatPros(nativeRemainingWei()) &&
  report.nativeProof.presentDayLockedBalance === 'UNKNOWN' &&
  report.nativeProof.budgetsWei.a === '0' && report.nativeProof.budgetsWei.b === '0' &&
  report.nativeProof.budgetsFailClosed &&
  report.nativeProof.fSequenceDisclosure.attempts === NATIVE_F_SEQUENCE_DISCLOSURE.attempts &&
  report.nativeProof.fSequenceDisclosure.declinesPreviewOnly &&
  report.nativeProof.declineBroadcasts.landed === 6 &&
  report.nativeProof.declineBroadcasts.transactions.length === 6 &&
  report.nativeProof.declineBroadcasts.transactions.every((tx) => tx.status === 0 && tx.lockedDeltaWei === '0') &&
  report.nativeProof.declineBroadcasts.senderPaidWei === '264732000000000' &&
  report.nativeProof.declineBroadcasts.decisionsPreviewOnly.join(',') === '4,7' &&
  report.nativeProof.sponsoredCount === 13 &&
  markdown.includes('Decline broadcasts (2026-12-16): 6/6 landed') &&
  markdown.includes(`${report.verifyAll.record.passed} pass / ${report.verifyAll.record.failed} fail / ${report.verifyAll.record.notApplicable} N/A`) &&
  markdown.includes(report.nativeProof.remainingAfterRecordPros) &&
  markdown.includes('Present-day locked balance: **UNKNOWN**') &&
  NATIVE_PROOF_TXS.every((tx) => markdown.includes(tx.hash)) &&
  report.openLimitations.every((l) => markdown.includes(l.title)));
check('filename carries the export date (JSON + Markdown)',
  proofReportFilename('2026-12-12T04:00:00.000Z') === 'gaspass-proof-report-2026-12-12.json' &&
  proofReportFilename('2026-12-12T04:00:00.000Z', 'md') === 'gaspass-proof-report-2026-12-12.md');
check('filename falls back safely on a malformed timestamp', proofReportFilename('soon') === 'gaspass-proof-report.json');

/* ---- Shareable proof-tab links ---- */
check('every tab id round-trips through the share URL + parser',
  PROOF_TAB_IDS.every((tab) => parseProofTab(new URL(proofShareUrl('https://example.test/app#/overview', tab)).hash) === tab));
check('share URL replaces any existing hash', proofShareUrl('https://x.test/#/proof?tab=tests', 'userops') === 'https://x.test/#/proof?tab=userops');
check('unknown tab falls back to deployment', parseProofTab('#/proof?tab=nope') === 'deployment');
check('missing tab falls back to deployment', parseProofTab('#/proof') === 'deployment');
check('empty hash falls back to deployment', parseProofTab('') === 'deployment');

/* ---- Keyboard shortcuts: guards first ---- */
check('Ctrl+K opens palette', matchShortcut({ key: 'k', ctrlKey: true }) === 'palette');
check('Cmd+K opens palette even while typing', matchShortcut({ key: 'K', metaKey: true, isTyping: true }) === 'palette');
check('plain k does nothing', matchShortcut({ key: 'k' }) === null);
check('/ focuses search', matchShortcut({ key: '/' }) === 'search');
check('? opens help (shift allowed)', matchShortcut({ key: '?', shiftKey: true }) === 'help');
check('p/o/s navigate', matchShortcut({ key: 'p' }) === 'proof' && matchShortcut({ key: 'o' }) === 'overview' && matchShortcut({ key: 's' }) === 'security');
check('single keys are inert while typing (policy-id field safety)',
  matchShortcut({ key: 'p', isTyping: true }) === null &&
  matchShortcut({ key: '/', isTyping: true }) === null &&
  matchShortcut({ key: '?', shiftKey: true, isTyping: true }) === null);
check('single keys inert with Ctrl/Alt held',
  matchShortcut({ key: 'p', ctrlKey: true }) === null && matchShortcut({ key: 's', altKey: true }) === null);
check('shifted letters do not navigate', matchShortcut({ key: 'P', shiftKey: true }) === null);
check('help lists every implemented shortcut', SHORTCUTS.length >= 8 && SHORTCUTS.some((s) => s.keys.includes('K')));

/* ---- Command-palette action matching ---- */
check('empty query shows all actions', paletteActionMatches('', 'Refresh all panels', 'refresh'));
check('substring of label matches', paletteActionMatches('proof', 'Proof report — export, print, share', 'json'));
check('keyword matches', paletteActionMatches('json', 'Proof report — export, print, share', 'export json'));
check('long query still matches (old reverse-substring bug)', paletteActionMatches('refresh all', 'Refresh all panels', 'refresh reload'));
check('unrelated query hides action', !paletteActionMatches('wallet', 'Refresh all panels', 'refresh reload'));
check('matching is case-insensitive', paletteActionMatches('JSON', 'Export', 'json'));
/* Headline features are a tab/panel, not nav screens: their palette
   actions (Layout.tsx) must match by the name a judge types. */
check('palette finds Sponsor Inspector by name',
  paletteActionMatches('inspector', 'Sponsor Inspector',
    'inspector sponsor inspect eligibility decline check sender target native'));
check('palette finds Verify-All by name (hyphen and spaced)',
  paletteActionMatches('verify-all', 'Judge Verify-All',
    'verify-all verify all judge proof recompute tamper claims') &&
  paletteActionMatches('verify all', 'Judge Verify-All',
    'verify-all verify all judge proof recompute tamper claims'));
check('palette Inspector/Verify-All actions land on their deep links', (() => {
  const layout = readFileSync(new URL('./components/Layout.tsx', import.meta.url), 'utf8');
  return layout.includes("window.location.hash = '/inspector'") &&
    layout.includes("window.location.hash = '/proof?focus=verify-all'");
})());

/* ---- Judge checklist state: untrusted storage ---- */
check('guide reuses the 5 judge steps with boundaries',
  GUIDE_STEPS.length === 5 && GUIDE_STEPS.every((s) => s.notProven.length > 10 && s.href.length > 0));
check('fresh state is visible with no progress',
  parseGuideState(null).dismissed === false && guideProgress(parseGuideState(null)).done === 0);
check('malformed JSON falls back to fresh', parseGuideState('{nope').dismissed === false);
check('wrong version falls back to fresh',
  parseGuideState(JSON.stringify({ version: 2, dismissed: true, done: ['step-1'] })).dismissed === false);
check('unknown/duplicate step ids are dropped',
  parseGuideState(JSON.stringify({ version: 1, dismissed: false, done: ['step-1', 'step-1', 'evil', 42] })).done.join() === 'step-1');
check('non-boolean dismissed is not trusted',
  parseGuideState(JSON.stringify({ version: 1, dismissed: 'yes', done: [] })).dismissed === false);
let state = parseGuideState(null);
state = markGuideStepDone(state, 'step-1');
state = markGuideStepDone(state, 'step-1');
check('marking done is idempotent', state.done.length === 1);
state = toggleGuideStep(state, 'step-1');
check('toggle unmarks', state.done.length === 0);
check('unknown id cannot be toggled', toggleGuideStep(state, 'nope') === state);
for (const step of GUIDE_STEPS) state = markGuideStepDone(state, step.id);
check('progress completes at 5/5', guideProgress(state).complete && guideProgress(state).done === 5);
state = dismissGuide(state);
check('dismiss keeps progress', state.dismissed && guideProgress(state).done === 5);
check('reopen shows again with progress intact', !reopenGuide(state).dismissed && guideProgress(reopenGuide(state)).done === 5);
check('reset clears progress and dismissal', guideProgress(resetGuide()).done === 0 && !resetGuide().dismissed);
check('state round-trips through JSON storage',
  parseGuideState(JSON.stringify(state)).done.length === 5 && parseGuideState(JSON.stringify(state)).dismissed);

console.log(`uxFeatures: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} uxFeatures check(s) failed`);
