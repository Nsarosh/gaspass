#!/usr/bin/env node
// Offline verifier for evidence/claims.json — recomputes wei identities,
// cross-checks kata claims against evidence/challenge-sponsor/results.json.
// No network, wallet, signing, or transaction. Exit 1 on any mismatch.
//
// Verdict discipline: a missing/malformed claim is a FAIL, never a
// crash. Checks that dereference a named claim pass a thunk to
// check(), which catches a throw and records that check as FAIL
// (the remaining checks still run, so the summary count stays
// meaningful); anything that still throws outside a check (missing
// or unparseable evidence file, ...) is caught by the handler below
// and reported as a FAIL verdict with exit 1 — no stack trace, no
// ambiguous exit for a caller checking only the code.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0, claimCount = 0;
process.on('uncaughtException', (err) => {
  fail++;
  console.log(`FAIL verify-claims aborted: ${err?.message ?? err}`);
  console.log(`claims: ${pass} pass, ${fail} fail (${claimCount} claims)`);
  process.exit(1);
});
const check = (name, okOrFn) => {
  let ok;
  try {
    ok = typeof okOrFn === 'function' ? okOrFn() : okOrFn;
  } catch (err) {
    fail++;
    console.log(`FAIL ${name} — check could not run: ${err?.message ?? err}`);
    return;
  }
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
};
const claims = JSON.parse(readFileSync(join(root, 'evidence/claims.json'), 'utf8'));
claimCount = Array.isArray(claims.claims) ? claims.claims.length : 0;
const kata = JSON.parse(readFileSync(join(root, 'evidence/challenge-sponsor/results.json'), 'utf8'));
check('schema gaspass-claims/1', claims.schema === 'gaspass-claims/1');
check('honest native boundary stated (funded+live+extended claimed, registration NOT claimed)',
  /205 PROS locked/.test(claims.note) && /204\.997850804 PROS/.test(claims.note) &&
  /21 native sponsored cumulative/.test(claims.note) &&
  /registration completion NOT claimed/.test(claims.note));
const ids = new Set();
for (const c of claims.claims) {
  check(`${c.id}: unique id + source`, !ids.has(c.id) && !!c.source); ids.add(c.id);
  if (c.receipt?.tx) check(`${c.id}: tx hash shape`, /^0x[0-9a-f]{64}$/.test(c.receipt.tx));
  const w = c.wei ?? {};
  if (w.realisedGwei) {
    check(`${c.id}: I1 realised+unspent=settled (gwei)`, () =>
      BigInt(w.realisedGwei) + BigInt(w.unspentGwei) === BigInt(w.settledGwei));
    check(`${c.id}: EP deposit delta = realised wei`, () =>
      BigInt(w.depositBeforeWei) - BigInt(w.depositAfterWei) === BigInt(w.realisedGwei) * 1_000_000_000n);
  }
  if (c.prediction?.gasLimit)
    check(`${c.id}: reserve = gasLimit*maxFeePerGas`, () =>
      BigInt(c.prediction.gasLimit) * BigInt(c.prediction.maxFeePerGasWei) === BigInt(c.prediction.reserveWei));
  if (w.feeWei) check(`${c.id}: sender delta 0, vault delta = -fee`, () =>
    w.senderDeltaWei === '0' && BigInt(w.vaultLockedDeltaWei) === -BigInt(w.feeWei));
}
// Cross-check kata receipts against the source evidence file (not self-asserted).
for (const [id, label] of [['kata-boundary-A-run0','boundary1-A-run0'],['kata-control-B-run1','control-B-run1']]) {
  const c = claims.claims.find(x => x.id === id);
  const t = kata.txs.find(x => x.label === label);
  check(`${id}: matches results.json tx/block/fee/quota`, () =>
    !!t && c.receipt.tx === t.tx_hash && c.receipt.block === t.block &&
    c.wei.feeWei === t.fee_wei && c.wei.quotaDeltaWei === t.quota_delta_wei);
}
check('op1 failure disclosed, not success', () =>
  /FAILED/.test(claims.claims.find(c => c.id === 'op1-singleton-failed').outcome));
check('willPay ledger itself holds 0 wei (live native claimed only for GasPassNativeSponsor)', () =>
  claims.claims.find(c => c.id === 'willpay-adapter-ledger').wei.fundsHeldWei === '0');
