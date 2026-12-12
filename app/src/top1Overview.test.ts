/**
 * top1Overview.test.ts — Overview judge journey + hierarchy invariants.
 * Source-level: first viewport carries what/why, verdict, network/RPC
 * and the 2-minute journey; evidence kinds stay separated; I1 and
 * bytecode figures are computed/sourced, never hardcoded here.
 *   node src/top1Overview.test.ts
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const overview = read('./screens/Overview.tsx');
const css = read('./index.css');

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else { failed += 1; failures.push(`FAIL: ${name}`); }
}

const at = (needle: string) => overview.indexOf(needle);

/* First viewport: what + why + verdict + network/RPC + journey,
   all before the executive ledger. */
check('what GasPass does in hero', overview.includes('ERC-4337 gas-sponsorship infrastructure'));
check('why sponsorship model matters in hero', overview.includes('Why the model matters'));
check('network/RPC status in hero', overview.includes('top1-network') && overview.includes('RPC <strong>UNKNOWN</strong>'));
check('demo RPC never claimed connected', overview.includes('demo mode attempts no connection'));
check('2-minute journey in hero before exec ledger',
  at('top1-journey') > -1 && at('top1-journey') < at('premium-exec'));
check('journey reuses JUDGE_STEPS', overview.includes('JUDGE_STEPS.map'));
check('journey states not-proven boundary', overview.includes('does <em>not</em> prove'));

/* Hierarchy: primary budget/deposit, secondary ops/I1, tertiary
   runway/bytecode; explicit total/spent/reserved trio. */
check('tiered ledger', overview.includes('top1-ledger')
  && overview.includes('top1-tier-primary')
  && overview.includes('top1-tier-secondary')
  && overview.includes('top1-tier-tertiary'));
check('budget trio total/spent/reserved', overview.includes('top1-trio')
  && overview.includes('<dt>Total budget</dt>')
  && overview.includes('<dt>Spent</dt>')
  && overview.includes('<dt>Reserved (queried user)</dt>'));
check('EntryPoint deposit labelled as such', overview.includes('EntryPoint deposit'));
check('runway labelled estimate', overview.includes('Runway (estimate)'));
check('bytecode from CONTRACT_SIZES, not hardcoded',
  overview.includes('CONTRACT_SIZES.livePaymaster')
  && overview.includes('CONTRACT_SIZES.eip170Limit')
  && !overview.includes('23,520'));
check('I1 equation exact units, computed',
  overview.includes('Realised {formatGwei(liveTotals.realisedGwei)}')
  && overview.includes('Unspent {formatGwei(liveTotals.unspentGwei)}')
  && overview.includes('Settled {formatGwei(liveTotals.settledGwei)}')
  && overview.includes('formatWeiExact(gweiToWei(liveTotals.settledGwei))'));

/* Taxonomy separation + discoverable checklist order:
   exec -> taxonomy -> proof strip -> checklist -> verified ops. */
for (const kind of ['Implemented', 'Verified', 'Historical', 'Unavailable', 'Limited']) {
  check(`taxonomy kind ${kind}`, overview.includes(`<span className="top1-kind">${kind}</span>`));
}
check('order exec < taxonomy < proof < checklist < verified ops',
  at('premium-exec') < at('top1-taxonomy')
  && at('top1-taxonomy') < at('<FirstScreenProof')
  && at('<FirstScreenProof') < at('<JudgeChecklist')
  && at('<JudgeChecklist') < at('id="verified-ops"'));
check('limitations visible in exec warnings', overview.includes('premium-warnings')
  && overview.includes('QuotaEngine advisory-only'));
check('UNKNOWN preserved', overview.includes("'UNKNOWN'") || overview.includes('>UNKNOWN<') || overview.includes('UNKNOWN —'));

/* Scoped CSS: responsive + focus, no new palette values. */
const top1Css = css.slice(css.indexOf('top1-s1 Overview'));
check('top1 css present', top1Css.length > 500);
check('top1 focus-visible states', top1Css.includes(':focus-visible'));
check('top1 responsive breakpoints', top1Css.includes('@media(max-width:760px)')
  && top1Css.includes('@media(max-width:620px)'));
check('top1 css introduces no hex colours', !/#[0-9a-fA-F]{3,8}\b/.test(top1Css));

console.log(`top1Overview: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} top1-overview test(s) failed`);
