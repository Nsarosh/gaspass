#!/usr/bin/env node
/**
 * check-doc-consistency.mjs — guard the evaluator-facing docs against
 * the staleness class found in the 2026-12-13 A-Z audit (S1):
 *   - README / docs/LIMITATIONS.md must cite the current sdk/package.json
 *     version, and any other `gaspass-sdk vX.Y.Z` mention must sit on a
 *     line explicitly marked historical/recording-time;
 *   - stale organizer-status phrases ("no reply", "locked balance 0",
 *     "funding pending", …) must not reappear as current state — the
 *     organizer reply was received 2026-12-12 and 205 PROS were locked
 *     2026-12-13 (live native proof executed); historical/recording-
 *     time mentions must be labelled as such on the same line;
 *   - the README screenshot caption must be labelled HISTORICAL (with
 *     a capture date) or DEMO (sample data, dated/predates marker),
 *     never presented as current live state;
 *   - the 60-second judge box and the native sponsor address + funded
 *     state (205 PROS locked, 204.997850804 after proof) must be
 *     present in README and LIMITATIONS.
 *   - first impression (README first 4,000 chars + form paste blocks):
 *     the remaining locked balance and the published = repo SDK
 *     suite state are stated up front, the preflight reject exit code is labelled,
 *     screenshot alt text never calls a dated capture current/LIVE,
 *     and the form short description stays ~120 words and identical
 *     in FINAL_FORM_DRAFT.md and FORM_TRACK1_FROZEN.md.
 *
 * Usage: node scripts/check-doc-consistency.mjs
 * Exit 0 = consistent; exit 1 = problems listed on stderr.
 * Tests: node --test scripts/check-doc-consistency.test.mjs
 */
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPONSOR = '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3';
const STALE_PHRASES = [
  'no reply',
  'registration, or funding yet',
  'funding was not performed',
  'funding not performed',
  // 'funding pending' / 'locked balance 0' are NOT unconditional stale
  // phrases: they are legitimate on historical/recording-time lines
  // (demo v9 disclosure) and are enforced line-wise below via
  // STALE_STATE_PHRASES. Listing them here too made the historical-
  // mention test fail against its own documented contract.
  'no live native',
];
// Pre-funding state phrases: allowed only on a line explicitly marked
// historical/recording-time/superseded (e.g. demo v9 disclosure).
const STALE_STATE_PHRASES = ['locked balance 0', 'funding pending', 'not live-funded'];
const HISTORICAL_STATE_LINE = /historical|recording|superseded/i;
export const LOCK_TX =
  '0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8';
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
      for (const m of line.matchAll(/gaspass-sdk`?(?:\]\([^)]*\))?(?:\s+v|@v?)(\d+\.\d+\.\d+)/g)) {
        if (m[1] !== sdkVersion && !HISTORICAL_LINE.test(line)) {
          problems.push(
            `${name}: stale gaspass-sdk v${m[1]} (current v${sdkVersion}) ` +
              `on a line not marked historical: ${line.trim().slice(0, 100)}`,
          );
        }
      }
      // Bare "npm published vX.Y.Z" style mentions are current claims too.
      for (const m of line.matchAll(/(?:npm published|published on npm(?: as)?(?: `?gaspass-sdk`?)?)\s+v?(\d+\.\d+\.\d+)/gi)) {
        if (m[1] !== sdkVersion && !HISTORICAL_LINE.test(line)) {
          problems.push(`${name}: "npm published v${m[1]}" != current v${sdkVersion}`);
        }
      }
    }
    const lower = text.toLowerCase();
    for (const phrase of STALE_PHRASES) {
      if (lower.includes(phrase)) {
        problems.push(`${name}: stale organizer-status phrase "${phrase}" present`);
      }
    }
    for (const line of text.split('\n')) {
      const ll = line.toLowerCase();
      for (const phrase of STALE_STATE_PHRASES) {
        if (ll.includes(phrase) && !HISTORICAL_STATE_LINE.test(line)) {
          problems.push(
            `${name}: stale pre-funding phrase "${phrase}" on a line not ` +
              `marked historical/recording/superseded: ${line.trim().slice(0, 100)}`,
          );
        }
      }
    }
    if (!new RegExp(`(?<![0-9a-fA-F])${SPONSOR}(?![0-9a-fA-F])`).test(text)) {
      problems.push(`${name}: native sponsor ${SPONSOR} not cited`);
    }
    if (!/(?<![0-9,.])205 PROS(?![0-9])/.test(text) || !/(?<![0-9])204\.997850804(?![0-9])/.test(text)) {
      problems.push(`${name}: funded state (205 PROS locked / 204.997850804 after proof) missing`);
    }
    if (!new RegExp(`(?<![0-9a-f])${LOCK_TX}(?![0-9a-f])`).test(lower)) {
      problems.push(`${name}: native lock tx ${LOCK_TX} missing`);
    }
    if (!/organizer reply received 2026-12-12/i.test(text)) {
      problems.push(`${name}: "organizer reply received 2026-12-12" status missing`);
    }
  }
  if (!readme.includes('60-second judge box')) {
    problems.push('README.md: 60-second judge box missing');
  }
  const captionMatches = [...readme.matchAll(/^.*dashboard capture above.*$/gim)];
  const captionOk = captionMatches.length > 0 && captionMatches.every((m) => {
    const block = readme.slice(m.index, m.index + 600);
    return (m[0].includes('HISTORICAL') || m[0].includes('DEMO')) &&
      (/\d{4}-\d{2}-\d{2}/.test(block) || block.includes('predates op6'));
  });
  if (!captionOk) {
    problems.push('README.md: screenshot caption must be HISTORICAL/DEMO-labelled with a capture date or predates marker');
  }
  return problems;
}


/** First fenced block after a heading/label marker, or null. */
function pasteBlockAfter(text, marker) {
  const at = text.indexOf(marker);
  if (at < 0) return null;
  const m = text.slice(at).match(/```\n([\s\S]*?)```/);
  return m ? m[1].trim() : null;
}

/**
 * Judge first-impression guard (2026-12-16 S1): the README first
 * screen and the form paste blocks must carry the current truth
 * without a judge having to reconcile it from later sections.
 * Pure over document texts; returns problem strings.
 */
export function checkFirstImpression({ readme, formDraft, formFrozen }) {
  const problems = [];
  const head = readme.slice(0, 4000);
  if (!head.includes('204.997850804')) {
    problems.push('README.md first 4000 chars: remaining locked balance 204.997850804 missing (205 PROS locked alone reads as current balance)');
  }
  if (!head.includes('published = repo')) {
    problems.push('README.md first 4000 chars: "published = repo" SDK suite disclosure missing next to the counts (npm v0.1.36 published suite 1,091/1,091 = repo; a repo-only gap must be disclosed here instead if one reopens)');
  }
  if (!head.includes('exit 2')) {
    problems.push('README.md first 4000 chars: preflight reject exit 2 not labelled (a judge pasting the block reads it as failure)');
  }
  for (const line of readme.split('\n')) {
    if (line.includes('overview-desktop-royal-live.png') &&
        (/current royal/i.test(line) || /LIVE Pharos Atlantic read-only capture/.test(line))) {
      problems.push('README.md: dated screenshot alt text must not claim current/LIVE state');
      break;
    }
  }
  const draftShort = pasteBlockAfter(formDraft, '## 4. Short description');
  const frozenShort = pasteBlockAfter(formFrozen, 'Short description');
  if (!draftShort || !frozenShort) {
    problems.push('form short description block missing in FINAL_FORM_DRAFT.md or FORM_TRACK1_FROZEN.md');
  } else {
    if (draftShort !== frozenShort) {
      problems.push('form short description differs between FINAL_FORM_DRAFT.md and FORM_TRACK1_FROZEN.md (paste source must match)');
    }
    const words = draftShort.split(/\s+/).length;
    if (words > 125) {
      problems.push(`form short description is ${words} words (labelled ~120; trim before it overflows a form field)`);
    }
    for (const fact of ['21 sponsored', '8 decline', '204.997850804', '99/99']) {
      if (!draftShort.includes(fact)) {
        problems.push(`form short description missing "${fact}"`);
      }
    }
  }
  return problems;
}

const isMain =
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const sdkVersion = JSON.parse(
    readFileSync(join(root, 'sdk', 'package.json'), 'utf8'),
  ).version;
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const problems = [
    ...checkDocs({
      readme,
      limitations: readFileSync(join(root, 'docs', 'LIMITATIONS.md'), 'utf8'),
      sdkVersion,
    }),
    ...checkFirstImpression({
      readme,
      formDraft: readFileSync(
        join(root, 'docs', 'submission', 'FINAL_FORM_DRAFT.md'), 'utf8'),
      formFrozen: readFileSync(
        join(root, 'docs', 'submission', 'FORM_TRACK1_FROZEN.md'), 'utf8'),
    }),
  ];
  if (problems.length > 0) {
    console.error('doc-consistency FAIL:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`doc-consistency PASS (sdk v${sdkVersion}, README + LIMITATIONS)`);
}