// S3b expansion: npm package claim vs sdk/package.json (offline; no registry fetch).
const pkg = JSON.parse(readFileSync(join(root, 'sdk/package.json'), 'utf8'));
const npmClaim = claims.claims.find(c => c.id === 'npm-gaspass-sdk');
check('npm claim matches sdk/package.json name/bin; published 0.1.35, repo prep = package.json, prep-published flag consistent', () =>
  !!npmClaim && npmClaim.package.name === pkg.name &&
  npmClaim.package.publishedVersion === '0.1.35' &&
  npmClaim.package.repoPrepVersion === pkg.version &&
  npmClaim.package.repoPrepPublished ===
    (npmClaim.package.repoPrepVersion === npmClaim.package.publishedVersion) &&
  !!pkg.bin?.[npmClaim.package.bin]);
check('npm claim states offline-only verification', () =>
  /does not fetch registry/.test(npmClaim.outcome));
// Organizer-email status must stay honest: reply received, sponsor deployed
// + cap set, funding landed on-chain 2026-12-13 (205 PROS locked), but
// registration completion NOT claimed.
const emailClaim = claims.claims.find(c => c.id === 'organizer-email-willpay');
check('organizer email: sent 2026-12-12, reply received, sponsor deployed+cap set, address/funding reply sent 22:42 Dhaka, funding landed 205 PROS lock tx/block, registration not claimed', () =>
  !!emailClaim && emailClaim.email.to === 'code@pharos.xyz' &&
  emailClaim.email.sent === '2026-12-12' &&
  emailClaim.email.replyReceived === true &&
  emailClaim.email.addressReplySent === '2026-12-12 22:42 Asia/Dhaka' &&
  emailClaim.email.fundingReplyReceived === true &&
  emailClaim.email.fundingRequestedProsApprox === '210-220' &&
  emailClaim.email.sponsorDeployed === '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' &&
  emailClaim.email.registryCapGwei === 10 &&
  emailClaim.email.registrationDone === false &&
  emailClaim.email.fundingDone === true &&
  emailClaim.email.fundingLockedPros === '205' &&
  emailClaim.email.fundingLockTx === '0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8' &&
  emailClaim.email.fundingLockBlock === 34574573);
// 2026-12-13: native funding + live own-sponsor 0x53 boundary/control.
// Cross-checked against evidence/native-funding-live/{results,verification}.json
// (recorded stage evidence + independent read-only re-verification), not
// self-asserted in claims.json alone.
const native = JSON.parse(readFileSync(
  join(root, 'evidence/native-funding-live/results.json'), 'utf8'));
const nativeVerify = JSON.parse(readFileSync(
  join(root, 'evidence/native-funding-live/verification.json'), 'utf8'));
const lock = claims.claims.find(c => c.id === 'native-funding-lock');
check('native funding lock: 205 PROS, cap 10 gwei, lock tx/block/funder, preflight locked+cap match', () =>
  !!lock && lock.receipt.tx === native.lockTx &&
  lock.receipt.block === native.stages.preflight.lockTxBlock &&
  lock.receipt.status === 1 &&
  lock.wei.lockedWei === native.stages.preflight.lockedBalanceWei &&
  BigInt(lock.wei.lockedWei) === 205n * 10n ** 18n &&
  lock.wei.registryCapWei === native.stages.preflight.registryCapWei &&
  lock.receipt.contract.toLowerCase() === native.sponsor.toLowerCase() &&
  lock.receipt.registry.toLowerCase() === native.registry.toLowerCase() &&
  lock.receipt.funder === '0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B');
