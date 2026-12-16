/**
 * top1Overview.test.ts — Overview search-first explorer invariants
 * (tq-s2 transform of the top1 judge-journey pins).
 * Source-level: lookup hero + verdict strip + 4 KPI cards +
 * chart/ranked-ops split lead; no poster type; each lead fact once
 * (runway/bytecode in Key Ledgers); taxonomy + judge checklist below
 * the fold; I1/bytecode figures computed/sourced, never hardcoded.
 *   node src/top1Overview.test.ts
 */
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const overview = read('./screens/Overview.tsx');
const heroV3 = read('./components/HeroV3.tsx');
const dec13 = read('./components/Dec13LiveProofs.tsx');
const firstProof = read('./components/FirstScreenProof.tsx');
const judgeChecklist = read('./components/JudgeChecklist.tsx');
const indexHtml = read('../index.html');
const css = read('./index.css');

let passed = 0;
let failed = 0;
const failures: string[] = [];
function check(name: string, cond: boolean): void {
  if (cond) passed += 1;
  else { failed += 1; failures.push(`FAIL: ${name}`); }
}

const at = (needle: string) => overview.indexOf(needle);
const count = (needle: string) => overview.split(needle).length - 1;

/* Search-first order: lookup -> verdict -> KPIs -> split -> ledgers
   -> taxonomy -> checklist. */
check('order v3 hero < lookup < verdict < dec13 strip < kpis < checklist < native < split < key-ledgers < taxonomy',
  at('<HeroV3') > -1
  && at('<HeroV3') < at('tq-lookup')
  && at('tq-lookup') < at('tq-verdict')
  && at('tq-verdict') < at('<Dec13LiveProofs')
  && at('<Dec13LiveProofs') < at('tq-kpis')
  && at('tq-kpis') < at('<JudgeChecklist')
  && at('<JudgeChecklist') < at('tq-native')
  && at('tq-native') < at('tq-split')
  && at('tq-split') < at('id="key-ledgers"')
  && at('id="key-ledgers"') < at('top1-taxonomy'));
check('v3 hero honest record, no FirstScreenProof duplicate',
  !overview.includes('premium-overview') && !overview.includes('FirstScreenProof')
  && !overview.includes('display-title') && !overview.includes('hero-figure')
  && heroV3.includes('HISTORICAL') && heroV3.includes('205 PROS locked')
  && heroV3.includes('sender delta 0') && heroV3.includes('gaspass-wordmark.png')
  && !heroV3.includes('funding pending'));
check('what GasPass does in scope line', overview.includes('Native-first, dual-rail gas sponsorship')
  && overview.includes('native type-0x53 sponsor')
  && overview.includes('ERC-4337 paymaster rail'));
/* Bug-hunt 2026-12-16 10:30: grammar + sr-only label accuracy. */
check('Sponsor Intelligence is open (singular) in Overview copy',
  overview.includes('Sponsor Intelligence is open')
  && !overview.includes('Sponsor Intelligence are open'));
check('lookup sr-only label does not promise screen navigation',
  overview.includes('>Look up a UserOp or transaction hash</label>')
  && !overview.includes('or go to a screen'));
check('index.html repo count matches current SDK suite label',
  !indexHtml.includes('repo 982') && !indexHtml.includes('+1 repo-only'));
check('why sponsorship model matters in scope line', overview.includes('Why the model matters'));
check('network/RPC status in lookup head', overview.includes('tq-network') && overview.includes('RPC <strong>UNKNOWN</strong>'));
check('demo RPC never claimed connected', overview.includes('demo mode attempts no connection'));

/* Lookup is real routing, not a fake search: hash -> explorer
   prefill (same key as global search), screen name -> hash route
   from the same NAV_ITEMS/ROUTE_TITLES data, address -> honest
   pointer to the query bar. */
check('lookup hash uses global-search prefill key',
  overview.includes("sessionStorage.setItem('gaspass-tx-hash-prefill', hash)")
  && overview.includes("window.location.hash = '#/transactions'"));
check('lookup does not duplicate global screen search',
  !overview.includes('lookupScreens') && overview.includes('screen search lives in the topbar global search'));
check('lookup address is not fake-searched',
  overview.includes('policy/user inspection uses the query bar above'));
/* Cleanup 2026-12-14: shortcut chip nav duplicated shell menu +
   hero CTAs — removed; only checklist action + current demo stay. */
check('no duplicate shortcut nav; checklist + current demo only',
  !overview.includes('href="#/policies">Policies</a>')
  && !overview.includes('href="#/transactions">Transactions</a>')
  && overview.includes('Judge checklist · ~2 min')
  && overview.includes('v13 recording (pre-Dec-15/16 counts) · 2:51')
  && !overview.includes('historical recording (v9)'));

