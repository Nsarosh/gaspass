#!/usr/bin/env node
/**
 * check-doc-consistency.mjs — guard the evaluator-facing docs against
 * the staleness class found in the 2026-12-13 A-Z audit (S1):
 *   - README / docs/LIMITATIONS.md must cite the current sdk/package.json
 *     version, and any other `gaspass-sdk vX.Y.Z` mention must sit on a
 *     line explicitly marked historical/recording-time;
 *   - stale organizer-status phrases ("no reply", "funding pending",
 *     "locked balance 0", …) must not reappear on current-state lines —
 *     the organizer reply was received 2026-12-12 and funding landed
 *     2026-12-13 (205 PROS locked, live 0x53 boundary+control proven,
 *     locked 204.999772581 PROS after); recording-time/historical lines
 *     may still describe the pre-funding state if labelled as such;
 *   - the README screenshot caption must be labelled HISTORICAL (with
 *     a capture date) or DEMO (sample data, dated/predates marker),
 *     never presented as current live state;
 *   - the 60-second judge box and the native sponsor address + funded
 *     status (205 PROS locked, 204.999772581 PROS after live proof) must
 *     be present in README and LIMITATIONS.
 *
 * Usage: node scripts/check-doc-consistency.mjs
 * Exit 0 = consistent; exit 1 = problems listed on stderr.
 * Tests: node --test scripts/check-doc-consistency.test.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3';
const STALE_PHRASES = [
  'no reply',
  'registration, or funding yet',
  'funding was not performed',
  'funding not performed',
  'were not performed',
  // Superseded 2026-12-13 by the 205 PROS funding lock + live proof.
  'funding pending',
  'locked balance 0',
  'locked balance is 0',
  'not live-funded',
  'live native sponsorship remains unproven',
];
const HISTORICAL_LINE = /historical|recording|demo v\d|197068b/i;

/** Pure check over document texts; returns a list of problem strings. */
export function checkDocs({ readme, limitations, sdkVersion }) {
  const problems = [];
  const docs = [
    ['README.md', readme],
    ['docs/LIMITATIONS.md', limitations],
  ];
  for (const [name, text] of docs) {
    if (!text.includes(`v${sdkVersion}`)) {
      problems.push(`${name}: current sdk version v${sdkVersion} not cited`);
    }
    for (const line of text.split('\n')) {
      for (const m of line.matchAll(/gaspass-sdk`?(?:\]\([^)]*\))?\s+v(\d+\.\d+\.\d+)/g)) {
        if (m[1] !== sdkVersion && !HISTORICAL_LINE.test(line)) {
          problems.push(
            `${name}: stale gaspass-sdk v${m[1]} (current v${sdkVersion}) ` +
              `on a line not marked historical: ${line.trim().slice(0, 100)}`,
          );
        }
      }
      // Bare "npm published vX.Y.Z" style mentions are current claims too.
      for (const m of line.matchAll(/npm published v(\d+\.\d+\.\d+)/g)) {
        if (m[1] !== sdkVersion) {
          problems.push(`${name}: "npm published v${m[1]}" != current v${sdkVersion}`);
        }
      }
    }
    for (const line of text.split('\n')) {
      if (HISTORICAL_LINE.test(line)) continue;
      const lower = line.toLowerCase();
      for (const phrase of STALE_PHRASES) {
        if (lower.includes(phrase)) {
          problems.push(`${name}: stale organizer-status phrase "${phrase}" present`);
        }
      }
    }
    if (!text.includes(SPONSOR)) {
      problems.push(`${name}: native sponsor ${SPONSOR} not cited`);
    }
    if (!text.includes('205 PROS') || !text.includes('204.999772581')) {
      problems.push(`${name}: funded status (205 PROS locked, 204.999772581 PROS after) missing`);
    }
    if (!/organizer reply received 2026-12-12/i.test(text)) {
      problems.push(`${name}: "organizer reply received 2026-12-12" status missing`);
    }
  }
  if (!readme.includes('60-second judge box')) {
    problems.push('README.md: 60-second judge box missing');
  }
  const caption = readme
    .split('\n')
    .find((l) => l.includes('Dashboard capture above') || l.includes('dashboard capture above'));
  const captionAt = readme.toLowerCase().indexOf('dashboard capture above');
  const captionBlock = captionAt >= 0 ? readme.slice(captionAt, captionAt + 600) : '';
  const labelled = caption && (caption.includes('HISTORICAL') || caption.includes('DEMO'));
  const dated = /\d{4}-\d{2}-\d{2}/.test(captionBlock) || captionBlock.includes('predates op6');
  if (!labelled || !dated) {
    problems.push('README.md: screenshot caption must be HISTORICAL/DEMO-labelled with a capture date or predates marker');
  }
  return problems;
}

const isMain =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const sdkVersion = JSON.parse(
    readFileSync(join(root, 'sdk', 'package.json'), 'utf8'),
  ).version;
  const problems = checkDocs({
    readme: readFileSync(join(root, 'README.md'), 'utf8'),
    limitations: readFileSync(join(root, 'docs', 'LIMITATIONS.md'), 'utf8'),
    sdkVersion,
  });
  if (problems.length > 0) {
    console.error('doc-consistency FAIL:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`doc-consistency PASS (sdk v${sdkVersion}, README + LIMITATIONS)`);
}