for (const [id, stage, label, status] of [
  ['native-live-boundary-A-run0', 'boundaryA_run0', 'boundaryA_run0', 0],
  ['native-live-control-B-run1', 'controlB_run1', 'controlB_run1', 1]]) {
  const c = claims.claims.find(x => x.id === id);
  const s = native.stages[stage];
  const v = nativeVerify.cases.find(x => x.label === label);
  check(`${id}: matches results.json tx/block/status/gasUsed/fee/budget/locked-delta, verdict true`, () =>
    !!c && c.receipt.tx === s.txHash && c.receipt.block === s.receiptBlock &&
    c.receipt.status === status && c.receipt.gasUsed === s.gasUsed &&
    c.wei.feeWei === s.feeWei &&
    BigInt(c.wei.feeWei) === BigInt(c.receipt.gasUsed) * 1_000_000_000n &&
    c.wei.quotaDeltaWei === s.budgetDeltaWei &&
    c.wei.senderDeltaWei === s.senderBalanceDeltaWei &&
    BigInt(c.wei.vaultLockedDeltaWei) === BigInt(s.lockedDeltaWei) &&
    s.checkPaymentPre.decision === 0 &&
    native.verdict[stage === 'boundaryA_run0' ? 'boundaryStatus0' : 'controlStatus1'] === true);
  check(`${id}: independent verification type 0x53, payer=sponsor, sender delta 0`, () =>
    !!v && v.hash === c.receipt.tx && v.type === '0x53' && v.typeOk === true &&
    v.payerOk === true && v.statusOk === true &&
    v.payer.toLowerCase() === native.sponsor.toLowerCase() &&
    v.senderBalanceDeltaReceiptBlockWei === '0');
}
// 2026-12-15 extended M + F and 2026-12-16 round-3 proofs are folded
// into this same reconciliation claim/check (count unchanged):
// cumulative 21 native sponsored txs (2 Dec-13 + 6 M + 5 F Dec-15
// + 8 round-3 Dec-16),
// cross-checked against evidence/native-proof-extended{,-f}/results.json,
// evidence/native-proof-extended/verification.json and
// deployments/native-sponsor.json, not self-asserted in claims.json alone.
const extended = JSON.parse(readFileSync(
  join(root, 'evidence/native-proof-extended/results.json'), 'utf8'));
const extendedVerify = JSON.parse(readFileSync(
  join(root, 'evidence/native-proof-extended/verification.json'), 'utf8'));
const fProof = JSON.parse(readFileSync(
  join(root, 'evidence/native-proof-extended-f/results.json'), 'utf8'));
const declineProof = JSON.parse(readFileSync(
  join(root, 'evidence/native-decline-broadcasts/results.json'), 'utf8'));
const round3Proof = JSON.parse(readFileSync(
  join(root, 'evidence/native-round3/results.json'), 'utf8'));
const round3Declines = round3Proof.entries.filter(e => e.kind === 'decline');
const round3Sponsored = round3Proof.entries.filter(
  e => e.kind === 'sponsored' && e.verdict === 'PASS');
const nativeDeployment = JSON.parse(readFileSync(
  join(root, 'deployments/native-sponsor.json'), 'utf8'));
