#!/usr/bin/env node
// Offline verifier for evidence/claims.json — recomputes wei identities,
// cross-checks kata claims against evidence/challenge-sponsor/results.json.
// No network, wallet, signing, or transaction. Exit 1 on any mismatch.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const claims = JSON.parse(readFileSync(join(root, 'evidence/claims.json'), 'utf8'));
const kata = JSON.parse(readFileSync(join(root, 'evidence/challenge-sponsor/results.json'), 'utf8'));
let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
check('schema gaspass-claims/1', claims.schema === 'gaspass-claims/1');
check('honest native boundary stated', /NOT claimed/.test(claims.note));
const ids = new Set();
for (const c of claims.claims) {
  check(`${c.id}: unique id + source`, !ids.has(c.id) && !!c.source); ids.add(c.id);
  if (c.receipt?.tx) check(`${c.id}: tx hash shape`, /^0x[0-9a-f]{64}$/.test(c.receipt.tx));
  const w = c.wei ?? {};
  if (w.realisedGwei) {
    check(`${c.id}: I1 realised+unspent=settled (gwei)`,
      BigInt(w.realisedGwei) + BigInt(w.unspentGwei) === BigInt(w.settledGwei));
    check(`${c.id}: EP deposit delta = realised wei`,
      BigInt(w.depositBeforeWei) - BigInt(w.depositAfterWei) === BigInt(w.realisedGwei) * 1_000_000_000n);
  }
  if (c.prediction?.gasLimit)
    check(`${c.id}: reserve = gasLimit*maxFeePerGas`,
      BigInt(c.prediction.gasLimit) * BigInt(c.prediction.maxFeePerGasWei) === BigInt(c.prediction.reserveWei));
  if (w.feeWei) check(`${c.id}: sender delta 0, vault delta = -fee`,
    w.senderDeltaWei === '0' && BigInt(w.vaultLockedDeltaWei) === -BigInt(w.feeWei));
}
// Cross-check kata receipts against the source evidence file (not self-asserted).
for (const [id, label] of [['kata-boundary-A-run0','boundary1-A-run0'],['kata-control-B-run1','control-B-run1']]) {
  const c = claims.claims.find(x => x.id === id);
  const t = kata.txs.find(x => x.label === label);
  check(`${id}: matches results.json tx/block/fee/quota`,
    !!t && c.receipt.tx === t.tx_hash && c.receipt.block === t.block &&
    c.wei.feeWei === t.fee_wei && c.wei.quotaDeltaWei === t.quota_delta_wei);
}
check('op1 failure disclosed, not success',
  /FAILED/.test(claims.claims.find(c => c.id === 'op1-singleton-failed').outcome));
check('willPay ledger holds 0 wei, no live native claim',
  claims.claims.find(c => c.id === 'willpay-adapter-ledger').wei.fundsHeldWei === '0');
// S3b expansion: npm package claim vs sdk/package.json (offline; no registry fetch).
const pkg = JSON.parse(readFileSync(join(root, 'sdk/package.json'), 'utf8'));
const npmClaim = claims.claims.find(c => c.id === 'npm-gaspass-sdk');
check('npm claim matches sdk/package.json name/bin; published 0.1.30, repo prep = package.json, prep-published flag consistent',
  !!npmClaim && npmClaim.package.name === pkg.name &&
  npmClaim.package.publishedVersion === '0.1.30' &&
  npmClaim.package.repoPrepVersion === pkg.version &&
  npmClaim.package.repoPrepPublished ===
    (npmClaim.package.repoPrepVersion === npmClaim.package.publishedVersion) &&
  !!pkg.bin?.[npmClaim.package.bin]);
check('npm claim states offline-only verification',
  /does not fetch registry/.test(npmClaim.outcome));