/* Verdict strip: posture + streams + freshness, one strip. */
check('verdict strip carries streams state honestly',
  overview.includes('Streams OFF — base-quota settlement only')
  && overview.includes("'Streams UNKNOWN'"));

/* Dec-13 strip: op6 + quota outside the ledger, honest scope,
   I1 totals unchanged — and no stale five-only narrative on the
   first screen, the (unused) first-proof component, or meta. */
check('dec13 strip labels outside-ledger scope',
  dec13.includes('Dec 13 live proofs') && dec13.includes('OUTSIDE I1 LEDGER')
  && dec13.includes('I1 totals are unchanged'));
check('dec13 strip honest bundler/quota scope',
  dec13.includes('own loopback shim') && dec13.includes('no public bundler')
  && dec13.includes('not dashboard-read')
  && dec13.includes('DEC13_LIVE_PROOFS'));
check('no stale five-only narrative in first-viewport surfaces',
  ![overview, firstProof, indexHtml].some((s) =>
    /nothing beyond these five|only the five verified|5 verified live UserOps|bundler transport remains unproven/.test(s)));
check('KPI labels ledger scope + totals unchanged',
  overview.includes('Verified UserOps · I1 ledger')
  && overview.includes('Dec-13 proofs excluded, totals unchanged'));

/* KPI row: exactly the four lead facts, sourced; runway/bytecode
   moved to Key Ledgers (below the KPI row, stated once). */
for (const label of ['Available to queried user', 'EntryPoint deposit', 'Verified UserOps', 'I1 identity']) {
  check(`KPI ${label}`, overview.includes(label));
}
check('four KPI cards', count('className={`tq-kpi') + count('className="tq-kpi"') === 4);
check('source tags on KPIs', overview.includes('LIVE READ') && overview.includes('DEMO SAMPLE')
  && overview.includes('VERIFIED RECORD') && overview.includes('COMPUTED'));
/* Bug-hunt 2026-12-16: LIVE READ is earned by a successful read only —
   live mode with UNKNOWN values must say UNKNOWN — NOT CONNECTED. */
check('budget KPI label honest when unread',
  overview.includes("budget.data ? 'LIVE READ' : budget.loading ? 'READING' : 'UNKNOWN — NOT CONNECTED'")
  && !overview.includes("{demo ? 'DEMO SAMPLE' : 'LIVE READ'}"));
check('deposit KPI label honest when unread',
  overview.includes("paymaster.data ? 'LIVE READ' : paymaster.loading ? 'READING' : 'UNKNOWN — NOT CONNECTED'"));
check('budget trio total/spent/reserved', overview.includes('tq-trio')
  && overview.includes('<dt>Total budget</dt>')
  && overview.includes('<dt>Spent</dt>')
  && overview.includes('<dt>Reserved (queried user)</dt>'));
check('runway in Key Ledgers, labelled estimate',
  at('Runway (estimate)') > at('id="key-ledgers"'));
check('bytecode in Key Ledgers from CONTRACT_SIZES, not hardcoded',
  at('Paymaster bytecode') > at('id="key-ledgers"')
  && overview.includes('CONTRACT_SIZES.livePaymaster')
  && overview.includes('CONTRACT_SIZES.eip170Limit')
  && !overview.includes('23,520'));
check('deposit not duplicated as sponsor-balance card',
  !overview.includes('Sponsor balance (EntryPoint deposit)'));
check('I1 equation exact units, computed',
  overview.includes('Realised {formatGwei(liveTotals.realisedGwei)}')
  && overview.includes('Unspent {formatGwei(liveTotals.unspentGwei)}')
  && overview.includes('Settled {formatGwei(liveTotals.settledGwei)}')
  && overview.includes('formatWeiExact(gweiToWei(liveTotals.settledGwei))'));

/* Chart + ranked ops: settled chart (record, op1 no bar) and the
   ranked table state the ranking basis; exact values in the
   chart table view. */
check('settled chart with unit toggle', overview.includes('Settled gas by verified UserOp')
  && overview.includes("label: 'gwei'") && overview.includes("label: 'PHRS'"));
check('op1 gets no bar, never a zero bar', overview.includes('no settlement, no bar'));
check('ranked ops caption states basis', overview.includes('Ranked by settled gas, descending'));
check('verified-ops anchor kept on ranked table', overview.includes('id="verified-ops"'));

/* Taxonomy separation + checklist below the fold, journey inside it. */
for (const kind of ['Implemented', 'Verified', 'Historical', 'Unavailable', 'Limited']) {
  check(`taxonomy kind ${kind}`, overview.includes(`<span className="top1-kind">${kind}</span>`));
}
/* Cleanup 2026-12-14: journey nav duplicated the checklist steps
   (GUIDE_STEPS = JUDGE_STEPS mapped) — checklist is the one path. */