const extSponsored = extended.entries.filter(e => e.kind === 'sponsored');
const extConfig = extended.entries.filter(e => e.kind === 'config');
const recon = claims.claims.find(c => c.id === 'native-live-locked-reconciliation');
const fSponsored = fProof.entries.filter(e => e.kind === 'sponsored');
const fConfigLanded = fProof.entries.filter(e => e.kind === 'config' && e.verdict === 'PASS');
const fRejected = fProof.entries.filter(e => e.verdict === 'REJECTED_NOT_LANDED');
check('native locked reconciliation wei-exact cumulative: 205 PROS - (Dec-13 0.000227419 + M 0.000606092 + F 0.000499741 + round-3 0.000815944) = 204.997850803999797148 PROS over 21 sponsored, M 18/18 + F 18 landed/20 attempts PASS, budgets 0/0, config restored, cap 10 gwei, deployment matches, decline 8/8 landed 2026-12-16 sender-paid locked-delta-0 + 6 config, all 8 decisions broadcast (folded into this check, count unchanged)', () =>
  !!recon &&
  BigInt(recon.wei.lockedBeforeWei) - BigInt(recon.wei.totalSponsoredFeesWei) ===
    BigInt(recon.wei.lockedAfterWei) &&
  recon.wei.lockedAfterWei === '204997850803999797148' &&
  fProof.summary.lockedAfterWei === '204998666748000000000' &&
  fProof.finalState.lockedWei === '204998666748000000000' &&
  recon.wei.lockedAfterWei === nativeDeployment.lockedBalanceWei &&
  nativeDeployment.lockedBalancePros === '204.997850803999797148' &&
  nativeDeployment.fProof.lockedAfterWei === '204998666748000000000' && nativeDeployment.round3.lockedAfterWei === recon.wei.lockedAfterWei && nativeDeployment.round3.totalNativeSponsored === 21 &&
  extended.summary.lockedAfterWei === recon.fProof.lockedBeforeFWei &&
  extended.finalState.lockedWei === recon.fProof.lockedBeforeFWei &&
  extendedVerify.finalState.lockedBalanceWei === recon.fProof.lockedBeforeFWei &&
  BigInt(recon.fProof.lockedBeforeFWei) -
    BigInt(recon.wei.fSequenceSponsoredFeesWei) === 204998666748000000000n &&
  204998666748000000000n - BigInt(recon.wei.round3SponsoredFeesWei) === BigInt(recon.wei.lockedAfterWei) &&
  BigInt(recon.wei.historicalSponsoredFeesWei) ===
    BigInt(native.stages.boundaryA_run0.feeWei) +
    BigInt(native.stages.controlB_run1.feeWei) &&
  native.stages.final.lockedBalanceWei === recon.extendedProof.lockedBeforeExtendedWei &&
  BigInt(recon.extendedProof.lockedBeforeExtendedWei) -
    BigInt(recon.wei.extendedSponsoredFeesWei) === BigInt(recon.fProof.lockedBeforeFWei) &&
  BigInt(recon.wei.totalSponsoredFeesWei) ===
    BigInt(recon.wei.historicalSponsoredFeesWei) +
    BigInt(recon.wei.extendedSponsoredFeesWei) +
    BigInt(recon.wei.fSequenceSponsoredFeesWei) + BigInt(recon.wei.round3SponsoredFeesWei) &&
  extended.entries.length === 18 && extSponsored.length === 6 && extConfig.length === 12 &&
  extended.entries.every(e => e.verdict === 'PASS' && e.verifyFails.length === 0) &&
  extSponsored.every(e => e.txType === '0x53' &&
    e.payer.toLowerCase() === extended.sponsor.toLowerCase() &&
    e.senderDeltaReceiptBlockWei === '0' &&
    BigInt(e.gasUsed) * BigInt(e.effectiveGasPriceWei) === BigInt(e.lockedFeeWei)) &&
  extSponsored.reduce((a, e) => a + BigInt(e.lockedFeeWei), 0n) ===
    BigInt(recon.wei.extendedSponsoredFeesWei) &&
  extConfig.reduce((a, e) => a + BigInt(e.ownerCostWei), 0n) ===
    BigInt(recon.wei.extendedOwnerConfigCostWei) &&
  recon.extendedProof.totalNativeSponsored === 8 &&
  recon.fProof.totalNativeSponsored === 13 &&
  recon.fProof.newSponsored === 5 && recon.fProof.attempts === 20 &&
  recon.fProof.landed === 18 && recon.fProof.rejectedNotLanded === 2 &&
  fProof.entries.length === 20 && fSponsored.length === 5 &&
  fConfigLanded.length === 13 && fRejected.length === 2 &&
  fRejected.every(e => e.txHash === null && e.receiptBlock === null &&
    typeof e.broadcastError === 'string' && e.broadcastError.includes('TX_OVER_SIZE') &&
    e.rejectedCheck && e.rejectedCheck.txOnChain === false) &&
  fProof.entries.filter(e => e.verdict === 'PASS')
    .every(e => e.verifyFails.length === 0) &&
  fSponsored.every(e => e.txType === '0x53' &&
    e.payer.toLowerCase() === fProof.sponsor.toLowerCase() &&
    e.senderDeltaReceiptBlockWei === '0' &&
    BigInt(e.gasUsed) * BigInt(e.effectiveGasPriceWei) === BigInt(e.lockedFeeWei)) &&
  fSponsored.reduce((a, e) => a + BigInt(e.lockedFeeWei), 0n) ===
    BigInt(recon.wei.fSequenceSponsoredFeesWei) &&
  fConfigLanded.reduce((a, e) => a + BigInt(e.ownerCostWei), 0n) ===
    BigInt(recon.wei.fSequenceOwnerConfigCostWei) &&
  fProof.finalState.budgetAWei === '0' && fProof.finalState.budgetBWei === '0' &&
  fProof.finalState.registryCapWei === '10000000000' &&
  fProof.finalState.frozen === false &&
  fProof.finalState.senderFrozenA === false && fProof.finalState.senderFrozenB === false &&
  fProof.finalState.targetAllowlistEnabled === false &&
  fProof.finalState.targetAllowedApp === false &&
  fProof.finalState.operatorA === false && fProof.finalState.guardianA === false &&
  fProof.summary.declinesBroadcast === 0 &&
  recon.extendedProof.newSponsored === 6 &&
  recon.extendedProof.pass === '18/18' &&
  extendedVerify.allOk === true && extendedVerify.broadcasts === 18 &&
  extendedVerify.sponsored === 6 &&
  extendedVerify.cases.length === 18 && extendedVerify.cases.every(c => c.ok) &&
  extendedVerify.cases.filter(c => c.kind === 'sponsored')
    .every(c => c.type === '0x53' && c.senderBalanceDeltaReceiptBlockWei === '0' &&
      c.payer.toLowerCase() === extended.sponsor.toLowerCase()) &&
  extended.finalState.budgetAWei === '0' && extended.finalState.budgetBWei === '0' &&
  extendedVerify.finalState.budgetAWei === '0' &&
  extendedVerify.finalState.budgetBWei === '0' &&
  extended.finalState.registryCapWei === '10000000000' &&
  extendedVerify.finalState.registryCapWei === '10000000000' &&
  extended.finalState.frozen === false &&
  extended.finalState.targetAllowlistEnabled === false &&
  extended.finalState.targetAllowedApp === false &&
  extended.finalState.operatorA === false && extended.finalState.guardianA === false &&
  native.stages.final.snapshotA.remainingBudgetWei === '0' &&
  native.stages.final.snapshotB.remainingBudgetWei === '0' &&
  recon.receipt.tx === native.stages.grant.txHash &&
  recon.wei.grantConfigCostWei === native.stages.grant.costWei &&
  // Decline broadcasts 2026-12-16 folded into this same check:
  // cross-checked against evidence/native-decline-broadcasts/
  // results.json + deployments/native-sponsor.json, not asserted
  // in claims.json alone. Declines are not sponsored (13 stays),
  // locked unchanged, extended 38/36 historical separate.
  declineProof.summary.declinesLanded === 6 &&
  declineProof.summary.configBroadcasts === 6 &&
  declineProof.declines.length === 6 && declineProof.config.length === 6 &&
  declineProof.declines.every(d => d.type === '0x53' && d.status === 0 &&
    d.lockedDeltaWei === '0' &&
    BigInt(d.gasUsed) * BigInt(d.effectiveGasPriceWei) === BigInt(d.senderPaidWei)) &&
  declineProof.declines.reduce((a, d) => a + BigInt(d.senderPaidWei), 0n) ===
    BigInt(recon.declineProof.declineSenderPaidWei) &&
  declineProof.config.every(c => c.status === 1) &&
  declineProof.config.reduce((a, c) => a + BigInt(c.ownerPaidWei), 0n) ===
    BigInt(recon.declineProof.configOwnerPaidWei) &&
  JSON.stringify(declineProof.summary.decisionsBroadcast) === '[9,6,8,3,2,1]' &&
  JSON.stringify(declineProof.summary.decisionsPreviewOnly) === '[4,7]' &&
  JSON.stringify(recon.declineProof.decisionsBroadcast) === '[9,6,8,3,2,1]' &&
  JSON.stringify(recon.declineProof.decisionsPreviewOnly) === '[4,7]' &&
  recon.declineProof.sponsoredCountUnchanged === 13 &&
  recon.declineProof.extendedHistorical.attempts === 38 &&
  recon.declineProof.extendedHistorical.landed === 36 &&
  declineProof.summary.lockedWei === '204998666748000000000' && recon.round3.totalNativeSponsored === 21 && recon.round3.declinesLanded === 8 &&
  declineProof.summary.budgetsAfter === '0/0' &&
  declineProof.summary.restoreVerified.frozen === false &&
  declineProof.summary.restoreVerified.targetAllowlistEnabled === false &&
  declineProof.summary.restoreVerified.selectorCapSet === false &&
  // Length pins first: .every() on an empty array is vacuously
  // true, so emptied declineTxs/configTxs used to pass (bug-hunt
  // 2026-12-16).
  recon.declineProof.declineTxs.length === 6 &&
  recon.declineProof.configTxs.length === 6 &&
  declineProof.declines.length === 6 &&
  declineProof.config.length === 6 &&
  recon.declineProof.declineTxs.every((d, i) =>
    d.tx === declineProof.declines[i].txHash &&
    d.decision === declineProof.declines[i].decision) &&
  recon.declineProof.configTxs.every((c, i) =>
    c.tx === declineProof.config[i].txHash) &&
  nativeDeployment.declineProof.landed === 6 &&
  nativeDeployment.declineProof.declineSenderPaidWei ===
    recon.declineProof.declineSenderPaidWei &&
  // Round-3 decline evidence cross-checked directly (bug-hunt
  // 2026-12-16 10:30): the first-6 file plus round-3 D4/D7 must
  // together be exactly 8 declines covering all 8 decision codes,
  // each status 0, locked delta 0, sender paid the fee. Folded
  // into this check so the 99-check count is unchanged.
  round3Proof.sponsoredTotal === 21 && round3Proof.declineTotal === 8 &&
  round3Proof.lockedWei === recon.wei.lockedAfterWei &&
  round3Proof.budgets === '0/0' &&
  round3Declines.length === 2 &&
  round3Sponsored.length === 8 &&
  round3Sponsored.every(e => e.senderDeltaWei === '0' &&
    BigInt(e.lockedDeltaWei) === -BigInt(e.feeWei)) &&
  (() => {
    const all = [
      ...declineProof.declines.map(d => ({
        decision: d.decision, statusOk: d.status === 0,
        lockedDeltaWei: d.lockedDeltaWei,
        senderPaidWei: BigInt(d.senderPaidWei),
      })),
      ...round3Declines.map(d => ({
        decision: d.decisionExpected, statusOk: d.status === '0x0',
        lockedDeltaWei: d.lockedDeltaWei,
        senderPaidWei: -BigInt(d.senderDeltaWei),
        feeWei: BigInt(d.feeWei),
      })),
    ];
    return all.length === 8 &&
      JSON.stringify(all.map(d => d.decision).sort((a, b) => a - b)) ===
        '[1,2,3,4,6,7,8,9]' &&
      new Set(all.map(d => d.decision)).size === 8 &&
      all.every(d => d.statusOk && d.lockedDeltaWei === '0' &&
        d.senderPaidWei > 0n &&
        (d.feeWei === undefined || d.senderPaidWei === d.feeWei));
  })());