// Organizer-email status must stay honest: reply received, sponsor deployed
// + cap set, but funding/registration completion NOT claimed.
const emailClaim = claims.claims.find(c => c.id === 'organizer-email-willpay');
check('organizer email: sent 2026-12-12, reply received, sponsor deployed+cap set, address/funding reply sent 22:42 Dhaka, funding not claimed',
  !!emailClaim && emailClaim.email.to === 'code@pharos.xyz' &&
  emailClaim.email.sent === '2026-12-12' &&
  emailClaim.email.replyReceived === true &&
  emailClaim.email.addressReplySent === '2026-12-12 22:42 Asia/Dhaka' &&
  emailClaim.email.fundingReplyReceived === false &&
  emailClaim.email.fundingRequestedProsApprox === '210-220' &&
  emailClaim.email.sponsorDeployed === '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3' &&
  emailClaim.email.registryCapGwei === 10 &&
  emailClaim.email.registrationDone === false &&
  emailClaim.email.fundingDone === false);
// Demo v8 (167s) recording counts at HEAD 23c0949; current counts moved since.
const demoClaim = claims.claims.find(c => c.id === 'demo-v8-current');
check('demo v8 uploaded (167s, release/asset/bytes/sha256), recording counts at HEAD 23c0949, current counts disclosed',
  !!demoClaim && demoClaim.demo.v8Uploaded === true &&
  demoClaim.demo.release === 'https://github.com/Nsarosh/gaspass/releases/tag/demo-v8' &&
  demoClaim.demo.asset === 'gaspass-demo-v8.mp4' &&
  demoClaim.demo.durationSeconds === 167 &&
  demoClaim.demo.bytes === 20607678 &&
  demoClaim.demo.sha256 === 'c934015e458c09511d3709df9ca3e029743947c7f5e67c134a3a9f8062ead34f' &&
  demoClaim.demo.renderedFoundry === '1942/0/0' &&
  demoClaim.demo.renderedSdk === '808/808' &&
  demoClaim.demo.renderedApp === '1696/1696' &&
  demoClaim.demo.currentFoundry === '1954/0/0' &&
  demoClaim.demo.currentSdk === '814/814' &&
  demoClaim.demo.currentApp === '1727/1727');
// 2026-12-13: op6 self-hosted bundler + quota-unit maximal (scoped claims).
const op6 = claims.claims.find(c => c.id === 'op6-live-bundler');
check('op6 outcome states self-hosted + no public bundler scope',
  !!op6 && /self-hosted/.test(op6.outcome) && /no public bundler/.test(op6.outcome) &&
  /no ERC-7562/.test(op6.outcome));
check('op6 wei: deposit delta = actualGasCost, sender delta 0',
  !!op6 && BigInt(op6.wei.depositBeforeWei) - BigInt(op6.wei.depositAfterWei) ===
    BigInt(op6.wei.actualGasCostWei) && op6.wei.senderDeltaWei === '0');
const quota = claims.claims.find(c => c.id === 'quota-unit-maximal-live');
check('quota outcome states quota-unit-only + legacy advisory scope',
  !!quota && /quota unit only/.test(quota.outcome) && /Legacy units unchanged/.test(quota.outcome) &&
  /advisory-only there/.test(quota.outcome) && /streams OFF/.test(quota.outcome));
check('quota wei: deposit delta = actualGasCost, consumed > actualGasCost (settled incl. reserve)',
  !!quota && BigInt(quota.wei.depositBeforeWei) - BigInt(quota.wei.depositAfterWei) ===
    BigInt(quota.wei.actualGasCostWei) &&
  BigInt(quota.wei.consumedWei) > BigInt(quota.wei.actualGasCostWei));
// I1 aggregate cited in docs/BOUNDARY_PROOF.md §2: op2-op5 totals must
// recompute from the per-op claims, not just be asserted in prose.
const i1Ops = ['op2-unit', 'op3-singleton', 'op4-unit-real-target', 'op5-full-stack-real-target']
  .map(id => claims.claims.find(c => c.id === id));
const sum = key => i1Ops.reduce((acc, c) => acc + BigInt(c?.wei?.[key] ?? -1n), 0n);
check('I1 aggregate op2-op5: realised 2536130 + unspent 1119249 = settled 3655379 gwei',
  i1Ops.every(c => !!c?.wei?.realisedGwei) &&
  sum('realisedGwei') === 2536130n && sum('unspentGwei') === 1119249n &&
  sum('settledGwei') === 3655379n &&
  sum('realisedGwei') + sum('unspentGwei') === sum('settledGwei'));
console.log(`claims: ${pass} pass, ${fail} fail (${claims.claims.length} claims)`);
process.exit(fail ? 1 : 0);