check('no duplicate journey nav; checklist inside details',
  !overview.includes('tq-journey') && !overview.includes('JUDGE_STEPS.map')
  && at('<JudgeChecklist') > at('id="judge-checklist"'));
check('checklist states not-proven boundary', judgeChecklist.includes('does') && judgeChecklist.includes('not</em> prove'));
check('UNKNOWN preserved, never zero-filled',
  overview.includes("'UNKNOWN'") && overview.includes('Streams UNKNOWN'));
check('daily spend cell is exact, not float-rounded',
  overview.includes('{formatWeiShort(p.spentWei)}') && !overview.includes('phrs(p.spentWei).toFixed(4)'));

/* Scoped CSS: responsive + focus, no new palette values. */
const tqCss = css.slice(css.indexOf('tq-s2 Overview'));
check('tq css present', tqCss.length > 500);
check('tq focus-visible states', tqCss.includes(':focus-visible'));
check('tq responsive breakpoints', tqCss.includes('@media(max-width:760px)')
  && tqCss.includes('@media(max-width:620px)'));
check('tq css introduces no hex colours', !/#[0-9a-fA-F]{3,8}\b/.test(tqCss));
check('tq css no gradients', !/gradient\(/.test(tqCss));
/* Fix-all S2: external links, native sponsor honesty, mobile KPI,
   no title-only tooltips on Overview verdict/chart. */
check('external demo/github/npm links labelled, demo current v13, homepage quickstart + split CTAs',
  overview.includes('https://github.com/Nsarosh/gaspass/releases/tag/demo-v13')
  && !overview.includes('releases/tag/demo-v9')
  && overview.includes('v13 recording (pre-Dec-15/16 counts) · 2:51')
  && heroV3.includes('href="https://github.com/Nsarosh/gaspass"')
  && heroV3.includes('npm install gaspass-sdk@0.1.35')
  && heroV3.includes('Judge: Run verify-all')
  && heroV3.includes('Developer: 60-second quickstart')
  && heroV3.includes('npm install gaspass-sdk@0.1.35\nnpx gaspass-sdk --gas-limit 150000 --fee-gwei 1 --quota-pros 0.02')
  && heroV3.includes('1,030 tests in that release; repo suite 1,091/1,091, +61 repo-only')
  && indexHtml.includes('<code>npm install gaspass-sdk</code>')
  && overview.includes('opens in a new tab'));
check('native sponsor card funded: 205 locked, 204.997850804 after 21 sponsored, cap 10',
  overview.includes('0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3')
  && overview.includes('10 gwei')
  && overview.includes('<dt>Locked by organizer</dt><dd>205 PROS</dd>')
  && overview.includes('<dt>Locked after proof</dt><dd>204.997850804 PROS</dd>')
  && overview.includes('21 (2+11+8, Dec-13/15/16)')
  && overview.includes('fees 0.002149196 PROS')
  && overview.includes('Funded · 21 sponsored proven'));
check('native sponsor card pins boundary/control/lock txs and sender delta 0',
  overview.includes('https://atlantic.pharosscan.xyz/tx/0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992')
  && overview.includes('https://atlantic.pharosscan.xyz/tx/0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af')
  && overview.includes('https://atlantic.pharosscan.xyz/tx/0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8')
  && overview.includes('<dt>Sender delta (all 21)</dt><dd>0 wei</dd>')
  && overview.includes('<dt>Budgets A/B</dt><dd>0/0 fail-closed</dd>')
  && overview.includes('Boundary run(0) · status 0')
  && overview.includes('Control run(1) · status 1'));
check('native sponsor card honest: no funding-pending/locked-0 copy, present-day UNKNOWN',
  !overview.includes('funding pending') && !overview.includes('Locked balance is 0')
  && !overview.includes('<dt>Locked balance</dt><dd>0</dd>')
  && overview.includes('present-day locked balance <strong>UNKNOWN</strong>'));
check('verdict/chart carry no title tooltip duplicating visible/aria text',
  !overview.includes('title={posture.reason}') && !overview.includes('tq-bar-col\" key={op.tag} title='));
check('mobile KPI 2x2 compact + 44px chips',
  tqCss.includes('.tq-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}')
  && tqCss.includes('.tq-chip{min-height:44px}'));

console.log(`top1Overview: ${passed} passed, ${failed} failed`);
for (const f of failures) console.log(f);
// Throw (not process.exit): the app has no @types/node — suite convention.
if (failed > 0) throw new Error(`${failed} top1-overview test(s) failed`);