// Demo v13 (171s/2:51) is the current recording; v9 stays pinned
// under demo.historical so the superseded record cannot drift.
const demoClaim = claims.claims.find(c => c.id === 'demo-v13-current');
check('demo v13 uploaded (171s, voiceover+captions, release/asset/bytes/sha256), current counts disclosed, v9 historical pin intact', () =>
  !!demoClaim && demoClaim.demo.v13Uploaded === true &&
  demoClaim.demo.voiceover === true &&
  demoClaim.demo.release === 'https://github.com/Nsarosh/gaspass/releases/tag/demo-v13' &&
  demoClaim.demo.asset === 'gaspass-demo-v13.mp4' &&
  demoClaim.demo.durationSeconds === 171 &&
  demoClaim.demo.bytes === 7912987 &&
  demoClaim.demo.sha256 === 'd8b12385194792a8a43ffbbd1876e340c72bfdd06b457790fcbd994c7b6cfe68' &&
  demoClaim.demo.captionsAsset === 'captions-v13.srt' &&
  demoClaim.demo.captionsBytes === 2589 &&
  demoClaim.demo.captionsSha256 === '7b735bd788511ce65d3422b0842fcd33c3a3b993458f9ee42e629bd01366d93d' &&
  demoClaim.demo.currentFoundry === '1954/0/0' &&
  demoClaim.demo.currentSdk === '1091/1091' &&
  demoClaim.demo.currentApp === '1931/1931' &&
  demoClaim.demo.historical.release === 'https://github.com/Nsarosh/gaspass/releases/tag/demo-v9' &&
  demoClaim.demo.historical.asset === 'gaspass-demo-v9.mp4' &&
  demoClaim.demo.historical.durationSeconds === 177 &&
  demoClaim.demo.historical.bytes === 85417023 &&
  demoClaim.demo.historical.sha256 === '0d222f438614bbdcc79c8b0619474242fca7c66e70b67675720ec9927602eb22');
// 2026-12-13: op6 self-hosted bundler + quota-unit maximal (scoped claims).
const op6 = claims.claims.find(c => c.id === 'op6-live-bundler');
check('op6 outcome states self-hosted + no public bundler scope', () =>
  !!op6 && /self-hosted/.test(op6.outcome) && /no public bundler/.test(op6.outcome) &&
  /no ERC-7562/.test(op6.outcome));
check('op6 wei: deposit delta = actualGasCost, sender delta 0', () =>
  !!op6 && BigInt(op6.wei.depositBeforeWei) - BigInt(op6.wei.depositAfterWei) ===
    BigInt(op6.wei.actualGasCostWei) && op6.wei.senderDeltaWei === '0');
const quota = claims.claims.find(c => c.id === 'quota-unit-maximal-live');
check('quota outcome states quota-unit-only + legacy advisory scope', () =>
  !!quota && /quota unit only/.test(quota.outcome) && /Legacy units unchanged/.test(quota.outcome) &&
  /advisory-only there/.test(quota.outcome) && /streams OFF/.test(quota.outcome));
check('quota wei: deposit delta = actualGasCost, consumed > actualGasCost (settled incl. reserve)', () =>
  !!quota && BigInt(quota.wei.depositBeforeWei) - BigInt(quota.wei.depositAfterWei) ===
    BigInt(quota.wei.actualGasCostWei) &&
  BigInt(quota.wei.consumedWei) > BigInt(quota.wei.actualGasCostWei));
// --- Manual-review coverage (2026-12-13) -----------------------------------
// A reviewer should not have to trust that the docs' hashes/addresses are
// recorded anywhere. Every 32-byte hash and every address in the
// judge-facing docs must (a) appear in the evidence corpus and (b) be
// listed on docs/VERIFY_EVERY_CLAIM.md. Claim source paths must exist,
// headline counts must agree across README/form/evidence-map, the
// demo/repo/npm/video links must be in the README judge box, and every
// demo deep link cited there must be a real app route. All offline.
const JUDGE_DOCS = [
  'README.md', 'SUBMISSION_README.md', 'SUBMISSION_PROOF.md',
  'SUBMISSION_CHECKLIST.md', 'FINAL_SUBMISSION_SUMMARY.md',
  'EVIDENCE_PACK_INDEX.md', 'docs/QUICKSTART.md',
  'docs/EVALUATOR_CHECKLIST.md', 'docs/FAQ.md', 'docs/LIMITATIONS.md',
  'docs/CI.md', 'sdk/README.md', 'docs/submission/FINAL_FORM_DRAFT.md',
  'docs/submission/README.md', 'docs/submission/FORM_TRACK1_FROZEN.md',
  'docs/submission/FORM_TRACK2_FROZEN.md', 'docs/EVIDENCE_MAP.md',
  'SECURITY.md', 'docs/REVIEWER_MANUAL.md',
];
const read = (rel) => readFileSync(join(root, rel), 'utf8');
for (const c of claims.claims) {
  const paths = typeof c.source === 'string'
    ? c.source.split(' + ').map((s) => s.split(' ')[0]) : [];
  check(`${c.id}: source path(s) exist (${paths.join(', ')})`,
    paths.length > 0 && paths.every((p) => existsSync(join(root, p))));
}
const corpusFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel);
    else if (/\.(md|json|ts)$/.test(name)) corpusFiles.push(rel);
  }
};
for (const d of ['evidence', 'deployments', 'app/src/data']) walk(d);
corpusFiles.push('docs/archive/SECURITY_REPORT.md', 'TEST_EVIDENCE.md');
const corpus = corpusFiles.map((f) => read(f).toLowerCase()).join('\n');
// Boundary-aware containment (audit-fix S3): plain substring search
// let a hash/address "appear" inside a longer hex string and a
// headline count inside a bigger number (981/981 inside 1981/9810),
// so the corpus/count checks could pass on text that records
// neither. Require non-token characters on both sides.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const containsHexToken = (text, token) =>
  new RegExp(`(?<![0-9a-f])${escapeRe(token)}(?![0-9a-f])`).test(text);
const containsCount = (text, count) =>
  new RegExp(`(?<![0-9,])${escapeRe(count)}(?![0-9])`).test(text);
const judgeText = JUDGE_DOCS.map(read).join('\n');
const hashes = [...new Set(
  [...judgeText.matchAll(/(?<![0-9a-fA-F])0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/g)].map((m) => m[0].toLowerCase()))];
for (const c of claims.claims)
  if (c.receipt?.tx && !hashes.includes(c.receipt.tx)) hashes.push(c.receipt.tx);
const addresses = [...new Set(
  [...judgeText.matchAll(/(?<![0-9a-fA-F])0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g)]
    .map((m) => m[0].toLowerCase()))];
const missingHash = hashes.filter((h) => !containsHexToken(corpus, h));
check(`all ${hashes.length} judge-facing hashes recorded in evidence corpus` +
  (missingHash.length ? ` — MISSING: ${missingHash.join(' ')}` : ''),
  missingHash.length === 0);
const missingAddr = addresses.filter((a) => !containsHexToken(corpus, a));
check(`all ${addresses.length} judge-facing addresses recorded in evidence corpus` +
  (missingAddr.length ? ` — MISSING: ${missingAddr.join(' ')}` : ''),
  missingAddr.length === 0);
const verifyPage = read('docs/VERIFY_EVERY_CLAIM.md').toLowerCase();
check('VERIFY_EVERY_CLAIM.md lists every judge-facing hash',
  hashes.every((h) => containsHexToken(verifyPage, h)));
check('VERIFY_EVERY_CLAIM.md lists every judge-facing address',
  addresses.every((a) => containsHexToken(verifyPage, a)));
const COUNT_DOCS = ['README.md', 'docs/submission/FINAL_FORM_DRAFT.md',
  'docs/EVIDENCE_MAP.md'];
const COUNTS = ['1,954', '1,091/1,091', '1,931', '404/404', '76/76'];
check(`headline counts (${COUNTS.join(' · ')}) agree in README/form/evidence-map`,
  COUNT_DOCS.every((f) => COUNTS.every((n) => containsCount(read(f), n))));
// Structural bound, not a fixed line count: everything from the top
// of the README through the end of the 60-second judge box blockquote
// (the security-mechanism section above the box pushed it past the
// old first-80-lines proxy; the links must still be in that top
// region, before the proof-hash subsection).
const readmeLines = read('README.md').split('\n');
const judgeBoxStart = readmeLines.findIndex((l) =>
  l.includes('60-second judge box'));
let judgeBoxEnd = judgeBoxStart;
while (judgeBoxEnd >= 0 && judgeBoxEnd < readmeLines.length &&
       readmeLines[judgeBoxEnd].startsWith('>')) judgeBoxEnd++;
const judgeBox = judgeBoxStart >= 0
  ? readmeLines.slice(0, judgeBoxEnd).join('\n') : '';
check('README judge box links demo, repo, npm, demo video, verify page',
  ['https://nsarosh.github.io/gaspass/', 'https://github.com/Nsarosh/gaspass',
   'https://www.npmjs.com/package/gaspass-sdk',
   'https://github.com/Nsarosh/gaspass/releases/tag/demo-v13',
   'docs/VERIFY_EVERY_CLAIM.md'].every((u) => judgeBox.includes(u)));
// Routes are the ROUTE_IDS table in routeHash.ts (plus its inspector
// alias), not any string literal that happens to appear in App.tsx.
const routeBlock = read('app/src/routeHash.ts')
  .match(/export const ROUTE_IDS = \[([\s\S]*?)\] as const;/);
const routes = routeBlock
  ? [...routeBlock[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).concat('inspector')
  : [];
const deepLinks = [...new Set(
  [...(read('README.md') + verifyPage).matchAll(/gaspass\/#\/([a-z-]+)/g)]
    .map((m) => m[1]))];
check(`demo deep links (${deepLinks.map((r) => '#/' + r).join(' ')}) are real app routes`,
  deepLinks.length > 0 && deepLinks.every((r) => routes.includes(r)));
if (process.argv.includes('--list')) {
  console.log('\n-- every judge-facing hash (tx rows link to the explorer; ' +
    'policyId/userOpHash/codehash rows are NOT transactions — see ' +
    'docs/VERIFY_EVERY_CLAIM.md for kinds) --');
  for (const h of hashes) console.log(`  ${h}`);
  console.log('-- every judge-facing address --');
  for (const a of addresses)
    console.log(`  https://atlantic.pharosscan.xyz/address/${a}`);
}
// I1 aggregate cited in docs/BOUNDARY_PROOF.md §2: op2-op5 totals must
// recompute from the per-op claims, not just be asserted in prose.
const i1Ops = ['op2-unit', 'op3-singleton', 'op4-unit-real-target', 'op5-full-stack-real-target']
  .map(id => claims.claims.find(c => c.id === id));
const sum = key => i1Ops.reduce((acc, c) => acc + BigInt(c?.wei?.[key] ?? -1n), 0n);
check('I1 aggregate op2-op5: realised 2536130 + unspent 1119249 = settled 3655379 gwei', () =>
  i1Ops.every(c => !!c?.wei?.realisedGwei) &&
  sum('realisedGwei') === 2536130n && sum('unspentGwei') === 1119249n &&
  sum('settledGwei') === 3655379n &&
  sum('realisedGwei') + sum('unspentGwei') === sum('settledGwei'));
// Exact-count assert (bug-hunt 2026-12-16 10:30): a check silently
// dropped (or a claim removed) must fail even if every remaining
// check passes — 99 pass / 0 fail / 20 claims is the pinned shape.
if (pass !== 99 || claimCount !== 20) {
  fail++;
  console.log(`FAIL exact count: expected 99 pass / 20 claims, got ${pass} pass / ${claimCount} claims`);
}
console.log(`claims: ${pass} pass, ${fail} fail (${claimCount} claims)`);
process.exit(fail ? 1 : 0);
